/* Lightweight Anki-style SM-2 Spaced Repetition + Burn-down SPA */
(function () {
  "use strict";

  const STORAGE_KEY = "civic_cr_anki_v1";
  const THEME_STORAGE_KEY = "civic_cr_theme_v1";
  const VALID_THEME_PREFS = ["system", "light", "dark"];
  const VALID_BLOCK_SIZES = [10, 15, 20];
  const DAY_MS = 86400000;
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const VALID_STATUSES = new Set(["new", "learning", "review", "mastered"]);
  const CARDS = window.CIVIC_CARDS || [];
  const THEMES = window.CIVIC_THEMES || [];
  const THEME_MAP = Object.fromEntries(THEMES.map((t) => [t.id, t]));
  const VALID_CARD_IDS = new Set(CARDS.map((c) => c.id));

  // ===== Date Helpers =====
  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function isValidIsoDate(s) {
    if (typeof s !== "string" || !ISO_DATE_RE.test(s)) return false;
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function addDaysStr(baseStr, days) {
    const [y, m, d] = baseStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  function startOfDayMs(isoStr) {
    const [y, m, d] = isoStr.split("-").map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
  }

  function daysBetween(aStr, bStr) {
    const [ay, am, ad] = aStr.split("-").map(Number);
    const [by, bm, bd] = bStr.split("-").map(Number);
    const a = Date.UTC(ay, am - 1, ad);
    const b = Date.UTC(by, bm - 1, bd);
    return Math.round((b - a) / DAY_MS);
  }

  function formatShortDate(iso) {
    if (!isValidIsoDate(iso)) return "";
    const [, m, d] = iso.split("-");
    return `${d}/${m}`;
  }

  function escHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // ===== State Management (localStorage) =====
  function defaultState() {
    const today = todayStr();
    return {
      version: 1,
      startDate: today,
      examDate: addDaysStr(today, 30),
      cards: {}, // id -> { status, reps, interval, ease, due, correct, wrong, lastReviewed }
      daily: {}, // YYYY-MM-DD -> { reviewed, correct, wrong, remaining }
      filterTheme: "all", // 'all' | 'hard' | 1..5
      blockSize: 10,
    };
  }

  function sanitizeState(raw) {
    const base = defaultState();
    if (!isPlainObject(raw)) return base;

    const today = todayStr();
    const startDate = isValidIsoDate(raw.startDate) ? raw.startDate : base.startDate;
    const examDate = isValidIsoDate(raw.examDate) ? raw.examDate : base.examDate;

    let filterTheme = "all";
    if (raw.filterTheme === "all" || raw.filterTheme === "hard") {
      filterTheme = raw.filterTheme;
    } else if (THEME_MAP[Number(raw.filterTheme)]) {
      filterTheme = Number(raw.filterTheme);
    }

    const cards = {};
    if (isPlainObject(raw.cards)) {
      for (const [k, v] of Object.entries(raw.cards)) {
        const id = Number(k);
        if (!VALID_CARD_IDS.has(id) || !isPlainObject(v)) continue;
        const status = VALID_STATUSES.has(v.status) ? v.status : "new";
        const reps = Math.max(0, Math.floor(Number(v.reps) || 0));
        const interval = Math.max(0, Math.floor(Number(v.interval) || 0));
        const easeRaw = Number(v.ease);
        const ease = Number.isFinite(easeRaw) ? Math.min(3.0, Math.max(1.3, easeRaw)) : 2.5;
        const dueRaw = Number(v.due);
        const due = Number.isFinite(dueRaw) && dueRaw >= 0 ? dueRaw : 0;
        const correct = Math.max(0, Math.floor(Number(v.correct) || 0));
        const wrong = Math.max(0, Math.floor(Number(v.wrong) || 0));
        const lastReviewed = isValidIsoDate(v.lastReviewed) ? v.lastReviewed : null;
        cards[id] = { status, reps, interval, ease, due, correct, wrong, lastReviewed };
      }
    }

    const daily = {};
    if (isPlainObject(raw.daily)) {
      for (const [dateKey, v] of Object.entries(raw.daily)) {
        if (!isValidIsoDate(dateKey) || !isPlainObject(v)) continue;
        daily[dateKey] = {
          reviewed: Math.max(0, Math.floor(Number(v.reviewed) || 0)),
          correct: Math.max(0, Math.floor(Number(v.correct) || 0)),
          wrong: Math.max(0, Math.floor(Number(v.wrong) || 0)),
          remaining: Math.min(CARDS.length, Math.max(0, Math.floor(Number(v.remaining) ?? CARDS.length))),
        };
      }
    }

    // Clamp startDate to at most 2 years ago so malformed backups cannot stall chart loops
    const minStart = addDaysStr(today, -730);
    const safeStart = startDate < minStart ? minStart : startDate;
    const rawBlock = Number(raw.blockSize);
    const blockSize = VALID_BLOCK_SIZES.includes(rawBlock) ? rawBlock : 10;

    return {
      version: 1,
      startDate: safeStart,
      examDate,
      cards,
      daily,
      filterTheme,
      blockSize,
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return sanitizeState(JSON.parse(raw));
    } catch {
      return defaultState();
    }
  }

  let state = loadState();
  // Session-only UI state (intentionally not persisted across reloads/days)
  let practiceAhead = false;
  let sessionRequeue = []; // [{ id, wait }]
  let blockResults = []; // [{ id, question, correctAnswer, explanation, ok }]
  let blockComplete = false;
  let currentCard = null;
  let currentChoices = [];
  let answered = false;
  let wasCorrect = false;

  function resetBlock() {
    blockResults = [];
    blockComplete = false;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("localStorage save failed", e);
    }
  }

  function getCardState(id) {
    return (
      state.cards[id] || {
        status: "new",
        reps: 0,
        interval: 0,
        ease: 2.5,
        due: 0,
        correct: 0,
        wrong: 0,
        lastReviewed: null,
      }
    );
  }

  function getDaysLeft() {
    if (!isValidIsoDate(state.examDate)) return 30;
    return daysBetween(todayStr(), state.examDate);
  }

  function getExamIntervalCap() {
    const dLeft = getDaysLeft();
    if (dLeft > 2) return Math.max(1, Math.floor(dLeft * 0.65));
    if (dLeft >= 0) return 1;
    return Infinity;
  }

  function isMastered(cs) {
    if (!cs || cs.reps < 2) return false;
    const neededInterval = Math.min(4, getExamIntervalCap());
    return cs.interval >= neededInterval;
  }

  function getDisplayStatus(cs) {
    if (!cs || cs.status === "new") return "new";
    if (isMastered(cs)) return "mastered";
    return cs.reps === 0 ? "learning" : "review";
  }

  function countStats(list) {
    const now = Date.now();
    let due = 0,
      fresh = 0,
      learning = 0,
      mastered = 0;
    for (const c of list) {
      const cs = getCardState(c.id);
      if (cs.status === "new") {
        fresh++;
      } else {
        if (isMastered(cs)) mastered++;
        else learning++;
        if (cs.due <= now) due++;
      }
    }
    return { due, fresh, learning, mastered, total: list.length };
  }

  function recordDailySnapshot(reviewedDelta, correctDelta, wrongDelta) {
    const t = todayStr();
    if (!state.daily[t]) {
      state.daily[t] = { reviewed: 0, correct: 0, wrong: 0, remaining: CARDS.length };
    }
    state.daily[t].reviewed += reviewedDelta;
    state.daily[t].correct += correctDelta;
    state.daily[t].wrong += wrongDelta;
    const allStats = countStats(CARDS);
    state.daily[t].remaining = CARDS.length - allStats.mastered;
    if (!isValidIsoDate(state.startDate) || t < state.startDate) {
      state.startDate = t;
    }
  }

  // ===== SM-2 Spaced Repetition Algorithm (Exam-Date Aware) =====
  // quality: 1 = Again (wrong), 2 = Hard, 3 = Good, 4 = Easy
  function computeNextSchedule(cs, quality) {
    let reps = cs.reps;
    let interval = cs.interval;
    let ease = cs.ease || 2.5;

    if (quality === 1) {
      reps = 0;
      interval = 0;
      ease = Math.max(1.3, ease - 0.2);
      return {
        reps,
        interval,
        ease,
        status: "learning",
        due: Date.now() + 4 * 60 * 1000,
        label: "< 5 min",
      };
    }

    if (reps === 0) {
      interval = quality === 2 ? 1 : quality === 3 ? 1 : 3;
    } else if (reps === 1) {
      interval = quality === 2 ? 2 : quality === 3 ? 4 : 6;
    } else {
      const mult = quality === 2 ? 1.2 : quality === 3 ? ease : ease * 1.3;
      interval = Math.max(interval + 1, Math.round(interval * mult));
    }

    reps += 1;
    if (quality === 2) ease = Math.max(1.3, ease - 0.15);
    if (quality === 4) ease = Math.min(3.0, ease + 0.15);

    const cap = getExamIntervalCap();
    if (Number.isFinite(cap)) {
      interval = Math.min(interval, cap);
    }

    const nextCs = { reps, interval, ease };
    const status = isMastered(nextCs) ? "mastered" : "review";
    // Schedule day-based reviews at local start-of-day so evening reviews are ready the next morning
    const due = startOfDayMs(addDaysStr(todayStr(), interval));
    return {
      reps,
      interval,
      ease,
      status,
      due,
      label: interval === 1 ? "1 jour" : `${interval} jours`,
    };
  }

  function applyRating(cardId, quality) {
    const cs = getCardState(cardId);
    const next = computeNextSchedule(cs, quality);
    state.cards[cardId] = {
      status: next.status,
      reps: next.reps,
      interval: next.interval,
      ease: Number(next.ease.toFixed(2)),
      due: next.due,
      correct: cs.correct + (quality > 1 ? 1 : 0),
      wrong: cs.wrong + (quality === 1 ? 1 : 0),
      lastReviewed: todayStr(),
    };

    if (quality === 1) {
      sessionRequeue = sessionRequeue.filter((x) => x.id !== cardId);
      sessionRequeue.push({ id: cardId, wait: 3 });
    } else {
      sessionRequeue = sessionRequeue.filter((x) => x.id !== cardId);
    }

    recordDailySnapshot(1, quality > 1 ? 1 : 0, quality === 1 ? 1 : 0);
    saveState();
  }

  // ===== Card Queue Picker =====
  function getFilteredCards() {
    if (state.filterTheme === "all") return CARDS;
    if (state.filterTheme === "hard") {
      return CARDS.filter((c) => getCardState(c.id).wrong > 0);
    }
    const tid = Number(state.filterTheme);
    return CARDS.filter((c) => c.themeId === tid);
  }

  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function pickNextCard() {
    const pool = getFilteredCards();
    if (!pool.length) return null;
    const poolIds = new Set(pool.map((c) => c.id));

    for (const item of sessionRequeue) {
      item.wait = Math.max(0, item.wait - 1);
    }
    const readyRequeue = sessionRequeue.find((x) => x.wait === 0 && poolIds.has(x.id));
    if (readyRequeue) {
      sessionRequeue = sessionRequeue.filter((x) => x.id !== readyRequeue.id);
      return pool.find((c) => c.id === readyRequeue.id);
    }

    const now = Date.now();
    // Priority 1: Due review/learning cards, earliest due first with random tie-breaking
    const dueCards = pool.filter((c) => {
      const cs = getCardState(c.id);
      return cs.status !== "new" && cs.due <= now;
    });
    if (dueCards.length > 0) {
      const minDue = Math.min(...dueCards.map((c) => getCardState(c.id).due));
      const earliestTier = dueCards.filter((c) => getCardState(c.id).due === minDue);
      return pickRandom(earliestTier);
    }

    // Priority 2: New cards in random order (balanced randomly across themes when on "all")
    const newCards = pool.filter((c) => getCardState(c.id).status === "new");
    if (newCards.length > 0) {
      if (state.filterTheme === "all") {
        const byTheme = new Map();
        for (const c of newCards) {
          if (!byTheme.has(c.themeId)) byTheme.set(c.themeId, []);
          byTheme.get(c.themeId).push(c);
        }
        let themeIds = [...byTheme.keys()];
        if (currentCard && themeIds.length > 1) {
          themeIds = themeIds.filter((tid) => tid !== currentCard.themeId);
        }
        const chosenTheme = pickRandom(themeIds);
        return pickRandom(byTheme.get(chosenTheme));
      }
      return pickRandom(newCards);
    }

    const anyRequeue = sessionRequeue.find((x) => poolIds.has(x.id));
    if (anyRequeue) {
      sessionRequeue = sessionRequeue.filter((x) => x.id !== anyRequeue.id);
      return pool.find((c) => c.id === anyRequeue.id);
    }

    if (practiceAhead) {
      const candidates =
        currentCard && pool.length > 1 ? pool.filter((c) => c.id !== currentCard.id) : pool;
      const minDue = Math.min(...candidates.map((c) => getCardState(c.id).due));
      const soonestTier = candidates.filter((c) => getCardState(c.id).due === minDue);
      return pickRandom(soonestTier);
    }

    return null;
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function loadNextCard() {
    if (blockResults.length >= state.blockSize) {
      blockComplete = true;
      currentCard = null;
      answered = false;
      wasCorrect = false;
      currentChoices = [];
      renderQuiz();
      return;
    }
    blockComplete = false;
    currentCard = pickNextCard();
    answered = false;
    wasCorrect = false;
    if (currentCard) {
      currentChoices = shuffle([
        { text: currentCard.correct, isCorrect: true },
        ...currentCard.distractors.map((d) => ({ text: d, isCorrect: false })),
      ]);
    } else {
      currentChoices = [];
    }
    renderQuiz();
  }

  // ===== Theme Management (System / Light / Dark) =====
  const THEME_ICONS = {
    system: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>`,
    light: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
    dark: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>`,
  };
  const THEME_LABELS = { system: "Auto", light: "Clair", dark: "Sombre" };
  const colorSchemeMedia = window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

  function loadThemePref() {
    try {
      const p = localStorage.getItem(THEME_STORAGE_KEY);
      return VALID_THEME_PREFS.includes(p) ? p : "system";
    } catch {
      return "system";
    }
  }

  let themePref = loadThemePref();

  function applyTheme(pref) {
    themePref = VALID_THEME_PREFS.includes(pref) ? pref : "system";
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themePref);
    } catch {}
    const isDark =
      themePref === "dark" || (themePref === "system" && Boolean(colorSchemeMedia?.matches));
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    const metaTheme = document.getElementById("meta-theme-color");
    if (metaTheme) metaTheme.setAttribute("content", isDark ? "#0d111a" : "#000091");

    const cycleBtn = document.getElementById("theme-cycle-btn");
    if (cycleBtn) {
      cycleBtn.innerHTML = `${THEME_ICONS[themePref]}<span>${THEME_LABELS[themePref]}</span>`;
      cycleBtn.setAttribute(
        "aria-label",
        `Thème : ${THEME_LABELS[themePref]} (toucher pour changer)`
      );
    }
    document.querySelectorAll(".seg-btn[data-theme-pref]").forEach((b) => {
      const active = b.dataset.themePref === themePref;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function renderBlockSizeButtons() {
    document.querySelectorAll(".block-size-btn").forEach((b) => {
      const active = Number(b.dataset.blockSize) === state.blockSize;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  // ===== Header Countdown =====
  function renderHeader() {
    const pill = document.getElementById("countdown-pill");
    const dLeft = getDaysLeft();
    pill.classList.remove("urgent");
    if (dLeft > 0) {
      pill.textContent = `Examen : J-${dLeft}`;
      if (dLeft <= 7) pill.classList.add("urgent");
    } else if (dLeft === 0) {
      pill.textContent = "Jour J !";
      pill.classList.add("urgent");
    } else {
      pill.textContent = "Définir date";
    }
  }

  function computePaceInfo() {
    const allStats = countStats(CARDS);
    const remaining = CARDS.length - allStats.mastered;
    const dLeft = getDaysLeft();
    if (remaining === 0) {
      return {
        cls: "good",
        text: "🎉 Toutes les 209 questions sont maîtrisées ! Vous êtes prêt pour l'examen.",
      };
    }
    if (!isValidIsoDate(state.examDate) || dLeft <= 0) {
      return {
        cls: "warn",
        text: `Il reste ${remaining} questions à maîtriser. Choisissez une future date d'examen pour ajuster le rythme.`,
      };
    }
    const perDay = Math.ceil(remaining / dLeft);
    const start = isValidIsoDate(state.startDate) ? state.startDate : todayStr();
    const startSpan = Math.max(1, daysBetween(start, state.examDate));
    const elapsed = Math.max(0, daysBetween(start, todayStr()));
    const idealRem = Math.max(0, Math.round(CARDS.length * (1 - elapsed / startSpan)));
    if (remaining <= idealRem) {
      return {
        cls: "good",
        text: `✓ Dans les temps ! Il reste ${remaining} questions sur ${dLeft} jours (~${perDay} maîtrise(s)/jour).`,
      };
    }
    return {
      cls: "warn",
      text: `⚡ Rythme conseillé : viser ${perDay} nouvelles questions maîtrisées/jour (${remaining} restantes sur ${dLeft} j).`,
    };
  }

  function renderBlockProgress() {
    const wrap = document.getElementById("block-progress");
    const done = blockResults.length;
    const target = state.blockSize;
    const okCount = blockResults.filter((r) => r.ok).length;
    const koCount = done - okCount;
    const pct = Math.min(100, Math.round((done / target) * 100));

    wrap.style.display = currentCard || blockComplete ? "block" : "none";
    document.getElementById("block-label").textContent = blockComplete
      ? `Bloc terminé : ${done} / ${target}`
      : `Bloc : ${done + 1} / ${target}`;
    document.getElementById("block-score").textContent = `✓ ${okCount} · ✗ ${koCount}`;
    const bar = document.getElementById("block-progressbar");
    bar.setAttribute("aria-valuemax", String(target));
    bar.setAttribute("aria-valuenow", String(done));
    document.getElementById("block-bar-fill").style.width = `${pct}%`;
  }

  function renderBlockSummaryCard(container, isSessionExhausted) {
    const done = blockResults.length;
    const okCount = blockResults.filter((r) => r.ok).length;
    const koCount = done - okCount;
    const pct = done > 0 ? Math.round((okCount / done) * 100) : 0;
    const pace = computePaceInfo();

    // Show missed questions first so the user can review them quickly
    const ordered = [...blockResults].sort((a, b) => Number(a.ok) - Number(b.ok));
    const listHtml = ordered
      .map(
        (r) => `
        <details class="summary-item ${r.ok ? "ok" : "ko"}">
          <summary>
            <span class="summary-badge">${r.ok ? "✓" : "✗"}</span>
            <span>Q${String(r.id).padStart(3, "0")} · ${escHtml(r.question)}</span>
          </summary>
          <div class="browse-body">
            <strong>Réponse :</strong> ${escHtml(r.correctAnswer)}<br/><br/>
            ${escHtml(r.explanation)}
          </div>
        </details>
      `
      )
      .join("");

    const subtitle = isSessionExhausted
      ? "Toutes les cartes prévues aujourd'hui ont été révisées. Revenez demain pour consolider votre mémoire !"
      : "Bravo ! Faites une pause et revenez plus tard pour laisser la répétition espacée faire son effet.";

    const nextBtnLabel = isSessionExhausted
      ? `Réviser en avance (bloc de ${state.blockSize})`
      : `Faire un autre bloc (${state.blockSize} questions)`;

    container.innerHTML = `
      <div class="card">
        <div class="summary-head">
          <div class="done-icon">${pct >= 80 ? "🎉" : "💪"}</div>
          <h2>Bloc terminé ! Revenez plus tard</h2>
          <p>${subtitle}</p>
        </div>

        <div class="summary-stats">
          <div class="summary-stat ok">
            <span class="s-val">${okCount}</span>
            <span class="s-lbl">Justes</span>
          </div>
          <div class="summary-stat ko">
            <span class="s-val">${koCount}</span>
            <span class="s-lbl">Erreurs</span>
          </div>
          <div class="summary-stat pct">
            <span class="s-val">${pct} %</span>
            <span class="s-lbl">Réussite</span>
          </div>
        </div>

        <div class="summary-section-lbl">Progression vers l'examen (Burn-down)</div>
        <div class="pace-banner ${pace.cls}" style="margin-top:0">${escHtml(pace.text)}</div>
        <div class="chart-wrap">${renderBurndownSvg()}</div>
        <div class="chart-legend">
          <span class="legend-item"><span class="legend-swatch ideal"></span>Objectif idéal</span>
          <span class="legend-item"><span class="legend-swatch actual"></span>Questions restantes</span>
        </div>

        <div class="summary-section-lbl">Questions de ce bloc (${done}) — toucher pour relire</div>
        <div class="summary-list">${listHtml}</div>

        <div class="summary-actions">
          <button type="button" class="btn-secondary" id="btn-next-block">${nextBtnLabel}</button>
        </div>
      </div>
    `;

    document.getElementById("btn-next-block").addEventListener("click", () => {
      if (isSessionExhausted) practiceAhead = true;
      resetBlock();
      loadNextCard();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // ===== Render Quiz View =====
  function renderQuiz() {
    const pool = getFilteredCards();
    const st = countStats(pool);
    document.getElementById("stat-due").textContent = st.due;
    document.getElementById("stat-new").textContent = st.fresh;
    document.getElementById("stat-mastered").textContent = `${st.mastered}/${st.total}`;

    const banner = document.getElementById("filter-banner");
    if (state.filterTheme !== "all") {
      banner.style.display = "flex";
      const tObj = THEME_MAP[Number(state.filterTheme)];
      const lbl =
        state.filterTheme === "hard"
          ? `Filtre : Questions difficiles (${pool.length})`
          : `Filtre : ${tObj ? tObj.short : "Thème"} (${pool.length})`;
      document.getElementById("filter-label").textContent = lbl;
    } else {
      banner.style.display = "none";
    }

    renderBlockProgress();
    const container = document.getElementById("quiz-card-slot");

    if (blockComplete) {
      renderBlockSummaryCard(container, false);
      return;
    }

    if (!currentCard) {
      if (blockResults.length > 0) {
        renderBlockSummaryCard(container, true);
        return;
      }
      const isHardEmpty = state.filterTheme === "hard" && pool.length === 0;
      const pace = computePaceInfo();
      container.innerHTML = `
        <div class="card done-card">
          <div class="done-icon">${isHardEmpty ? "🎯" : "🎉"}</div>
          <h2>${isHardEmpty ? "Aucune erreur enregistrée" : "Session du jour terminée !"}</h2>
          <p>${
            isHardEmpty
              ? "Vous n'avez aucune question marquée comme difficile pour le moment."
              : "Toutes les cartes dues et nouvelles de cette sélection ont été révisées. Revenez demain ou faites un bloc en avance."
          }</p>
          ${
            !isHardEmpty
              ? `<div class="pace-banner ${pace.cls}" style="text-align:left;margin-bottom:8px">${escHtml(pace.text)}</div>
                 <div class="chart-wrap" style="margin-bottom:12px">${renderBurndownSvg()}</div>`
              : ""
          }
          ${
            isHardEmpty
              ? `<button type="button" class="btn-primary" id="btn-clear-filter-empty">Revenir à tous les thèmes</button>`
              : `<button type="button" class="btn-primary" id="btn-practice-ahead">Continuer à réviser en avance</button>`
          }
        </div>
      `;
      const btnAhead = document.getElementById("btn-practice-ahead");
      if (btnAhead) {
        btnAhead.addEventListener("click", () => {
          practiceAhead = true;
          resetBlock();
          loadNextCard();
        });
      }
      const btnClear = document.getElementById("btn-clear-filter-empty");
      if (btnClear) {
        btnClear.addEventListener("click", () => {
          state.filterTheme = "all";
          practiceAhead = false;
          resetBlock();
          saveState();
          loadNextCard();
        });
      }
      return;
    }

    const cs = getCardState(currentCard.id);
    const theme = THEME_MAP[currentCard.themeId];
    const letters = ["A", "B", "C", "D"];

    const choicesHtml = currentChoices
      .map((ch, idx) => {
        let cls = "choice-btn";
        if (answered) {
          if (ch.isCorrect) cls += " correct";
          else if (ch.selected) cls += " wrong";
          else cls += " dimmed";
        }
        return `
          <button type="button" class="${cls}" data-idx="${idx}" ${answered ? "disabled" : ""}>
            <span class="choice-letter">${letters[idx]}</span>
            <span>${escHtml(ch.text)}</span>
          </button>
        `;
      })
      .join("");

    let feedbackHtml = "";
    if (answered) {
      const hardP = computeNextSchedule(cs, 2);
      const goodP = computeNextSchedule(cs, 3);
      const easyP = computeNextSchedule(cs, 4);

      const ratingButtons = wasCorrect
        ? `
          <div class="rating-bar cols-3">
            <button type="button" class="rate-btn hard" data-q="2">Difficile<span class="intv">${escHtml(hardP.label)}</span></button>
            <button type="button" class="rate-btn good" data-q="3">Bien<span class="intv">${escHtml(goodP.label)}</span></button>
            <button type="button" class="rate-btn easy" data-q="4">Facile<span class="intv">${escHtml(easyP.label)}</span></button>
          </div>
        `
        : `
          <div class="rating-bar cols-1">
            <button type="button" class="rate-btn again" data-q="1">À revoir dans cette session (&lt; 5 min) →</button>
          </div>
        `;

      feedbackHtml = `
        <div class="feedback-box ${wasCorrect ? "ok" : "ko"}">
          <div class="feedback-head">
            ${wasCorrect ? "✓ Bonne réponse !" : "✗ Mauvaise réponse — retenez l'explication :"}
          </div>
          <p class="feedback-expl">${escHtml(currentCard.explanation)}</p>
          <div class="feedback-src">Source : ${escHtml(currentCard.source)}</div>
          ${ratingButtons}
        </div>
      `;
    }

    container.innerHTML = `
      <div class="card">
        <div class="card-meta">
          <span class="theme-tag" style="background:${theme.color}">${escHtml(theme.short)}</span>
          <span class="card-id-hist">Q${String(currentCard.id).padStart(3, "0")} · ✓${Number(cs.correct)} ✗${Number(cs.wrong)}</span>
        </div>
        <div class="subtheme-label">${escHtml(currentCard.subtheme)}</div>
        <h2 class="question-text">${escHtml(currentCard.question)}</h2>
        <div class="choices">${choicesHtml}</div>
        ${feedbackHtml}
      </div>
    `;

    if (!answered) {
      container.querySelectorAll(".choice-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (answered) return;
          const idx = Number(btn.dataset.idx);
          currentChoices[idx].selected = true;
          wasCorrect = currentChoices[idx].isCorrect;
          answered = true;
          renderQuiz();
        });
      });
    } else {
      container.querySelectorAll(".rate-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const q = Number(btn.dataset.q);
          blockResults.push({
            id: currentCard.id,
            question: currentCard.question,
            correctAnswer: currentCard.correct,
            explanation: currentCard.explanation,
            ok: q > 1,
          });
          applyRating(currentCard.id, q);
          renderHeader();
          loadNextCard();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      });
    }
  }

  // ===== Render Progress & Burn-Down Chart =====
  function computeStreak() {
    let cur = todayStr();
    if (!state.daily[cur] || state.daily[cur].reviewed <= 0) {
      // Preserve an active streak through yesterday until midnight passes
      cur = addDaysStr(cur, -1);
    }
    let streak = 0;
    while (state.daily[cur] && state.daily[cur].reviewed > 0) {
      streak++;
      cur = addDaysStr(cur, -1);
    }
    return streak;
  }

  function renderBurndownSvg() {
    const total = CARDS.length;
    const today = todayStr();
    const start = isValidIsoDate(state.startDate) ? state.startDate : today;
    const exam = state.examDate;

    if (!isValidIsoDate(exam) || exam <= start) {
      return `<p class="chart-empty">Choisissez une date d'examen future pour afficher votre courbe burn-down.</p>`;
    }

    const spanDays = Math.max(1, daysBetween(start, exam));
    const todayIdx = Math.max(0, Math.min(spanDays, daysBetween(start, today)));

    const W = 400,
      H = 210;
    const padL = 36,
      padR = 14,
      padT = 18,
      padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xOf = (day) => padL + (day / spanDays) * plotW;
    const yOf = (rem) => padT + (1 - rem / total) * plotH;

    const allStats = countStats(CARDS);
    const currentRem = total - allStats.mastered;
    const actualPts = [];
    let lastKnown = total;

    // Sample cleanly if span exceeds 180 days so SVG stays lightweight
    const step = todayIdx > 180 ? Math.ceil(todayIdx / 180) : 1;
    for (let d = 0; d <= todayIdx; d += step) {
      const ds = addDaysStr(start, d);
      if (state.daily[ds] && typeof state.daily[ds].remaining === "number") {
        lastKnown = state.daily[ds].remaining;
      }
      if (d === todayIdx) lastKnown = currentRem;
      actualPts.push([xOf(d), yOf(lastKnown)]);
    }
    if (todayIdx % step !== 0) {
      actualPts.push([xOf(todayIdx), yOf(currentRem)]);
    }

    const polyPoints = actualPts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const areaPoints =
      `${xOf(0).toFixed(1)},${yOf(0).toFixed(1)} ` +
      polyPoints +
      ` ${xOf(todayIdx).toFixed(1)},${yOf(0).toFixed(1)}`;

    const ticksY = [0, 50, 100, 150, total];
    const gridLines = ticksY
      .map((val) => {
        const y = yOf(val).toFixed(1);
        return `
          <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--chart-grid)" stroke-width="1" />
          <text x="${padL - 5}" y="${Number(y) + 3.5}" text-anchor="end" font-size="9.5" fill="var(--muted)" font-weight="600">${val}</text>
        `;
      })
      .join("");

    const midDay = Math.round(spanDays / 2);
    const midDate = addDaysStr(start, midDay);
    const txToday = xOf(todayIdx);
    const tyToday = yOf(currentRem);
    // Avoid overlapping top-left Y-axis label on Day 0
    const lblX = Math.min(W - 42, Math.max(padL + 30, txToday));
    const lblY = tyToday < 30 ? tyToday + 16 : tyToday - 9;

    const midLabelHtml =
      spanDays >= 3
        ? `<text x="${xOf(midDay).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="9.5" fill="var(--muted)" font-weight="600">${escHtml(formatShortDate(midDate))}</text>`
        : "";

    return `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Graphique burn-down jusqu'à l'examen">
        <defs>
          <linearGradient id="bdFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--chart-line)" stop-opacity="0.22" />
            <stop offset="100%" stop-color="var(--chart-line)" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridLines}
        <line x1="${xOf(0).toFixed(1)}" y1="${yOf(total).toFixed(1)}" x2="${xOf(spanDays).toFixed(1)}" y2="${yOf(0).toFixed(1)}"
              stroke="var(--chart-ideal)" stroke-width="1.8" stroke-dasharray="5,4" />
        <polygon points="${areaPoints}" fill="url(#bdFill)" />
        ${
          actualPts.length > 1
            ? `<polyline points="${polyPoints}" fill="none" stroke="var(--chart-line)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`
            : ""
        }
        <circle cx="${txToday.toFixed(1)}" cy="${tyToday.toFixed(1)}" r="4.5" fill="var(--chart-line)" stroke="var(--chart-dot-stroke)" stroke-width="2" />
        <text x="${lblX.toFixed(1)}" y="${lblY.toFixed(1)}"
              text-anchor="middle" font-size="10" font-weight="800" fill="var(--chart-line)">${currentRem} rest.</text>
        <circle cx="${xOf(spanDays).toFixed(1)}" cy="${yOf(0).toFixed(1)}" r="4" fill="var(--red)" />
        <text x="${padL}" y="${H - 8}" text-anchor="start" font-size="9.5" fill="var(--muted)" font-weight="600">${escHtml(formatShortDate(start))}</text>
        ${midLabelHtml}
        <text x="${W - padR}" y="${H - 8}" text-anchor="end" font-size="9.5" fill="var(--red-text)" font-weight="800">Exam ${escHtml(formatShortDate(exam))}</text>
      </svg>
    `;
  }

  function renderProgress() {
    const dateInput = document.getElementById("exam-date-input");
    dateInput.value = isValidIsoDate(state.examDate) ? state.examDate : "";

    const allStats = countStats(CARDS);
    const pace = computePaceInfo();
    const paceBox = document.getElementById("pace-banner");
    paceBox.className = `pace-banner ${pace.cls}`;
    paceBox.textContent = pace.text;

    document.getElementById("burndown-slot").innerHTML = renderBurndownSvg();

    let totRight = 0,
      totWrong = 0;
    for (const c of CARDS) {
      const cs = getCardState(c.id);
      totRight += cs.correct;
      totWrong += cs.wrong;
    }
    const totRev = totRight + totWrong;
    const acc = totRev > 0 ? Math.round((totRight / totRev) * 100) + " %" : "—";

    document.getElementById("kpi-mastered").textContent = `${allStats.mastered} / ${CARDS.length}`;
    document.getElementById("kpi-accuracy").textContent = acc;
    document.getElementById("kpi-reviews").textContent = totRev;
    document.getElementById("kpi-streak").textContent = `${computeStreak()} j`;

    const themeBarsHtml = THEMES.map((t) => {
      const list = CARDS.filter((c) => c.themeId === t.id);
      const s = countStats(list);
      const pM = ((s.mastered / s.total) * 100).toFixed(1);
      const pL = ((s.learning / s.total) * 100).toFixed(1);
      return `
        <button type="button" class="theme-prog-item" data-theme="${t.id}">
          <div class="theme-prog-top">
            <span>${escHtml(t.short)}</span>
            <span class="theme-prog-count">${s.mastered}/${s.total} maîtrisées</span>
          </div>
          <div class="bar-track">
            <div class="bar-mastered" style="width:${pM}%"></div>
            <div class="bar-learning" style="width:${pL}%"></div>
          </div>
        </button>
      `;
    }).join("");

    const barsEl = document.getElementById("theme-bars");
    barsEl.innerHTML = themeBarsHtml;
    barsEl.querySelectorAll(".theme-prog-item").forEach((el) => {
      el.addEventListener("click", () => {
        state.filterTheme = Number(el.dataset.theme);
        practiceAhead = false;
        resetBlock();
        saveState();
        switchTab("quiz");
        loadNextCard();
      });
    });
  }

  // ===== Render Themes & Browse View =====
  function renderThemes() {
    const hardCount = CARDS.filter((c) => getCardState(c.id).wrong > 0).length;
    const allStats = countStats(CARDS);

    const buttons = [
      {
        key: "all",
        name: "Tous les thèmes (Examen complet)",
        meta: `${allStats.due} à revoir · ${allStats.fresh} nouvelles · ${allStats.mastered}/${allStats.total} maîtrisées`,
        color: "#000091",
      },
      {
        key: "hard",
        name: "Questions difficiles (erreurs passées)",
        meta: `${hardCount} question${hardCount > 1 ? "s" : ""} avec au moins une erreur`,
        color: "#e1000f",
      },
      ...THEMES.map((t) => {
        const s = countStats(CARDS.filter((c) => c.themeId === t.id));
        return {
          key: String(t.id),
          name: `${t.id}. ${t.title}`,
          meta: `${s.due} à revoir · ${s.fresh} nouvelles · ${s.mastered}/${s.total} maîtrisées`,
          color: t.color,
        };
      }),
    ];

    const listEl = document.getElementById("theme-filter-list");
    listEl.innerHTML = buttons
      .map(
        (b) => `
        <button type="button" class="theme-btn ${String(state.filterTheme) === b.key ? "selected" : ""}" data-key="${b.key}">
          <div>
            <div class="t-name">${escHtml(b.name)}</div>
            <div class="t-meta">${escHtml(b.meta)}</div>
          </div>
          <span class="theme-dot" style="background:${b.color}"></span>
        </button>
      `
      )
      .join("");

    listEl.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.key;
        state.filterTheme = k === "all" || k === "hard" ? k : Number(k);
        practiceAhead = false;
        resetBlock();
        saveState();
        switchTab("quiz");
        loadNextCard();
      });
    });

    renderBlockSizeButtons();
    renderBrowseList();
  }

  function renderBrowseList() {
    const q = (document.getElementById("browse-search").value || "").trim().toLowerCase();
    const filtered = q
      ? CARDS.filter(
          (c) =>
            c.question.toLowerCase().includes(q) ||
            c.explanation.toLowerCase().includes(q) ||
            c.theme.toLowerCase().includes(q)
        )
      : CARDS.slice(0, 30);

    const statusLabels = {
      new: "Nouvelle",
      learning: "À revoir",
      review: "En cours",
      mastered: "Maîtrisée",
    };

    const el = document.getElementById("browse-list");
    el.innerHTML =
      filtered
        .map((c) => {
          const cs = getCardState(c.id);
          const st = getDisplayStatus(cs);
          return `
            <details class="browse-item">
              <summary>
                <span>Q${String(c.id).padStart(3, "0")} · ${escHtml(c.question)}</span>
                <span class="status-pill ${st}">${statusLabels[st]}</span>
              </summary>
              <div class="browse-body">
                <strong>Réponse :</strong> ${escHtml(c.correct)}<br/><br/>
                ${escHtml(c.explanation)}
                <div class="feedback-src" style="margin-top:6px">✓ ${Number(cs.correct)} · ✗ ${Number(cs.wrong)} · ${escHtml(c.source)}</div>
              </div>
            </details>
          `;
        })
        .join("") +
      (!q
        ? `<p style="text-align:center;font-size:12px;color:var(--muted)">Affichage des 30 premières questions — utilisez la recherche pour filtrer les 209 questions.</p>`
        : "");
  }

  // ===== Navigation =====
  function switchTab(tab) {
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.getElementById(`view-${tab}`).classList.add("active");
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const isActive = b.dataset.tab === tab;
      b.classList.toggle("active", isActive);
      if (isActive) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    if (tab === "quiz") renderQuiz();
    if (tab === "progress") renderProgress();
    if (tab === "themes") renderThemes();
    window.scrollTo({ top: 0 });
  }

  // ===== Init Events =====
  function init() {
    applyTheme(themePref);
    renderBlockSizeButtons();
    renderHeader();
    loadNextCard();

    if (colorSchemeMedia) {
      const onSystemThemeChange = () => {
        if (themePref === "system") applyTheme("system");
      };
      if (colorSchemeMedia.addEventListener) {
        colorSchemeMedia.addEventListener("change", onSystemThemeChange);
      } else if (colorSchemeMedia.addListener) {
        colorSchemeMedia.addListener(onSystemThemeChange);
      }
    }

    document.getElementById("theme-cycle-btn").addEventListener("click", () => {
      const nextIdx = (VALID_THEME_PREFS.indexOf(themePref) + 1) % VALID_THEME_PREFS.length;
      applyTheme(VALID_THEME_PREFS[nextIdx]);
    });

    document.querySelectorAll(".seg-btn[data-theme-pref]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.themePref));
    });

    document.querySelectorAll(".block-size-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sz = Number(btn.dataset.blockSize);
        if (VALID_BLOCK_SIZES.includes(sz)) {
          state.blockSize = sz;
          saveState();
          renderBlockSizeButtons();
          if (blockResults.length >= state.blockSize && !blockComplete) {
            blockComplete = true;
            currentCard = null;
          }
          renderQuiz();
        }
      });
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("countdown-pill").addEventListener("click", () => {
      switchTab("progress");
    });

    document.getElementById("btn-reset-filter").addEventListener("click", () => {
      state.filterTheme = "all";
      practiceAhead = false;
      resetBlock();
      saveState();
      loadNextCard();
    });

    document.getElementById("exam-date-input").addEventListener("change", (e) => {
      if (isValidIsoDate(e.target.value)) {
        state.examDate = e.target.value;
        saveState();
        renderHeader();
        renderProgress();
        renderQuiz();
      }
    });

    document.getElementById("browse-search").addEventListener("input", renderBrowseList);

    // Export JSON
    document.getElementById("btn-export").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `suis-je-civique-progression-${todayStr()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    // Import JSON
    const importInput = document.getElementById("import-file");
    document.getElementById("btn-import").addEventListener("click", () => importInput.click());
    importInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!isPlainObject(parsed) || !isPlainObject(parsed.cards)) {
            throw new Error("Format invalide");
          }
          state = sanitizeState(parsed);
          practiceAhead = false;
          sessionRequeue = [];
          resetBlock();
          saveState();
          renderHeader();
          loadNextCard();
          renderThemes();
          alert("Progression importée avec succès !");
        } catch {
          alert("Fichier de sauvegarde invalide.");
        } finally {
          importInput.value = "";
        }
      };
      reader.readAsText(file);
    });

    // Reset progress
    document.getElementById("btn-reset-all").addEventListener("click", () => {
      if (confirm("Réinitialiser toute votre progression et vos statistiques ?")) {
        state = defaultState();
        practiceAhead = false;
        sessionRequeue = [];
        resetBlock();
        saveState();
        renderHeader();
        loadNextCard();
        renderThemes();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
