(() => {
  'use strict';

  const GAME_DURATION_MS = 30000;
  const BASE_ROUND_MS = 3000;
  const MIN_ROUND_MS = 950;
  const MAX_SPEED_MULTIPLIER = 3.0;
  const HIGH_SCORE_KEY = 'color_rush_high_score_v1';

  // High-contrast neon palette with explicit close-pair exclusions
  // so 4 buttons in any round remain visually unmistakable.
  const PALETTE = [
    { name: 'RED', hex: '#FF2A5F', glow: 'rgba(255, 42, 95, 0.58)', avoid: ['ORANGE', 'PINK'] },
    { name: 'BLUE', hex: '#2979FF', glow: 'rgba(41, 121, 255, 0.58)', avoid: ['CYAN'] },
    { name: 'GREEN', hex: '#00E676', glow: 'rgba(0, 230, 118, 0.55)', avoid: [] },
    { name: 'YELLOW', hex: '#FFE600', glow: 'rgba(255, 230, 0, 0.55)', avoid: [] },
    { name: 'PURPLE', hex: '#A855F7', glow: 'rgba(168, 85, 247, 0.58)', avoid: ['PINK'] },
    { name: 'ORANGE', hex: '#FF7A00', glow: 'rgba(255, 122, 0, 0.58)', avoid: ['RED'] },
    { name: 'PINK', hex: '#FF3EDB', glow: 'rgba(255, 62, 219, 0.58)', avoid: ['PURPLE', 'RED'] },
    { name: 'CYAN', hex: '#00F0FF', glow: 'rgba(0, 240, 255, 0.58)', avoid: ['BLUE'] },
  ];

  // === DOM Elements ===
  const screens = {
    start: document.getElementById('screen-start'),
    game: document.getElementById('screen-game'),
    gameover: document.getElementById('screen-gameover'),
  };

  const els = {
    hudBestGlobal: document.getElementById('hud-best-global'),
    soundToggle: document.getElementById('sound-toggle'),
    iconSoundOn: document.getElementById('icon-sound-on'),
    iconSoundOff: document.getElementById('icon-sound-off'),
    btnStart: document.getElementById('btn-start'),
    btnPlayAgain: document.getElementById('btn-play-again'),
    btnHome: document.getElementById('btn-home'),

    hudScore: document.getElementById('hud-score'),
    hudTime: document.getElementById('hud-time'),
    hudTimerBox: document.getElementById('hud-timer-box'),
    mainTimeBar: document.getElementById('main-time-bar'),
    hudSpeed: document.getElementById('hud-speed'),
    streakBadge: document.getElementById('streak-badge'),
    hudStreak: document.getElementById('hud-streak'),
    feedbackToast: document.getElementById('feedback-toast'),
    gameStage: document.getElementById('game-stage'),
    colorPrompt: document.getElementById('color-prompt'),
    roundTimeBar: document.getElementById('round-time-bar'),
    colorButtons: Array.from(document.querySelectorAll('.color-btn')),

    newRecordBanner: document.getElementById('new-record-banner'),
    rankLabel: document.getElementById('rank-label'),
    finalScore: document.getElementById('final-score'),
    finalBest: document.getElementById('final-best'),
    finalAccuracy: document.getElementById('final-accuracy'),
    finalStreak: document.getElementById('final-streak'),
    finalSpeed: document.getElementById('final-speed'),
    particleCanvas: document.getElementById('particle-canvas'),
  };

  const sound = new window.SoundEngine();

  // === Particle Engine ===
  const particles = [];
  const ctx = els.particleCanvas.getContext('2d');

  function resizeCanvas() {
    els.particleCanvas.width = window.innerWidth;
    els.particleCanvas.height = window.innerHeight;
  }

  function spawnParticles(x, y, color, count = 18) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 2.5 + Math.random() * 5.5;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1,
        size: 3 + Math.random() * 4,
        color,
        alpha: 1,
        decay: 0.022 + Math.random() * 0.018,
      });
    }
  }

  function spawnCelebrationBurst() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const colors = ['#00F0FF', '#FF3EDB', '#FFE600', '#00E676'];
    for (let i = 0; i < 4; i++) {
      setTimeout(() => {
        spawnParticles(
          w * (0.2 + Math.random() * 0.6),
          h * (0.25 + Math.random() * 0.35),
          colors[i % colors.length],
          24
        );
      }, i * 140);
    }
  }

  function renderParticles() {
    ctx.clearRect(0, 0, els.particleCanvas.width, els.particleCanvas.height);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.14;
      p.alpha -= p.decay;

      if (p.alpha <= 0) {
        particles.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.shadowBlur = 10;
      ctx.shadowColor = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    requestAnimationFrame(renderParticles);
  }

  // === High Score Storage ===
  let memoryBestScore = 0;

  function loadHighScore() {
    try {
      const saved = parseInt(localStorage.getItem(HIGH_SCORE_KEY) || '0', 10);
      memoryBestScore = Number.isFinite(saved) && saved >= 0 ? saved : 0;
    } catch {
      // Fallback to in-memory score
    }
    return memoryBestScore;
  }

  function saveHighScore(value) {
    memoryBestScore = value;
    try {
      localStorage.setItem(HIGH_SCORE_KEY, String(value));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  // === Game State ===
  const state = {
    phase: 'start', // 'start' | 'playing' | 'gameover'
    score: 0,
    bestScore: loadHighScore(),
    streak: 0,
    maxStreak: 0,
    attempts: 0,
    correctHits: 0,
    speedMultiplier: 1.0,
    peakSpeed: 1.0,

    gameStartTime: 0,
    roundStartTime: 0,
    roundDurationMs: BASE_ROUND_MS,
    lastUrgentSecond: null,
    rafId: null,
    toastTimeoutId: null,

    targetColor: null,
    lastTargetName: null,
    buttonColors: [],
    inputLocked: false,
  };

  function showScreen(name) {
    Object.entries(screens).forEach(([key, node]) => {
      if (key === name) {
        node.classList.remove('hidden');
        node.classList.add('active');
      } else {
        node.classList.add('hidden');
        node.classList.remove('active');
      }
    });
    state.phase = name === 'game' ? 'playing' : name;
  }

  function updateSoundUI() {
    const muted = sound.isMuted();
    els.soundToggle.setAttribute('aria-pressed', String(muted));
    els.iconSoundOn.classList.toggle('hidden', muted);
    els.iconSoundOff.classList.toggle('hidden', !muted);
  }

  function updateBestUI() {
    els.hudBestGlobal.textContent = String(state.bestScore);
  }

  function showFeedback(text, isGood) {
    clearTimeout(state.toastTimeoutId);
    els.feedbackToast.textContent = text;
    els.feedbackToast.className = `feedback-toast show ${isGood ? 'good' : 'bad'}`;
    state.toastTimeoutId = setTimeout(() => {
      els.feedbackToast.classList.remove('show');
    }, 520);
  }

  function spawnFloatingPoint(buttonEl) {
    const rect = buttonEl.getBoundingClientRect();
    const popup = document.createElement('div');
    popup.className = 'float-point';
    popup.textContent = '+1';
    popup.style.left = `${rect.left + rect.width / 2}px`;
    popup.style.top = `${rect.top + rect.height * 0.25}px`;
    document.body.appendChild(popup);
    popup.addEventListener('animationend', () => popup.remove());
  }

  function shuffleArray(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function computeSpeedMultiplier(elapsedMs) {
    // Speed increases gradually from both score AND elapsed game time
    const timeFactor = (elapsedMs / GAME_DURATION_MS) * 0.75;
    const scoreFactor = state.score * 0.075;
    const raw = 1.0 + timeFactor + scoreFactor;
    return Math.min(MAX_SPEED_MULTIPLIER, Math.round(raw * 10) / 10);
  }

  function updateSpeedUI() {
    const elapsedMs = performance.now() - state.gameStartTime;
    state.speedMultiplier = computeSpeedMultiplier(elapsedMs);
    if (state.speedMultiplier > state.peakSpeed) {
      state.peakSpeed = state.speedMultiplier;
    }
    state.roundDurationMs = Math.max(MIN_ROUND_MS, Math.round(BASE_ROUND_MS / state.speedMultiplier));
    els.hudSpeed.textContent = `${state.speedMultiplier.toFixed(1)}x`;

    // Accelerate subtle background glow pulse with speed
    const pulseSec = Math.max(1.2, 4 / state.speedMultiplier);
    document.documentElement.style.setProperty('--pulse-speed', `${pulseSec.toFixed(2)}s`);
  }

  function nextRound() {
    // Pick target color (avoid repeating the exact same color back-to-back)
    const candidates = PALETTE.filter((c) => c.name !== state.lastTargetName);
    const target = candidates[Math.floor(Math.random() * candidates.length)];
    state.targetColor = target;
    state.lastTargetName = target.name;

    // Pick 3 unmistakable distractor colors
    const safeDistractors = PALETTE.filter(
      (c) => c.name !== target.name && !target.avoid.includes(c.name)
    );
    const distractors = shuffleArray(safeDistractors).slice(0, 3);
    state.buttonColors = shuffleArray([target, ...distractors]);

    // Update Prompt with fresh pop animation
    els.colorPrompt.textContent = target.name;
    els.colorPrompt.classList.remove('pop');
    void els.colorPrompt.offsetWidth;
    els.colorPrompt.classList.add('pop');

    // Render 4 colored buttons
    els.colorButtons.forEach((btn, idx) => {
      const colorObj = state.buttonColors[idx];
      btn.style.setProperty('--btn-color', colorObj.hex);
      btn.style.setProperty('--btn-glow', colorObj.glow);
      btn.dataset.color = colorObj.name;
      btn.setAttribute('aria-label', `${colorObj.name} button (key ${idx + 1})`);
      btn.classList.remove('pressed');
    });

    updateSpeedUI();
    state.roundStartTime = performance.now();
    state.inputLocked = false;
  }

  function updateHUD() {
    els.hudScore.textContent = String(state.score);
    if (state.streak >= 2) {
      els.streakBadge.classList.remove('hidden');
      els.hudStreak.textContent = String(state.streak);
    } else {
      els.streakBadge.classList.add('hidden');
    }
  }

  function handleColorChoice(index) {
    if (state.phase !== 'playing' || state.inputLocked) return;
    const btn = els.colorButtons[index];
    const chosen = state.buttonColors[index];
    if (!btn || !chosen) return;

    state.inputLocked = true;
    state.attempts += 1;
    btn.classList.add('pressed');

    if (chosen.name === state.targetColor.name) {
      state.score += 1;
      state.correctHits += 1;
      state.streak += 1;
      if (state.streak > state.maxStreak) {
        state.maxStreak = state.streak;
      }

      if (state.score > state.bestScore) {
        state.bestScore = state.score;
        saveHighScore(state.bestScore);
        updateBestUI();
      }

      sound.playCorrect(state.streak);
      const rect = btn.getBoundingClientRect();
      spawnParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, chosen.hex, 18);
      spawnFloatingPoint(btn);
      showFeedback(state.streak >= 5 ? `NICE! ${state.streak}x` : '+1 MATCH!', true);

      els.gameStage.classList.remove('flash-correct');
      void els.gameStage.offsetWidth;
      els.gameStage.classList.add('flash-correct');

      updateHUD();
      setTimeout(() => {
        if (state.phase === 'playing') nextRound();
      }, 95);
    } else {
      state.streak = 0;
      sound.playWrong();
      showFeedback('WRONG COLOR!', false);

      els.gameStage.classList.remove('shake');
      void els.gameStage.offsetWidth;
      els.gameStage.classList.add('shake');

      updateHUD();
      setTimeout(() => {
        if (state.phase === 'playing') nextRound();
      }, 170);
    }
  }

  function handleRoundTimeout() {
    if (state.phase !== 'playing' || state.inputLocked) return;
    state.inputLocked = true;
    state.attempts += 1;
    state.streak = 0;
    sound.playWrong();
    showFeedback('TOO SLOW!', false);

    els.gameStage.classList.remove('shake');
    void els.gameStage.offsetWidth;
    els.gameStage.classList.add('shake');

    updateHUD();
    setTimeout(() => {
      if (state.phase === 'playing') nextRound();
    }, 150);
  }

  function getRankTitle(score) {
    if (score >= 38) return 'Light-Speed Legend ⚡';
    if (score >= 28) return 'Prism Master 🌈';
    if (score >= 18) return 'Cyber Sprinter 🚀';
    if (score >= 10) return 'Neon Striker ✨';
    return 'Arcade Rookie 🎮';
  }

  function endGame() {
    if (state.phase !== 'playing') return;
    cancelAnimationFrame(state.rafId);
    state.phase = 'gameover';

    const isNewRecord = state.score > 0 && state.score >= state.bestScore && state.score > state.previousBest;
    if (state.score > state.bestScore) {
      state.bestScore = state.score;
      saveHighScore(state.bestScore);
      updateBestUI();
    }

    const accuracy = state.attempts > 0 ? Math.round((state.correctHits / state.attempts) * 100) : 0;

    els.finalScore.textContent = String(state.score);
    els.finalBest.textContent = String(state.bestScore);
    els.finalAccuracy.textContent = `${accuracy}%`;
    els.finalStreak.textContent = String(state.maxStreak);
    els.finalSpeed.textContent = `${state.peakSpeed.toFixed(1)}x`;
    els.rankLabel.textContent = getRankTitle(state.score);
    els.newRecordBanner.classList.toggle('hidden', !isNewRecord);

    sound.playGameOver(isNewRecord);
    if (isNewRecord) {
      spawnCelebrationBurst();
    }

    els.hudTimerBox.classList.remove('urgent');
    document.documentElement.style.setProperty('--pulse-speed', '4s');
    showScreen('gameover');
  }

  function gameLoop(now) {
    if (state.phase !== 'playing') return;

    const elapsedGameMs = now - state.gameStartTime;
    const remainingGameMs = Math.max(0, GAME_DURATION_MS - elapsedGameMs);
    const remainingSec = remainingGameMs / 1000;

    els.hudTime.textContent = remainingSec.toFixed(1);
    const mainPct = (remainingGameMs / GAME_DURATION_MS) * 100;
    els.mainTimeBar.style.width = `${mainPct}%`;

    // Final 5 seconds urgency cue
    if (remainingSec <= 5.0 && remainingGameMs > 0) {
      els.hudTimerBox.classList.add('urgent');
      const wholeSec = Math.ceil(remainingSec);
      if (wholeSec !== state.lastUrgentSecond) {
        state.lastUrgentSecond = wholeSec;
        sound.playTick();
      }
    }

    if (remainingGameMs <= 0) {
      endGame();
      return;
    }

    // Per-round shrinking timer bar
    if (!state.inputLocked) {
      const elapsedRoundMs = now - state.roundStartTime;
      const remainingRoundRatio = Math.max(0, 1 - elapsedRoundMs / state.roundDurationMs);
      els.roundTimeBar.style.transform = `scaleX(${remainingRoundRatio})`;

      if (elapsedRoundMs >= state.roundDurationMs) {
        handleRoundTimeout();
      }
    }

    state.rafId = requestAnimationFrame(gameLoop);
  }

  function startGame() {
    cancelAnimationFrame(state.rafId);

    state.previousBest = state.bestScore;
    state.score = 0;
    state.streak = 0;
    state.maxStreak = 0;
    state.attempts = 0;
    state.correctHits = 0;
    state.speedMultiplier = 1.0;
    state.peakSpeed = 1.0;
    state.lastTargetName = null;
    state.lastUrgentSecond = null;
    state.inputLocked = false;

    els.hudTimerBox.classList.remove('urgent');
    els.feedbackToast.classList.remove('show');
    els.gameStage.classList.remove('shake', 'flash-correct');
    els.mainTimeBar.style.width = '100%';
    els.roundTimeBar.style.transform = 'scaleX(1)';
    els.hudTime.textContent = '30.0';

    updateHUD();
    showScreen('game');
    sound.playStart();

    state.gameStartTime = performance.now();
    nextRound();
    state.rafId = requestAnimationFrame(gameLoop);
  }

  // === Event Listeners ===
  els.soundToggle.addEventListener('click', () => {
    sound.toggleMute();
    updateSoundUI();
  });

  els.btnStart.addEventListener('click', startGame);
  els.btnPlayAgain.addEventListener('click', startGame);
  els.btnHome.addEventListener('click', () => showScreen('start'));

  els.colorButtons.forEach((btn, index) => {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handleColorChoice(index);
    });
    btn.addEventListener('click', (e) => {
      // Support keyboard activation (Enter/Space) when button is focused
      if (e.detail === 0) {
        handleColorChoice(index);
      }
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (state.phase === 'playing') {
      if (e.key >= '1' && e.key <= '4') {
        e.preventDefault();
        handleColorChoice(Number(e.key) - 1);
      }
    } else if (e.key === ' ' || e.key === 'Enter') {
      // Avoid double-triggering if user focused a button
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
      e.preventDefault();
      startGame();
    }
  });

  window.addEventListener('resize', resizeCanvas);

  // === Initialize ===
  resizeCanvas();
  requestAnimationFrame(renderParticles);
  updateSoundUI();
  updateBestUI();
})();
