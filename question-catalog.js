(function (root) {
  function missingScope(message) {
    return Object.assign(new Error(message),{code:"missing-catalog-scope"});
  }
  function unavailable(response,message) {
    return Object.assign(new Error(message),{code:response.status===403?"permission-denied":response.status===404?"catalog-not-found":"catalog-unavailable"});
  }
  const shaPattern = /^[a-f0-9]{64}$/;
  function descriptors(rows) {
    if (!Array.isArray(rows)) throw new Error("Invalid catalog directory");
    const directory = new Map();
    for (const row of rows) {
      if (!row || typeof row.id !== "string" || !row.id.trim() || directory.has(row.id) ||
          typeof row.sha256 !== "string" || !shaPattern.test(row.sha256)) {
        throw new Error("Invalid catalog entry");
      }
      directory.set(row.id, {id: row.id, sha256: row.sha256});
    }
    return directory;
  }

  async function open(base, {fetcher = root.fetch.bind(root), subtle = root.crypto.subtle} = {}) {
    const bankApi = typeof module !== "undefined" ? require("./question-bank.js") : root.MathPracticeQuestionBank;
    const rootURL = new URL("manifest.json", base);
    const response = await fetcher(rootURL, {cache:"no-cache"});
    if (!response.ok) throw unavailable(response,"Catalog unavailable");
    const manifest = await response.json();
    if (manifest?.schemaVersion === 2) {
      const bank = bankApi.create(base, {subtle, fetcher: (url, options) =>
        url.href === rootURL.href ? Promise.resolve(new Response(JSON.stringify(manifest), {headers:{"Content-Type":"application/json"}})) : fetcher(url, options)});
      return {version:2, questions:await bank.open(), bank};
    }
    if (manifest?.schemaVersion !== 3) throw new Error("Invalid catalog format");

    const subjects = descriptors(manifest.subjects);
    const pages = new Map(), pending = new Map(), failed = new Set(), decodedUnits = new Map();
    function readPage(hash) {
      if (pages.has(hash)) {
        const cached = pages.get(hash);
        pages.delete(hash);
        pages.set(hash,cached);
        return Promise.resolve(cached);
      }
      if (!pending.has(hash)) {
        const url = new URL("index/" + hash + ".json",base);
        pending.set(hash, (async () => {
          const res = await fetcher(url, {cache:failed.has(hash) ? "reload" : "force-cache"});
          if (!res.ok) throw unavailable(res,"Catalog page unavailable");
          const bytes = await res.arrayBuffer();
          const digest = [...new Uint8Array(await subtle.digest("SHA-256",bytes))]
            .map(byte=>byte.toString(16).padStart(2,"0")).join("");
          if (digest !== hash) throw new Error("Catalog page hash mismatch");
          const page = JSON.parse(new TextDecoder().decode(bytes));
          failed.delete(hash);
          pages.set(hash,page);
          if (pages.size > 8) pages.delete(pages.keys().next().value);
          return page;
        })().catch(error=>{
          failed.add(hash);
          throw error;
        }).finally(()=>pending.delete(hash)));
      }
      return pending.get(hash);
    }
    async function subjectDirectory(subject) {
      const descriptor = subjects.get(subject);
      if (!descriptor) throw missingScope("Subject unavailable");
      const page = await readPage(descriptor.sha256);
      if (page.subject !== subject) throw new Error("Catalog subject mismatch");
      return descriptors(page.materials);
    }
    async function materials(subject) {
      const directory = await subjectDirectory(subject);
      return [...directory.keys()];
    }
    async function material(subject, id) {
      const directory = await subjectDirectory(subject);
      const entry = directory.get(id);
      if (!entry) throw missingScope("Material unavailable");
      const page = await readPage(entry.sha256);
      if (page.schemaVersion !== 2 || !Array.isArray(page.units) ||
          page.units.some(unit=>unit.key?.[0] !== subject || unit.key?.[1] !== id)) {
        throw new Error("Catalog material mismatch");
      }
      const bank = bankApi.create(base, {
        subtle, decodedUnits, cacheScope:entry.sha256,
        fetcher: (url, options) => url.href === rootURL.href
          ? Promise.resolve(new Response(JSON.stringify(page), {headers:{"Content-Type":"application/json"}})) : fetcher(url, options)
      });
      return {questions:await bank.open(), bank};
    }
    return {version:3,subjects:[...subjects.keys()],materials,material};
  }

  // Subject names as written in material documents and in releases (数学2, 数学II, 数学Ⅱ, 数学２ …).
  function normalizeSubject(value) {
    return String(value || "").normalize("NFKC").replace(/\s+/g, "")
      .replace(/^数学(III|3)(?![A-Za-z0-9])/i, "数学Ⅲ").replace(/^数学(II|2)(?![A-Za-z0-9])/i, "数学Ⅱ")
      .replace(/^数学(I|1)(?![A-Za-z0-9])/i, "数学Ⅰ").replace(/^数学([ABC])(?![A-Za-z0-9])/i, (_, x) => "数学" + x.toUpperCase());
  }

  function create(base, options) {
    let catalog, opening;
    const loaded = new Map(), pending = new Map(), owners = new Map();
    const key = (subject, id) => JSON.stringify([subject,id]);

    async function initialize() {
      if (!opening) opening = open(base,options).then(value => {
        catalog = value;
        return value.questions || [];
      }).catch(error => {
        opening = undefined;
        throw error;
      });
      return opening;
    }

    // The release's own subject for a material: the same name, the same name written differently, or, when the
    // material document names another subject, the subject whose page lists the material (IDs are unique).
    async function resolveSubject(subject, id) {
      const has = async s => (await catalog.materials(s)).includes(id);
      const wanted = normalizeSubject(subject);
      const ordered = [...catalog.subjects].sort((a, b) =>
        (b === subject) - (a === subject) || (normalizeSubject(b) === wanted) - (normalizeSubject(a) === wanted));
      for (const s of ordered) if (await has(s)) return s;
      throw missingScope("Material unavailable");
    }
    async function load(subject, id) {
      await initialize();
      if (catalog.version !== 3) return [];
      subject = await resolveSubject(subject, id);
      const scope = key(subject,id);
      if (loaded.has(scope)) return loaded.get(scope).questions;
      if (!pending.has(scope)) {
        pending.set(scope,catalog.material(subject,id).then(material => {
          for (const q of material.questions) {
            if (owners.has(q.id) && owners.get(q.id) !== scope) throw new Error("Duplicate question ID across materials");
          }
          loaded.set(scope,material);
          for (const q of material.questions) owners.set(q.id,scope);
          return material.questions;
        }).finally(() => pending.delete(scope)));
      }
      return pending.get(scope);
    }
    async function questions(ids) {
      await initialize();
      if (catalog.version === 2) return catalog.bank.questions(ids);
      const batches = new Map(), rows = new Map();
      for (const id of ids) {
        const scope = owners.get(id);
        if (!scope) throw new Error("Question unavailable");
        if (!batches.has(scope)) batches.set(scope,new Set());
        batches.get(scope).add(id);
      }
      await Promise.all([...batches].map(async ([scope, batch]) => {
        for (const row of await loaded.get(scope).bank.questions([...batch])) rows.set(row.id,row);
      }));
      return ids.map(id => rows.get(id));
    }
    return {open:initialize,load,questions,
      get hierarchical() { return catalog?.version === 3; }};
  }

  root.MathPracticeQuestionCatalog = {open,create,normalizeSubject};
  if (typeof module !== "undefined") module.exports = {open,create,normalizeSubject};
})(typeof window !== "undefined" ? window : globalThis);
