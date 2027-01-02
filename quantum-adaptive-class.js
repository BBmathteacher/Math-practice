/* 「今日のおすすめ演習」の、クラスの設定と、生徒の今日の計画の控え。
   設定：クラスの文書（mpClasses/{クラス}）の adaptive 欄。{on, level, units, at}。担当の教員だけが書ける（Rules）。
     生徒は、お知らせ印（class-feed.js）のために読むクラスの文書から受け取るので、読み取りは増えない。欄がなければ切。
     units は小単元の印（科目・章・節・小単元の並び）。空なら「生徒がこの30日に解いた単元」。最大40。
   計画の控え：この端末の localStorage。問題の番号だけ（問題文・正誤・氏名は入れない）。その日だけ使い、ログアウトで消す。 */
(function (root) {
  "use strict";
  const PREFIX = "mp-adaptive-plan-v1:", MAX = 40, LEVELS = ["basic", "standard"];
  const unit = u => { try { const x = JSON.parse(u); return Array.isArray(x) && x.length === 4 && x.every(v => typeof v === "string" && v.trim()) && JSON.stringify(x) === u; } catch { return false; } };
  /** 文書の欄 → {on, level, units}。形が違えば null（＝切） */
  function parse(row) {
    if (!row || row.on !== true || !LEVELS.includes(row.level) || !Array.isArray(row.units) || row.units.length > MAX || !row.units.every(unit)) return null;
    return {on: true, level: row.level, units: [...new Set(row.units)].sort()};
  }
  function plans(store) {
    const s = () => { try { return store ?? root.localStorage ?? null; } catch { return null; } };
    return {
      load(uid, {classId, today}) { try { const p = JSON.parse(s()?.getItem(PREFIX + uid) || "null"); if (p?.v === 1 && p.uid === uid && p.classId === classId && p.today === today) return p; if (p) this.drop(uid); } catch {} return null; },
      save(plan) { try { if (plan) s()?.setItem(PREFIX + plan.uid, JSON.stringify(plan)); } catch {} },      // 保存できない端末では、今までどおり画面を閉じるまで
      drop(uid) { try { s()?.removeItem(PREFIX + uid); } catch {} }
    };
  }

  // ---- 教員：出題範囲の設定 ----
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null && k !== false)); return n; };
  /** ctx: {db, classId, className, live()}。app＝window.MathPracticeApp（目録と教材の一覧。本文は読まない） */
  function panel(ctx) {
    const app = root.MathPracticeApp, ref = ctx.db.collection("mpClasses").doc(ctx.classId), name = "adaptive-range-" + Math.random().toString(36).slice(2);
    const note = el("p", {className: "auth-note", role: "status"}), body = el("div", {}), open = el("button", {type: "button", className: "secondary-button compact", textContent: "今の設定を開く"});
    const chosen = new Set(), names = new Map();
    const box = el("section", {className: "analysis-block adaptive-setting"}, el("h4", {textContent: "「今日のおすすめ演習」の出題範囲"}),
      el("p", {className: "auth-note", textContent: "このクラスの生徒に、復習と個別の問題を合わせて出す機能です。ここで「出す」にするまで、生徒の画面には出ません。上級編は出しません。"}), el("div", {className: "account-controls"}, open), body, note);
    function draw(row) {
      const now = parse(row), on = el("input", {type: "checkbox", checked: Boolean(now)}), level = el("select", {"ariaLabel": "難しさの上限"}, el("option", {value: "standard", textContent: "標準編まで"}), el("option", {value: "basic", textContent: "初級編まで"}));
      level.value = now?.level || "standard"; chosen.clear(); for (const u of now?.units || []) chosen.add(u);
      const auto = el("input", {type: "radio", name, checked: !chosen.size}), pick = el("input", {type: "radio", name, checked: Boolean(chosen.size)});
      const materials = app.materials().filter(m => m.published && app.levelOf(m.id) !== "advanced"), subjects = [...new Set(materials.map(m => m.subject).filter(Boolean))];
      const subject = el("select", {ariaLabel: "科目"}, el("option", {value: "", textContent: "科目を選ぶ"}), ...subjects.map(s => el("option", {value: s, textContent: s}))), list = el("div", {className: "adaptive-units"}), picked = el("div", {className: "adaptive-picked"});
      const area = el("div", {}, el("label", {}, "科目 ", subject), list, picked), save = el("button", {type: "button", className: "primary-button compact", textContent: "この設定を保存"});
      const label = u => names.get(u) || (([s, , , x]) => s + "｜" + x)(JSON.parse(u));
      const tally = () => picked.replaceChildren(el("strong", {textContent: "選んだ単元 " + chosen.size + " / " + MAX}), el("ul", {}, ...[...chosen].sort().map(u => { const b = el("button", {type: "button", className: "link-button", textContent: "外す", ariaLabel: label(u) + " を外す"}); b.onclick = () => { chosen.delete(u); for (const c of list.querySelectorAll("input")) if (c.value === u) c.checked = false; tally(); }; return el("li", {}, label(u) + " ", b); })));
      const range = () => { area.hidden = !pick.checked; }; auto.onchange = pick.onchange = range;
      let turn = 0;
      subject.onchange = async () => {
        const mine = ++turn, s = subject.value; list.replaceChildren(); if (!s) return; list.textContent = "単元を読み込み中…";
        try {
          const bank = app.bank(); if (!bank) throw Error("catalog"); const groups = new Map();
          for (const m of materials.filter(m => m.subject === s)) { let rows; try { rows = await bank.load(s, m.id); } catch (e) { if (e.code === "missing-catalog-scope") continue; throw e; }
            for (const q of rows) { const u = JSON.stringify([q.subject, q.chapter, q.section, q.subunit]); if (!unit(u)) continue; names.set(u, q.subject + "｜" + q.chapter + "｜" + q.subunit); if (!groups.has(q.chapter)) groups.set(q.chapter, new Map()); groups.get(q.chapter).set(u, q.subunit); } }
          if (mine !== turn || !ctx.live()) return;
          list.replaceChildren(...[...groups].map(([chapter, units]) => el("details", {}, el("summary", {textContent: chapter + "（" + units.size + "）"}), ...[...units].map(([u, text]) => {
            const c = el("input", {type: "checkbox", value: u, checked: chosen.has(u)});
            c.onchange = () => { if (c.checked && chosen.size >= MAX) { c.checked = false; note.textContent = "選べるのは" + MAX + "単元までです。"; return; } c.checked ? chosen.add(u) : chosen.delete(u); tally(); }; return el("label", {className: "adaptive-unit"}, c, " " + text); }))));
          if (!groups.size) list.textContent = "出せる単元がありません。"; tally();
        } catch { if (mine === turn) list.textContent = "単元を取得できませんでした。もう一度選んでください。"; }
      };
      save.onclick = async () => {
        if (on.checked && pick.checked && !chosen.size) { note.textContent = "単元を1つ以上選んでください。"; return; }
        save.disabled = true; note.textContent = "保存中…"; const units = pick.checked ? [...chosen].sort() : [];
        try {
          await ref.update({adaptive: {on: on.checked, level: level.value, units, at: root.firebase.firestore.FieldValue.serverTimestamp()}});
          note.textContent = on.checked ? "保存しました。生徒には、次に開いた時から反映されます。今日の計画がある生徒は、範囲が変わると新しい計画になります。" : "保存しました。生徒の画面には出ません。";
        } catch { note.textContent = "保存できませんでした。担当クラスか、通信の状態を確認してください。"; } finally { save.disabled = false; }
      };
      body.replaceChildren(el("label", {}, on, " このクラスに出す"), el("label", {}, "難しさ ", level), el("fieldset", {}, el("legend", {textContent: "範囲"}), el("label", {}, auto, " 生徒がこの30日に解いた単元だけ"), el("label", {}, pick, " 選んだ単元だけ（まだ解いていない生徒にも出す）"), area), el("div", {className: "account-controls"}, save)); range(); tally();
    }
    open.onclick = async () => {
      open.disabled = true; note.textContent = "読み込み中…";
      try { const s = await ref.get({source: "server"}); if (!ctx.live()) return; draw(s.data()?.adaptive); note.textContent = ""; open.textContent = "読み直す"; } catch { note.textContent = "設定を取得できませんでした。"; } finally { open.disabled = false; }
    };
    return box;
  }
  const api = {parse, plans, panel, unit, MAX, PREFIX};
  root.QuantumAdaptiveClass = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
