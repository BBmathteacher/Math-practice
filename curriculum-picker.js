// 章 → 節 → 小単元 → 出題形式 の選択リスト（折りたたみ・一括選択・一部選択・選択数）。
// The selection lives in a Set of 出題形式 paths, not in the page: closed branches are drawn only when opened.
(function (root) {
  "use strict";
  const keyOf = path => JSON.stringify(path);
  const nf = n => n.toLocaleString("ja-JP");

  // groups: MathPracticeCurriculum.tree(). checked(path) → initial state of a 出題形式. open: Set of opened paths (kept by the caller).
  // tools: where the 「小単元まで開く」 button goes.
  const clear = tools => tools.querySelectorAll("[data-cur]").forEach(e => e.remove());
  function mount(host, groups, {tools, checked = () => true, open = new Set(), onChange = () => {}} = {}) {
    const chosen = new Set(), nodes = new Map(), drawn = [];
    const prepare = (g, parent) => {
      const node = {g, key: keyOf(g.path), parent, total: g.rows.length, picked: 0, kids: []};
      node.kids = g.children.map(c => prepare(c, node));
      if (!node.kids.length && checked(g.path)) { chosen.add(node.key); node.picked = node.total; }
      else for (const k of node.kids) node.picked += k.picked;
      nodes.set(node.key, node);
      return node;
    };
    const top = groups.map(g => prepare(g, null)), leaves = [...nodes.values()].filter(n => !n.kids.length);

    function paint(node) {
      if (!node.box) return;
      const all = node.picked === node.total, none = node.picked === 0;
      node.box.checked = all;
      node.box.indeterminate = !all && !none;
      node.count.textContent = nf(node.picked) + " / " + nf(node.total) + "問";
      node.item.dataset.state = all ? "all" : none ? "none" : "some";
    }
    const paintAll = () => drawn.forEach(paint);
    function set(list, on) {
      for (const leaf of list) {
        const change = (on ? leaf.total : 0) - leaf.picked;
        if (on) chosen.add(leaf.key); else chosen.delete(leaf.key);
        if (change) for (let n = leaf; n; n = n.parent) n.picked += change;
      }
      paintAll();
      onChange();
    }
    const under = node => node.kids.length ? node.kids.flatMap(under) : [node];

    function item(node) {
      const li = document.createElement("li"), row = document.createElement("div"), label = document.createElement("label");
      const box = document.createElement("input"), name = document.createElement("span"), count = document.createElement("span");
      li.className = "cur-item"; li.dataset.level = node.g.level; row.className = "cur-row"; label.className = "cur-pick"; name.className = "cur-name"; count.className = "cur-count";
      box.type = "checkbox"; box.value = node.key; name.textContent = node.g.name;
      // A 小単元 with one 出題形式 needs no further level: the form is named here and the 小単元 is the smallest choice.
      const only = node.g.level === "unit" && node.kids.length === 1 ? node.kids[0].g.name : "";
      if (only && only !== node.g.name && only !== root.MathPracticeCurriculum.OTHER) { const s = document.createElement("small"); s.textContent = only; name.append(s); }
      label.append(box, name, count); row.append(label); li.append(row);
      Object.assign(node, {box, count, item: li}); drawn.push(node);
      box.addEventListener("change", () => set(under(node), box.checked));
      if (node.kids.length && !(node.g.level === "unit" && node.kids.length === 1)) {
        const toggle = document.createElement("button"), list = document.createElement("ul");
        toggle.type = "button"; toggle.className = "cur-toggle"; list.className = "cur-list"; list.setAttribute("aria-label", node.g.name + "の内訳");
        const show = on => {
          if (on && !list.childElementCount) { list.append(...node.kids.map(item)); node.kids.forEach(paint); }
          list.hidden = !on; toggle.setAttribute("aria-expanded", String(on)); toggle.setAttribute("aria-label", node.g.name + (on ? "を閉じる" : "を開く"));
          if (on) open.add(node.key); else open.delete(node.key);
        };
        node.show = show;
        toggle.onclick = () => { show(list.hidden); openAll.sync(); };
        row.prepend(toggle); li.append(list);
        show(open.has(node.key));
      } else li.classList.add("cur-leaf");
      return li;
    }
    const openAll = document.createElement("button"), list = document.createElement("ul");
    clear(tools); openAll.type = "button"; openAll.className = "secondary-button compact"; openAll.dataset.cur = "open"; list.className = "cur-list cur-top";
    const hint = document.createElement("span"); hint.className = "cur-hint"; hint.dataset.cur = "hint"; hint.textContent = "選択数 / 問題数"; tools.append(openAll, hint);
    // Opens down to 小単元; 出題形式 are opened one by one so that the list stays readable.
    const openable = () => [...nodes.values()].filter(n => ["chapter", "section"].includes(n.g.level) && n.kids.length);
    openAll.sync = () => { openAll.textContent = openable().every(n => open.has(n.key)) ? "すべて閉じる" : "小単元まで開く"; };
    openAll.onclick = () => {
      const on = openAll.textContent !== "すべて閉じる";
      const walk = n => { if (n.show && n.g.level !== "unit") { n.show(on); n.kids.forEach(walk); } };
      if (!on) open.clear();
      top.forEach(walk); openAll.sync();
    };
    list.append(...top.map(item)); paintAll(); openAll.sync();
    host.replaceChildren(list);
    return {
      size: leaves.length,
      has: path => chosen.has(keyOf(path)),
      rows: () => leaves.flatMap(n => chosen.has(n.key) ? n.g.rows : []),
      toggleAll: () => set(leaves, !leaves.every(n => chosen.has(n.key))),
      // → [[path, chosen]] of every 出題形式 on show, to carry the choice over to another level or a redraw.
      state: () => leaves.map(n => [n.g.path, chosen.has(n.key)])
    };
  }

  // Remembered choice → checked(path). A 出題形式 that was not on show takes the state of its closest known 小単元・節・章
  // when that is uniform; otherwise fallback.
  function recall(memory, fallback) {
    const known = new Map();
    for (const [path, on] of memory || []) for (let n = path.length; n >= 0; n--) { const k = keyOf(path.slice(0, n)), v = known.get(k); known.set(k, v === undefined || v === on ? on : null); }
    return path => { for (let n = path.length; n >= 0; n--) { const v = known.get(keyOf(path.slice(0, n))); if (v === true || v === false) return v; if (v === null && n < path.length) return false; } return fallback; };
  }
  root.MathPracticeCurriculumPicker = {mount, clear, recall};
  if (typeof module === "object" && module.exports) module.exports = root.MathPracticeCurriculumPicker;
})(typeof window === "undefined" ? globalThis : window);
