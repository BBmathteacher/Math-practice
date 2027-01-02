/* 課題・成長の画面の中身。AI Studio の UI Kit（ui/edition3.js の Edition IV §2〜§4）から、課題とミッションの切り替え・ミッション・成長のまとめを移植した。
   本番に合わせた変更：見本の演出ボタンを外した。描く場所は shell-app.js が渡す枠だけにし、ほかの部品の中は書き換えない。数字はすべて MathPracticeGrowthApp.view() の本番の値。
   MathShellView.tasks(host, m, act)・growth(host)・setTasksTab(名前)・banners() を足す。通信・保存はしない */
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
  const state = { tasksTab: "assignments", growthDomain: "PROGRESSION" };
  let tasksHost = null, last = null;

  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (k === "className") node.className = v;
        else if (k === "textContent") node.textContent = v;
        else if (k === "disabled") node.disabled = !!v;
        else if (k === "onclick") node.onclick = v;
        else if (k === "onchange") node.onchange = v;
        else if (k === "value") node.value = v;
        else node.setAttribute(k, v);
      }
    }
    for (const kid of kids) {
      if (kid || kid === 0) node.append(kid);
    }
    return node;
  }

  function formatDayNum(dayNum) {
    try {
      if (root.MathGrowthEngine?.dateOf && typeof dayNum === "number") {
        return root.MathGrowthEngine.dateOf(dayNum);
      }
    } catch {}
    return "";
  }

  function renderMissionItem(q, deadlineText) {
    const have = q.have || 0;
    const need = Math.max(1, q.need || 1);
    const remain = Math.max(0, need - have);
    const pct = q.done ? 100 : Math.min(100, Math.round((100 * have) / need));

    return el("li", { className: "mi-m-item" + (q.done ? " is-done" : "") },
      el("div", { className: "mi-m-row" },
        el("div", { className: "mi-m-info" },
          el("div", { className: "mi-m-top" },
            el("span", {
              className: "mi-m-text",
              textContent: (q.done ? "✓ 達成済み · " : "○ 進行中 · ") + q.text
            }),
            el("b", { className: "mi-m-xp", textContent: "+" + q.xp + " XP" })
          ),
          el("div", { className: "mi-m-meta" },
            el("span", {
              textContent: q.done
                ? "進捗 " + need + " / " + need + "（完了）"
                : "進捗 " + have + " / " + need + "（あと " + remain + "）"
            }),
            el("span", { textContent: "期限：" + deadlineText })
          ),
          el("div", {
            className: "mi-m-gauge",
            role: "progressbar",
            "aria-label": q.text + " の進捗",
            "aria-valuemin": "0",
            "aria-valuemax": "100",
            "aria-valuenow": String(pct)
          }, el("i", { style: "width:" + pct + "%" }))
        ),
        !q.done && el("button", {
          type: "button",
          className: "secondary-button compact",
          textContent: "演習を始める",
          onclick: () => root.MathPracticeShell?.go?.("learn")
        })
      )
    );
  }

  function renderMissionGroup(title, subtitle, deadlineText, list) {
    const items = Array.isArray(list) ? list : [];
    const pending = items.filter(q => !q.done);
    const done = items.filter(q => q.done);
    const allDone = items.length > 0 && pending.length === 0;

    return el("section", { className: "e4-mission-col" + (allDone ? " is-all-done" : "") },
      el("div", { className: "e4-mission-head" },
        el("div", {},
          el("h3", { textContent: title }),
          el("small", { textContent: subtitle })
        ),
        el("span", {
          className: "e4-status-chip " + (allDone ? "is-done" : "is-active"),
          textContent: (allDone ? "✓ " : "○ ") + done.length + " / " + items.length + " 達成"
        })
      ),
      items.length === 0
        ? el("p", { className: "e4-empty", textContent: "現在設定されているミッションはありません。" })
        : pending.length > 0
          ? el("ul", { className: "e4-mission-list" }, ...pending.map(q => renderMissionItem(q, deadlineText)))
          : el("p", { className: "mi-m-alldone", textContent: "✓ すべて達成しました。次の更新までこのペースを維持しましょう。" }),
      done.length > 0 && el("details", { className: "mi-m-done-fold" },
        el("summary", { textContent: "✓ 達成済み " + done.length + "件を表示" }),
        el("ul", { className: "e4-mission-list" }, ...done.map(q => renderMissionItem(q, deadlineText)))
      )
    );
  }

  function growth(hub) {
    const gView = root.MathPracticeGrowthApp?.view?.();
    if (!gView?.level) { hub.replaceChildren(); hub.dataset.sig = ""; return; }

    const lv = gView.level.level;
    const stage = gView.evolution?.stage?.id || "SEED";
    const evoLen = gView.state?.evo?.length || 0;
    const gotCount = Object.keys(gView.got || {}).length;
    const activeTitleId = gView.state?.look?.title || "";
    const sig = [lv, stage, state.growthDomain, gView.xp, gotCount, evoLen, activeTitleId].join("|");
    if (hub.dataset.sig === sig) return;
    hub.dataset.sig = sig;

    const DOMAINS = [
      ["PROGRESSION", "進化・履歴"],
      ["ACHIEVEMENT", "王冠・称号・実績"],
      ["SKILL", "スキル・認定"],
      ["UNLOCK", "機能解放・資格"]
    ];

    const tabs = el("div", { className: "e3-g-tabs", role: "tablist", "aria-label": "成長カテゴリ" },
      ...DOMAINS.map(([id, sub]) => {
        const b = el("button", {
          type: "button",
          role: "tab",
          "data-growth-domain": id,
          onclick: () => { state.growthDomain = id; hub.dataset.sig = ""; growth(hub); hub.querySelector("[aria-selected=true]")?.focus({ preventScroll: true }); }
        },
          el("span", { textContent: id }),
          el("small", { textContent: sub })
        );
        b.setAttribute("aria-selected", String(state.growthDomain === id));
        return b;
      })
    );

    const panel = el("div", { className: "e3-g-panel", role: "tabpanel" });
    const stages = root.MathGrowthConfig?.evolution?.stages || [];
    const branches = root.MathGrowthConfig?.evolution?.branches || {};

    if (state.growthDomain === "PROGRESSION") {
      const fig = root.MathOrb?.figure(lv), next = fig && fig.index < fig.of ? root.MathOrb.figure(fig.from + 5) : null;
      const curIdx = stages.findIndex(s => s.id === stage);
      const evoLog = (gView.state?.evo || []).slice().reverse();

      panel.append(
        el("h4", { textContent: "進化段階・進化履歴（Lv.1 → Lv.100）" }),
        el("p", { textContent: "現在 Lv." + lv + " · " + stage + "（" + (STAGE_LABEL[stage] || "") + "）· 累計 " + gView.xp.toLocaleString() + " XP" + (fig ? "　図形 " + fig.index + " / " + fig.of + "「" + fig.name + "」" + (next ? "・次の形は Lv." + next.from : "") : "") }),
        el("div", { className: "e3-g-cards" },
          ...stages.map((st, idx) => {
            const isNow = idx === curIdx;
            const isPast = idx < curIdx;
            const stateCls = isNow ? " is-now" : isPast ? " is-open" : " is-future";
            const badge = isNow ? "★ 現在地" : isPast ? "✓ 到達済み" : st.level > lv ? "🔒 Lv." + st.level + "〜（あと " + (st.level - lv) + " Lv）" : "🔒 得意な力を伸ばすと進化";
            return el("div", { className: "e3-g-card" + stateCls },
              el("span", { className: "e4-g-state", textContent: badge }),
              el("strong", { textContent: st.id + " · " + (STAGE_LABEL[st.id] || "") }),
              el("small", { textContent: st.text })
            );
          })
        ),
        el("div", { className: "e4-g-subblock" },
          el("h5", { textContent: "進化履歴" }),
          evoLog.length > 0
            ? el("ul", { className: "e4-evo-log" },
                ...evoLog.slice(0, 8).map(([id, d]) => {
                  const dateStr = formatDayNum(d);
                  const desc = id[0] === "+"
                    ? "分岐：" + (branches[id.slice(1)]?.label || id.slice(1))
                    : id + " に進化";
                  return el("li", {},
                    el("span", { textContent: dateStr || "記録済み" }),
                    el("strong", { textContent: desc })
                  );
                })
              )
            : el("p", { className: "e4-g-empty", textContent: "まだ進化履歴はありません。Lv.10 に到達すると CORE へ進化します。" })
        ),
        el("div", { className: "e3-g-actions" },
          el("button", { type: "button", className: "mi-dark-primary-btn", textContent: "進化の詳細を見る", onclick: () => root.MathPracticeGrowthApp?.open?.("growth") }),
          el("button", { type: "button", className: "mi-dark-btn", textContent: "色・見た目を変える", onclick: () => root.MathPracticeGrowthApp?.open?.("unlocks") })
        )
      );
    } else if (state.growthDomain === "ACHIEVEMENT") {
      const crowns = [
        [30, "銅の王冠", "3尖塔ブロンズ"],
        [50, "銀の王冠", "5尖塔プラチナ"],
        [70, "金の王冠", "5尖塔ゴールド＋月桂樹"],
        [100, "マスター証", "8角星紋章・最終到達"]
      ];
      const allAch = gView.achievements || [];
      const earnedAch = allAch.filter(a => a.day !== null && a.day !== undefined);
      const futureAch = allAch.filter(a => a.day === null || a.day === undefined);
      const currentTitleObj = activeTitleId
        ? (root.MathGrowthConfig?.achievements?.items || []).find(a => a.id === activeTitleId)
        : null;

      panel.append(
        el("h4", { textContent: "王冠・称号・マスター証" }),
        el("p", {
          textContent: "獲得実績 " + earnedAch.length + " / " + allAch.length + "件" +
            (currentTitleObj ? " · 使用中の称号「" + currentTitleObj.title + "」" : " · 称号は Lv.30 から設定可能")
        }),
        el("div", { className: "e3-g-cards" },
          ...crowns.map(([reqLv, name, desc]) => {
            const got = lv >= reqLv;
            return el("div", { className: "e3-g-card" + (got ? " is-open" : " is-future") },
              el("span", { className: "e4-g-state", textContent: got ? "✓ 獲得済み" : "🔒 今後獲得可能（あと " + (reqLv - lv) + " Lv）" }),
              el("strong", {}, root.MathCrown?.badge?.(reqLv), " " + name + "（Lv." + reqLv + "）"),
              el("small", { textContent: desc })
            );
          })
        ),
        el("div", { className: "e4-ach-split" },
          el("div", { className: "e4-g-subblock" },
            el("h5", { textContent: "✓ 獲得済みの実績（" + earnedAch.length + "件）" }),
            earnedAch.length > 0
              ? el("ul", { className: "e4-ach-list" },
                  ...earnedAch.slice(0, 6).map(a => el("li", { className: "is-earned" },
                    el("strong", { textContent: "✓ " + a.title }),
                    el("small", { textContent: formatDayNum(a.day) || "獲得済み" })
                  ))
                )
              : el("p", { className: "e4-g-empty", textContent: "まだ獲得済みの実績はありません。演習を続けるとここに並びます。" })
          ),
          el("div", { className: "e4-g-subblock" },
            el("h5", { textContent: "○ 今後獲得できる実績（" + futureAch.length + "件）" }),
            futureAch.length > 0
              ? el("ul", { className: "e4-ach-list" },
                  ...futureAch.slice(0, 6).map(a => el("li", { className: "is-future" },
                    el("strong", { textContent: "🔒 " + a.title }),
                    el("small", { textContent: (a.have ?? 0).toLocaleString() + " / " + (a.at ?? 0).toLocaleString() })
                  ))
                )
              : el("p", { className: "e4-g-empty", textContent: "✓ すべての実績を達成しました。" })
          )
        ),
        el("div", { className: "e3-g-actions" },
          el("button", { type: "button", className: "mi-dark-primary-btn", textContent: "称号を変更・全実績を見る", onclick: () => root.MathPracticeGrowthApp?.open?.("titles") })
        )
      );
    } else if (state.growthDomain === "SKILL") {
      const lvOf = id => (gView.unlocks || []).find(u => u.id === id)?.lv ?? 100;
      const skillItems = [
        [lvOf("radar"), "レーダーチャート", "6つの力のバランスを可視化"],
        [lvOf("tree"), "スキルツリー", "単元どうしのつながりを確認"],
        [lvOf("tree"), "単元認定", "単元ごとの理解到達を認定"],
        [lvOf("compare"), "レーダー成長比較", "過去の自分との伸びを比較"]
      ];
      panel.append(
        el("h4", { textContent: "スキルツリー・レーダーチャート・単元認定" }),
        el("p", { textContent: "学習の質と広がりを多角的に確認します（学校の成績・評定には影響しません）。" }),
        el("div", { className: "e3-g-cards" },
          ...skillItems.map(([reqLv, title, desc]) => {
            const open = lv >= reqLv;
            return el("div", { className: "e3-g-card" + (open ? " is-open" : " is-future") },
              el("span", { className: "e4-g-state", textContent: open ? "✓ 利用可能（Lv." + reqLv + "〜）" : "🔒 Lv." + reqLv + " で解放（あと " + (reqLv - lv) + " Lv）" }),
              el("strong", { textContent: title }),
              el("small", { textContent: desc })
            );
          })
        ),
        el("div", { className: "e3-g-actions" },
          el("button", { type: "button", className: "mi-dark-primary-btn", textContent: "レーダー・スキルツリー・単元認定を開く", onclick: () => root.MathPracticeGrowthApp?.open?.("unlocks") })
        )
      );
    } else {
      const unlocks = gView.unlocks || [];
      const opened = unlocks.filter(u => u.open);
      const locked = unlocks.filter(u => !u.open);
      const nextU = locked[0];

      panel.append(
        el("h4", { textContent: "機能解放状況・Math Creator 制作資格" }),
        el("p", { textContent: nextU ? "次の解放：Lv." + nextU.lv + " " + nextU.title + "（あと " + nextU.left + " Lv）" : "✓ すべての機能が解放されています。" }),
        el("div", { className: "e4-g-subblock" },
          el("h5", { textContent: "Math Creator 制作資格" }),
          el("div", { className: "e3-g-cards" },
            el("div", { className: "e3-g-card" + (lv >= 50 ? " is-open" : " is-future") },
              el("span", { className: "e4-g-state", textContent: lv >= 50 ? "✓ 資格獲得済み" : "🔒 Lv.50 で獲得（あと " + (50 - lv) + " Lv）" }),
              el("strong", { textContent: "計算ドリル発行資格" }),
              el("small", { textContent: "制作 → 自動検査 → 教員承認を経て公開（未承認公開は不可）" })
            ),
            el("div", { className: "e3-g-card" + (lv >= 70 ? " is-open" : " is-future") },
              el("span", { className: "e4-g-state", textContent: lv >= 70 ? "✓ 資格獲得済み" : "🔒 Lv.70 で獲得（あと " + (70 - lv) + " Lv）" }),
              el("strong", { textContent: "共同教材開発資格" }),
              el("small", { textContent: "教員と共同で単元教材・探究教材を制作可能" })
            )
          )
        ),
        el("div", { className: "e4-ach-split" },
          el("div", { className: "e4-g-subblock" },
            el("h5", { textContent: "✓ 解放済み（" + opened.length + "件）" }),
            opened.length > 0
              ? el("ul", { className: "e4-ach-list" },
                  ...opened.slice(0, 6).map(u => el("li", { className: "is-earned" },
                    el("strong", { textContent: "✓ Lv." + u.lv + " " + u.title }),
                    el("small", { textContent: "利用可能" })
                  ))
                )
              : el("p", { className: "e4-g-empty", textContent: "基本演習・教員課題は Lv.1 から常に利用できます。" })
          ),
          el("div", { className: "e4-g-subblock" },
            el("h5", { textContent: "🔒 今後解放される機能（" + locked.length + "件）" }),
            locked.length > 0
              ? el("ul", { className: "e4-ach-list" },
                  ...locked.slice(0, 6).map(u => el("li", { className: "is-future" },
                    el("strong", { textContent: "🔒 Lv." + u.lv + " " + u.title }),
                    el("small", { textContent: "あと " + u.left + " Lv" })
                  ))
                )
              : el("p", { className: "e4-g-empty", textContent: "✓ 全機能解放済み" })
          )
        ),
        el("div", { className: "e3-g-actions" },
          el("button", { type: "button", className: "mi-dark-primary-btn", textContent: "全解放一覧・機能を開く", onclick: () => root.MathPracticeGrowthApp?.open?.("unlocks") })
        )
      );
    }

    hub.replaceChildren(tabs, panel);
  }

  /** 課題の画面：「教員課題」「ミッション」の切り替えと、ミッションの一覧 */
  function tasks(host, m, act) {
    tasksHost = host; last = [m, act];
    const sv = document.getElementById("student-view"), g = m.growth;
    if (!g) { state.tasksTab = "assignments"; sv.dataset.tasksTab = state.tasksTab; host.replaceChildren(); host.dataset.sig = ""; return; }
    sv.dataset.tasksTab = state.tasksTab;
    const daily = g.daily || [], weekly = g.weekly || [], all = [...daily, ...weekly], done = all.filter(q => q.done).length;
    const pending = m.screens.find(s => s.id === "tasks")?.count || 0;
    const sig = JSON.stringify([state.tasksTab, pending, !!g.stopped, daily, weekly]);
    if (host.dataset.sig === sig && host.firstChild) return;
    const focused = host.contains(document.activeElement) ? document.activeElement.dataset.tasksTabBtn : "";
    host.dataset.sig = sig;
    const tab = (id, label, badge) => el("button", { type: "button", role: "tab", "data-tasks-tab-btn": id, "aria-selected": String(state.tasksTab === id), onclick: () => setTasksTab(id) }, el("span", { textContent: label }), el("small", { textContent: badge }));
    const tabs = el("div", { className: "e4-tasks-tabs", role: "tablist", "aria-label": "課題とミッションの切替" },
      tab("assignments", "教員課題", pending > 0 ? "● 未完了 " + pending + "件" : "✓ 未完了 0件"),
      tab("missions", "ミッション", g.stopped ? "停止中" : (all.length > 0 && done === all.length ? "✓ " : "○ ") + done + " / " + all.length));
    const note = text => el("p", { className: "e4-missions-note", textContent: text });
    const panel = state.tasksTab === "missions" && el("section", { className: "panel e4-missions-panel", role: "tabpanel", "aria-label": "デイリー・ウィークリーミッション" },
      el("div", { className: "e4-missions-top" }, el("h2", { textContent: "デイリー・ウィークリーミッション" }), note("※ 日々の継続目標です。ランキング形式の Weekly Challenge とは別の機能として集計されます。")),
      g.stopped
        ? el("div", { className: "e4-empty" }, el("p", { textContent: "現在、成長記録とミッション機能は一時停止中です。教員課題・フリー演習は通常どおり利用できます。" }))
        : el("div", { className: "e4-missions-grid" },
            renderMissionGroup("デイリーミッション", "今日の習慣目標", "本日 23:59", daily),
            renderMissionGroup("ウィークリーミッション", "今週の継続目標", "今週日曜 23:59", weekly)));
    host.replaceChildren(...[tabs, panel].filter(Boolean));
    if (focused) host.querySelector('[data-tasks-tab-btn="' + focused + '"]')?.focus({ preventScroll: true });
  }
  function setTasksTab(name) { state.tasksTab = name === "missions" ? "missions" : "assignments"; if (tasksHost?.isConnected && last) tasks(tasksHost, ...last); }

  /** 学ぶ画面のカードの絵（ui/enhancer.js の upgradeModeCards）。絵は、この画面を初めて開いた時に読み込む */
  const MODE = { free: "free", weak: "weak", daily: "daily", weekly: "weekly", detective: "detective", builder: "builder", lens: "lens", exam: "weekly", spaced: "weak", retry: "weak", test: "daily", search: "lens", record: "creator" };
  function banners() {
    if (!root.MathUIArt) return;
    for (const card of document.querySelectorAll("#student-view .student-modes .student-mode")) {
      const mode = MODE[card.dataset.mode] || (card.id === "student-review-card" ? "daily" : "free"), old = card.querySelector(":scope > .mi-mode-banner");
      if (old?.dataset.miMode === mode) continue;
      old?.remove();
      const banner = el("div", { className: "mi-mode-banner", "data-mi-mode": mode, "aria-hidden": "true" });
      banner.append(root.MathUIArt.renderContentBanner(mode, false));
      card.prepend(banner);
    }
  }

  Object.assign(root.MathShellView, { tasks, growth, setTasksTab, banners });
})(window);
