(function (root) {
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

  // This reader is opt-in. Existing cross-unit exercises still use the flat adapter.
  async function open(base, {fetcher = root.fetch.bind(root), subtle = root.crypto.subtle} = {}) {
    const bankApi = typeof module !== "undefined" ? require("./question-bank.js") : root.MathPracticeQuestionBank;
    const rootURL = new URL("manifest.json", base);
    const response = await fetcher(rootURL, {cache:"no-cache"});
    if (!response.ok) throw new Error("Catalog unavailable");
    const manifest = await response.json();
    if (manifest.schemaVersion === 2) {
      const bank = bankApi.create(base, {subtle, fetcher: (url, options) =>
        url.href === rootURL.href ? Promise.resolve(Response.json(manifest)) : fetcher(url, options)});
      return {version:2, questions:await bank.open(), bank};
    }
    if (manifest.schemaVersion !== 3) throw new Error("Invalid catalog format");

    const subjects = descriptors(manifest.subjects);
    const pages = new Map(), pending = new Map();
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
          const res = await fetcher(url, {cache:"force-cache"});
          if (!res.ok) throw new Error("Catalog page unavailable");
          const bytes = await res.arrayBuffer();
          const digest = [...new Uint8Array(await subtle.digest("SHA-256",bytes))]
            .map(byte=>byte.toString(16).padStart(2,"0")).join("");
          if (digest !== hash) throw new Error("Catalog page hash mismatch");
          const page = JSON.parse(new TextDecoder().decode(bytes));
          pages.set(hash,page);
          if (pages.size > 8) pages.delete(pages.keys().next().value);
          return page;
        })().finally(()=>pending.delete(hash)));
      }
      return pending.get(hash);
    }
    async function subjectDirectory(subject) {
      const descriptor = subjects.get(subject);
      if (!descriptor) throw new Error("Subject unavailable");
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
      if (!entry) throw new Error("Material unavailable");
      const page = await readPage(entry.sha256);
      if (page.schemaVersion !== 2 || !Array.isArray(page.units) ||
          page.units.some(unit=>unit.key?.[0] !== subject || unit.key?.[1] !== id)) {
        throw new Error("Catalog material mismatch");
      }
      const bank = bankApi.create(base, {subtle, fetcher: (url, options) =>
        url.href === rootURL.href ? Promise.resolve(Response.json(page)) : fetcher(url, options)});
      return {questions:await bank.open(), bank};
    }
    return {version:3,subjects:[...subjects.keys()],materials,material};
  }

  root.MathPracticeQuestionCatalog = {open};
  if (typeof module !== "undefined") module.exports = {open};
})(typeof window !== "undefined" ? window : globalThis);
