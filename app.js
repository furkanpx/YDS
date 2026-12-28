/* =========================================================================
   60 Günlük YDS Kampı — App Core
   - 60 Days × 5 Passages (300 passages), dynamic script chunk loader
   - Interactive EN ↔ TR Sentence Alignment + Show/Hide TR + Single-Sentence Peek
   - Smart Spaced-Repetition Vocabulary Test (resurfaces forgotten words first!)
   - Mini-YDS (12 official ÖSYM question types × 12 progressive exam sets)
   - Persistent localStorage + Optional GitHub Gist Sync + JSON Backup
   ========================================================================= */

(function () {
  'use strict';

  const STORAGE_KEY = 'yds_60_camp_state_v1';
  const GH_CONFIG_KEY = 'yds_60_camp_gh_cfg_v1';
  const VAULT_PASS_KEY = 'yds_60_vault_pass_v1';
  const ASSET_VER = '5';

  window.YDS_CHUNKS = window.YDS_CHUNKS || {};
  const chunkPromises = {};
  const extraBundlePromises = {};
  const extraBundles = {};

  const DEFAULT_STATE = {
    theme: 'light',
    fontScale: 1.08,
    completedDays: [],       // [1, 2, ...]
    readPassages: [],        // ["d01_p1", ...]
    openedDays: [],          // [1, ...]
    vocabMemory: {},         // key -> { seen, correct, wrong, streak, flagged, status, lastTested, nextReview }
    miniHistory: {},         // mini_01 -> { score, total, date }
    miniTypeStats: {},       // "Cloze Test" -> { correct, total }
    passageQResults: {},     // d01_p1 -> { chosen, ok, date }
    drillStats: { correct: 0, total: 0 },
    majorHistory: {},        // major_01 / marathon_12 -> { score, total, ydsScore, date, elapsedSec }
    mistakeBank: {},         // qid -> { id, source, type, context, stem, options, answer, explanation, wrongCount, lastMissed }
    clearedMistakes: 0,
    studyDates: [],          // ["2026-12-28", ...]
    lastUpdated: 0
  };

  let state = loadState();
  let currentPhaseFilter = 'all';
  let currentDayNum = null;
  let activeWordKey = null;
  let sessionPassphrase = '';
  let autoSyncTimer = null;

  // Quiz & module runtimes
  let vocabSession = null;
  let miniSession = null;
  let miniTimerInterval = null;
  let examHubTab = 'mini'; // 'mini' | 'major'
  let goldenTab = 'drill'; // 'drill' | 'ref' | 'tactics'
  let goldenRefSub = 'conj'; // 'conj' | 'prep' | 'pv'
  let drillSession = null;
  let mistakeSession = null;
  let coachAction = null;

  /* ---------- Utilities ---------- */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_STATE),
        ...parsed,
        vocabMemory: parsed.vocabMemory || {},
        miniHistory: parsed.miniHistory || {},
        miniTypeStats: parsed.miniTypeStats || {},
        passageQResults: parsed.passageQResults || {},
        drillStats: parsed.drillStats || { correct: 0, total: 0 },
        majorHistory: parsed.majorHistory || {},
        mistakeBank: parsed.mistakeBank || {},
        clearedMistakes: Number(parsed.clearedMistakes) || 0,
        studyDates: Array.isArray(parsed.studyDates) ? parsed.studyDates : [],
        completedDays: Array.isArray(parsed.completedDays) ? parsed.completedDays : [],
        readPassages: Array.isArray(parsed.readPassages) ? parsed.readPassages : [],
        openedDays: Array.isArray(parsed.openedDays) ? parsed.openedDays : [],
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  function saveState(skipAutoSync = false) {
    state.lastUpdated = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('localStorage save error:', e);
    }
    updateTopAndHomeStats();
    if (!skipAutoSync) scheduleAutoGitPush();
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function vocabKey(day, word) {
    return `d${String(day).padStart(2, '0')}::${String(word).toLowerCase().trim()}`;
  }

  function getCatalog() {
    return Array.isArray(window.YDS_CATALOG) ? window.YDS_CATALOG : [];
  }

  function getVocabPool() {
    return Array.isArray(window.YDS_VOCAB_POOL) ? window.YDS_VOCAB_POOL : [];
  }

  function getMiniSets() {
    return Array.isArray(window.YDS_MINI_SETS) ? window.YDS_MINI_SETS : [];
  }

  /* ---------- Theme & Font Size ---------- */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
    document.documentElement.style.setProperty('--reading-size', `${state.fontScale || 1.08}rem`);
    const sun = document.getElementById('iconSun');
    const moon = document.getElementById('iconMoon');
    if (sun && moon) {
      sun.style.display = state.theme === 'dark' ? 'none' : 'block';
      moon.style.display = state.theme === 'dark' ? 'block' : 'none';
    }
  }

  /* ---------- Dynamic Day Chunk Loader (Works on file:// AND GitHub Pages!) ---------- */
  function chunkNameForDay(dayNum) {
    const start = Math.floor((dayNum - 1) / 5) * 5 + 1;
    const end = Math.min(60, start + 4);
    return `days_${String(start).padStart(2, '0')}_${String(end).padStart(2, '0')}`;
  }

  function loadDayData(dayNum) {
    if (window.YDS_CHUNKS[dayNum]) {
      return Promise.resolve(window.YDS_CHUNKS[dayNum]);
    }
    const chunk = chunkNameForDay(dayNum);
    const isEncrypted = window.YdsVault && window.YdsVault.isVaultMode();
    if (!chunkPromises[chunk]) {
      chunkPromises[chunk] = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = isEncrypted ? `data/${chunk}.enc.js?v=${ASSET_VER}` : `data/${chunk}.js?v=${ASSET_VER}`;
        script.onload = async () => {
          try {
            if (isEncrypted) {
              const decodedMap = await window.YdsVault.decryptBundle(chunk);
              Object.keys(decodedMap).forEach(k => {
                window.YDS_CHUNKS[Number(k)] = decodedMap[k];
              });
            }
            resolve();
          } catch (err) {
            delete chunkPromises[chunk];
            reject(err);
          }
        };
        script.onerror = () => {
          delete chunkPromises[chunk];
          reject(new Error(`data/${chunk}${isEncrypted ? '.enc' : ''}.js yüklenemedi.`));
        };
        document.head.appendChild(script);
      });
    }
    return chunkPromises[chunk].then(() => {
      if (window.YDS_CHUNKS[dayNum]) return window.YDS_CHUNKS[dayNum];
      throw new Error(`Gün ${dayNum} pakette bulunamadı.`);
    });
  }

  function loadExtraBundle(name) {
    if (extraBundles[name]) return Promise.resolve(extraBundles[name]);
    const isEncrypted = window.YdsVault && window.YdsVault.isVaultMode();
    if (!extraBundlePromises[name]) {
      extraBundlePromises[name] = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = isEncrypted ? `data/${name}.enc.js?v=${ASSET_VER}` : `data/${name}.js?v=${ASSET_VER}`;
        script.onload = async () => {
          try {
            if (isEncrypted) {
              extraBundles[name] = await window.YdsVault.decryptBundle(name);
            } else {
              extraBundles[name] = window[`YDS_${name.toUpperCase()}`];
            }
            resolve(extraBundles[name]);
          } catch (err) {
            delete extraBundlePromises[name];
            reject(err);
          }
        };
        script.onerror = () => {
          delete extraBundlePromises[name];
          reject(new Error(`data/${name}${isEncrypted ? '.enc' : ''}.js yüklenemedi.`));
        };
        document.head.appendChild(script);
      });
    }
    return extraBundlePromises[name];
  }

  /* ---------- Study Streak, Mistake Bank & 70+ YDS Estimator ---------- */
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function recordStudyToday() {
    const k = todayKey();
    if (!state.studyDates.includes(k)) {
      state.studyDates.push(k);
      if (state.studyDates.length > 180) state.studyDates = state.studyDates.slice(-180);
    }
  }

  function computeStreak() {
    if (!state.studyDates.length) return 0;
    const set = new Set(state.studyDates);
    const d = new Date();
    const kToday = todayKey();
    if (!set.has(kToday)) {
      d.setDate(d.getDate() - 1);
      const kYest = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!set.has(kYest)) return 0;
    }
    let streak = 0;
    while (true) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!set.has(key)) break;
      streak++;
      d.setDate(d.getDate() - 1);
    }
    return streak;
  }

  function addMistake(entry) {
    if (!entry || !entry.id) return;
    const prev = state.mistakeBank[entry.id];
    state.mistakeBank[entry.id] = {
      id: entry.id,
      source: entry.source || 'YDS',
      type: entry.type || 'Soru',
      context: entry.context || '',
      stem: entry.stem || '',
      options: entry.options || {},
      answer: entry.answer || 'A',
      explanation: entry.explanation || '',
      wrongCount: (prev ? prev.wrongCount : 0) + 1,
      lastMissed: Date.now()
    };
  }

  function clearMistake(id) {
    if (state.mistakeBank[id]) {
      delete state.mistakeBank[id];
      state.clearedMistakes = (state.clearedMistakes || 0) + 1;
    }
  }

  function computeEstimatedYds() {
    let weightedSum = 0;
    let totalWeight = 0;
    Object.values(state.majorHistory || {}).forEach(h => {
      if (h.total > 0) {
        weightedSum += (h.score / h.total) * 100 * 4;
        totalWeight += 4;
      }
    });
    Object.values(state.miniHistory || {}).forEach(h => {
      if (h.total > 0) {
        weightedSum += (h.score / h.total) * 100 * 2;
        totalWeight += 2;
      }
    });
    const pqVals = Object.values(state.passageQResults || {});
    if (pqVals.length >= 3) {
      const pqAcc = pqVals.filter(x => x.ok).length / pqVals.length;
      weightedSum += pqAcc * 100 * 1.5;
      totalWeight += 1.5;
    }
    if ((state.drillStats && state.drillStats.total) >= 5) {
      weightedSum += (state.drillStats.correct / state.drillStats.total) * 100 * 1.5;
      totalWeight += 1.5;
    }
    if (totalWeight === 0) return null;
    const raw = Math.round(weightedSum / totalWeight);
    return Math.max(30, Math.min(98, raw));
  }

  function getWeakestQuestionType() {
    let worst = null;
    Object.entries(state.miniTypeStats || {}).forEach(([t, st]) => {
      if (st.total >= 2) {
        const pct = Math.round((st.correct / st.total) * 100);
        if (!worst || pct < worst.pct) worst = { type: t, pct, total: st.total };
      }
    });
    return worst;
  }

  /* ---------- View Routing ---------- */
  function showView(viewId) {
    stopMiniTimer();
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const target = document.getElementById(viewId);
    if (target) target.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  /* ---------- Vocabulary Memory Helpers ---------- */
  function getMem(key) {
    return state.vocabMemory[key] || {
      seen: 0, correct: 0, wrong: 0, streak: 0,
      flagged: false, status: 'new', lastTested: 0, nextReview: 0
    };
  }

  function markWordForgotten(key, isFromQuiz = false) {
    const m = getMem(key);
    m.seen += 1;
    if (isFromQuiz) m.wrong += 1;
    m.streak = 0;
    m.flagged = true;
    m.status = 'forgotten';
    m.lastTested = Date.now();
    m.nextReview = Date.now(); // Immediate priority!
    state.vocabMemory[key] = m;
    saveState();
  }

  function markWordKnown(key, isFromQuiz = false) {
    const m = getMem(key);
    m.seen += 1;
    if (isFromQuiz) m.correct += 1;
    m.streak = (m.streak || 0) + 1;
    m.lastTested = Date.now();
    if (m.status === 'forgotten') {
      if (m.streak >= 2 || !isFromQuiz) {
        m.flagged = false;
        m.status = 'learning';
        m.nextReview = Date.now() + 24 * 3600 * 1000;
      } else {
        // Needs 1 more correct recall to exit forgotten pool!
        m.nextReview = Date.now() + 10 * 60 * 1000;
      }
    } else if (m.streak >= 3 || (!isFromQuiz && m.streak >= 1)) {
      m.flagged = false;
      m.status = 'mastered';
      m.nextReview = Date.now() + 5 * 24 * 3600 * 1000;
    } else {
      m.flagged = false;
      m.status = 'learning';
      m.nextReview = Date.now() + 24 * 3600 * 1000;
    }
    state.vocabMemory[key] = m;
    saveState();
  }

  function getVocabCounts() {
    let forgotten = 0, learning = 0, mastered = 0;
    Object.values(state.vocabMemory).forEach(m => {
      if (m.status === 'forgotten' || m.flagged) forgotten++;
      else if (m.status === 'mastered') mastered++;
      else if (m.status === 'learning') learning++;
    });
    return { forgotten, learning, mastered };
  }

  /* ---------- Home Dashboard ---------- */
  function getNextRecommendedDay() {
    for (let d = 1; d <= 60; d++) {
      if (!state.completedDays.includes(d)) return d;
    }
    return 60;
  }

  function updateTopAndHomeStats() {
    const doneDays = state.completedDays.length;
    const readCount = state.readPassages.length;
    const vc = getVocabCounts();
    const miniDone = Object.keys(state.miniHistory).length;

    const pill = document.getElementById('topProgressPill');
    if (pill) pill.textContent = `${doneDays}/60 Gün`;

    const sDays = document.getElementById('statDays');
    const sPass = document.getElementById('statPassages');
    const sForg = document.getElementById('statForgotten');
    const sMast = document.getElementById('statMastered');
    const bar = document.getElementById('homeProgressBar');
    const resumeBtn = document.getElementById('btnResumeDay');

    if (sDays) sDays.textContent = `${doneDays} / 60`;
    if (sPass) sPass.textContent = `${readCount} / 300`;
    if (sForg) sForg.textContent = String(vc.forgotten);
    if (sMast) sMast.textContent = String(vc.mastered);
    if (bar) bar.style.width = `${Math.round((doneDays / 60) * 100)}%`;

    const nextDay = getNextRecommendedDay();
    if (resumeBtn) {
      resumeBtn.textContent = doneDays === 0 ? `Gün 1'e Başla →` : `Gün ${nextDay}'e Devam Et →`;
    }

    const badgeDue = document.getElementById('badgeVocabDue');
    const vocabMeta = document.getElementById('vocabCardMeta');
    if (badgeDue) {
      if (vc.forgotten > 0) {
        badgeDue.textContent = `${vc.forgotten} unutulan bekliyor`;
        badgeDue.className = 'badge badge-danger';
      } else {
        badgeDue.textContent = `${getVocabPool().length} kelime havuzu`;
        badgeDue.className = 'badge badge-warn';
      }
    }
    if (vocabMeta) {
      vocabMeta.textContent = vc.forgotten > 0
        ? `Unutulanlar en üstte öncelikli · ${vc.mastered} ezberlendi`
        : `Akıllı aralıklı tekrar · ${vc.mastered} ezberlendi`;
    }

    const badgeMini = document.getElementById('badgeMiniStats');
    const miniMeta = document.getElementById('miniCardMeta');
    const majorDone = Object.keys(state.majorHistory || {}).length;
    if (badgeMini && miniMeta) {
      const sets = getMiniSets();
      if (miniDone > 0 || majorDone > 0) {
        badgeMini.textContent = `${miniDone} Mini · ${majorDone} Büyük`;
        const allScores = [
          ...Object.values(state.miniHistory).map(x => (x.score / x.total) * 100),
          ...Object.values(state.majorHistory).map(x => (x.score / x.total) * 100)
        ];
        const avgPct = allScores.length ? Math.round(allScores.reduce((a, b) => a + b, 0) / allScores.length) : 0;
        miniMeta.textContent = `Ortalama başarı: %${avgPct} · 12 Mini + 3 Büyük`;
      } else {
        badgeMini.textContent = '12 Mini + 3 Büyük';
        miniMeta.textContent = `${sets.length} Mini-YDS · 3×40 Büyük & 80 Maraton`;
      }
    }

    // Golden Trio card meta
    const gBadge = document.getElementById('badgeGoldenStats');
    const gMeta = document.getElementById('goldenCardMeta');
    if (gBadge && gMeta) {
      const ds = state.drillStats || { correct: 0, total: 0 };
      if (ds.total > 0) {
        const pct = Math.round((ds.correct / ds.total) * 100);
        gBadge.textContent = `${ds.total} soru · %${pct}`;
        gMeta.textContent = `Bağlaç/Edat/PV matkabı + 12 taktik`;
      } else {
        gBadge.textContent = '180 Soru + Rehber';
        gMeta.textContent = 'İlk 26 sorudan +10 puan odağı';
      }
    }

    // Mistakes card meta
    const mCount = Object.keys(state.mistakeBank || {}).length;
    const mBadge = document.getElementById('badgeMistakesCount');
    const mMeta = document.getElementById('mistakesCardMeta');
    if (mBadge && mMeta) {
      mBadge.textContent = mCount > 0 ? `${mCount} yanlış bekliyor` : 'Tertemiz ✓';
      mBadge.className = `badge ${mCount > 0 ? 'badge-danger' : 'badge-ok'}`;
      mMeta.textContent = state.clearedMistakes > 0
        ? `${state.clearedMistakes} hata düzeltildi · aktif: ${mCount}`
        : 'Aynı tuzağa sınavda düşme';
    }

    // Streak, Live Estimated YDS Score & Smart 70+ Coach Tip
    const streak = computeStreak();
    const streakEl = document.getElementById('homeStreakPill');
    if (streakEl) streakEl.textContent = `🔥 ${streak} gün seri`;

    const est = computeEstimatedYds();
    const estEl = document.getElementById('homeEstScorePill');
    if (estEl) {
      if (est !== null) {
        estEl.textContent = `🎯 Tahmini: ${est} YDS`;
        estEl.className = `badge ${est >= 70 ? 'badge-ok' : 'badge-indigo'}`;
      } else {
        estEl.textContent = '🎯 Hedef: 70+ YDS';
        estEl.className = 'badge badge-indigo';
      }
    }

    const coachEl = document.getElementById('homeCoachTip');
    if (coachEl) {
      const weakest = getWeakestQuestionType();
      if (mCount >= 4) {
        coachEl.textContent = `🎯 70+ Önerisi: Hata Defterinde ${mCount} yanlış soru var — hemen tekrarlayıp kalıcı düzelt →`;
        coachAction = () => openMistakesView();
      } else if (vc.forgotten >= 6) {
        coachEl.textContent = `🎯 70+ Önerisi: ${vc.forgotten} unutulan kelime birikti — 5 dakikalık kelime tekrarı yap →`;
        coachAction = () => openVocabView({ mode: 'forgotten' });
      } else if (weakest && weakest.pct < 68) {
        coachEl.textContent = `🎯 70+ Önerisi: En zayıf soru türün "${weakest.type}" (%${weakest.pct}) — taktik kartına bak & matkap çöz →`;
        coachAction = () => openGoldenView('tactics');
      } else if (doneDays > 0 && doneDays % 5 === 0 && miniDone < Math.floor(doneDays / 5)) {
        coachEl.textContent = `🎯 70+ Önerisi: ${doneDays}. günü bitirdin! Şimdi 12 soruluk Mini-YDS ile puanını ölç →`;
        coachAction = () => openMiniYdsView('mini');
      } else {
        coachEl.textContent = `🎯 70+ Önerisi: Gün ${nextDay}'in 5 parçasını Türkçeye bakmadan okuyup parça sorularını çöz →`;
        coachAction = () => openDay(nextDay);
      }
    }
  }

  function renderDaysGrid() {
    const grid = document.getElementById('daysGrid');
    const catalog = getCatalog();
    const filtered = currentPhaseFilter === 'all'
      ? catalog
      : catalog.filter(d => String(d.phase) === String(currentPhaseFilter));

    grid.innerHTML = filtered.map(d => {
      const isDone = state.completedDays.includes(d.day);
      let readInDay = 0;
      const dots = [1, 2, 3, 4, 5].map(n => {
        const pid = `d${String(d.day).padStart(2, '0')}_p${n}`;
        const r = state.readPassages.includes(pid);
        if (r) readInDay++;
        return `<span class="p-dot ${r ? 'read' : ''}"></span>`;
      }).join('');

      return `
        <article class="day-card phase-${d.phase} ${isDone ? 'done' : ''}" data-day="${d.day}" role="button" tabindex="0">
          <div class="day-card-top">
            <span class="day-num">Gün ${d.day}</span>
            <span class="day-band">${esc(d.band)}</span>
          </div>
          <div class="day-title">${esc(d.title)}</div>
          <div class="day-dots">
            <div class="dots-row" title="${readInDay}/5 parça okundu">${dots}</div>
            <span class="day-status-txt">${isDone ? '✓ Bitti' : `${readInDay}/5`}</span>
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('.day-card').forEach(card => {
      const open = () => openDay(Number(card.dataset.day));
      card.addEventListener('click', open);
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  }

  /* ---------- SINGLE DAY VIEW (ONLY SELECTED DAY!) ---------- */
  async function openDay(dayNum) {
    currentDayNum = dayNum;
    if (!state.openedDays.includes(dayNum)) {
      state.openedDays.push(dayNum);
      saveState();
    }
    showView('viewDay');

    const prevBtn = document.getElementById('btnPrevDay');
    const nextBtn = document.getElementById('btnNextDay');
    prevBtn.disabled = dayNum <= 1;
    nextBtn.disabled = dayNum >= 60;

    const root = document.getElementById('dayContentRoot');
    root.innerHTML = `<div class="loader-box">Gün ${dayNum} yükleniyor...</div>`;

    try {
      const dayData = await loadDayData(dayNum);
      renderDayContent(dayData);
    } catch (err) {
      root.innerHTML = `<div class="panel-card"><strong>Hata:</strong> ${esc(err.message)}</div>`;
    }
  }

  function highlightVocabInSentence(enText, vocabList, dayNum) {
    // Safely highlight vocabulary phrases inside English text without corrupting HTML
    let safeHtml = esc(enText);
    if (!Array.isArray(vocabList) || vocabList.length === 0) return safeHtml;

    // Sort longest first so multi-word phrases match before single words
    const sorted = vocabList.slice().sort((a, b) => b.word.length - a.word.length);
    const placeholders = [];

    sorted.forEach(v => {
      const rawWord = (v.word || '').trim();
      if (!rawWord || rawWord.length < 3) return;
      const key = vocabKey(dayNum, rawWord);
      const mem = getMem(key);
      const forgotCls = (mem.status === 'forgotten' || mem.flagged) ? ' v-forgotten' : '';
      // Match word boundaries (and optional common suffixes s/es/ed/ing on single words)
      const isSingle = !rawWord.includes(' ');
      const pat = isSingle
        ? `\\b(${escapeRegex(rawWord)}(?:s|es|ed|ing|d)?)\\b`
        : `\\b(${escapeRegex(rawWord)})\\b`;
      try {
        const rx = new RegExp(pat, 'i');
        if (rx.test(safeHtml)) {
          safeHtml = safeHtml.replace(rx, (m) => {
            const idx = placeholders.length;
            placeholders.push(`<span class="v-hit${forgotCls}" data-vkey="${esc(key)}" data-day="${dayNum}" data-word="${esc(rawWord)}">${m}</span>`);
            return `@@V${idx}@@`;
          });
        }
      } catch { /* ignore regex edge case */ }
    });

    placeholders.forEach((html, idx) => {
      safeHtml = safeHtml.replace(`@@V${idx}@@`, html);
    });
    return safeHtml;
  }

  function renderDayContent(dayData) {
    const root = document.getElementById('dayContentRoot');
    const isDayDone = state.completedDays.includes(dayData.day);
    const phaseLabel = dayData.phase === 1 ? 'Faz 1 · Temel Omurga' : dayData.phase === 2 ? 'Faz 2 · Orta-İleri' : 'Faz 3 · 80–85+ Ustalık';

    const quickTabsHtml = dayData.passages.map(p => {
      const isRead = state.readPassages.includes(p.id);
      const shortDomain = p.domain.split('&')[0].trim();
      return `<button class="p-jump-btn ${isRead ? 'is-read' : ''}" data-jump="${p.id}">${isRead ? '✓ ' : ''}${p.num}. ${esc(shortDomain)}</button>`;
    }).join('');

    const passagesHtml = dayData.passages.map(p => renderPassageCard(p, dayData.day)).join('');

    root.innerHTML = `
      <div class="day-hero">
        <div class="day-hero-badges">
          <span class="badge badge-primary">Gün ${dayData.day} / 60</span>
          <span class="badge badge-indigo">${esc(dayData.band)}</span>
          <span class="badge badge-neutral">${phaseLabel}</span>
          ${isDayDone ? '<span class="badge badge-ok">✓ Tamamlandı</span>' : ''}
        </div>
        <h1>${esc(dayData.title)}</h1>
        <div class="day-focus-box">
          <strong>Günün YDS Odağı:</strong> ${esc(dayData.focus)}
          <p class="day-tip">💡 ${esc(dayData.tip)}</p>
        </div>
      </div>

      <div class="passage-tabs" id="dayPassageTabs">${quickTabsHtml}</div>

      <div id="passagesContainer">${passagesHtml}</div>

      <div class="day-footer-card">
        <h3>Gün ${dayData.day} Çalışmasını Pekiştir</h3>
        <p class="muted">Bugünün 5 parçasındaki 40 YDS kelimesini hemen test et; unuttuğun kelimeler üstteki akıllı tekrar havuzuna otomatik eklensin.</p>
        <div class="btn-row" style="justify-content:center;">
          <button class="btn btn-warn" id="btnDayVocabTest">🧠 Bugünün Kelime Testini Çöz</button>
          <button class="btn ${isDayDone ? 'btn-ok' : 'btn-primary'}" id="btnToggleDayDone">
            ${isDayDone ? '✓ Gün Tamamlandı (Geri Al)' : '✓ Günü Tamamladım'}
          </button>
          ${dayData.day < 60 ? `<button class="btn btn-outline" id="btnGoNextDay">Gün ${dayData.day + 1}'e Geç →</button>` : ''}
        </div>
      </div>
    `;

    // Bind passage quick jumps
    root.querySelectorAll('.p-jump-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const el = document.getElementById(`card_${btn.dataset.jump}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    // Bind interactive controls inside each passage card
    dayData.passages.forEach(p => bindPassageInteractions(p, dayData.day));

    // Bind Day footer buttons
    document.getElementById('btnDayVocabTest').addEventListener('click', () => {
      openVocabView({ mode: 'day', dayNum: dayData.day });
    });

    document.getElementById('btnToggleDayDone').addEventListener('click', () => {
      const idx = state.completedDays.indexOf(dayData.day);
      if (idx === -1) {
        state.completedDays.push(dayData.day);
        dayData.passages.forEach(p => {
          if (!state.readPassages.includes(p.id)) state.readPassages.push(p.id);
        });
        showToast(`Harika! Gün ${dayData.day} tamamlandı 🎉`);
      } else {
        state.completedDays.splice(idx, 1);
        showToast(`Gün ${dayData.day} tamamlandı işareti kaldırıldı.`);
      }
      saveState();
      renderDaysGrid();
      renderDayContent(dayData);
    });

    const nextDayBtn = document.getElementById('btnGoNextDay');
    if (nextDayBtn) {
      nextDayBtn.addEventListener('click', () => openDay(dayData.day + 1));
    }
  }

  function renderPassageCard(p, dayNum) {
    const isRead = state.readPassages.includes(p.id);
    const wordCount = p.sentences.map(s => s.en).join(' ').trim().split(/\s+/).length;

    const enParagraphHtml = p.sentences.map((s, i) => `
      <span class="sent en-sent" data-sidx="${i}"><span class="s-num">${i + 1}</span>${highlightVocabInSentence(s.en, p.vocab, dayNum)}</span>
    `).join(' ');

    const trParagraphHtml = p.sentences.map((s, i) => `
      <span class="sent tr-sent" data-sidx="${i}"><span class="s-num">${i + 1}</span>${esc(s.tr)}</span>
    `).join(' ');

    const pairedHtml = p.sentences.map((s, i) => `
      <div class="paired-row" data-sidx="${i}">
        <div class="paired-en"><span class="s-num">${i + 1}</span>${highlightVocabInSentence(s.en, p.vocab, dayNum)}</div>
        <div class="paired-tr masked" data-revealed="0">Türkçe çevirisi için dokun (Cümle ${i + 1})</div>
      </div>
    `).join('');

    const vocabChipsHtml = (p.vocab || []).map(v => {
      const key = vocabKey(dayNum, v.word);
      const mem = getMem(key);
      const isForgot = mem.status === 'forgotten' || mem.flagged;
      const isMastered = mem.status === 'mastered';
      return `
        <div class="v-item ${isForgot ? 'is-forgot' : ''} ${isMastered ? 'is-mastered' : ''}" data-vkey="${esc(key)}" data-word="${esc(v.word)}">
          <div class="v-item-main">
            <strong>${esc(v.word)}</strong>
            <span>${esc(v.tr)}</span>
          </div>
          <button class="v-flag-btn" data-flagkey="${esc(key)}" title="${isForgot ? 'Unutulanlardan çıkar' : 'Unuttum / Tekrara ekle'}">${isForgot ? '★' : '☆'}</button>
        </div>
      `;
    }).join('');

    return `
      <article class="passage-card" id="card_${p.id}" data-pid="${p.id}">
        <div class="passage-head">
          <div>
            <div class="passage-meta">
              <span class="badge badge-primary">Parça ${p.num} · ${esc(p.domain)}</span>
              <span class="badge badge-neutral">${esc(p.sourceTheme)}</span>
              <span class="badge badge-neutral">${wordCount} kelime</span>
            </div>
            <h2 class="passage-title">${esc(p.title)}</h2>
          </div>
          <button class="btn btn-sm ${isRead ? 'btn-ok' : 'btn-outline'} btn-mark-read" data-pid="${p.id}">
            ${isRead ? '✓ Okundu' : 'Okudum'}
          </button>
        </div>

        <div class="passage-controls">
          <button class="btn btn-indigo btn-sm btn-toggle-tr" data-shown="0">
            👁️ Türkçeyi Göster
          </button>
          <div class="btn-row">
            <div class="seg-control">
              <button class="seg-btn active" data-mode="paragraph">Paragraf</button>
              <button class="seg-btn" data-mode="paired">Cümle Cümle</button>
            </div>
            <button class="btn btn-outline btn-sm btn-font-dec" title="Yazıyı Küçült">A-</button>
            <button class="btn btn-outline btn-sm btn-font-inc" title="Yazıyı Büyüt">A+</button>
          </div>
        </div>

        <p class="reading-hint">💡 Herhangi bir cümleye dokunursan İngilizce–Türkçe eşleşir (Türkçe kapalıysa yalnızca o cümlenin çevirisi altta açılır). Altı çizili kelimelere dokunup anlamını görebilirsin.</p>

        <!-- Mode A: Paragraph Mode -->
        <div class="mode-paragraph">
          <div class="paragraph-box">${enParagraphHtml}</div>
          <div class="peek-bar hidden">
            <div class="peek-bar-content">
              <span class="peek-bar-tag"></span>
              <span class="peek-bar-text"></span>
            </div>
            <button class="icon-btn peek-close" aria-label="Kapat" style="width:30px;height:30px;">✕</button>
          </div>
          <div class="tr-paragraph-box hidden">
            <span class="tr-label">Türkçe Çeviri · Cümle Numaraları Eşleştirildi</span>
            <div>${trParagraphHtml}</div>
          </div>
        </div>

        <!-- Mode B: Sentence-by-Sentence Paired Mode -->
        <div class="mode-paired" style="display:none;">
          <div class="paired-list">${pairedHtml}</div>
        </div>

        ${p.question ? renderPassageQuestionBox(p) : ''}

        <!-- Passage Target Vocabulary -->
        <div class="vocab-block">
          <h3 class="vocab-block-title">Hedef YDS Kelimeleri (${(p.vocab || []).length}) · ★ ile Tekrara Ekle</h3>
          <div class="vocab-chips">${vocabChipsHtml}</div>
        </div>
      </article>
    `;
  }

  function renderPassageQuestionBox(p) {
    const q = p.question;
    const prev = (state.passageQResults || {})[p.id];
    const statusBadge = prev
      ? (prev.ok ? '<span class="badge badge-ok">✓ Doğru</span>' : '<span class="badge badge-danger">✕ Yanlış (Defterde)</span>')
      : '<span class="badge badge-indigo">1 Soru · A–E</span>';

    return `
      <div class="pq-box" data-pqpid="${p.id}">
        <button type="button" class="pq-toggle-head" aria-expanded="false">
          <span>📝 Parçanın ÖSYM Sorusu <small class="muted">(${esc(q.qType || 'Okuma')})</small></span>
          <span class="btn-row" style="gap:6px;">${statusBadge}<span class="pq-caret">▾</span></span>
        </button>
        <div class="pq-body">
          <p class="muted small" style="margin-bottom:8px;">Türkçeyi açmadan çözersen gerçek sınav refleksi kazanırsın.</p>
          <p class="q-stem" style="font-size:1.02rem;margin-bottom:12px;">${esc(q.stem)}</p>
          <div class="options-list">
            ${['A', 'B', 'C', 'D', 'E'].map(L => {
              let cls = '';
              if (prev) {
                if (L === q.answer) cls = 'correct';
                else if (L === prev.chosen && !prev.ok) cls = 'wrong';
              }
              return `
                <button type="button" class="opt-btn pq-opt ${cls}" data-opt="${L}" ${prev ? 'disabled' : ''}>
                  <span class="opt-letter">${L}</span>
                  <span>${esc(q.options[L])}</span>
                </button>
              `;
            }).join('')}
          </div>
          <div class="pq-fb">
            ${prev ? `
              <div class="feedback-box ${prev.ok ? 'ok' : 'bad'}">
                <strong>${prev.ok ? '✓ Doğru!' : `✕ Yanlış — Doğru Cevap: ${q.answer}`}</strong><br/>
                ${esc(q.explanation)}
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function bindPassageInteractions(p, dayNum) {
    const card = document.getElementById(`card_${p.id}`);
    if (!card) return;

    const btnTr = card.querySelector('.btn-toggle-tr');
    const trBox = card.querySelector('.tr-paragraph-box');
    const peekBar = card.querySelector('.peek-bar');
    const peekTag = card.querySelector('.peek-bar-tag');
    const peekText = card.querySelector('.peek-bar-text');
    const peekClose = card.querySelector('.peek-close');
    const modePara = card.querySelector('.mode-paragraph');
    const modePaired = card.querySelector('.mode-paired');
    let trShown = false;
    let activeIdx = -1;

    function syncPairedTranslations() {
      card.querySelectorAll('.paired-row').forEach(row => {
        const idx = Number(row.dataset.sidx);
        const trEl = row.querySelector('.paired-tr');
        if (trShown || trEl.dataset.revealed === '1') {
          trEl.textContent = p.sentences[idx].tr;
          trEl.classList.remove('masked');
        } else {
          trEl.textContent = `Türkçe çevirisi için dokun (Cümle ${idx + 1})`;
          trEl.classList.add('masked');
        }
      });
    }

    function selectSentence(idx) {
      if (activeIdx === idx) {
        activeIdx = -1;
        card.querySelectorAll('.sent, .paired-row').forEach(el => el.classList.remove('active-sent'));
        peekBar.classList.add('hidden');
        return;
      }
      activeIdx = idx;
      card.querySelectorAll('.sent, .paired-row').forEach(el => {
        el.classList.toggle('active-sent', Number(el.dataset.sidx) === idx);
      });
      if (!trShown) {
        peekTag.textContent = `Cümle ${idx + 1} Türkçe Çevirisi`;
        peekText.textContent = p.sentences[idx].tr;
        peekBar.classList.remove('hidden');
      } else {
        peekBar.classList.add('hidden');
      }
    }

    // Toggle full Turkish translation
    btnTr.addEventListener('click', () => {
      trShown = !trShown;
      btnTr.dataset.shown = trShown ? '1' : '0';
      btnTr.textContent = trShown ? '🙈 Türkçeyi Gizle' : '👁️ Türkçeyi Göster';
      btnTr.classList.toggle('btn-indigo', !trShown);
      btnTr.classList.toggle('btn-outline', trShown);
      trBox.classList.toggle('hidden', !trShown);
      if (trShown) peekBar.classList.add('hidden');
      syncPairedTranslations();
    });

    peekClose.addEventListener('click', () => {
      peekBar.classList.add('hidden');
      activeIdx = -1;
      card.querySelectorAll('.sent').forEach(el => el.classList.remove('active-sent'));
    });

    // Paragraph <-> Paired view mode switch
    card.querySelectorAll('.seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        card.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const isPaired = btn.dataset.mode === 'paired';
        modePara.style.display = isPaired ? 'none' : 'block';
        modePaired.style.display = isPaired ? 'block' : 'none';
        syncPairedTranslations();
      });
    });

    // Font size adjusters
    card.querySelector('.btn-font-inc').addEventListener('click', () => {
      state.fontScale = Math.min(1.36, +(state.fontScale + 0.08).toFixed(2));
      applyTheme();
      saveState();
    });
    card.querySelector('.btn-font-dec').addEventListener('click', () => {
      state.fontScale = Math.max(0.92, +(state.fontScale - 0.08).toFixed(2));
      applyTheme();
      saveState();
    });

    // Sentence click (English & Turkish)
    card.querySelectorAll('.sent').forEach(span => {
      span.addEventListener('click', e => {
        if (e.target.closest('.v-hit')) return; // Word tap handled separately!
        selectSentence(Number(span.dataset.sidx));
      });
    });

    // Paired row tap reveals single sentence translation when global TR is hidden
    card.querySelectorAll('.paired-row').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('.v-hit')) return;
        const idx = Number(row.dataset.sidx);
        const trEl = row.querySelector('.paired-tr');
        if (!trShown) {
          trEl.dataset.revealed = trEl.dataset.revealed === '1' ? '0' : '1';
          syncPairedTranslations();
        }
        selectSentence(idx);
      });
    });

    // Inline word tap -> open bottom sheet
    card.querySelectorAll('.v-hit').forEach(hit => {
      hit.addEventListener('click', e => {
        e.stopPropagation();
        const rawWord = hit.dataset.word;
        const vObj = (p.vocab || []).find(v => v.word.toLowerCase() === rawWord.toLowerCase());
        if (vObj) openWordSheet(dayNum, vObj, p.id);
      });
    });

    // Vocab chip click -> open bottom sheet, star button -> direct toggle forgotten
    card.querySelectorAll('.v-item').forEach(item => {
      item.addEventListener('click', e => {
        const flagBtn = e.target.closest('.v-flag-btn');
        const wordStr = item.dataset.word;
        const key = item.dataset.vkey;
        if (flagBtn) {
          e.stopPropagation();
          const mem = getMem(key);
          if (mem.status === 'forgotten' || mem.flagged) {
            markWordKnown(key, false);
            showToast(`"${wordStr}" biliyorum olarak işaretlendi ✓`);
          } else {
            markWordForgotten(key, false);
            showToast(`"${wordStr}" kelime tekrarına eklendi ★`);
          }
          refreshVocabChipState(card, key);
          return;
        }
        const vObj = (p.vocab || []).find(v => v.word.toLowerCase() === wordStr.toLowerCase());
        if (vObj) openWordSheet(dayNum, vObj, p.id);
      });
    });

    // Embedded Passage ÖSYM Question interaction
    if (p.question) {
      const pqBox = card.querySelector('.pq-box');
      if (pqBox) {
        const toggleHead = pqBox.querySelector('.pq-toggle-head');
        const pqBody = pqBox.querySelector('.pq-body');
        const caret = pqBox.querySelector('.pq-caret');
        toggleHead.addEventListener('click', () => {
          const isOpen = pqBody.classList.toggle('open');
          toggleHead.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
          caret.textContent = isOpen ? '▴' : '▾';
        });

        pqBox.querySelectorAll('.pq-opt').forEach(btn => {
          btn.addEventListener('click', () => {
            if (state.passageQResults[p.id]) return;
            const chosen = btn.dataset.opt;
            const q = p.question;
            const ok = chosen === q.answer;
            recordStudyToday();
            state.passageQResults[p.id] = { chosen, ok, date: Date.now() };
            if (!state.miniTypeStats['Okuma Parçası']) state.miniTypeStats['Okuma Parçası'] = { correct: 0, total: 0 };
            state.miniTypeStats['Okuma Parçası'].total++;
            if (ok) {
              state.miniTypeStats['Okuma Parçası'].correct++;
              clearMistake(q.id);
            } else {
              addMistake({
                id: q.id,
                source: `Gün ${dayNum} · Parça ${p.num}`,
                type: `Okuma (${q.qType || 'Parça'})`,
                context: `${p.title}\n\n${p.sentences.map(s => s.en).join(' ')}`,
                stem: q.stem,
                options: q.options,
                answer: q.answer,
                explanation: q.explanation
              });
            }
            saveState();

            pqBox.querySelectorAll('.pq-opt').forEach(b => {
              b.disabled = true;
              if (b.dataset.opt === q.answer) b.classList.add('correct');
              else if (b.dataset.opt === chosen && !ok) b.classList.add('wrong');
            });
            const badge = toggleHead.querySelector('.badge');
            if (badge) {
              badge.className = `badge ${ok ? 'badge-ok' : 'badge-danger'}`;
              badge.textContent = ok ? '✓ Doğru' : '✕ Yanlış (Defterde)';
            }
            pqBox.querySelector('.pq-fb').innerHTML = `
              <div class="feedback-box ${ok ? 'ok' : 'bad'}">
                <strong>${ok ? '✓ Doğru!' : `✕ Yanlış — Doğru Cevap: ${q.answer}`}</strong><br/>
                ${esc(q.explanation)}
                ${!ok ? '<br/><small>📕 Bu soru otomatik olarak Yanlışlarım (Hata Defteri) bölümüne eklendi.</small>' : ''}
              </div>
            `;
          });
        });
      }
    }

    // Mark passage read
    const readBtn = card.querySelector('.btn-mark-read');
    readBtn.addEventListener('click', () => {
      const idx = state.readPassages.indexOf(p.id);
      const nowRead = idx === -1;
      if (nowRead) {
        state.readPassages.push(p.id);
        recordStudyToday();
      } else state.readPassages.splice(idx, 1);

      readBtn.textContent = nowRead ? '✓ Okundu' : 'Okudum';
      readBtn.className = `btn btn-sm ${nowRead ? 'btn-ok' : 'btn-outline'} btn-mark-read`;

      // Update top jump pill
      const jumpBtn = document.querySelector(`.p-jump-btn[data-jump="${p.id}"]`);
      if (jumpBtn) {
        const shortDomain = p.domain.split('&')[0].trim();
        jumpBtn.classList.toggle('is-read', nowRead);
        jumpBtn.textContent = `${nowRead ? '✓ ' : ''}${p.num}. ${shortDomain}`;
      }

      // Check if all 5 passages in this day are now read
      const all5Read = [1, 2, 3, 4, 5].every(n => state.readPassages.includes(`d${String(dayNum).padStart(2, '0')}_p${n}`));
      if (all5Read && !state.completedDays.includes(dayNum)) {
        state.completedDays.push(dayNum);
        showToast(`Tebrikler! Gün ${dayNum}'in 5 parçası tamamlandı 🎉`);
      }
      saveState();
      renderDaysGrid();
    });
  }

  function refreshVocabChipState(scopeEl, key) {
    const mem = getMem(key);
    const isForgot = mem.status === 'forgotten' || mem.flagged;
    const isMastered = mem.status === 'mastered';
    scopeEl.querySelectorAll(`.v-item[data-vkey="${CSS.escape(key)}"]`).forEach(item => {
      item.classList.toggle('is-forgot', isForgot);
      item.classList.toggle('is-mastered', isMastered);
      const btn = item.querySelector('.v-flag-btn');
      if (btn) btn.textContent = isForgot ? '★' : '☆';
    });
    scopeEl.querySelectorAll(`.v-hit[data-vkey="${CSS.escape(key)}"]`).forEach(hit => {
      hit.classList.toggle('v-forgotten', isForgot);
    });
  }

  /* ---------- Word Popover Sheet ---------- */
  function openWordSheet(dayNum, vObj, passageId) {
    const key = vocabKey(dayNum, vObj.word);
    activeWordKey = { key, dayNum, vObj, passageId };
    const mem = getMem(key);

    document.getElementById('wsPos').textContent = vObj.pos || 'YDS Kelimesi';
    document.getElementById('wsWord').textContent = vObj.word;
    document.getElementById('wsTr').textContent = vObj.tr;
    document.getElementById('wsSyn').textContent = vObj.syn ? `Eş anlamlı: ${vObj.syn}` : '';
    document.getElementById('wsExample').textContent = vObj.example ? `"${vObj.example}"` : '';

    const statusMap = {
      forgotten: '⚠️ Unutulanlar havuzunda — kelime testinde öncelikli çıkacak.',
      learning: `📘 Öğreniliyor (doğru seri: ${mem.streak})`,
      mastered: '✅ Ezberlendi',
      new: '✨ Henüz test edilmedi'
    };
    document.getElementById('wsMemoryStatus').textContent = statusMap[mem.status] || statusMap.new;
    const sheetEl = document.getElementById('wordSheetBackdrop');
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
  }

  function closeWordSheet() {
    const sheetEl = document.getElementById('wordSheetBackdrop');
    sheetEl.classList.remove('open');
    sheetEl.setAttribute('aria-hidden', 'true');
    activeWordKey = null;
  }

  /* =========================================================================
     TOP MODULE 1: SMART SPACED-REPETITION VOCABULARY REVIEW TEST
     ========================================================================= */
  function openVocabView(preset = {}) {
    showView('viewVocab');
    vocabSession = null;
    renderVocabHub(preset);
  }

  function getEligiblePool(mode, specificDay) {
    const all = getVocabPool();
    if (mode === 'day' && specificDay) {
      return all.filter(w => w.day === specificDay);
    }
    if (mode === 'forgotten') {
      return all.filter(w => {
        const m = getMem(vocabKey(w.day, w.word));
        return m.status === 'forgotten' || m.flagged;
      });
    }
    if (mode === 'opened') {
      const daysSet = new Set([...state.openedDays, ...state.completedDays]);
      if (daysSet.size === 0) return all.filter(w => w.day <= 3);
      return all.filter(w => daysSet.has(w.day));
    }
    if (mode === 'all') {
      return all;
    }
    // Default: "smart" — ALL forgotten words + opened/completed days (or Day 1-5 starter if new)
    const daysSet = new Set([...state.openedDays, ...state.completedDays]);
    if (daysSet.size === 0) {
      [1, 2, 3].forEach(d => daysSet.add(d));
    }
    return all.filter(w => {
      const m = getMem(vocabKey(w.day, w.word));
      return m.status === 'forgotten' || m.flagged || daysSet.has(w.day);
    });
  }

  function renderVocabHub(preset = {}) {
    const root = document.getElementById('vocabRoot');
    const vc = getVocabCounts();
    const allPool = getVocabPool();
    const defaultMode = preset.mode || (vc.forgotten > 0 ? 'smart' : 'smart');
    const defaultDay = preset.dayNum || '';

    // List forgotten words for inspection
    const forgottenItems = allPool.filter(w => {
      const m = getMem(vocabKey(w.day, w.word));
      return m.status === 'forgotten' || m.flagged;
    });

    root.innerHTML = `
      <div class="panel-card">
        <div class="progress-banner-top" style="margin-bottom:8px;">
          <div>
            <span class="eyebrow">AKILLI KELİME HAFIZASI</span>
            <h2 class="section-title">Unuttuğun Kelimeleri Öncelikli Tekrar Et</h2>
          </div>
        </div>
        <p class="muted" style="font-size:0.86rem;">Yanlış yaptığın veya okurken ★ ile işaretlediğin kelimeler otomatik olarak öncelik kazanır. Bir kelimeyi art arda 2 testte doğru bilene kadar tekrar karşına çıkar.</p>

        <div class="stats-grid" style="margin:14px 0;">
          <div class="stat-box stat-box-warn">
            <span class="stat-val">${vc.forgotten}</span>
            <span class="stat-lbl">Unutulan</span>
          </div>
          <div class="stat-box">
            <span class="stat-val">${vc.learning}</span>
            <span class="stat-lbl">Öğreniliyor</span>
          </div>
          <div class="stat-box stat-box-ok">
            <span class="stat-val">${vc.mastered}</span>
            <span class="stat-lbl">Ezberlendi</span>
          </div>
          <div class="stat-box">
            <span class="stat-val">${allPool.length}</span>
            <span class="stat-lbl">Toplam Havuz</span>
          </div>
        </div>

        <div class="quiz-config-grid">
          <label class="field-label">Kelime Havuzu
            <select id="vModeSelect" class="select-input">
              <option value="smart" ${defaultMode === 'smart' ? 'selected' : ''}>Akıllı Tekrar (Unutulanlar Öncelikli)</option>
              <option value="forgotten" ${defaultMode === 'forgotten' ? 'selected' : ''}>Sadece Unuttuğum Kelimeler (${vc.forgotten})</option>
              <option value="opened" ${defaultMode === 'opened' ? 'selected' : ''}>Açtığım / Bitirdiğim Günler</option>
              <option value="day" ${defaultMode === 'day' ? 'selected' : ''}>Belirli Bir Gün ${defaultDay ? `(Gün ${defaultDay})` : ''}</option>
              <option value="all">Tüm 60 Gün Havuzu (${allPool.length})</option>
            </select>
          </label>

          <label class="field-label" id="vDayPickerWrap" style="display:${defaultMode === 'day' ? 'flex' : 'none'};">Gün Seç
            <select id="vDaySelect" class="select-input">
              ${Array.from({ length: 60 }, (_, i) => i + 1).map(d => `<option value="${d}" ${Number(defaultDay) === d ? 'selected' : ''}>Gün ${d}</option>`).join('')}
            </select>
          </label>

          <label class="field-label">Soru Türü
            <select id="vTypeSelect" class="select-input">
              <option value="mixed">Karma (EN→TR + Cümlede Boşluk + Eş Anlam)</option>
              <option value="en_tr">İngilizce → Türkçe Anlam</option>
              <option value="cloze">Cümle İçi Boşluk Doldurma (YDS Tarzı)</option>
              <option value="syn">Eş Anlamlı (Synonym)</option>
            </select>
          </label>

          <label class="field-label">Soru Sayısı
            <select id="vCountSelect" class="select-input">
              <option value="10">10 Soru (Hızlı)</option>
              <option value="15" selected>15 Soru (Önerilen)</option>
              <option value="20">20 Soru (Yoğun)</option>
            </select>
          </label>
        </div>

        <div class="btn-row">
          <button class="btn btn-primary" id="btnStartVocabQuiz">▶ Kelime Testini Başlat</button>
          ${vc.forgotten > 0 ? `<button class="btn btn-warn" id="btnQuickForgotten">★ Sadece Unutulanları Test Et (${vc.forgotten})</button>` : ''}
        </div>
      </div>

      ${forgottenItems.length > 0 ? `
        <div class="panel-card">
          <h3 class="section-title" style="font-size:1rem;margin-bottom:8px;">⚠️ Şu An Unutulanlar Listende (${forgottenItems.length})</h3>
          <div class="vocab-chips">
            ${forgottenItems.slice(0, 30).map(w => `
              <div class="v-item is-forgot">
                <div class="v-item-main">
                  <strong>${esc(w.word)} <small class="muted">(Gün ${w.day})</small></strong>
                  <span>${esc(w.tr)}</span>
                </div>
                <button class="v-flag-btn btn-clear-forgot" data-fkey="${esc(vocabKey(w.day, w.word))}" title="Öğrendim olarak işaretle">✓</button>
              </div>
            `).join('')}
          </div>
          ${forgottenItems.length > 30 ? `<p class="muted small" style="margin-top:8px;">+ ${forgottenItems.length - 30} kelime daha test havuzunda öncelikli.</p>` : ''}
        </div>
      ` : ''}
    `;

    const modeSel = document.getElementById('vModeSelect');
    const dayWrap = document.getElementById('vDayPickerWrap');
    modeSel.addEventListener('change', () => {
      dayWrap.style.display = modeSel.value === 'day' ? 'flex' : 'none';
    });

    document.getElementById('btnStartVocabQuiz').addEventListener('click', () => {
      startVocabQuiz({
        mode: modeSel.value,
        dayNum: Number(document.getElementById('vDaySelect').value),
        qType: document.getElementById('vTypeSelect').value,
        count: Number(document.getElementById('vCountSelect').value)
      });
    });

    const quickForg = document.getElementById('btnQuickForgotten');
    if (quickForg) {
      quickForg.addEventListener('click', () => {
        startVocabQuiz({ mode: 'forgotten', qType: 'mixed', count: Math.min(20, Math.max(5, vc.forgotten)) });
      });
    }

    root.querySelectorAll('.btn-clear-forgot').forEach(btn => {
      btn.addEventListener('click', () => {
        markWordKnown(btn.dataset.fkey, false);
        showToast('Öğrenildi olarak güncellendi ✓');
        renderVocabHub(preset);
      });
    });
  }

  function buildVocabQuestion(item, allPool, forcedType) {
    let qType = forcedType;
    if (qType === 'mixed') {
      const canCloze = item.example && item.example.toLowerCase().includes(item.word.toLowerCase());
      const canSyn = item.syn && item.syn.trim().length > 2;
      const choices = ['en_tr'];
      if (canCloze) choices.push('cloze');
      if (canSyn) choices.push('syn');
      qType = choices[Math.floor(Math.random() * choices.length)];
    }
    if (qType === 'cloze' && !(item.example && item.example.toLowerCase().includes(item.word.toLowerCase()))) {
      qType = 'en_tr';
    }
    if (qType === 'syn' && !(item.syn && item.syn.trim().length > 2)) {
      qType = 'en_tr';
    }

    // Pick 4 distractors preferentially from similar part of speech
    const samePos = allPool.filter(w => w.word.toLowerCase() !== item.word.toLowerCase() && w.tr !== item.tr && w.pos === item.pos);
    const others = allPool.filter(w => w.word.toLowerCase() !== item.word.toLowerCase() && w.tr !== item.tr);
    const distractorSource = samePos.length >= 12 ? samePos : others;
    const distractors = [];
    const usedVals = new Set();

    function getVal(w) {
      if (qType === 'en_tr') return w.tr;
      if (qType === 'syn') return (w.syn || w.word).split(',')[0].trim();
      return w.word;
    }

    const correctVal = getVal(item);
    usedVals.add(correctVal.toLowerCase());

    for (const cand of shuffle(distractorSource)) {
      if (distractors.length >= 4) break;
      const val = getVal(cand);
      if (!val || usedVals.has(val.toLowerCase())) continue;
      usedVals.add(val.toLowerCase());
      distractors.push(val);
    }

    const letters = ['A', 'B', 'C', 'D', 'E'];
    const rawOpts = shuffle([correctVal, ...distractors]);
    const options = {};
    let answer = 'A';
    letters.forEach((L, idx) => {
      options[L] = rawOpts[idx] || '—';
      if (rawOpts[idx] === correctVal) answer = L;
    });

    let stem = '';
    let label = '';
    if (qType === 'en_tr') {
      label = 'EN → TR Anlam';
      stem = `"${item.word}" (${item.pos || 'ifade'}) ifadesinin Türkçe karşılığı hangisidir?`;
    } else if (qType === 'cloze') {
      label = 'Cümle İçi Boşluk (YDS)';
      const rx = new RegExp(escapeRegex(item.word), 'i');
      stem = item.example.replace(rx, '________');
    } else {
      label = 'Eş Anlamlı (Synonym)';
      stem = `"${item.word}" kelimesine anlamca en yakın ifade hangisidir?`;
    }

    return {
      key: vocabKey(item.day, item.word),
      item,
      label,
      stem,
      options,
      answer
    };
  }

  function startVocabQuiz({ mode, dayNum, qType, count }) {
    const allPool = getVocabPool();
    let eligible = getEligiblePool(mode, dayNum);
    if (eligible.length === 0) {
      showToast('Bu havuzda henüz kelime yok — tüm havuzdan veya açık günlerden seçebilirsin.');
      return;
    }

    // Score & prioritize words: FORGOTTEN FIRST -> DUE -> NEW -> LEARNING -> MASTERED
    const now = Date.now();
    const ranked = eligible.map(w => {
      const m = getMem(vocabKey(w.day, w.word));
      let priority = 0;
      if (m.status === 'forgotten' || m.flagged) priority = 1000 + (m.wrong * 50) + Math.random() * 20;
      else if (m.status === 'learning' && m.nextReview <= now) priority = 700 + Math.random() * 20;
      else if (m.status === 'new') priority = 500 + Math.random() * 40;
      else if (m.status === 'learning') priority = 300 + Math.random() * 20;
      else priority = 100 + Math.random() * 20;
      return { w, priority, mem: m };
    }).sort((a, b) => b.priority - a.priority);

    const selected = ranked.slice(0, Math.min(count, ranked.length));
    const questions = selected.map(x => buildVocabQuestion(x.w, allPool, qType));

    vocabSession = {
      questions,
      index: 0,
      results: [], // { q, chosen, isCorrect }
      answeredCurrent: false,
      config: { mode, dayNum, qType, count }
    };
    renderVocabQuestion();
  }

  function renderVocabQuestion() {
    const root = document.getElementById('vocabRoot');
    const s = vocabSession;
    if (!s || s.index >= s.questions.length) {
      renderVocabSummary();
      return;
    }

    const q = s.questions[s.index];
    const mem = getMem(q.key);
    const isForgotten = mem.status === 'forgotten' || mem.flagged;
    const pct = Math.round(((s.index) / s.questions.length) * 100);

    root.innerHTML = `
      <div class="quiz-question-card">
        <div class="quiz-progress-head">
          <span>Soru ${s.index + 1} / ${s.questions.length}</span>
          <div class="btn-row" style="gap:5px;">
            <span class="badge badge-neutral">Gün ${q.item.day}</span>
            <span class="badge badge-indigo">${esc(q.label)}</span>
            ${isForgotten ? '<span class="badge badge-danger">★ Unutulan Tekrar</span>' : ''}
          </div>
        </div>
        <div class="progress-bar-track" style="height:6px;margin-bottom:16px;">
          <div class="progress-bar-fill" style="width:${pct}%"></div>
        </div>

        <p class="q-stem">${esc(q.stem)}</p>

        <div class="options-list">
          ${['A', 'B', 'C', 'D', 'E'].map(L => `
            <button class="opt-btn" data-opt="${L}">
              <span class="opt-letter">${L}</span>
              <span>${esc(q.options[L])}</span>
            </button>
          `).join('')}
        </div>

        <div id="vFeedbackArea"></div>
      </div>
    `;

    root.querySelectorAll('.opt-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (s.answeredCurrent) return;
        s.answeredCurrent = true;
        const chosen = btn.dataset.opt;
        const isCorrect = chosen === q.answer;

        if (isCorrect) markWordKnown(q.key, true);
        else markWordForgotten(q.key, true);

        s.results.push({ q, chosen, isCorrect });

        root.querySelectorAll('.opt-btn').forEach(b => {
          b.disabled = true;
          if (b.dataset.opt === q.answer) b.classList.add('correct');
          else if (b.dataset.opt === chosen && !isCorrect) b.classList.add('wrong');
        });

        const fb = document.getElementById('vFeedbackArea');
        fb.innerHTML = `
          <div class="feedback-box ${isCorrect ? 'ok' : 'bad'}">
            <strong>${isCorrect ? '✓ Doğru!' : `✕ Yanlış — Doğru cevap: ${q.answer}`}</strong><br/>
            <strong>${esc(q.item.word)}</strong> (${esc(q.item.pos || '')}): ${esc(q.item.tr)}
            ${q.item.syn ? `<br/><span class="muted">Eş anlamlı: ${esc(q.item.syn)}</span>` : ''}
            ${q.item.example ? `<br/><em style="font-family:var(--font-serif);">"${esc(q.item.example)}"</em>` : ''}
            ${!isCorrect ? '<br/><small>★ Bu kelime unutulanlar havuzuna eklendi, bir sonraki testte tekrar çıkacak.</small>' : ''}
          </div>
          <div class="btn-row" style="margin-top:12px;justify-content:flex-end;">
            <button class="btn btn-primary" id="btnNextVocabQ">
              ${s.index + 1 < s.questions.length ? 'Sonraki Soru →' : 'Sonucu Gör →'}
            </button>
          </div>
        `;

        document.getElementById('btnNextVocabQ').addEventListener('click', () => {
          s.index++;
          s.answeredCurrent = false;
          renderVocabQuestion();
        });
      });
    });
  }

  function renderVocabSummary() {
    const root = document.getElementById('vocabRoot');
    const s = vocabSession;
    const total = s.results.length;
    const correct = s.results.filter(r => r.isCorrect).length;
    const pct = total ? Math.round((correct / total) * 100) : 0;
    const wrongs = s.results.filter(r => !r.isCorrect);

    root.innerHTML = `
      <div class="panel-card" style="text-align:center;">
        <span class="eyebrow">KELİME TESTİ KARNESİ</span>
        <h2 style="font-size:2rem;margin:6px 0;">${correct} / ${total} <span style="font-size:1.1rem;color:var(--text-muted);">(%${pct})</span></h2>
        <p class="muted">${wrongs.length === 0 ? 'Müthiş! Tüm kelimeleri doğru bildin 🎉' : `${wrongs.length} kelime unutulanlar havuzuna kaydedildi ve sonraki testlerde öncelikli gelecek.`}</p>
        <div class="btn-row" style="justify-content:center;margin-top:14px;">
          ${wrongs.length > 0 ? `<button class="btn btn-warn" id="btnRetryWrongs">★ Yanlış Yaptığım ${wrongs.length} Kelimeyi Hemen Tekrarla</button>` : ''}
          <button class="btn btn-primary" id="btnNewVocabTest">Yeni Test Başlat</button>
          <button class="btn btn-outline" id="btnBackVocabHub">Ayarlara Dön</button>
        </div>
      </div>

      ${wrongs.length > 0 ? `
        <div class="panel-card">
          <h3 class="section-title" style="font-size:1rem;margin-bottom:10px;">Unutulan / Yanlış Yapılan Kelimeler</h3>
          <div class="vocab-chips">
            ${wrongs.map(r => `
              <div class="v-item is-forgot">
                <div class="v-item-main">
                  <strong>${esc(r.q.item.word)} <small class="muted">(Gün ${r.q.item.day})</small></strong>
                  <span>${esc(r.q.item.tr)}</span>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;

    const retryBtn = document.getElementById('btnRetryWrongs');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        const allPool = getVocabPool();
        vocabSession = {
          questions: wrongs.map(r => buildVocabQuestion(r.q.item, allPool, 'mixed')),
          index: 0,
          results: [],
          answeredCurrent: false,
          config: s.config
        };
        renderVocabQuestion();
      });
    }
    document.getElementById('btnNewVocabTest').addEventListener('click', () => startVocabQuiz(s.config));
    document.getElementById('btnBackVocabHub').addEventListener('click', () => renderVocabHub());
  }

  /* =========================================================================
     TOP MODULE 3: EXAMS — MINI-YDS (12x12) + MAJOR EXAMS (3x40 & 80 MARATHON)
     ========================================================================= */
  function stopMiniTimer() {
    if (miniTimerInterval) {
      clearInterval(miniTimerInterval);
      miniTimerInterval = null;
    }
  }

  function openMiniYdsView(defaultTab = 'mini') {
    showView('viewMiniYds');
    miniSession = null;
    examHubTab = defaultTab;
    renderMiniYdsHub();
  }

  async function renderMiniYdsHub() {
    const root = document.getElementById('miniYdsRoot');
    const sets = getMiniSets();

    const officialTypes = [
      'Kelime Bilgisi', 'Dilbilgisi', 'Bağlaç & Edat', 'Cloze Test',
      'Cümle Tamamlama', 'İngilizce → Türkçe Çeviri', 'Türkçe → İngilizce Çeviri',
      'Okuma Parçası', 'Diyalog Tamamlama', 'Anlamca En Yakın Cümle',
      'Paragraf Tamamlama', 'Anlam Bütünlüğünü Bozan Cümle'
    ];

    const typeBarsHtml = officialTypes.map(t => {
      const st = state.miniTypeStats[t] || { correct: 0, total: 0 };
      const pct = st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0;
      return `
        <div class="type-bar-item">
          <div class="type-bar-top">
            <span>${esc(t)}</span>
            <span>${st.total > 0 ? `${st.correct}/${st.total} (%${pct})` : '—'}</span>
          </div>
          <div class="type-bar-track">
            <div class="type-bar-fill" style="width:${pct}%;background:${st.total === 0 ? 'var(--border)' : pct >= 75 ? 'var(--ok)' : pct >= 50 ? 'var(--amber)' : 'var(--danger)'}"></div>
          </div>
        </div>
      `;
    }).join('');

    let majorHtml = '';
    if (examHubTab === 'major') {
      root.innerHTML = `<div class="loader-box">Büyük YDS denemeleri çözülüyor...</div>`;
      try {
        const majors = await loadExtraBundle('major_exams');
        const h12 = state.majorHistory['marathon_12'];
        const h23 = state.majorHistory['marathon_23'];
        majorHtml = `
          <div class="panel-card">
            <span class="eyebrow">GERÇEK SÜRELİ KAMP DENEMELERİ</span>
            <h2 class="section-title">3 Büyük Deneme (40 Soru · 90 dk) &amp; Tam 80 Soruluk Maraton</h2>
            <p class="muted" style="font-size:0.86rem;margin-top:4px;">Gerçek ÖSYM YDS bölüm oranlarıyla hazırlanmış büyük sınavlar. 40 soruluk denemede her doğru <strong>2,5 puan</strong>, 80 soruluk Tam Maraton'da her doğru <strong>1,25 puan</strong> üzerinden hesaplanır.</p>
            <div class="quiz-config-grid" style="margin-top:12px;">
              <label class="field-label">Sınav Modu
                <select id="majorModeSelect" class="select-input">
                  <option value="exam">Gerçek Sınav Modu (Süreli · Sonuç En Sonda · Önerilen)</option>
                  <option value="study">Anında Çözümlü Çalışma Modu</option>
                </select>
              </label>
            </div>
          </div>

          <h3 class="section-title" style="margin-bottom:6px;">40 Soruluk Kamp Denemeleri (90 dk)</h3>
          <div class="mini-sets-grid" style="margin-bottom:18px;">
            ${majors.map(ex => {
              const hist = state.majorHistory[ex.id];
              return `
                <article class="mini-set-card major-card" data-exid="${esc(ex.id)}" role="button" tabindex="0">
                  <div class="day-card-top">
                    <span class="badge badge-primary">Deneme ${ex.examNum}</span>
                    <span class="badge badge-neutral">${esc(ex.band)}</span>
                  </div>
                  <strong style="font-size:0.94rem;">${esc(ex.title)}</strong>
                  <span class="muted" style="font-size:0.78rem;">Önerilen: Gün ${ex.recommendedDay} · 40 Soru · 90 dk</span>
                  <div class="day-dots">
                    <span class="day-status-txt" style="color:${hist ? 'var(--ok)' : 'var(--indigo)'}">
                      ${hist ? `✓ ${hist.score}/40 (${hist.ydsScore} Puan)` : '▶ Sınava Başla'}
                    </span>
                  </div>
                </article>
              `;
            }).join('')}
          </div>

          <h3 class="section-title" style="margin-bottom:6px;">Tam 80 Soruluk Gerçek YDS Maratonu (180 dk)</h3>
          <div class="mini-sets-grid">
            <article class="mini-set-card marathon-card" data-pair="12" role="button" tabindex="0">
              <div class="day-card-top">
                <span class="badge badge-indigo">80 Soru · 180 dk</span>
                <span class="badge badge-neutral">65–78 YDS</span>
              </div>
              <strong style="font-size:0.94rem;">Tam YDS Maraton I (Deneme 1 + 2)</strong>
              <span class="muted" style="font-size:0.78rem;">Gerçek ÖSYM 80 soru dağılımı · Net × 1,25</span>
              <div class="day-dots">
                <span class="day-status-txt" style="color:${h12 ? 'var(--ok)' : 'var(--indigo)'}">
                  ${h12 ? `✓ ${h12.score}/80 (${h12.ydsScore} Puan)` : '▶ 180 dk Maratona Başla'}
                </span>
              </div>
            </article>
            <article class="mini-set-card marathon-card" data-pair="23" role="button" tabindex="0">
              <div class="day-card-top">
                <span class="badge badge-indigo">80 Soru · 180 dk</span>
                <span class="badge badge-neutral">72–85+ YDS</span>
              </div>
              <strong style="font-size:0.94rem;">Tam YDS Maraton II (Deneme 2 + 3)</strong>
              <span class="muted" style="font-size:0.78rem;">Zirve 75–85+ hedef simülasyonu · Net × 1,25</span>
              <div class="day-dots">
                <span class="day-status-txt" style="color:${h23 ? 'var(--ok)' : 'var(--indigo)'}">
                  ${h23 ? `✓ ${h23.score}/80 (${h23.ydsScore} Puan)` : '▶ 180 dk Maratona Başla'}
                </span>
              </div>
            </article>
          </div>
        `;
      } catch (err) {
        majorHtml = `<div class="panel-card"><strong>Yükleme Hatası:</strong> ${esc(err.message)}</div>`;
      }
    }

    root.innerHTML = `
      <div class="phase-tabs" id="examHubTabs" style="margin-bottom:14px;">
        <button class="tab-pill ${examHubTab === 'mini' ? 'active' : ''}" data-etab="mini">Mini-YDS (12 × 12 Soru)</button>
        <button class="tab-pill ${examHubTab === 'major' ? 'active' : ''}" data-etab="major">Büyük Denemeler (40 &amp; 80 Soru)</button>
      </div>

      ${examHubTab === 'mini' ? `
        <div class="panel-card">
          <span class="eyebrow">GERÇEK ÖSYM YDS SİMÜLASYONU</span>
          <h2 class="section-title">Mini-YDS · Her Soru Türünden 1 Soru (12 Soru)</h2>
          <p class="muted" style="font-size:0.86rem;margin-top:4px;">Her Mini-YDS denemesi, ÖSYM YDS'deki 12 resmi soru türünün her birinden 1 soru içerir. 60 YDS'den 85+ YDS'ye kademeli zorlaşır.</p>

          <div class="quiz-config-grid" style="margin-top:14px;">
            <label class="field-label">Çözüm Modu
              <select id="miniModeSelect" class="select-input">
                <option value="study">Anında Çözümlü Çalışma Modu (Önerilen)</option>
                <option value="exam">Gerçek Sınav Modu (18 dk Sayaç · Sonuç En Sonda)</option>
              </select>
            </label>
          </div>

          <h3 class="vocab-block-title" style="margin-top:16px;">12 Soru Türü Performans Analizin</h3>
          <div class="type-bars">${typeBarsHtml}</div>
        </div>

        <h3 class="section-title" style="margin-bottom:4px;">Mini-YDS Deneme Setleri (${sets.length})</h3>
        <p class="section-sub">Her 5 günde bir 1 Mini-YDS çözerek kamp boyunca puan artışını ölç.</p>
        <div class="mini-sets-grid">
          ${sets.map(s => {
            const hist = state.miniHistory[s.id];
            return `
              <article class="mini-set-card" data-mid="${esc(s.id)}" role="button" tabindex="0">
                <div class="day-card-top">
                  <span class="badge badge-indigo">Deneme ${s.setNum}</span>
                  <span class="badge badge-neutral">${esc(s.band)}</span>
                </div>
                <strong style="font-size:0.94rem;">${esc(s.title)}</strong>
                <span class="muted" style="font-size:0.78rem;">Önerilen: Gün ${s.recommendedDay} sonrası · 12 Soru</span>
                <div class="day-dots">
                  <span class="day-status-txt" style="color:${hist ? 'var(--ok)' : 'var(--indigo)'}">
                    ${hist ? `✓ Son Skor: ${hist.score}/12 (%${Math.round((hist.score / 12) * 100)})` : '▶ Çözmeye Başla'}
                  </span>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      ` : majorHtml}
    `;

    root.querySelectorAll('#examHubTabs .tab-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        examHubTab = btn.dataset.etab;
        renderMiniYdsHub();
      });
    });

    if (examHubTab === 'mini') {
      root.querySelectorAll('.mini-set-card').forEach(card => {
        const launch = () => {
          const setObj = sets.find(x => x.id === card.dataset.mid);
          const mode = document.getElementById('miniModeSelect').value;
          if (setObj) startMiniYds(setObj, mode, false, 18);
        };
        card.addEventListener('click', launch);
        card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(); } });
      });
    } else {
      const majors = extraBundles['major_exams'] || [];
      root.querySelectorAll('.major-card').forEach(card => {
        const launch = () => {
          const ex = majors.find(x => x.id === card.dataset.exid);
          const mode = document.getElementById('majorModeSelect').value;
          if (ex) startMiniYds(ex, mode, true, ex.durationMin || 90);
        };
        card.addEventListener('click', launch);
        card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(); } });
      });
      root.querySelectorAll('.marathon-card').forEach(card => {
        const launch = () => {
          const pair = card.dataset.pair;
          const eA = pair === '12' ? majors[0] : majors[1];
          const eB = pair === '12' ? majors[1] : majors[2];
          if (!eA || !eB) return;
          const combined = {
            id: `marathon_${pair}`,
            title: pair === '12' ? 'Tam YDS Maraton I (80 Soru)' : 'Tam YDS Maraton II (80 Soru)',
            band: pair === '12' ? '65–78 YDS' : '72–85+ YDS',
            questions: [...eA.questions, ...eB.questions].map((q, i) => ({ ...q, num: i + 1 }))
          };
          const mode = document.getElementById('majorModeSelect').value;
          startMiniYds(combined, mode, true, 180);
        };
        card.addEventListener('click', launch);
        card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(); } });
      });
    }
  }

  function startMiniYds(setObj, mode, isMajor = false, durationMin = 18) {
    stopMiniTimer();
    miniSession = {
      set: setObj,
      mode, // 'study' | 'exam'
      isMajor,
      durationMin,
      index: 0,
      answers: {}, // qIndex -> chosenLetter
      secondsLeft: durationMin * 60,
      startedAt: Date.now()
    };
    if (mode === 'exam') {
      miniTimerInterval = setInterval(() => {
        if (!miniSession) { stopMiniTimer(); return; }
        miniSession.secondsLeft--;
        const tEl = document.getElementById('miniTimerBadge');
        if (tEl) tEl.textContent = `⏱ ${formatMMSS(Math.max(0, miniSession.secondsLeft))}`;
        if (miniSession.secondsLeft <= 0) {
          stopMiniTimer();
          finishMiniYds();
        }
      }, 1000);
    }
    renderMiniQuestion();
  }

  function formatMMSS(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function renderMiniQuestion() {
    const root = document.getElementById('miniYdsRoot');
    const ms = miniSession;
    const qs = ms.set.questions;
    const q = qs[ms.index];
    const chosen = ms.answers[ms.index];
    const isStudyRevealed = ms.mode === 'study' && Boolean(chosen);
    const pct = Math.round(((ms.index) / qs.length) * 100);

    const numStripHtml = qs.length > 12 ? `
      <div class="q-num-strip">
        ${qs.map((_, idx) => `
          <button type="button" class="q-num-dot ${idx === ms.index ? 'current' : ms.answers[idx] ? 'answered' : ''}" data-qjump="${idx}">${idx + 1}</button>
        `).join('')}
      </div>
    ` : '';

    root.innerHTML = `
      <div class="quiz-question-card">
        <div class="quiz-progress-head">
          <span>${esc(ms.set.title)} · Soru ${ms.index + 1} / ${qs.length}</span>
          <div class="btn-row" style="gap:6px;">
            <span class="badge badge-indigo">${esc(q.type)}</span>
            ${ms.mode === 'exam' ? `<span class="badge badge-warn" id="miniTimerBadge">⏱ ${formatMMSS(ms.secondsLeft)}</span>` : ''}
          </div>
        </div>

        <div class="progress-bar-track" style="height:6px;margin-bottom:12px;">
          <div class="progress-bar-fill" style="width:${pct}%"></div>
        </div>

        ${numStripHtml}

        ${q.context ? `<div class="q-context">${esc(q.context)}</div>` : ''}
        <p class="q-stem">${esc(q.stem)}</p>

        <div class="options-list">
          ${['A', 'B', 'C', 'D', 'E'].map(L => {
            let cls = '';
            if (isStudyRevealed) {
              if (L === q.answer) cls = 'correct';
              else if (L === chosen && chosen !== q.answer) cls = 'wrong';
            } else if (chosen === L) {
              cls = 'selected';
            }
            return `
              <button class="opt-btn ${cls}" data-opt="${L}" ${isStudyRevealed ? 'disabled' : ''}>
                <span class="opt-letter">${L}</span>
                <span>${esc(q.options[L])}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${isStudyRevealed ? `
          <div class="feedback-box ${chosen === q.answer ? 'ok' : 'bad'}">
            <strong>${chosen === q.answer ? '✓ Doğru!' : `✕ Yanlış — Doğru Cevap: ${q.answer}`}</strong><br/>
            ${esc(q.explanation)}
          </div>
        ` : ''}

        <div class="btn-row" style="justify-content:space-between;margin-top:16px;">
          <button class="btn btn-outline btn-sm" id="btnMiniPrev" ${ms.index === 0 ? 'disabled' : ''}>← Önceki</button>
          <div class="btn-row" style="gap:6px;">
            ${ms.isMajor && ms.index + 1 < qs.length ? '<button class="btn btn-outline btn-sm" id="btnMiniFinishEarly">Sınavı Bitir</button>' : ''}
            <button class="btn btn-primary btn-sm" id="btnMiniNext">
              ${ms.index + 1 < qs.length ? 'Sonraki Soru →' : 'Denemeyi Bitir & Karneyi Gör →'}
            </button>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('.q-num-dot').forEach(btn => {
      btn.addEventListener('click', () => {
        ms.index = Number(btn.dataset.qjump);
        renderMiniQuestion();
      });
    });

    root.querySelectorAll('.opt-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (isStudyRevealed) return;
        ms.answers[ms.index] = btn.dataset.opt;
        renderMiniQuestion();
      });
    });

    document.getElementById('btnMiniPrev').addEventListener('click', () => {
      if (ms.index > 0) { ms.index--; renderMiniQuestion(); }
    });

    const earlyBtn = document.getElementById('btnMiniFinishEarly');
    if (earlyBtn) {
      earlyBtn.addEventListener('click', () => {
        if (confirm('Sınavı şimdi bitirip karneyi görmek istiyor musun?')) finishMiniYds();
      });
    }

    document.getElementById('btnMiniNext').addEventListener('click', () => {
      if (ms.index + 1 < qs.length) {
        ms.index++;
        renderMiniQuestion();
      } else {
        finishMiniYds();
      }
    });
  }

  function finishMiniYds() {
    stopMiniTimer();
    const ms = miniSession;
    const qs = ms.set.questions;
    let score = 0;
    let wrongAdded = 0;
    const byType = {};

    recordStudyToday();

    qs.forEach((q, idx) => {
      const ok = ms.answers[idx] === q.answer;
      if (ok) score++;
      if (!state.miniTypeStats[q.type]) state.miniTypeStats[q.type] = { correct: 0, total: 0 };
      state.miniTypeStats[q.type].total++;
      if (ok) state.miniTypeStats[q.type].correct++;

      if (!byType[q.type]) byType[q.type] = { correct: 0, total: 0 };
      byType[q.type].total++;
      if (ok) byType[q.type].correct++;

      const qid = q.id || `${ms.set.id}_q${idx + 1}`;
      if (ok) {
        clearMistake(qid);
      } else if (ms.answers[idx]) {
        addMistake({
          id: qid,
          source: ms.set.title,
          type: q.type,
          context: q.context || '',
          stem: q.stem,
          options: q.options,
          answer: q.answer,
          explanation: q.explanation
        });
        wrongAdded++;
      }
    });

    const elapsedSec = Math.max(1, Math.round((Date.now() - (ms.startedAt || Date.now())) / 1000));
    const ydsScore = +(score * (100 / qs.length)).toFixed(2);
    const ydsLabel = Math.round(ydsScore * 10) / 10;

    if (ms.isMajor) {
      state.majorHistory[ms.set.id] = { score, total: qs.length, ydsScore: ydsLabel, date: Date.now(), elapsedSec };
    } else {
      state.miniHistory[ms.set.id] = { score, total: qs.length, date: Date.now() };
    }
    saveState();

    const pct = Math.round((score / qs.length) * 100);
    const secBarsHtml = Object.entries(byType).map(([t, st]) => {
      const sp = Math.round((st.correct / st.total) * 100);
      return `
        <div class="type-bar-item">
          <div class="type-bar-top"><span>${esc(t)}</span><span>${st.correct}/${st.total} (%${sp})</span></div>
          <div class="type-bar-track"><div class="type-bar-fill" style="width:${sp}%;background:${sp >= 75 ? 'var(--ok)' : sp >= 50 ? 'var(--amber)' : 'var(--danger)'}"></div></div>
        </div>
      `;
    }).join('');

    const root = document.getElementById('miniYdsRoot');
    root.innerHTML = `
      <div class="panel-card" style="text-align:center;">
        <span class="eyebrow">${ms.isMajor ? 'BÜYÜK YDS DENEME KARNESİ' : 'MİNİ-YDS DENEME KARNESİ'}</span>
        <h2 style="font-size:2rem;margin:6px 0;">${score} / ${qs.length} <span style="font-size:1.1rem;color:var(--text-muted);">(${ydsLabel} YDS Puanı)</span></h2>
        <p class="muted">${esc(ms.set.title)} (${esc(ms.set.band)}) · Süre: ${formatMMSS(elapsedSec)} · Başarı: %${pct} ${wrongAdded > 0 ? `· 📕 ${wrongAdded} yanlış Hata Defterine eklendi.` : '· Süper!'}</p>
        <div class="btn-row" style="justify-content:center;margin-top:14px;">
          <button class="btn btn-indigo" id="btnMiniHubReturn">Deneme Listesine Dön</button>
          ${wrongAdded > 0 ? '<button class="btn btn-warn" id="btnGoMistakesFromExam">📕 Yanlışları Tekrarla</button>' : ''}
          <button class="btn btn-outline" id="btnMiniRetry">Tekrar Çöz</button>
        </div>
        <div class="type-bars" style="margin-top:16px;text-align:left;">${secBarsHtml}</div>
      </div>

      <div class="panel-card">
        <h3 class="section-title" style="font-size:1rem;margin-bottom:12px;">Detaylı Çözüm İncelemesi (${qs.length} Soru)</h3>
        ${qs.map((q, idx) => {
          const chosen = ms.answers[idx] || 'Boş';
          const ok = chosen === q.answer;
          return `
            <div class="feedback-box ${ok ? 'ok' : 'bad'}" style="margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
                <strong>Soru ${idx + 1} · ${esc(q.type)}</strong>
                <span>${ok ? '✓ Doğru' : `✕ Senin: ${chosen} | Doğru: ${q.answer}`}</span>
              </div>
              <p style="margin:4px 0;font-family:var(--font-serif);">${esc(q.stem)}</p>
              <p style="margin:4px 0 0;font-size:0.84rem;"><strong>Doğru Şık (${q.answer}):</strong> ${esc(q.options[q.answer])}<br/>${esc(q.explanation)}</p>
            </div>
          `;
        }).join('')}
      </div>
    `;

    document.getElementById('btnMiniHubReturn').addEventListener('click', () => renderMiniYdsHub());
    document.getElementById('btnMiniRetry').addEventListener('click', () => startMiniYds(ms.set, ms.mode, ms.isMajor, ms.durationMin));
    const goM = document.getElementById('btnGoMistakesFromExam');
    if (goM) goM.addEventListener('click', () => openMistakesView());
  }

  /* =========================================================================
     TOP MODULE 2: GOLDEN TRIO (180 DRILLS + CONJ/PREP/PV GUIDES + 12 TACTICS)
     ========================================================================= */
  async function openGoldenView(defaultTab = 'drill') {
    showView('viewGolden');
    drillSession = null;
    goldenTab = defaultTab;
    renderGoldenHub();
  }

  async function renderGoldenHub() {
    const root = document.getElementById('goldenRoot');
    root.innerHTML = `<div class="loader-box">Altın 3'lü rehberi ve 180 matkap sorusu çözülüyor...</div>`;
    let guides, drills;
    try {
      [guides, drills] = await Promise.all([loadExtraBundle('guides'), loadExtraBundle('drills')]);
    } catch (err) {
      root.innerHTML = `<div class="panel-card"><strong>Hata:</strong> ${esc(err.message)}</div>`;
      return;
    }

    const tabsHtml = `
      <div class="phase-tabs" id="goldenTabs" style="margin-bottom:14px;">
        <button class="tab-pill ${goldenTab === 'drill' ? 'active' : ''}" data-gtab="drill">⚡ Matkap Testi (${drills.length})</button>
        <button class="tab-pill ${goldenTab === 'ref' ? 'active' : ''}" data-gtab="ref">📘 Bağlaç · Edat · Phrasal</button>
        <button class="tab-pill ${goldenTab === 'tactics' ? 'active' : ''}" data-gtab="tactics">🎯 12 Soru Taktiği</button>
      </div>
    `;

    if (goldenTab === 'drill') {
      const ds = state.drillStats || { correct: 0, total: 0 };
      const acc = ds.total > 0 ? Math.round((ds.correct / ds.total) * 100) : 0;
      root.innerHTML = `
        ${tabsHtml}
        <div class="panel-card">
          <span class="eyebrow">YDS İLK 26 SORUDAN +10 PUAN</span>
          <h2 class="section-title">Bağlaç · Edat/Gramer · Phrasal Verb Hız Matkabı</h2>
          <p class="muted" style="font-size:0.86rem;margin-top:4px;">5 dakikada 10–15 soru çöz; yanlış yaptıkların otomatik 📕 Yanlışlarım defterine düşer. ${ds.total > 0 ? `Şu ana kadar: <strong>${ds.correct}/${ds.total} (%${acc})</strong>.` : ''}</p>
          <div class="quiz-config-grid">
            <label class="field-label">Kategori
              <select id="dCatSelect" class="select-input">
                <option value="all">Karma (Bağlaç + Edat/Gramer + Phrasal Verb)</option>
                <option value="Bağlaç">Sadece Bağlaçlar (60 Soru)</option>
                <option value="Edat & Gramer">Sadece Edat &amp; Gramer (60 Soru)</option>
                <option value="Phrasal Verb">Sadece Phrasal Verbs (60 Soru)</option>
              </select>
            </label>
            <label class="field-label">Zorluk Bandı
              <select id="dBandSelect" class="select-input">
                <option value="all">Tüm Seviyeler (60 → 85+)</option>
                <option value="60–70 YDS">60–70 YDS (Temel)</option>
                <option value="70–78 YDS">70–78 YDS (Orta-İleri)</option>
                <option value="78–85+ YDS">78–85+ YDS (İleri)</option>
              </select>
            </label>
            <label class="field-label">Soru Sayısı
              <select id="dCountSelect" class="select-input">
                <option value="10" selected>10 Soru (5 dk)</option>
                <option value="15">15 Soru</option>
                <option value="20">20 Soru</option>
              </select>
            </label>
          </div>
          <button class="btn btn-primary" id="btnStartDrill">▶ Hız Matkabını Başlat</button>
        </div>
      `;
      document.getElementById('btnStartDrill').addEventListener('click', () => {
        const cat = document.getElementById('dCatSelect').value;
        const band = document.getElementById('dBandSelect').value;
        const count = Number(document.getElementById('dCountSelect').value);
        let pool = drills.filter(q => (cat === 'all' || q.category === cat) && (band === 'all' || q.band === band));
        if (!pool.length) { showToast('Bu filtrede soru bulunamadı.'); return; }
        drillSession = { questions: shuffle(pool).slice(0, Math.min(count, pool.length)), index: 0, results: [], answered: false };
        renderDrillQuestion();
      });
    } else if (goldenTab === 'ref') {
      root.innerHTML = `
        ${tabsHtml}
        <div class="panel-card" style="padding:14px;">
          <div class="phase-tabs" id="goldenRefPills" style="margin-bottom:10px;padding-bottom:2px;">
            <button class="tab-pill ${goldenRefSub === 'conj' ? 'active' : ''}" data-rsub="conj">Bağlaç Tablosu (${guides.conjunctions.length})</button>
            <button class="tab-pill ${goldenRefSub === 'prep' ? 'active' : ''}" data-rsub="prep">Edat Kalıpları (${guides.prepositions.length})</button>
            <button class="tab-pill ${goldenRefSub === 'pv' ? 'active' : ''}" data-rsub="pv">Phrasal Verbs (${guides.phrasalVerbs.length})</button>
          </div>
          <input type="search" id="refSearchInput" class="text-input" placeholder="Kelime, bağlaç veya Türkçe anlam ara (örn. despite, vulnerable, ward off)..." />
        </div>
        <div id="refListRoot"></div>
      `;
      const renderRefList = (query = '') => {
        const q = query.trim().toLowerCase();
        const box = document.getElementById('refListRoot');
        if (goldenRefSub === 'conj') {
          const items = guides.conjunctions.filter(g => !q || JSON.stringify(g).toLowerCase().includes(q));
          box.innerHTML = items.map(g => `
            <div class="guide-card">
              <strong style="font-size:1rem;">${esc(g.group)}</strong>
              <p class="muted small" style="margin:4px 0 8px;">${esc(g.rule)}</p>
              <div class="guide-cols">
                <div class="guide-col-box">
                  <h4>+ Cümle (Özne + Fiil)</h4>
                  <ul>${(g.clauseItems || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
                </div>
                <div class="guide-col-box">
                  <h4>+ İsim / V-ing Öbeği</h4>
                  <ul>${(g.nounItems || []).length ? g.nounItems.map(x => `<li>${esc(x)}</li>`).join('') : '<li class="muted">Bu grupta genellikle tam cümle kullanılır.</li>'}</ul>
                </div>
              </div>
              <div class="guide-tip">⚠️ <strong>Sınav Tuzağı:</strong> ${esc(g.tip)}</div>
            </div>
          `).join('') || '<div class="panel-card muted">Sonuç bulunamadı.</div>';
        } else if (goldenRefSub === 'prep') {
          const items = guides.prepositions.filter(p => !q || `${p.phrase} ${p.tr} ${p.example}`.toLowerCase().includes(q));
          box.innerHTML = `<div class="ref-list">${items.map(p => `
            <div class="ref-item">
              <strong>${esc(p.phrase)}</strong>
              <span class="ref-tr">${esc(p.tr)}</span>
              <span class="ref-ex">"${esc(p.example)}"</span>
            </div>
          `).join('')}</div>`;
        } else {
          const items = guides.phrasalVerbs.filter(p => !q || `${p.pv} ${p.tr} ${p.syn} ${p.example}`.toLowerCase().includes(q));
          box.innerHTML = `<div class="ref-list">${items.map(p => `
            <div class="ref-item">
              <strong>${esc(p.pv)}</strong> <small class="muted">(${esc(p.syn)})</small>
              <span class="ref-tr">${esc(p.tr)}</span>
              <span class="ref-ex">"${esc(p.example)}"</span>
            </div>
          `).join('')}</div>`;
        }
      };
      renderRefList();
      document.getElementById('refSearchInput').addEventListener('input', e => renderRefList(e.target.value));
      root.querySelectorAll('#goldenRefPills .tab-pill').forEach(b => {
        b.addEventListener('click', () => { goldenRefSub = b.dataset.rsub; renderGoldenHub(); });
      });
    } else {
      root.innerHTML = `
        ${tabsHtml}
        <div class="panel-card">
          <span class="eyebrow">ÖSYM YDS 70+ ÇÖZÜM ALGORİTMALARI</span>
          <h2 class="section-title">12 Resmi Soru Türü İçin Altın Taktikler</h2>
          <p class="muted small">Sınavdan önce her soru türünün 30 saniyelik eleme tekniğini ve en sık düşülen ÖSYM tuzağını oku.</p>
        </div>
        ${guides.tactics.map((t, idx) => `
          <div class="guide-card">
            <div class="day-card-top" style="margin-bottom:6px;">
              <strong style="font-size:0.98rem;">${idx + 1}. ${esc(t.type)}</strong>
              <span class="badge badge-indigo">${esc(t.weight)}</span>
            </div>
            <ol style="margin:6px 0 8px;padding-left:20px;font-size:0.86rem;line-height:1.6;">
              ${(t.steps || []).map(st => `<li>${esc(st)}</li>`).join('')}
            </ol>
            <div class="guide-tip">⚠️ <strong>En Büyük ÖSYM Tuzağı:</strong> ${esc(t.trap)}</div>
          </div>
        `).join('')}
      `;
    }

    root.querySelectorAll('#goldenTabs .tab-pill').forEach(b => {
      b.addEventListener('click', () => { goldenTab = b.dataset.gtab; renderGoldenHub(); });
    });
  }

  function renderDrillQuestion() {
    const root = document.getElementById('goldenRoot');
    const ds = drillSession;
    if (!ds || ds.index >= ds.questions.length) {
      const okCount = ds.results.filter(r => r.ok).length;
      const tot = ds.results.length;
      const pct = tot ? Math.round((okCount / tot) * 100) : 0;
      const wrongCount = tot - okCount;
      root.innerHTML = `
        <div class="panel-card" style="text-align:center;">
          <span class="eyebrow">ALTIN 3'LÜ MATKAP KARNESİ</span>
          <h2 style="font-size:2rem;margin:6px 0;">${okCount} / ${tot} <span style="font-size:1.1rem;color:var(--text-muted);">(%${pct})</span></h2>
          <p class="muted">${wrongCount > 0 ? `📕 ${wrongCount} yanlış soru Hata Defterine eklendi.` : 'Kusursuz! Tüm soruları doğru yaptın 🎉'}</p>
          <div class="btn-row" style="justify-content:center;margin-top:14px;">
            <button class="btn btn-primary" id="btnDrillAgain">Yeni Matkap Başlat</button>
            ${wrongCount > 0 ? '<button class="btn btn-warn" id="btnDrillMistakes">📕 Yanlışları Tekrarla</button>' : ''}
          </div>
        </div>
      `;
      document.getElementById('btnDrillAgain').addEventListener('click', () => renderGoldenHub());
      const bm = document.getElementById('btnDrillMistakes');
      if (bm) bm.addEventListener('click', () => openMistakesView());
      return;
    }

    const q = ds.questions[ds.index];
    const pct = Math.round((ds.index / ds.questions.length) * 100);
    root.innerHTML = `
      <div class="quiz-question-card">
        <div class="quiz-progress-head">
          <span>Soru ${ds.index + 1} / ${ds.questions.length}</span>
          <div class="btn-row" style="gap:5px;">
            <span class="badge badge-primary">${esc(q.category)}</span>
            <span class="badge badge-neutral">${esc(q.band)}</span>
          </div>
        </div>
        <div class="progress-bar-track" style="height:6px;margin-bottom:16px;">
          <div class="progress-bar-fill" style="width:${pct}%"></div>
        </div>
        <p class="q-stem">${esc(q.stem)}</p>
        <div class="options-list">
          ${['A', 'B', 'C', 'D', 'E'].map(L => `
            <button class="opt-btn" data-opt="${L}">
              <span class="opt-letter">${L}</span>
              <span>${esc(q.options[L])}</span>
            </button>
          `).join('')}
        </div>
        <div id="drillFbArea"></div>
      </div>
    `;

    root.querySelectorAll('.opt-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (ds.answered) return;
        ds.answered = true;
        const chosen = btn.dataset.opt;
        const ok = chosen === q.answer;
        recordStudyToday();
        state.drillStats.total = (state.drillStats.total || 0) + 1;
        if (ok) {
          state.drillStats.correct = (state.drillStats.correct || 0) + 1;
          clearMistake(q.id);
        } else {
          addMistake({
            id: q.id,
            source: `Altın 3'lü (${q.band})`,
            type: `${q.category} · ${q.topic}`,
            context: '',
            stem: q.stem,
            options: q.options,
            answer: q.answer,
            explanation: q.explanation
          });
        }
        const mapType = q.category === 'Phrasal Verb' ? 'Kelime Bilgisi' : 'Bağlaç & Edat';
        if (!state.miniTypeStats[mapType]) state.miniTypeStats[mapType] = { correct: 0, total: 0 };
        state.miniTypeStats[mapType].total++;
        if (ok) state.miniTypeStats[mapType].correct++;
        saveState();
        ds.results.push({ q, chosen, ok });

        root.querySelectorAll('.opt-btn').forEach(b => {
          b.disabled = true;
          if (b.dataset.opt === q.answer) b.classList.add('correct');
          else if (b.dataset.opt === chosen && !ok) b.classList.add('wrong');
        });
        document.getElementById('drillFbArea').innerHTML = `
          <div class="feedback-box ${ok ? 'ok' : 'bad'}">
            <strong>${ok ? '✓ Doğru!' : `✕ Yanlış — Doğru Cevap: ${q.answer}`}</strong> (${esc(q.topic)})<br/>
            ${esc(q.explanation)}
          </div>
          <div class="btn-row" style="margin-top:12px;justify-content:flex-end;">
            <button class="btn btn-primary" id="btnNextDrill">${ds.index + 1 < ds.questions.length ? 'Sonraki Soru →' : 'Sonucu Gör →'}</button>
          </div>
        `;
        document.getElementById('btnNextDrill').addEventListener('click', () => {
          ds.index++;
          ds.answered = false;
          renderDrillQuestion();
        });
      });
    });
  }

  /* =========================================================================
     TOP MODULE 4: MISTAKE NOTEBOOK ("YANLIŞLARIM / HATA DEFTERİ")
     ========================================================================= */
  function openMistakesView() {
    showView('viewMistakes');
    mistakeSession = null;
    renderMistakesHub();
  }

  function renderMistakesHub() {
    const root = document.getElementById('mistakesRoot');
    const list = Object.values(state.mistakeBank || {}).sort((a, b) => (b.wrongCount - a.wrongCount) || (b.lastMissed - a.lastMissed));

    if (!list.length) {
      root.innerHTML = `
        <div class="panel-card" style="text-align:center;padding:30px 18px;">
          <div style="font-size:2.2rem;margin-bottom:8px;">🎉</div>
          <h2 class="section-title">Hata Defterin Tertemiz!</h2>
          <p class="muted" style="margin:6px auto 16px;max-width:440px;">Parça okuma sorularında, Altın 3'lü Matkapta, Mini-YDS veya Büyük Denemelerde yanlış yaptığın her soru otomatik olarak burada birikir ve tekrar çözmeni bekler.</p>
          <p class="muted small">Bugüne kadar düzeltilen toplam hata: <strong>${state.clearedMistakes || 0}</strong></p>
          <div class="btn-row" style="justify-content:center;margin-top:14px;">
            <button class="btn btn-primary btn-sm" id="btnMGoDrill">⚡ Altın 3'lü Matkap Çöz</button>
            <button class="btn btn-indigo btn-sm" id="btnMGoExam">🎯 Mini-YDS Çöz</button>
          </div>
        </div>
      `;
      document.getElementById('btnMGoDrill').addEventListener('click', () => openGoldenView('drill'));
      document.getElementById('btnMGoExam').addEventListener('click', () => openMiniYdsView('mini'));
      return;
    }

    root.innerHTML = `
      <div class="panel-card">
        <span class="eyebrow">AKILLI HATA TEKRAR SİSTEMİ</span>
        <h2 class="section-title">${list.length} Yanlış Soru Tekrar Bekliyor</h2>
        <p class="muted small" style="margin-top:4px;">Bir soruyu bu testte doğru çözdüğünde defterden otomatik silinir; tekrar yanlış yaparsan en üstte kalır. (Düzeltilen toplam hata: <strong>${state.clearedMistakes || 0}</strong>)</p>
        <div class="btn-row" style="margin-top:12px;">
          <button class="btn btn-primary" id="btnStartMistakeQuiz">▶ Yanlışlarımı Tekrar Çöz (${Math.min(15, list.length)} Soru)</button>
        </div>
      </div>

      <div class="panel-card">
        <h3 class="section-title" style="font-size:1rem;margin-bottom:10px;">Bekleyen Yanlış Sorular</h3>
        ${list.map(m => `
          <div class="feedback-box" style="margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <span class="badge badge-danger">${esc(m.type)} · ${m.wrongCount}× yanlış</span>
              <span class="muted" style="font-size:0.75rem;">${esc(m.source)}</span>
            </div>
            <p style="margin:4px 0;font-family:var(--font-serif);">${esc(m.stem)}</p>
            <div class="btn-row" style="justify-content:space-between;margin-top:8px;">
              <small class="muted">Doğru: <strong>${esc(m.answer)}</strong> · ${esc((m.options || {})[m.answer] || '')}</small>
              <button class="btn btn-outline btn-sm btn-clear-m" data-mid="${esc(m.id)}">✓ Öğrendim, Kaldır</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    document.getElementById('btnStartMistakeQuiz').addEventListener('click', () => {
      mistakeSession = { questions: list.slice(0, 15), index: 0, cleared: 0, stillWrong: 0, answered: false };
      renderMistakeQuestion();
    });

    root.querySelectorAll('.btn-clear-m').forEach(btn => {
      btn.addEventListener('click', () => {
        clearMistake(btn.dataset.mid);
        saveState();
        showToast('Soru hata defterinden kaldırıldı ✓');
        renderMistakesHub();
      });
    });
  }

  function renderMistakeQuestion() {
    const root = document.getElementById('mistakesRoot');
    const ms = mistakeSession;
    if (!ms || ms.index >= ms.questions.length) {
      root.innerHTML = `
        <div class="panel-card" style="text-align:center;">
          <span class="eyebrow">HATA TEKRARI SONUCU</span>
          <h2 style="font-size:1.8rem;margin:6px 0;">${ms.cleared} Hata Düzeltildi ✓</h2>
          <p class="muted">${ms.stillWrong === 0 ? 'Harika! Bu turdaki tüm yanlışlarını tamamen düzelttin 🎉' : `${ms.stillWrong} soru hâlâ defterde bekliyor — yarın tekrar çözerek pekiştir.`}</p>
          <div class="btn-row" style="justify-content:center;margin-top:14px;">
            <button class="btn btn-primary" id="btnMistakeHubBack">Hata Defterine Dön</button>
          </div>
        </div>
      `;
      document.getElementById('btnMistakeHubBack').addEventListener('click', () => renderMistakesHub());
      return;
    }

    const q = ms.questions[ms.index];
    const pct = Math.round((ms.index / ms.questions.length) * 100);
    root.innerHTML = `
      <div class="quiz-question-card">
        <div class="quiz-progress-head">
          <span>Tekrar ${ms.index + 1} / ${ms.questions.length}</span>
          <div class="btn-row" style="gap:5px;">
            <span class="badge badge-danger">${esc(q.type)}</span>
            <span class="badge badge-neutral">${esc(q.source)}</span>
          </div>
        </div>
        <div class="progress-bar-track" style="height:6px;margin-bottom:14px;">
          <div class="progress-bar-fill" style="width:${pct}%"></div>
        </div>
        ${q.context ? `<div class="q-context">${esc(q.context)}</div>` : ''}
        <p class="q-stem">${esc(q.stem)}</p>
        <div class="options-list">
          ${['A', 'B', 'C', 'D', 'E'].map(L => `
            <button class="opt-btn" data-opt="${L}">
              <span class="opt-letter">${L}</span>
              <span>${esc((q.options || {})[L] || '')}</span>
            </button>
          `).join('')}
        </div>
        <div id="mistakeFbArea"></div>
      </div>
    `;

    root.querySelectorAll('.opt-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (ms.answered) return;
        ms.answered = true;
        const chosen = btn.dataset.opt;
        const ok = chosen === q.answer;
        recordStudyToday();
        if (ok) {
          clearMistake(q.id);
          ms.cleared++;
        } else {
          addMistake(q);
          ms.stillWrong++;
        }
        saveState();

        root.querySelectorAll('.opt-btn').forEach(b => {
          b.disabled = true;
          if (b.dataset.opt === q.answer) b.classList.add('correct');
          else if (b.dataset.opt === chosen && !ok) b.classList.add('wrong');
        });
        document.getElementById('mistakeFbArea').innerHTML = `
          <div class="feedback-box ${ok ? 'ok' : 'bad'}">
            <strong>${ok ? '✓ Düzeltildi! Hata defterinden silindi.' : `✕ Hâlâ Yanlış — Doğru Cevap: ${q.answer}`}</strong><br/>
            ${esc(q.explanation)}
          </div>
          <div class="btn-row" style="margin-top:12px;justify-content:flex-end;">
            <button class="btn btn-primary" id="btnNextMistake">${ms.index + 1 < ms.questions.length ? 'Sonraki →' : 'Özeti Gör →'}</button>
          </div>
        `;
        document.getElementById('btnNextMistake').addEventListener('click', () => {
          ms.index++;
          ms.answered = false;
          renderMistakeQuestion();
        });
      });
    });
  }

  /* =========================================================================
     ENCRYPTED GIT REPO SYNC, PHONE PAIRING, LOCK SCREEN & LOCAL BACKUP
     ========================================================================= */
  function loadGhConfig() {
    const detected = window.YdsGitSync ? window.YdsGitSync.detectGitHubPagesRepo() : { owner: '', repo: '' };
    const defaults = {
      owner: detected.owner || '',
      repo: detected.repo || '',
      branch: 'main',
      filePath: 'progress/yds-progress.enc.json',
      token: '',
      rememberPass: true,
      savedPass: '',
      autoSync: false,
      lockOnStart: false,
      lockVerifier: null,
      lastSyncedAt: 0
    };
    try {
      const saved = JSON.parse(localStorage.getItem(GH_CONFIG_KEY) || '{}');
      return {
        ...defaults,
        ...saved,
        owner: saved.owner || defaults.owner,
        repo: saved.repo || defaults.repo,
        branch: saved.branch || 'main',
        filePath: saved.filePath || 'progress/yds-progress.enc.json'
      };
    } catch {
      return defaults;
    }
  }

  function saveGhConfig(cfg) {
    localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(cfg));
  }

  function getActivePassphrase(cfg) {
    const input = document.getElementById('ghPassInput');
    if (input && input.value.trim()) return input.value.trim();
    if (sessionPassphrase) return sessionPassphrase;
    if (cfg && cfg.rememberPass && cfg.savedPass) return cfg.savedPass;
    return '';
  }

  function setSyncDot(status) {
    const dot = document.getElementById('syncDotIndicator');
    if (!dot) return;
    dot.className = 'sync-indicator' + (status ? ` ${status}` : '');
  }

  function readModalGhConfig() {
    const prev = loadGhConfig();
    const pass = document.getElementById('ghPassInput').value.trim();
    const rememberPass = document.getElementById('chkRememberPass').checked;
    if (pass) sessionPassphrase = pass;
    const cfg = {
      ...prev,
      owner: document.getElementById('ghOwnerInput').value.trim(),
      repo: document.getElementById('ghRepoInput').value.trim(),
      branch: document.getElementById('ghBranchInput').value.trim() || 'main',
      filePath: window.YdsGitSync.sanitizePath(document.getElementById('ghPathInput').value.trim()),
      token: document.getElementById('ghTokenInput').value.trim(),
      autoSync: document.getElementById('chkAutoSync').checked,
      rememberPass,
      savedPass: rememberPass ? (pass || prev.savedPass || '') : '',
      lockOnStart: document.getElementById('chkLockOnStart').checked
    };
    saveGhConfig(cfg);
    return { cfg, pass: pass || getActivePassphrase(cfg) };
  }

  async function syncLockVerifierIfNeeded(cfg, pass) {
    if (cfg.lockOnStart && pass && pass.length >= 4 && window.YdsCrypto.isSupported()) {
      cfg.lockVerifier = await window.YdsCrypto.hashVerifier(pass);
      saveGhConfig(cfg);
    } else if (!cfg.lockOnStart && cfg.lockVerifier) {
      cfg.lockVerifier = null;
      saveGhConfig(cfg);
    }
  }

  function scheduleAutoGitPush() {
    const cfg = loadGhConfig();
    const pass = getActivePassphrase(cfg);
    if (!cfg.autoSync || !cfg.owner || !cfg.repo || !cfg.token || !pass || !window.YdsCrypto.isSupported()) return;
    setSyncDot('syncing');
    clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(async () => {
      try {
        await window.YdsGitSync.pushEncryptedState(cfg, pass, state);
        cfg.lastSyncedAt = Date.now();
        saveGhConfig(cfg);
        setSyncDot('synced');
      } catch (e) {
        console.warn('Auto Git sync failed:', e);
        setSyncDot('error');
      }
    }, 4000);
  }

  async function tryStartupAutoPull() {
    const cfg = loadGhConfig();
    const pass = getActivePassphrase(cfg);
    if (!cfg.autoSync || !cfg.owner || !cfg.repo || !pass || !window.YdsCrypto.isSupported()) {
      if (cfg.lastSyncedAt) setSyncDot('synced');
      return;
    }
    setSyncDot('syncing');
    try {
      const res = await window.YdsGitSync.pullEncryptedState(cfg, pass);
      if (res && res.state && (res.state.lastUpdated || 0) > (state.lastUpdated || 0)) {
        state = { ...structuredClone(DEFAULT_STATE), ...res.state };
        saveState(true);
        applyTheme();
        renderDaysGrid();
        showToast('Git\'teki güncel şifreli ilerleme yüklendi 🔒');
      }
      setSyncDot('synced');
    } catch {
      setSyncDot(cfg.lastSyncedAt ? 'synced' : '');
    }
  }

  function switchSyncTab(tabName) {
    document.querySelectorAll('#syncTabs .tab-pill').forEach(b => {
      b.classList.toggle('active', b.dataset.stab === tabName);
    });
    document.querySelectorAll('.sync-tab-pane').forEach(p => {
      p.classList.toggle('active', p.id === `stab_${tabName}`);
    });
  }

  function updateTokenHint() {
    const input = document.getElementById('ghTokenInput');
    const hint = document.getElementById('ghTokenHint');
    if (!input || !hint) return;
    const raw = input.value;
    const clean = window.YdsGitSync.normalizeToken(raw);
    if (!clean) {
      hint.className = 'token-hint';
      hint.textContent = 'İpucu: Token "github_pat_..." veya "ghp_..." ile başlamalıdır.';
      return;
    }
    const prefix = clean.slice(0, 11);
    if (!/^(github_pat_|ghp_|gho_|ghu_|ghs_)/i.test(clean)) {
      hint.className = 'token-hint bad';
      hint.textContent = `⚠️ Geçersiz format (${clean.length} karakter) — tarayıcı otomatik şifre doldurmuş veya hesap şifresi girilmiş olabilir! ✕ ile temizle.`;
      return;
    }
    if (clean.length > 130) {
      hint.className = 'token-hint warn';
      hint.textContent = `⚠️ Çok uzun (${clean.length} karakter) — üst üste iki kez yapıştırılmış olabilir! ✕ ile temizleyip tek seferde yapıştır.`;
      return;
    }
    hint.className = 'token-hint ok';
    hint.textContent = `✓ Format uygun: ${prefix}... (${clean.length} karakter)`;
  }

  function openSyncModal() {
    const cfg = loadGhConfig();
    document.getElementById('ghOwnerInput').value = cfg.owner || '';
    document.getElementById('ghRepoInput').value = cfg.repo || '';
    document.getElementById('ghBranchInput').value = cfg.branch || 'main';
    document.getElementById('ghPathInput').value = cfg.filePath || 'progress/yds-progress.enc.json';
    const tokEl = document.getElementById('ghTokenInput');
    tokEl.type = 'password';
    tokEl.value = cfg.token || '';
    updateTokenHint();
    document.getElementById('ghPassInput').value = sessionPassphrase || (cfg.rememberPass ? cfg.savedPass : '') || '';
    document.getElementById('chkAutoSync').checked = Boolean(cfg.autoSync);
    document.getElementById('chkRememberPass').checked = cfg.rememberPass !== false;
    document.getElementById('chkLockOnStart').checked = Boolean(cfg.lockOnStart);
    document.getElementById('ghSyncMsg').textContent = '';
    document.getElementById('pairSyncMsg').textContent = '';
    document.getElementById('ghHistoryList').innerHTML = '';

    const last = state.lastUpdated ? new Date(state.lastUpdated).toLocaleString('tr-TR') : 'Henüz kayıt yok';
    const lastGit = cfg.lastSyncedAt ? ` · Son Git: ${new Date(cfg.lastSyncedAt).toLocaleString('tr-TR')}` : '';
    document.getElementById('syncLocalMeta').textContent = `Yerel: ${last}${lastGit} · ${state.completedDays.length}/60 gün, ${Object.keys(state.vocabMemory).length} kelime kaydı.`;

    const modalEl = document.getElementById('syncModalBackdrop');
    modalEl.classList.add('open');
    modalEl.setAttribute('aria-hidden', 'false');
  }

  function closeSyncModal() {
    const modalEl = document.getElementById('syncModalBackdrop');
    modalEl.classList.remove('open');
    modalEl.setAttribute('aria-hidden', 'true');
  }

  async function githubPush() {
    const msgEl = document.getElementById('ghSyncMsg');
    const { cfg, pass } = readModalGhConfig();
    if (!window.YdsCrypto.isSupported()) {
      msgEl.textContent = '⚠️ Web Crypto yalnızca HTTPS (GitHub Pages) veya localhost üzerinde çalışır.';
      return;
    }
    msgEl.textContent = '🔒 AES-256-GCM ile şifrelenip Git\'e commit atılıyor...';
    setSyncDot('syncing');
    try {
      await syncLockVerifierIfNeeded(cfg, pass);
      const res = await window.YdsGitSync.pushEncryptedState(cfg, pass, state);
      cfg.lastSyncedAt = Date.now();
      saveGhConfig(cfg);
      setSyncDot('synced');
      msgEl.textContent = `✓ Şifreli commit atıldı! (${res.commitSha ? res.commitSha.slice(0, 7) : 'OK'}) · Repo public olsa da içerik tamamen şifrelidir.`;
      showToast('Şifreli ilerleme Git\'e kaydedildi 🔒');
    } catch (e) {
      setSyncDot('error');
      msgEl.textContent = `✕ ${e.message}`;
    }
  }

  async function githubPull() {
    const msgEl = document.getElementById('ghSyncMsg');
    const { cfg, pass } = readModalGhConfig();
    if (!window.YdsCrypto.isSupported()) {
      msgEl.textContent = '⚠️ Web Crypto yalnızca HTTPS (GitHub Pages) veya localhost üzerinde çalışır.';
      return;
    }
    msgEl.textContent = '🔓 Git\'ten şifreli dosya indiriliyor ve çözülüyor...';
    setSyncDot('syncing');
    try {
      await syncLockVerifierIfNeeded(cfg, pass);
      const res = await window.YdsGitSync.pullEncryptedState(cfg, pass);
      state = { ...structuredClone(DEFAULT_STATE), ...res.state };
      saveState(true);
      cfg.lastSyncedAt = Date.now();
      saveGhConfig(cfg);
      applyTheme();
      renderDaysGrid();
      setSyncDot('synced');
      msgEl.textContent = `✓ Git\'ten şifresi çözülerek yüklendi! (${state.completedDays.length}/60 gün, ${state.readPassages.length}/300 parça)`;
      showToast('Şifreli ilerleme Git\'ten yüklendi 🔓');
    } catch (e) {
      setSyncDot('error');
      msgEl.textContent = `✕ ${e.message}`;
    }
  }

  async function githubShowHistory() {
    const msgEl = document.getElementById('ghSyncMsg');
    const listEl = document.getElementById('ghHistoryList');
    const { cfg, pass } = readModalGhConfig();
    listEl.innerHTML = '<p class="muted small">Git commit geçmişi yükleniyor...</p>';
    try {
      const commits = await window.YdsGitSync.fetchHistory(cfg, 6);
      if (!commits.length) {
        listEl.innerHTML = '<p class="muted small">Bu dosya için henüz Git commit kaydı bulunamadı.</p>';
        return;
      }
      listEl.innerHTML = commits.map(c => {
        const dt = c.date ? new Date(c.date).toLocaleString('tr-TR') : '';
        return `
          <div class="hist-item">
            <div>
              <code>${esc(c.shortSha)}</code> · <span>${esc(dt)}</span>
              <div class="muted" style="font-size:0.72rem;">${esc(c.message)}</div>
            </div>
            <button class="btn btn-outline btn-sm btn-restore-commit" data-sha="${esc(c.sha)}">Geri Yükle</button>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.btn-restore-commit').forEach(btn => {
        btn.addEventListener('click', async () => {
          const p = pass || getActivePassphrase(cfg);
          if (!p) { msgEl.textContent = '⚠️ Geri yüklemek için şifreleme parolasını girin.'; return; }
          msgEl.textContent = `Commit ${btn.dataset.sha.slice(0, 7)} çözülüyor...`;
          try {
            const restored = await window.YdsGitSync.pullAtCommit(cfg, btn.dataset.sha, p);
            state = { ...structuredClone(DEFAULT_STATE), ...restored };
            saveState(true);
            applyTheme();
            renderDaysGrid();
            msgEl.textContent = `✓ ${btn.dataset.sha.slice(0, 7)} sürümüne başarıyla dönüldü!`;
            showToast('Eski Git kaydı geri yüklendi ✓');
          } catch (err) {
            msgEl.textContent = `✕ ${err.message}`;
          }
        });
      });
    } catch (e) {
      listEl.innerHTML = `<p class="muted small">Hata: ${esc(e.message)}</p>`;
    }
  }

  async function generateSetupCode() {
    const msgEl = document.getElementById('pairSyncMsg');
    const outEl = document.getElementById('setupCodeOutput');
    const { cfg, pass } = readModalGhConfig();
    if (!cfg.owner || !cfg.repo || !cfg.token) {
      msgEl.textContent = '⚠️ Önce "Git Takibi" sekmesine Kullanıcı Adı, Repo Adı ve Token bilgilerini girin.';
      return;
    }
    if (!pass || pass.length < 4) {
      msgEl.textContent = '⚠️ Önce "Git Takibi" sekmesine en az 4 karakterli Şifreleme Parolası girin.';
      return;
    }
    try {
      const code = await window.YdsCrypto.createSetupCode({
        owner: cfg.owner,
        repo: cfg.repo,
        branch: cfg.branch,
        filePath: cfg.filePath,
        token: cfg.token,
        autoSync: true
      }, pass);
      outEl.value = code;
      msgEl.textContent = '✓ Şifreli kurulum kodu üretildi! Kodu kopyalayıp telefona at, parolayı ayrıca söyle.';
    } catch (e) {
      msgEl.textContent = `✕ ${e.message}`;
    }
  }

  async function applySetupCode() {
    const msgEl = document.getElementById('pairSyncMsg');
    const code = document.getElementById('setupCodeInput').value.trim();
    const pass = document.getElementById('setupPassInput').value.trim();
    if (!code || !pass) {
      msgEl.textContent = '⚠️ Lütfen hem şifreli kurulum kodunu hem parolayı girin.';
      return;
    }
    msgEl.textContent = '🔓 Kurulum kodu çözülüyor...';
    try {
      const decoded = await window.YdsCrypto.parseSetupCode(code, pass);
      sessionPassphrase = pass;
      const cfg = {
        ...loadGhConfig(),
        owner: decoded.owner,
        repo: decoded.repo,
        branch: decoded.branch || 'main',
        filePath: decoded.filePath || 'progress/yds-progress.enc.json',
        token: decoded.token || '',
        autoSync: decoded.autoSync !== false,
        rememberPass: true,
        savedPass: pass
      };
      saveGhConfig(cfg);
      document.getElementById('ghOwnerInput').value = cfg.owner;
      document.getElementById('ghRepoInput').value = cfg.repo;
      document.getElementById('ghBranchInput').value = cfg.branch;
      document.getElementById('ghPathInput').value = cfg.filePath;
      document.getElementById('ghTokenInput').value = cfg.token;
      document.getElementById('ghPassInput').value = pass;
      document.getElementById('chkAutoSync').checked = cfg.autoSync;

      // Try pulling latest encrypted progress from Git right away
      try {
        const res = await window.YdsGitSync.pullEncryptedState(cfg, pass);
        state = { ...structuredClone(DEFAULT_STATE), ...res.state };
        saveState(true);
        applyTheme();
        renderDaysGrid();
        cfg.lastSyncedAt = Date.now();
        saveGhConfig(cfg);
        setSyncDot('synced');
        msgEl.textContent = '✓ Cihaz bağlandı ve Git\'teki şifreli ilerleme indirildi!';
      } catch {
        setSyncDot('synced');
        msgEl.textContent = '✓ Cihaz başarıyla bağlandı! (Git\'te henüz ilerleme dosyası yok, ilk çalışmanda otomatik oluşacak.)';
      }
      document.getElementById('setupCodeInput').value = '';
      document.getElementById('setupPassInput').value = '';
      showToast('Şifreli Git takibi telefona bağlandı 🔒');
    } catch (e) {
      msgEl.textContent = `✕ ${e.message}`;
    }
  }

  function setupOpeningLockIfEnabled() {
    const cfg = loadGhConfig();
    if (!cfg.lockOnStart || !cfg.lockVerifier) return;
    const overlay = document.getElementById('lockOverlay');
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');

    const unlock = async () => {
      const p = document.getElementById('lockPassInput').value.trim();
      const errEl = document.getElementById('lockErrMsg');
      if (!p) { errEl.textContent = 'Parola girin.'; return; }
      try {
        const check = await window.YdsCrypto.hashVerifier(p, cfg.lockVerifier.salt);
        if (check.hash === cfg.lockVerifier.hash) {
          sessionPassphrase = p;
          overlay.classList.remove('open');
          overlay.setAttribute('aria-hidden', 'true');
          tryStartupAutoPull();
        } else {
          errEl.textContent = '✕ Parola hatalı.';
        }
      } catch (e) {
        errEl.textContent = `✕ ${e.message}`;
      }
    };

    document.getElementById('btnUnlockApp').addEventListener('click', unlock);
    document.getElementById('lockPassInput').addEventListener('keydown', e => {
      if (e.key === 'Enter') unlock();
    });
  }

  /* ---------- Event Wiring & Boot ---------- */
  function init() {
    applyTheme();
    updateTopAndHomeStats();
    renderDaysGrid();

    // Topbar
    document.getElementById('btnHome').addEventListener('click', () => {
      showView('viewHome');
      renderDaysGrid();
    });
    document.getElementById('btnTheme').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      saveState();
    });
    document.getElementById('btnSyncModal').addEventListener('click', openSyncModal);
    document.getElementById('btnCloseSync').addEventListener('click', closeSyncModal);
    document.getElementById('syncModalBackdrop').addEventListener('click', e => {
      if (e.target.id === 'syncModalBackdrop') closeSyncModal();
    });

    // Home Actions
    document.getElementById('btnResumeDay').addEventListener('click', () => openDay(getNextRecommendedDay()));
    document.getElementById('statForgottenBox').addEventListener('click', () => openVocabView({ mode: 'forgotten' }));

    const openVocabCard = () => openVocabView();
    const vCard = document.getElementById('cardOpenVocab');
    vCard.addEventListener('click', openVocabCard);
    vCard.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openVocabCard(); } });

    const openMiniCard = () => openMiniYdsView('mini');
    const mCard = document.getElementById('cardOpenMiniYds');
    mCard.addEventListener('click', openMiniCard);
    mCard.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMiniCard(); } });

    const openGoldenCard = () => openGoldenView('drill');
    const gCard = document.getElementById('cardOpenGolden');
    gCard.addEventListener('click', openGoldenCard);
    gCard.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openGoldenCard(); } });

    const openMistakesCard = () => openMistakesView();
    const kCard = document.getElementById('cardOpenMistakes');
    kCard.addEventListener('click', openMistakesCard);
    kCard.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMistakesCard(); } });

    const coachTipEl = document.getElementById('homeCoachTip');
    if (coachTipEl) {
      coachTipEl.addEventListener('click', () => { if (typeof coachAction === 'function') coachAction(); });
    }

    // Phase filter tabs
    document.querySelectorAll('#phaseTabs .tab-pill').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('#phaseTabs .tab-pill').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentPhaseFilter = tab.dataset.phase;
        renderDaysGrid();
      });
    });

    // Back buttons
    document.getElementById('btnDayBack').addEventListener('click', () => { showView('viewHome'); renderDaysGrid(); });
    document.getElementById('btnVocabBack').addEventListener('click', () => { showView('viewHome'); renderDaysGrid(); });
    document.getElementById('btnMiniBack').addEventListener('click', () => { showView('viewHome'); renderDaysGrid(); });
    document.getElementById('btnGoldenBack').addEventListener('click', () => { showView('viewHome'); renderDaysGrid(); });
    document.getElementById('btnMistakesBack').addEventListener('click', () => { showView('viewHome'); renderDaysGrid(); });
    document.getElementById('btnPrevDay').addEventListener('click', () => { if (currentDayNum > 1) openDay(currentDayNum - 1); });
    document.getElementById('btnNextDay').addEventListener('click', () => { if (currentDayNum < 60) openDay(currentDayNum + 1); });

    // Word Sheet
    document.getElementById('wsClose').addEventListener('click', closeWordSheet);
    document.getElementById('wordSheetBackdrop').addEventListener('click', e => {
      if (e.target.id === 'wordSheetBackdrop') closeWordSheet();
    });
    document.getElementById('wsMarkForgot').addEventListener('click', () => {
      if (!activeWordKey) return;
      markWordForgotten(activeWordKey.key, false);
      const card = document.getElementById(`card_${activeWordKey.passageId}`);
      if (card) refreshVocabChipState(card, activeWordKey.key);
      showToast(`"${activeWordKey.vObj.word}" unutulanlar testine eklendi ★`);
      closeWordSheet();
    });
    document.getElementById('wsMarkKnown').addEventListener('click', () => {
      if (!activeWordKey) return;
      markWordKnown(activeWordKey.key, false);
      const card = document.getElementById(`card_${activeWordKey.passageId}`);
      if (card) refreshVocabChipState(card, activeWordKey.key);
      showToast(`"${activeWordKey.vObj.word}" biliyorum olarak kaydedildi ✓`);
      closeWordSheet();
    });

    // Sync & Backup actions
    document.querySelectorAll('#syncTabs .tab-pill').forEach(btn => {
      btn.addEventListener('click', () => switchSyncTab(btn.dataset.stab));
    });
    ['chkAutoSync', 'chkRememberPass', 'chkLockOnStart'].forEach(id => {
      document.getElementById(id).addEventListener('change', async () => {
        const { cfg, pass } = readModalGhConfig();
        await syncLockVerifierIfNeeded(cfg, pass);
      });
    });

    document.getElementById('btnGhPush').addEventListener('click', githubPush);
    document.getElementById('btnGhPull').addEventListener('click', githubPull);
    document.getElementById('btnGhTest').addEventListener('click', async () => {
      const msgEl = document.getElementById('ghSyncMsg');
      const { cfg } = readModalGhConfig();
      updateTokenHint();
      msgEl.textContent = '🧪 Token ve repo yetkisi test ediliyor...';
      try {
        const res = await window.YdsGitSync.testConnection(cfg);
        if (res.canPush) {
          msgEl.textContent = `✓ Token GEÇERLİ! ${res.fullName} (branch: ${res.defaultBranch}) için yazma yetkisi aktif. Şimdi "🔒 Şifrele & Git'e Kaydet" diyebilirsin.`;
        } else {
          msgEl.textContent = `⚠️ Token geçerli ama ${res.fullName} için yazma (Contents: Read and write) izni yok! GitHub token ayarından Contents iznini "Read and write" yapın.`;
        }
      } catch (e) {
        msgEl.textContent = `✕ ${e.message}`;
      }
    });
    document.getElementById('ghTokenInput').addEventListener('input', updateTokenHint);
    document.getElementById('btnToggleTokenVis').addEventListener('click', () => {
      const el = document.getElementById('ghTokenInput');
      el.type = el.type === 'password' ? 'text' : 'password';
    });
    document.getElementById('btnClearToken').addEventListener('click', () => {
      const el = document.getElementById('ghTokenInput');
      el.value = '';
      updateTokenHint();
      el.focus();
      showToast('Token kutusu temizlendi — yeni token\'ı yapıştırabilirsin.');
    });
    document.getElementById('btnGhHistory').addEventListener('click', githubShowHistory);
    document.getElementById('btnMakeSetupCode').addEventListener('click', generateSetupCode);
    document.getElementById('btnCopySetupCode').addEventListener('click', async () => {
      const val = document.getElementById('setupCodeOutput').value.trim();
      if (!val) { showToast('Önce şifreli kurulum kodu üretin.'); return; }
      try {
        await navigator.clipboard.writeText(val);
        showToast('Şifreli kurulum kodu kopyalandı 📋');
      } catch {
        showToast('Kopyalama başarısız — kutudan elle seçip kopyalayabilirsin.');
      }
    });
    document.getElementById('btnApplySetupCode').addEventListener('click', applySetupCode);

    document.getElementById('btnExportEncJson').addEventListener('click', async () => {
      const cfg = loadGhConfig();
      const pass = getActivePassphrase(cfg) || prompt('Şifreli yedek için parola girin (en az 4 karakter):');
      if (!pass || pass.length < 4) { showToast('En az 4 karakterli parola gerekli.'); return; }
      try {
        const env = await window.YdsCrypto.encryptObject(state, pass);
        const blob = new Blob([JSON.stringify(env, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `yds-kamp-sifreli-${new Date().toISOString().slice(0, 10)}.enc.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        showToast('Şifreli yedek indirildi 🔒');
      } catch (e) {
        showToast(`Hata: ${e.message}`);
      }
    });

    document.getElementById('btnExportJson').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `yds-kamp-yedek-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('Yedek dosyası indirildi ⬇');
    });

    async function importPossiblyEncryptedJson(parsed) {
      if (parsed && parsed.alg === 'AES-256-GCM' && parsed.ciphertext) {
        const cfg = loadGhConfig();
        const pass = getActivePassphrase(cfg) || prompt('Bu yedek şifreli. Çözmek için parolanı gir:');
        if (!pass) throw new Error('Parola girilmedi.');
        return await window.YdsCrypto.decryptObject(parsed, pass);
      }
      return parsed;
    }

    document.getElementById('inputImportJson').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const rawParsed = JSON.parse(String(reader.result));
          const decrypted = await importPossiblyEncryptedJson(rawParsed);
          state = { ...structuredClone(DEFAULT_STATE), ...decrypted };
          saveState();
          applyTheme();
          renderDaysGrid();
          showToast('Yedek başarıyla yüklendi ✓');
          closeSyncModal();
        } catch (err) {
          showToast(`Yükleme hatası: ${err.message}`);
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('btnCopyCode').addEventListener('click', async () => {
      try {
        const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
        await navigator.clipboard.writeText(encoded);
        showToast('Yedek kodu panoya kopyalandı 📋');
      } catch {
        showToast('Kopyalama başarısız — JSON İndir kullanabilirsin.');
      }
    });

    document.getElementById('btnRestoreCode').addEventListener('click', async () => {
      const raw = document.getElementById('pasteCodeInput').value.trim();
      if (!raw) return;
      try {
        const json = raw.startsWith('{') ? raw : decodeURIComponent(escape(atob(raw)));
        const rawParsed = JSON.parse(json);
        const decrypted = await importPossiblyEncryptedJson(rawParsed);
        state = { ...structuredClone(DEFAULT_STATE), ...decrypted };
        saveState();
        applyTheme();
        renderDaysGrid();
        document.getElementById('pasteCodeInput').value = '';
        showToast('Yedek kodu başarıyla yüklendi ✓');
        closeSyncModal();
      } catch (err) {
        showToast(`Geçersiz yedek: ${err.message}`);
      }
    });

    document.getElementById('btnResetAll').addEventListener('click', () => {
      if (!confirm('Tüm gün ilerlemen, kelime hafızan ve Mini-YDS skorların silinecek. Emin misin?')) return;
      state = structuredClone(DEFAULT_STATE);
      saveState();
      applyTheme();
      renderDaysGrid();
      closeSyncModal();
      showToast('Tüm ilerleme sıfırlandı.');
    });

    // Opening lock screen & background auto-pull from Git
    const cfg = loadGhConfig();
    if (cfg.lockOnStart && cfg.lockVerifier) {
      setupOpeningLockIfEnabled();
    } else {
      tryStartupAutoPull();
    }
  }

  /* ---------- Full-Content Vault Unlock & Boot Flow ---------- */
  let appInitialized = false;

  async function unlockAndDecryptCore(passphrase, remember) {
    await window.YdsVault.unlock(passphrase);
    const [catalog, vocabPool, miniSets] = await Promise.all([
      window.YdsVault.decryptBundle('catalog'),
      window.YdsVault.decryptBundle('vocab_pool'),
      window.YdsVault.decryptBundle('mini_yds')
    ]);
    window.YDS_CATALOG = catalog;
    window.YDS_VOCAB_POOL = vocabPool;
    window.YDS_MINI_SETS = miniSets;
    window.YDS_CHUNKS = {};
    Object.keys(chunkPromises).forEach(k => delete chunkPromises[k]);
    Object.keys(extraBundlePromises).forEach(k => delete extraBundlePromises[k]);
    Object.keys(extraBundles).forEach(k => delete extraBundles[k]);

    if (!sessionPassphrase) sessionPassphrase = passphrase;
    if (remember) {
      try { localStorage.setItem(VAULT_PASS_KEY, passphrase); } catch { /* ignore */ }
    } else {
      try { localStorage.removeItem(VAULT_PASS_KEY); } catch { /* ignore */ }
    }

    document.body.classList.remove('vault-locked');
    const gate = document.getElementById('gateScreen');
    if (gate) gate.setAttribute('aria-hidden', 'true');
    const lockBtn = document.getElementById('btnLockVault');
    if (lockBtn) lockBtn.style.display = 'inline-flex';

    if (!appInitialized) {
      appInitialized = true;
      init();
    } else {
      updateTopAndHomeStats();
      renderDaysGrid();
      showView('viewHome');
    }
  }

  function lockVaultNow() {
    window.YdsVault.lock();
    try { localStorage.removeItem(VAULT_PASS_KEY); } catch { /* ignore */ }
    window.YDS_CATALOG = [];
    window.YDS_VOCAB_POOL = [];
    window.YDS_MINI_SETS = [];
    window.YDS_CHUNKS = {};
    Object.keys(chunkPromises).forEach(k => delete chunkPromises[k]);
    Object.keys(extraBundlePromises).forEach(k => delete extraBundlePromises[k]);
    Object.keys(extraBundles).forEach(k => delete extraBundles[k]);
    document.body.classList.add('vault-locked');
    const gate = document.getElementById('gateScreen');
    if (gate) gate.setAttribute('aria-hidden', 'false');
    const inp = document.getElementById('gatePassInput');
    if (inp) { inp.value = ''; inp.focus(); }
    const err = document.getElementById('gateErrMsg');
    if (err) err.textContent = '';
  }

  async function bootApp() {
    applyTheme();

    // If unencrypted mode (fallback), unlock immediately
    if (!window.YdsVault || !window.YdsVault.isVaultMode()) {
      document.body.classList.remove('vault-locked');
      appInitialized = true;
      init();
      return;
    }

    // Wire Entrance Gate UI
    const passInput = document.getElementById('gatePassInput');
    const errEl = document.getElementById('gateErrMsg');
    const btnUnlock = document.getElementById('btnGateUnlock');
    const chkRemember = document.getElementById('chkGateRemember');

    document.getElementById('btnGateToggleVis').addEventListener('click', () => {
      passInput.type = passInput.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('btnLockVault').addEventListener('click', () => {
      lockVaultNow();
      showToast('Uygulama kilitlendi 🔒');
    });

    async function handleGateSubmit() {
      const pass = passInput.value.trim();
      if (!pass) {
        errEl.textContent = '⚠️ Lütfen giriş şifresini girin.';
        return;
      }
      btnUnlock.disabled = true;
      btnUnlock.textContent = '🔓 Şifre çözülüyor...';
      errEl.textContent = '';
      try {
        await unlockAndDecryptCore(pass, chkRemember.checked);
      } catch (e) {
        errEl.textContent = `✕ ${e.message}`;
      } finally {
        btnUnlock.disabled = false;
        btnUnlock.textContent = '🔓 Şifreyi Çöz ve Giriş Yap';
      }
    }

    btnUnlock.addEventListener('click', handleGateSubmit);
    passInput.addEventListener('keydown', e => { if (e.key === 'Enter') handleGateSubmit(); });

    // Auto-unlock on trusted remembered device
    const savedPass = localStorage.getItem(VAULT_PASS_KEY);
    if (savedPass) {
      btnUnlock.disabled = true;
      btnUnlock.textContent = '🔓 Oturum açılıyor...';
      try {
        await unlockAndDecryptCore(savedPass, true);
        return;
      } catch {
        localStorage.removeItem(VAULT_PASS_KEY);
      } finally {
        btnUnlock.disabled = false;
        btnUnlock.textContent = '🔓 Şifreyi Çöz ve Giriş Yap';
      }
    }

    // Stay cleanly on Entrance Gate
    passInput.focus();
  }

  document.addEventListener('DOMContentLoaded', bootApp);
})();
