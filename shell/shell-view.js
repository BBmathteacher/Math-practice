/* ============================================================================
   Math Practice UI Renewal 2027 — MATHEMATICAL INTELLIGENCE (Edition IV-B)
   File: ui/shell-view.js
   Public API preserved: window.MathShellView = { render, nav }
   Exact Student Home Vertical Order:
     1. Compact Header (styled via shell.css / theme.css)
     2. Level · 3D Growth Object (symbol) · XP Gauge · Next Unlock Condition
     3. Uniform 2x2 Menu (フリー演習 / 苦手克服 / 課題一覧 / ミッション)
     4. Compact Learning Status (single sleek 4-metric strip, no card-in-card)
     5. Fixed Bottom Navigation on mobile (ホーム / 学ぶ / 課題 / 成長 / 記録)
   Removed from Home (kept in dedicated screens):
     - Priority assignment banner, large Weekly Challenge card, "他の課題○件",
       "配信を確認", "全学習コンテンツを見る", "学習記録・単元別分析",
       duplicate navigation, English kickers, heavy borders.
   本番用の変更（Math Practice）：
     - 成長オブジェクトは growth/orb.js（21段階）、復習対象の数は shell-model.js の値を使う。見本用の部品（MathUIArt・MathPracticeE3）は呼ばない
     - 「次にやること」（課題・復習・続き）と「ほかの学習」（5min・Weekly・Detective・Builder・Lens の入口）を追加
     - staff（教員のホーム）は、今までのものをそのまま残す
   約束：render(host, model, act)（生徒）・staff(host, model, act)（教員）・nav(host, {screens, current}, act)。通信・保存・計算をしない。文字は textContent で入れる
   ============================================================================ */
(function (root) {
  "use strict";

  const STAGE_LABEL = {
    SEED: "はじまりの種",
    CORE: "核の形成",
    PRISM: "光の分光",
    NEXUS: "知識の結合",
    QUANTUM: "高次軌道",
    INFINITY: "無限の到達"
  };

  const CROWN_MILESTONES = [
    { lv: 30, label: "銅の王冠" },
    { lv: 50, label: "銀の王冠" },
    { lv: 70, label: "金の王冠" },
    { lv: 100, label: "マスター証" }
  ];

  function make(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (k === "className") el.className = v;
        else if (k === "textContent") el.textContent = v;
        else if (k === "disabled") el.disabled = !!v;
        else if (k === "onclick") el.onclick = v;
        else el.setAttribute(k, v);
      }
    }
    for (const kid of kids) {
      if (kid || kid === 0) el.append(kid);
    }
    return el;
  }

  function nextUnlockFor(level) {
    const items = root.MathGrowthConfig?.unlocks?.items;
    if (!Array.isArray(items)) return null;
    return items.find(item => item.lv > level) || null;
  }

  function nextCrownFor(level) {
    return CROWN_MILESTONES.find(c => c.lv > level) || null;
  }

  function currentOrbColor() {
    try {
      const v = root.MathPracticeGrowthApp?.view?.();
      const chosen = v?.state?.look?.color;
      if (chosen && v?.colors?.some(c => c.id === chosen && c.open)) return chosen;
    } catch {}
    return "blue";
  }

  function getPendingAssignmentCount(m) {
    const screenTasks = (m.screens || []).find(s => s.id === "tasks");
    if (screenTasks && typeof screenTasks.count === "number") return screenTasks.count;
    return (m.next || []).filter(t => t.kind === "assign" || t.kind === "review" || t.kind === "daily").length;
  }

  function getMissionSummary(g) {
    if (!g || g.stopped) return { stopped: true, done: 0, total: 0 };
    const all = [...(g.daily || []), ...(g.weekly || [])];
    const done = all.filter(q => q.done).length;
    return { stopped: false, done, total: all.length };
  }

  /** 2. Growth Object Symbol Hero (Level · 3D Object · XP Gauge · Next Unlock Condition) */
  function renderGrowthObservatory(g, act) {
    if (!g || g.stopped) {
      return make("section", { className: "shell-growth-hero is-stopped", "aria-label": "成長状況" },
        make("h2", { textContent: "成長記録は停止中" }),
        make("p", { className: "mi-obs-sub", textContent: "演習・課題・記録は通常どおり利用できます。" })
      );
    }

    const pct = g.max ? 100 : Math.min(100, Math.round((100 * g.have) / Math.max(1, g.need)));
    const orbColor = currentOrbColor();
    const orbBox = root.MathPracticeGrowthApp?.orb?.("cockpit") || null;

    const crown = root.MathCrown?.badge ? root.MathCrown.badge(g.level) : null;
    const nextUnlock = nextUnlockFor(g.level);
    const nextCrown = nextCrownFor(g.level);
    const stageSub = [g.stage, STAGE_LABEL[g.stage] || ""].filter(Boolean).join(" · ");
    const nextLvLine = g.max
      ? "最高レベル到達 · 累計 " + g.xp.toLocaleString() + " XP"
      : "次のレベルまで あと " + g.left.toLocaleString() + " XP";

    // Build concise next-unlock / next-crown condition row (no heavy inner boxes)
    const nextParts = [];
    if (nextUnlock) {
      nextParts.push(
        make("div", { className: "mi-obs-ms" },
          make("span", { className: "mi-obs-ms-label", textContent: "次の解放" }),
          make("strong", { textContent: "Lv." + nextUnlock.lv + " " + nextUnlock.title + "（あと" + (nextUnlock.lv - g.level) + "）" })
        )
      );
    }
    if (nextCrown) {
      nextParts.push(
        make("div", { className: "mi-obs-ms" },
          make("span", { className: "mi-obs-ms-label", textContent: "次の王冠" }),
          make("strong", { textContent: "Lv." + nextCrown.lv + " " + nextCrown.label + "（あと" + (nextCrown.lv - g.level) + "）" })
        )
      );
    }
    if (!nextParts.length) {
      nextParts.push(
        make("div", { className: "mi-obs-ms" },
          make("span", { className: "mi-obs-ms-label", textContent: "到達状況" }),
          make("strong", { textContent: "✓ すべての王冠・機能解放に到達済み" })
        )
      );
    }

    const card = make("section", { className: "shell-growth-hero", "aria-label": "レベルと成長オブジェクト" },
      make("div", { className: "mi-obs-body" },
        orbBox,
        make("div", { className: "mi-obs-info" },
          make("div", { className: "mi-obs-stage-row" },
            make("span", { className: "mi-obs-kicker", textContent: stageSub }),
            make("button", {
              type: "button",
              className: "mi-obs-more",
              textContent: "詳細 ›",
              onclick: () => act("go:growth")
            })
          ),
          make("div", { className: "mi-obs-lvrow" },
            make("strong", { className: "mi-obs-lv", textContent: "Lv." + g.level }),
            crown,
            make("span", { className: "mi-obs-pct", textContent: pct + "%" })
          ),
          make("div", {
            className: "shell-bar is-dark",
            role: "progressbar",
            "aria-label": "次のレベルまでの経験値進捗",
            "aria-valuemin": "0",
            "aria-valuemax": "100",
            "aria-valuenow": String(pct)
          }, make("i", { style: "width:" + pct + "%" })),
          make("p", { className: "mi-obs-xp", textContent: nextLvLine })
        )
      ),
      make("div", { className: "mi-obs-foot" }, ...nextParts)
    );
    card.dataset.color = orbColor;
    return card;
  }

  /** 3. Uniform 2x2 Menu Grid (Clean Japanese labels, equal size & visual weight, no outer wrapper box) */
  function renderHomeGrid(m, act) {
    const features = m.features || [];
    const weakFeat = features.find(f => f.id === "card:weak");
    const weakLocked = weakFeat && weakFeat.state === "locked";
    const weakCount = m.weak || 0;
    const weakOpen = weakFeat?.state === "open";
    const pendingTasks = getPendingAssignmentCount(m);
    const missionSum = getMissionSummary(m.growth);

    const makeTile = ({ id, symbol, title, statusText, statusTone, locked, off, onClick }) =>
      make("button", {
        type: "button",
        className: "e4-home-tile" + (locked ? " is-locked" : ""),
        "data-home-action": id,
        disabled: !!(locked || off),
        onclick: onClick
      },
        make("span", { className: "e4-tile-icon is-" + statusTone, "aria-hidden": "true", textContent: symbol }),
        make("span", { className: "e4-tile-title", textContent: title }),
        make("span", { className: "e4-tile-status is-" + statusTone, textContent: statusText })
      );

    // 1. フリー演習
    const freeTile = makeTile({
      id: "free",
      symbol: "◎",
      title: "フリー演習",
      statusText: "単元を選んで開始",
      statusTone: "ready",
      locked: false,
      onClick: () => act("go:learn")
    });

    // 2. 苦手克服
    const weakTile = makeTile({
      id: "weak",
      symbol: weakLocked ? "🔒" : "↻",
      title: "苦手克服",
      statusText: weakLocked
        ? "🔒 " + (weakFeat.reason || "Lv.5で解放")
        : weakCount > 0 ? "復習対象 " + weakCount + "問" : "✓ 復習対象 0問",
      statusTone: weakLocked ? "locked" : weakCount > 0 ? "active" : "done",
      locked: weakLocked,
      off: !weakOpen,
      onClick: () => act("card:weak")
    });

    // 3. 課題一覧 (-> Tasks "教員課題" tab)
    const tasksTile = makeTile({
      id: "assignments",
      symbol: "▤",
      title: "課題一覧",
      statusText: m.loading
        ? "確認中…"
        : pendingTasks > 0 ? "● 未完了 " + pendingTasks + "件" : "✓ 未完了 0件",
      statusTone: m.loading ? "neutral" : pendingTasks > 0 ? "active" : "done",
      locked: false,
      onClick: () => {
        root.MathShellView.setTasksTab?.("assignments");
        act("go:tasks");
      }
    });

    // 4. ミッション (-> Tasks "ミッション" tab)
    const missionAllDone = !missionSum.stopped && missionSum.total > 0 && missionSum.done === missionSum.total;
    const missionStatus = missionSum.stopped
      ? "停止中"
      : missionSum.total === 0
        ? "— 0件"
        : missionAllDone
          ? "✓ 達成 " + missionSum.done + " / " + missionSum.total
          : "○ 達成 " + missionSum.done + " / " + missionSum.total;

    const missionTile = makeTile({
      id: "missions",
      symbol: "★",
      title: "ミッション",
      statusText: missionStatus,
      statusTone: missionSum.stopped ? "neutral" : missionAllDone ? "done" : "ready",
      locked: false,
      onClick: () => {
        root.MathShellView.setTasksTab?.("missions");
        act("go:tasks");
      }
    });

    return make("section", { className: "e4-home-grid", "aria-label": "主要メニュー" },
      freeTile,
      weakTile,
      tasksTile,
      missionTile
    );
  }

  const until = ms => { if (!ms) return ""; const d = new Date(ms + 32400000).toISOString(); return Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)) + " " + d.slice(11, 16) + " まで"; };

  /** 次にやること（本番の追加）。先生の課題 → 5min Review → Weekly → … の順で、いま一番先のものを1つだけ大きく出す */
  function renderNext(m, act) {
    const t = m.next[0], more = m.next.length - 1 + m.more;
    return make("section", { className: "shell-now", "aria-label": "次にやること" },
      m.loading
        ? make("p", { role: "status", textContent: "配信を確かめています…" })
        : make("div", { className: "shell-now-row" },
            make("div", { className: "shell-now-text" },
              make("small", { textContent: "次にやること · " + t.label }),
              make("strong", { textContent: t.title }),
              make("span", { textContent: [t.detail, until(t.until)].filter(Boolean).join("・") })
            ),
            make("button", { type: "button", className: "primary-button", textContent: t.cta, onclick: () => act(t.id) })
          ),
      !m.loading && more > 0 && make("button", { type: "button", className: "shell-now-more", textContent: "ほか " + more + "件を見る ›", onclick: () => act("go:tasks") })
    );
  }

  /** ほかの学習（本番の追加）。まだ使えないものは、開く条件（Lv）を出す */
  const MORE = ["daily", "weekly", "exam", "detective", "builder", "lens"];
  function renderMore(m, act) {
    const list = MORE.map(id => (m.features || []).find(f => f.id === "card:" + id)).filter(f => f && f.state !== "soon");
    return list.length > 0 && make("section", { className: "shell-more", "aria-label": "ほかの学習" }, ...list.map(f => make("button", {
      type: "button",
      className: "shell-more-item is-" + f.state,
      disabled: f.state !== "open",
      onclick: () => act(f.id)
    }, make("strong", { textContent: (f.state === "locked" ? "🔒 " : "") + f.title }), make("span", { textContent: f.reason || (f.state === "idle" ? f.tag || "いまは使えません" : f.text) }))));
  }

  /** 4. Compact Learning Status Strip (no outer box-in-box, no refresh button on Home) */
  function renderTodayStatus(m) {
    const s = m.stats || { today: 0, week: 0, rate: null, streak: 0 };
    const cell = (label, value) => make("div", { className: "e4-stat-item" },
      make("span", { textContent: label }),
      make("strong", { textContent: value })
    );

    return make("section", { className: "e4-today-strip", "aria-label": "学習状況" },
      cell("今日", s.today + "問"),
      cell("今週", s.week + "問"),
      cell("正答率", s.rate === null ? "—" : s.rate + "％"),
      cell("連続", s.streak + "日")
    );
  }

  function render(host, m, act) {
    host.replaceChildren(
      ...[
        m.growth && renderGrowthObservatory(m.growth, act),
        renderNext(m, act),
        renderHomeGrid(m, act),
        renderMore(m, act),
        renderTodayStatus(m)
      ].filter(Boolean)
    );
  }

  /** 教員のホーム。m＝{date, actions: [{id, group, title, text, buttons: [{id, title, off}]}], screens} */
  function staff(host, m, act) {
    const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };
    const button = (text, run) => make("button", {type: "button", className: "secondary-button", textContent: text, onclick: run});
    host.replaceChildren(make("section", {className: "shell-features"}, make("h2", {textContent: "すぐに使う"}), make("div", {className: "shell-grid"}, ...m.actions.map(a => make("article", {className: "panel shell-action"}, make("h3", {textContent: a.title}), a.text && make("p", {textContent: a.text}), ...a.buttons.map(b => { const n = button(b.title, () => act(b.id)); n.disabled = b.off; return n; }))))));
  }
  function nav(host, { screens, current }, act) {
    host.replaceChildren(...screens.map(s => {
      const btn = make("button", {
        type: "button",
        "data-screen-id": s.id,
        onclick: () => act("go:" + s.id)
      },
        make("span", { textContent: s.title }),
        s.count > 0 && make("b", { textContent: String(s.count) })
      );
      if (s.count > 0) btn.setAttribute("aria-label", s.title + " 未完了 " + s.count + "件");
      if (s.id === current) btn.setAttribute("aria-current", "page");
      return btn;
    }));
  }

  root.MathShellView = { render, staff, nav };
})(window);
