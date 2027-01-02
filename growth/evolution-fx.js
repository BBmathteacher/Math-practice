/* ============================================================================
   Math Practice — MATHEMATICAL INTELLIGENCE
   Evolution Design Project 2027
   File: ui/evolution-fx.js
   Role: 7 distinct, non-intrusive Level-Up & Evolution Cinematics:
         1. levelup   — 通常レベルアップ (1.6s)
         2. color     — 新カラー解放 (2.0s)
         3. dualcolor — 2色カスタマイズ解放 (2.2s)
         4. material  — 上級素材解放 (2.2s)
         5. evolve    — 進化段階の変化 (2.8s · 分解→再構成)
         6. crown     — 王冠獲得 (2.2s)
         7. lv100     — Lv.100到達 (3.2s · INFINITY昇華＋マスター証)
         Supports immediate Skip, Escape key, and Reduced Motion mode.
   本番用の変更（Math Practice）：currentCfg に before・after・title・detail・kicker がある時は、見本の値を使わず、
   本番のレベルから決めた値（growth/orb.js の plan）で再生する。閉じた時にキー操作の受け付けを外し、元の場所へフォーカスを戻す。
   ============================================================================ */
(function (root) {
  "use strict";

  let activeModal = null;
  let activeRaf = 0;
  let activeTimer = 0;
  let activeKey = null;
  let returnFocus = null;

  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function easeInOutCubic(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }

  function closeCurrent() {
    if (activeRaf) { cancelAnimationFrame(activeRaf); activeRaf = 0; }
    if (activeTimer) { clearTimeout(activeTimer); activeTimer = 0; }
    if (activeKey) { window.removeEventListener("keydown", activeKey); activeKey = null; }
    if (activeModal) {
      activeModal.remove();
      activeModal = null;
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    }
  }

  function play(kind, currentCfg = {}, onDone) {
    closeCurrent();
    const data = root.MathEvolutionData;
    const renderer = root.MathEvolutionRenderer;
    if (!data || !renderer) return;

    const meta = data.CINEMATICS.find(c => c.id === kind) || data.CINEMATICS[0];
    const reduced = renderer.isReducedMotion();

    // Determine before / after visual configs tailored to each of the 7 cinematics
    const baseCfg = {
      stageId: currentCfg.stageId || "PRISM_I",
      variantId: currentCfg.variantId || "P1",
      mainColorId: currentCfg.mainColorId || "sapphire",
      subColorId: currentCfg.subColorId || "aqua",
      dualEnabled: currentCfg.dualEnabled !== false,
      materialId: currentCfg.materialId || "CRYSTAL",
      glow: currentCfg.glow ?? 0.62,
      crownLevel: currentCfg.crownLevel || 0
    };

    let beforeCfg = { ...baseCfg };
    let afterCfg = { ...baseCfg };
    let kicker = meta.kicker;
    let title = meta.title;
    let detail = meta.detail;

    if (currentCfg.before && currentCfg.after) {
      beforeCfg = { ...baseCfg, ...currentCfg.before };
      afterCfg = { ...baseCfg, ...currentCfg.after };
      kicker = currentCfg.kicker || kicker;
      title = currentCfg.title || title;
      detail = currentCfg.detail || detail;
    } else if (kind === "levelup") {
      const lv = Math.min(100, Math.max(2, (currentCfg.level || 45) + 1));
      title = `Lv.${lv} に到達しました`;
    } else if (kind === "color") {
      beforeCfg.mainColorId = "sapphire";
      beforeCfg.dualEnabled = false;
      afterCfg.mainColorId = "aurora";
      afterCfg.subColorId = "aqua";
      afterCfg.dualEnabled = true;
    } else if (kind === "dualcolor") {
      beforeCfg.stageId = "PRISM_II";
      beforeCfg.variantId = "P2";
      beforeCfg.mainColorId = "obsidian";
      beforeCfg.subColorId = "obsidian";
      beforeCfg.dualEnabled = false;
      afterCfg.stageId = "PRISM_II";
      afterCfg.variantId = "P2";
      afterCfg.mainColorId = "obsidian";
      afterCfg.subColorId = "royal_gold";
      afterCfg.dualEnabled = true;
    } else if (kind === "material") {
      beforeCfg.materialId = "CRYSTAL";
      afterCfg.materialId = "COSMIC";
      afterCfg.mainColorId = "cosmos";
      afterCfg.subColorId = "aqua";
      afterCfg.dualEnabled = true;
    } else if (kind === "evolve") {
      // Pick clean natural next evolution across all 21 stages (or PRISM_I -> PRISM_II)
      const stages = data.STAGES;
      const curIdx = stages.findIndex(s => s.id === baseCfg.stageId || s.legacyId === baseCfg.stageId);
      const fromIdx = curIdx >= 0 && curIdx < stages.length - 1 ? curIdx : 4;
      const toStage = stages[fromIdx + 1];
      const fromStage = stages[fromIdx];
      beforeCfg.stageId = fromStage.id;
      beforeCfg.variantId = fromStage.defaultVariant;
      afterCfg.stageId = toStage.id;
      afterCfg.variantId = toStage.defaultVariant;
      title = `${fromStage.name} → ${toStage.name} へ構造進化`;
      detail = `${fromStage.jp}が分解・再整列し、${toStage.jp}（Lv.${toStage.minLevel}）として再構成されました。`;
    } else if (kind === "crown") {
      beforeCfg.crownLevel = 50;
      afterCfg.crownLevel = 70;
      afterCfg.stageId = "QUANTUM_III";
      afterCfg.variantId = currentCfg.stageId?.startsWith("QUANTUM") ? baseCfg.variantId : "Q3";
      afterCfg.mainColorId = "sapphire";
      afterCfg.subColorId = "royal_gold";
      afterCfg.dualEnabled = true;
    } else if (kind === "lv100") {
      beforeCfg.stageId = "COSMOS_IV";
      beforeCfg.variantId = "K4";
      beforeCfg.crownLevel = 70;
      afterCfg.stageId = "INFINITY";
      afterCfg.variantId = currentCfg.stageId === "INFINITY" ? baseCfg.variantId : "I1";
      afterCfg.mainColorId = "infinity_sovereign";
      afterCfg.subColorId = "royal_gold";
      afterCfg.materialId = "INFINITY";
      afterCfg.dualEnabled = true;
      afterCfg.crownLevel = 100;
    }

    // Build sleek, high-craft overlay stage
    const backdrop = document.createElement("div");
    backdrop.className = "ev-fx-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", title);

    const card = document.createElement("div");
    card.className = `ev-fx-modal is-${kind}${reduced ? " is-reduced" : ""}`;

    const topRow = document.createElement("div");
    topRow.className = "ev-fx-top";
    const kickerEl = document.createElement("span");
    kickerEl.className = "ev-fx-kicker";
    kickerEl.textContent = kicker;
    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "ev-fx-skip";
    skipBtn.textContent = "スキップ";
    skipBtn.onclick = () => { closeCurrent(); if (onDone) onDone(); };
    topRow.append(kickerEl, skipBtn);

    const stageBox = document.createElement("div");
    stageBox.className = "ev-fx-stage";
    const canvasSize = Math.min(280, Math.max(210, Math.round(window.innerWidth * 0.62)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement("canvas");
    canvas.width = canvasSize * dpr;
    canvas.height = canvasSize * dpr;
    canvas.style.width = canvasSize + "px";
    canvas.style.height = canvasSize + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const crownBadgeSlot = document.createElement("div");
    crownBadgeSlot.className = "ev-fx-crown-slot";

    const phaseLabel = document.createElement("div");
    phaseLabel.className = "ev-fx-phase";

    stageBox.append(canvas, crownBadgeSlot, phaseLabel);

    const copy = document.createElement("div");
    copy.className = "ev-fx-copy";
    const h3 = document.createElement("h3");
    h3.textContent = title;
    const p = document.createElement("p");
    p.textContent = detail;
    const progressWrap = document.createElement("div");
    progressWrap.className = "ev-fx-progress";
    const progressBar = document.createElement("i");
    progressWrap.appendChild(progressBar);
    copy.append(h3, p, progressWrap);

    const footerRow = document.createElement("div");
    footerRow.className = "ev-fx-actions";
    const replayBtn = document.createElement("button");
    replayBtn.type = "button";
    replayBtn.className = "ev-btn-ghost";
    replayBtn.textContent = "もう一度再生";
    replayBtn.onclick = () => play(kind, currentCfg, onDone);
    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "ev-btn-primary";
    doneBtn.textContent = "確認して閉じる";
    doneBtn.onclick = () => { closeCurrent(); if (onDone) onDone(); };
    footerRow.append(replayBtn, doneBtn);

    card.append(topRow, stageBox, copy, footerRow);
    backdrop.appendChild(card);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) { closeCurrent(); if (onDone) onDone(); }
    });

    const onKey = (e) => {
      if (e.key === "Escape") {
        closeCurrent();
        if (onDone) onDone();
      }
    };
    window.addEventListener("keydown", onKey);
    activeKey = onKey;

    returnFocus = document.activeElement;
    document.body.appendChild(backdrop);
    activeModal = backdrop;
    doneBtn.focus({ preventScroll: true });

    const renderCrownSlot = (lv, scaleAmt = 1) => {
      crownBadgeSlot.replaceChildren();
      if (lv >= 30 && root.MathCrown?.badge) {
        const badge = root.MathCrown.badge(lv);
        if (badge) {
          badge.setAttribute("width", "44");
          badge.setAttribute("height", "44");
          crownBadgeSlot.style.transform = `translateY(${((1 - scaleAmt) * -18).toFixed(1)}px) scale(${scaleAmt.toFixed(2)})`;
          crownBadgeSlot.style.opacity = String(Math.max(0, Math.min(1, scaleAmt)));
          crownBadgeSlot.appendChild(badge);
        }
      }
    };

    const drawState = (cfg, tPhase, explodeAmt = 0, sweepAmt = -1) => {
      renderer.drawFrameToCanvas(ctx, {
        stageId: cfg.stageId,
        variantId: cfg.variantId,
        size: canvasSize,
        mainColor: data.getColor(cfg.mainColorId),
        subColor: data.getColor(cfg.subColorId),
        dualEnabled: cfg.dualEnabled,
        materialId: cfg.materialId,
        glow: Math.min(1, (cfg.glow || 0.6) + 0.18),
        bgMode: "dark",
        showGrid: true,
        explode: explodeAmt,
        sweepProgress: sweepAmt
      }, tPhase);
    };

    if (reduced) {
      // Reduced motion: immediate crisp final state with zero jarring motion
      drawState(afterCfg, 0.72, 0, -1);
      renderCrownSlot(afterCfg.crownLevel, 1);
      progressBar.style.width = "100%";
      phaseLabel.textContent = "アニメーション軽減モード（静止確認）";
      return;
    }

    const duration = meta.durationMs;
    const startMs = performance.now();

    function frame(now) {
      if (!backdrop.isConnected) return;
      const elapsed = now - startMs;
      const u = Math.min(1, elapsed / duration);
      progressBar.style.width = (u * 100).toFixed(1) + "%";

      const spin = 0.55 + elapsed * 0.0011;

      if (kind === "evolve" || kind === "lv100") {
        // 3-phase mathematical deconstruction -> geometric realignment -> reconstruction
        if (u < 0.42) {
          const p1 = easeInOutCubic(u / 0.42);
          drawState(beforeCfg, spin + p1 * 1.4, p1 * 0.92, -1);
          phaseLabel.textContent = "構造分解 · Deconstruction";
          renderCrownSlot(beforeCfg.crownLevel, 1 - p1);
        } else if (u < 0.85) {
          const p2 = easeOutCubic((u - 0.42) / 0.43);
          drawState(afterCfg, spin + 1.4 + p2 * 0.9, (1 - p2) * 0.95, p2);
          phaseLabel.textContent = kind === "lv100" ? "高次元展開 · INFINITY Assembly" : "多面体再構成 · Reconstruction";
          renderCrownSlot(afterCfg.crownLevel, p2);
        } else {
          drawState(afterCfg, spin + 2.3, 0, -1);
          phaseLabel.textContent = "構造安定 · Stabilized";
          renderCrownSlot(afterCfg.crownLevel, 1);
        }
      } else if (kind === "color" || kind === "material" || kind === "dualcolor") {
        const swapped = u >= 0.42;
        const sweep = u < 0.78 ? u / 0.78 : -1;
        drawState(swapped ? afterCfg : beforeCfg, spin, 0, sweep);
        phaseLabel.textContent = swapped
          ? (kind === "dualcolor" ? "外殻 × 内部コア 2色分離完了" : "光学特性 適用完了")
          : "スペクトル走査中";
        renderCrownSlot(afterCfg.crownLevel, 1);
      } else if (kind === "crown") {
        const drop = easeOutCubic(Math.min(1, u / 0.65));
        drawState(afterCfg, spin, 0, u < 0.5 ? u * 2 : -1);
        renderCrownSlot(afterCfg.crownLevel, drop);
        phaseLabel.textContent = u < 0.65 ? "称号授与 · Crown Resonance" : (currentCfg.done || "金の王冠 獲得");
      } else {
        // levelup
        const pulse = u < 0.45 ? Math.sin((u / 0.45) * Math.PI) * 0.22 : 0;
        drawState(afterCfg, spin, pulse, u < 0.65 ? u / 0.65 : -1);
        renderCrownSlot(afterCfg.crownLevel, 1);
        phaseLabel.textContent = "結晶共鳴 · Level Up";
      }

      if (u < 1) {
        activeRaf = requestAnimationFrame(frame);
      } else {
        // Keep gentle alive idle spin after completion until user dismisses
        const idleStart = performance.now();
        const idle = (tNow) => {
          if (!backdrop.isConnected) return;
          drawState(afterCfg, spin + 2.3 + (tNow - idleStart) * 0.00045, 0, -1);
          activeRaf = requestAnimationFrame(idle);
        };
        activeRaf = requestAnimationFrame(idle);
      }
    }

    activeRaf = requestAnimationFrame(frame);
  }

  root.MathEvolutionFX = {
    play,
    close: closeCurrent
  };
})(typeof window !== "undefined" ? window : globalThis);
