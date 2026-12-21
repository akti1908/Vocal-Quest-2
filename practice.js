(function () {
  const names = ["До", "До♯", "Ре", "Ре♯", "Ми", "Фа", "Фа♯", "Соль", "Соль♯", "Ля", "Ля♯", "Си"];
  const modes = [
    ["note", "Попади в ноту", "Попадай в разные ноты: с каждым уровнем их становится больше.", 3],
    ["transition", "Переход между нотами", "Переходи между нотами, интервал и длина цепочки растут.", 3],
    ["melody", "Повтори мелодию", "Повторяй вокальную последовательность, которая удлиняется с уровнями.", 5],
    ["rhythm", "Повтори ритм голосом", "Повторяй голосом всё более длинный и плотный ритмический рисунок.", 4],
    ["hold", "Удержи ноту", "Удерживай точную высоту; на высоких уровнях нужно удержать больше нот.", 3],
  ];
  let run = null;
  const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const midiName = (midi) => `${names[((midi % 12) + 12) % 12]} ${Math.floor(midi / 12) - 1}`;
  const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const growth = (level) => Math.floor(Math.sqrt(Math.max(0, level - 1)));

  function getPracticeLevel(id) {
    try {
      const saved = JSON.parse(localStorage.getItem(`vq2-practice-${id}`) || "null");
      return Number.isSafeInteger(saved?.level) && saved.level > 0 ? saved.level : 1;
    } catch {
      return 1;
    }
  }

  function savePracticeLevel(id, level) {
    try { localStorage.setItem(`vq2-practice-${id}`, JSON.stringify({ level })); } catch {}
  }

  function pitchRange(level) {
    const expansion = Math.min(12, growth(level) * 2);
    return [Math.max(36, 48 - expansion), Math.min(83, 72 + expansion)];
  }

  function createRound(id, level) {
    const [low, high] = pitchRange(level);
    const note = () => randomInt(low, high);
    const extra = growth(level);
    const holdMs = 950 + Math.min(2200, Math.floor(Math.log2(level)) * 120);
    let targets = [note()];
    let rhythmPattern = [];
    let rhythmStepMs = 0;

    if (id === "transition") {
      const transitions = 1 + extra;
      const maxLeap = Math.min(18, 2 + extra);
      targets = [];
      for (let index = 0; index < transitions; index += 1) {
        const from = note();
        const direction = Math.random() < 0.5 ? -1 : 1;
        let to = from + direction * randomInt(1, maxLeap);
        if (to < low || to > high) to = from - direction * randomInt(1, maxLeap);
        to = Math.max(low, Math.min(high, to));
        targets.push(from, to);
      }
    } else if (id === "melody") {
      const noteCount = 3 + extra;
      const maxLeap = Math.min(18, 2 + extra);
      targets = [note()];
      for (let index = 1; index < noteCount; index += 1) {
        const direction = Math.random() < 0.5 ? -1 : 1;
        const leap = randomInt(1, maxLeap);
        let next = targets[index - 1] + direction * leap;
        if (next < low || next > high) next = targets[index - 1] - direction * leap;
        targets.push(Math.max(low, Math.min(high, next)));
      }
    } else if (id === "note") {
      targets = Array.from({ length: 1 + extra }, note);
    } else if (id === "hold") {
      targets = Array.from({ length: 1 + Math.floor(extra / 2) }, note);
    } else if (id === "rhythm") {
      const length = 8 + extra * 2;
      const density = 0.36 + Math.min(0.24, extra * 0.012);
      rhythmPattern = Array.from({ length }, (_, index) => index === 0 || (index > 0 && Math.random() < density) ? 1 : 0);
      if (!rhythmPattern.includes(1, 1)) rhythmPattern[length - 1] = 1;
      rhythmStepMs = Math.max(220, 390 - extra * 10);
    }

    return { id, level, targets, index: 0, holdMs, toleranceHz: 1.5, rhythmPattern, rhythmStepMs };
  }

  function overview() {
    const items = modes.map(([id, title, description]) => {
      const level = getPracticeLevel(id);
      return `<button class="practice-card" data-practice="${id}" type="button"><span class="eyebrow">Бесконечный режим · уровень ${level}</span><h2>${title}</h2><p>${description}</p><b>Начать →</b></button>`;
    });
    return `<section class="practice-overview"><p class="theory-intro">Все пять упражнений можно проходить без конца. За каждый успешный раунд открывается следующий уровень: задания удлиняются, диапазон нот расширяется, а ритм становится плотнее. Прогресс хранится отдельно для каждой игры. Микрофонный звук обрабатывается локально и не сохраняется.</p><div class="practice-grid">${items.join("")}</div></section>`;
  }

  function targetTitle() {
    if (run.id === "rhythm") return `Ритм · ${run.rhythmPattern.length} долей`;
    const target = run.targets[run.index];
    return `Цель: ${midiName(target)} · ${frequency(target).toFixed(1)} Гц`;
  }

  function roundHint() {
    const count = run.targets.length;
    if (run.id === "rhythm") return `Повтори голосом рисунок из ${run.rhythmPattern.length} долей. Темп: ${Math.round(60000 / run.rhythmStepMs)} ударов в минуту.`;
    const holdSeconds = (run.holdMs / 1000).toFixed(1).replace(".", ",");
    return `Спой ${count > 1 ? `все ${count} ноты по очереди` : "целевую ноту"}. Удерживай каждую не менее ${holdSeconds} с в коридоре ±${run.toleranceHz.toFixed(1)} Гц.`;
  }

  function view() {
    const [id, title] = modes.find(([modeId]) => modeId === run.id);
    const rhythm = id === "rhythm";
    const target = run.targets[run.index];
    const statusText = run.micEnabled ? "Микрофон включён" : "Включи микрофон, чтобы начать";
    return `<section class="practice-game"><button class="back-button" data-practice-stop type="button">Остановить игру</button><header class="lesson-header"><span class="eyebrow" data-practice-level>${title} · уровень ${run.level}${run.targets.length > 1 ? ` · нота ${run.index + 1} из ${run.targets.length}` : ""}</span><h2 data-practice-target-title>${targetTitle()}</h2><p data-practice-hint>${roundHint()}</p></header>
      <div class="practice-session-progress"><span>Пройдено за игру: <strong data-practice-score>${run.score}</strong></span><span>Текущий уровень: <strong data-practice-current-level>${run.level}</strong></span></div>
      <div class="practice-target"><div class="live-note" data-live-note>— Гц</div><div class="live-cents" data-live-cents>${statusText}</div><div class="pitch-meter" data-pitch-meter><span class="pitch-meter-center"></span><span class="pitch-target-zone"></span><span class="pitch-marker" data-pitch-marker></span></div><div class="pitch-meter-labels" data-practice-meter-labels><span>${(frequency(target) - 12).toFixed(0)} Гц</span><span>${rhythm ? "Контроль высоты голоса" : `цель ${frequency(target).toFixed(1)} ±${run.toleranceHz.toFixed(1)} Гц`}</span><span>${(frequency(target) + 12).toFixed(0)} Гц</span></div><div class="hold-track"><span data-hold-progress></span></div><small class="practice-hold-label" data-practice-hold-label>${rhythm ? "Попадай голосом в доли ритма" : `Удержание: 0,0 / ${(run.holdMs / 1000).toFixed(1).replace(".", ",")} с`}</small></div>
      <div class="practice-controls"><button class="primary-button" data-practice-demo type="button">▶ ${rhythm ? "Слушать ритм" : "Слушать эталон"}</button><button class="primary-button" data-practice-enable type="button" ${run.micEnabled ? "disabled" : ""}>${run.micEnabled ? "Микрофон включён" : "Включить микрофон"}</button>${rhythm ? `<button class="primary-button" data-practice-record type="button" ${run.micEnabled && !run.waitingNext && !run.captureRhythm ? "" : "disabled"}>Записать повтор</button>` : ""}</div>
      <p class="practice-feedback" data-practice-feedback role="status">${run.feedback || statusText}</p><button class="primary-button practice-next" data-practice-next type="button" hidden>Следующий уровень →</button></section>`;
  }

  function getAudioContext() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    run.audio ||= new Context();
    if (run.audio.state === "suspended") void run.audio.resume();
    return run.audio;
  }

  function playTone(midi, time, duration = 0.42, wave = "sine") {
    const audio = getAudioContext();
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = wave;
    oscillator.frequency.value = frequency(midi);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.2, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(time);
    oscillator.stop(time + duration + 0.02);
  }

  function playReference() {
    if (!run) return;
    const audio = getAudioContext();
    if (!audio) return;
    const now = audio.currentTime + 0.08;
    if (run.id === "rhythm") {
      const leadIn = 0.18;
      run.rhythmPattern.forEach((hit, index) => {
        if (hit) playTone(run.targets[0], now + leadIn + index * run.rhythmStepMs / 1000, 0.095, "triangle");
      });
      return;
    }
    const gap = Math.max(0.45, 0.68 - growth(run.level) * 0.018);
    run.targets.forEach((midi, index) => playTone(midi, now + index * gap, 0.43));
  }

  function detectPitch(buffer, sampleRate) {
    let rms = 0;
    for (let index = 0; index < buffer.length; index += 1) rms += buffer[index] * buffer[index];
    rms = Math.sqrt(rms / buffer.length);
    if (rms < 0.012) return { rms, pitch: null };
    const minLag = Math.floor(sampleRate / 900);
    const maxLag = Math.min(Math.floor(sampleRate / 65), buffer.length / 2);
    let bestLag = -1;
    let bestCorrelation = -1;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      let correlation = 0;
      for (let index = 0; index < buffer.length - lag; index += 2) correlation += buffer[index] * buffer[index + lag];
      if (correlation > bestCorrelation) {
        bestCorrelation = correlation;
        bestLag = lag;
      }
    }
    const pitch = bestLag > 0 ? sampleRate / bestLag : null;
    return { rms, pitch: pitch && pitch < 1000 ? pitch : null };
  }

  function updateTargetDisplay() {
    if (!run?.container) return;
    const container = run.container;
    const target = run.targets[run.index];
    const [id, title] = modes.find(([modeId]) => modeId === run.id);
    const level = container.querySelector("[data-practice-level]");
    if (level) level.textContent = `${title} · уровень ${run.level}${run.targets.length > 1 ? ` · нота ${run.index + 1} из ${run.targets.length}` : ""}`;
    const targetHeading = container.querySelector("[data-practice-target-title]");
    if (targetHeading) targetHeading.textContent = targetTitle();
    const hint = container.querySelector("[data-practice-hint]");
    if (hint) hint.textContent = roundHint();
    const labels = container.querySelector("[data-practice-meter-labels]");
    if (labels) labels.innerHTML = `<span>${(frequency(target) - 12).toFixed(0)} Гц</span><span>цель ${frequency(target).toFixed(1)} ±${run.toleranceHz.toFixed(1)} Гц</span><span>${(frequency(target) + 12).toFixed(0)} Гц</span>`;
    const holdLabel = container.querySelector("[data-practice-hold-label]");
    if (holdLabel) holdLabel.textContent = `Удержание: 0,0 / ${(run.holdMs / 1000).toFixed(1).replace(".", ",")} с`;
    const progress = container.querySelector("[data-practice-current-level]");
    if (progress) progress.textContent = String(run.level);
    const marker = container.querySelector("[data-pitch-marker]");
    if (marker) {
      marker.style.left = "50%";
      marker.classList.remove("is-in-range");
    }
    const bar = container.querySelector("[data-hold-progress]");
    if (bar) bar.style.width = "0%";
  }

  function updateLivePitch(pitch) {
    if (!run?.container) return;
    const container = run.container;
    const live = container.querySelector("[data-live-note]");
    const cents = container.querySelector("[data-live-cents]");
    if (!pitch) {
      run.liveMidi = null;
      run.liveHz = null;
      if (live) live.textContent = "— Гц";
      if (cents && !run.waitingNext && !run.captureRhythm) cents.textContent = "Жду голос";
      return;
    }
    const midi = Math.round(69 + 12 * Math.log2(pitch / 440));
    run.liveMidi = midi;
    run.liveHz = pitch;
    if (live) live.textContent = `${pitch.toFixed(1)} Гц`;
    if (cents) cents.textContent = `Нота ${midiName(midi)}`;
    if (run.id === "rhythm" || run.waitingNext || run.captureRhythm) return;
    const targetHz = frequency(run.targets[run.index]);
    const errorHz = pitch - targetHz;
    const matched = Math.abs(errorHz) <= run.toleranceHz;
    const marker = container.querySelector("[data-pitch-marker]");
    if (marker) {
      marker.style.left = `${Math.max(0, Math.min(100, 50 + errorHz / 24 * 100))}%`;
      marker.classList.toggle("is-in-range", matched);
    }
    const feedback = container.querySelector("[data-practice-feedback]");
    const holdLabel = container.querySelector("[data-practice-hold-label]");
    const progress = container.querySelector("[data-hold-progress]");
    if (matched) {
      if (!run.holdStart) run.holdStart = performance.now();
      run.heldMs = performance.now() - run.holdStart;
      const ratio = Math.min(1, run.heldMs / run.holdMs);
      if (feedback) feedback.textContent = `В диапазоне · ${(run.heldMs / 1000).toFixed(1).replace(".", ",")} / ${(run.holdMs / 1000).toFixed(1).replace(".", ",")} с`;
      if (holdLabel) holdLabel.textContent = `Удержание: ${(run.heldMs / 1000).toFixed(1).replace(".", ",")} / ${(run.holdMs / 1000).toFixed(1).replace(".", ",")} с`;
      if (progress) progress.style.width = `${ratio * 100}%`;
      if (run.heldMs >= run.holdMs) completeTarget();
    } else {
      run.holdStart = 0;
      run.heldMs = 0;
      if (feedback) feedback.textContent = `${errorHz > 0 ? "Выше" : "Ниже"} цели на ${Math.abs(errorHz).toFixed(1)} Гц`;
      if (holdLabel) holdLabel.textContent = `Удержание: 0,0 / ${(run.holdMs / 1000).toFixed(1).replace(".", ",")} с`;
      if (progress) progress.style.width = "0%";
    }
  }

  function monitor() {
    if (!run?.analyser) return;
    const activeRun = run;
    const buffer = new Float32Array(activeRun.analyser.fftSize);
    activeRun.analyser.getFloatTimeDomainData(buffer);
    const { rms, pitch } = detectPitch(buffer, activeRun.audio.sampleRate);
    const now = performance.now();
    updateLivePitch(pitch);
    if (activeRun.captureRhythm && rms > 0.04 && now - activeRun.lastHit > 180) {
      activeRun.hits.push(now - activeRun.captureStart);
      activeRun.lastHit = now;
    }
    activeRun.timer = window.setTimeout(() => {
      if (run === activeRun) monitor();
    }, 90);
  }

  async function enableMic(container) {
    const activeRun = run;
    if (!activeRun || activeRun.micEnabled) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (run !== activeRun) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      activeRun.stream = stream;
      const audio = getAudioContext();
      const source = audio.createMediaStreamSource(stream);
      activeRun.analyser = audio.createAnalyser();
      activeRun.analyser.fftSize = 2048;
      source.connect(activeRun.analyser);
      activeRun.micEnabled = true;
      container.querySelector("[data-practice-enable]").disabled = true;
      container.querySelector("[data-practice-enable]").textContent = "Микрофон включён";
      container.querySelector("[data-practice-record]")?.removeAttribute("disabled");
      container.querySelector("[data-practice-feedback]").textContent = "Микрофон включён. Спой эталонную последовательность.";
      playReference();
      monitor();
    } catch (error) {
      if (run !== activeRun) return;
      container.querySelector("[data-practice-feedback]").textContent = error.name === "NotAllowedError"
        ? "Нет доступа к микрофону. Проверь разрешение Windows для Vocal Quest 2."
        : "Не удалось включить микрофон. Проверь, подключён ли он.";
    }
  }

  function stop() {
    if (run?.timer) window.clearTimeout(run.timer);
    if (run?.captureTimer) window.clearTimeout(run.captureTimer);
    run?.stream?.getTracks().forEach((track) => track.stop());
    if (run?.audio && run.audio.state !== "closed") void run.audio.close().catch(() => {});
    run = null;
  }

  function completeRound(passed, correct = 0, total = 1) {
    if (!run || run.waitingNext) return;
    run.waitingNext = true;
    run.captureRhythm = false;
    if (run.captureTimer) window.clearTimeout(run.captureTimer);
    const feedback = run.container.querySelector("[data-practice-feedback]");
    const nextButton = run.container.querySelector("[data-practice-next]");
    const recordButton = run.container.querySelector("[data-practice-record]");
    if (recordButton) recordButton.disabled = true;
    if (passed) {
      const passedLevel = run.level;
      const [, title, , baseDifficulty] = modes.find(([id]) => id === run.id) || [];
      run.score += 1;
      run.level += 1;
      savePracticeLevel(run.id, run.level);
      const score = run.container.querySelector("[data-practice-score]");
      const currentLevel = run.container.querySelector("[data-practice-current-level]");
      if (score) score.textContent = String(run.score);
      if (currentLevel) currentLevel.textContent = String(run.level);
      let rewardText = "";
      try {
        const reward = run.callbacks.award({
          activityId: `practice-${run.id}-endless`,
          label: `Практика · ${title} · уровень ${passedLevel}`,
          difficulty: Math.min(20, baseDifficulty + Math.floor(Math.log2(passedLevel))),
          correct,
          total,
        });
        rewardText = ` · +${reward.earnedXp} XP`;
        run.callbacks.refreshXp();
      } catch {}
      if (feedback) feedback.textContent = `Уровень ${passedLevel} пройден${rewardText}. Открыт уровень ${run.level}.`;
      const eyebrow = run.container.querySelector("[data-practice-level]");
      if (eyebrow) eyebrow.textContent = `${title} · уровень ${passedLevel} пройден`;
      if (nextButton) nextButton.textContent = `Перейти к уровню ${run.level} →`;
    } else {
      run.mistakes += 1;
      if (feedback) feedback.textContent = `Пока не совпало (${correct} из ${total}). Ошибка не завершает игру — повтори уровень ${run.level}.`;
      if (nextButton) nextButton.textContent = `Повторить уровень ${run.level}`;
    }
    if (nextButton) nextButton.hidden = false;
  }

  function completeTarget() {
    if (!run || run.waitingNext || run.targetScored) return;
    run.targetScored = true;
    run.index += 1;
    run.holdStart = 0;
    run.heldMs = 0;
    if (run.index < run.targets.length) {
      updateTargetDisplay();
      run.feedback = "Отлично! Переходи к следующей ноте.";
      run.container.querySelector("[data-practice-feedback]").textContent = run.feedback;
      playTone(run.targets[run.index], run.audio.currentTime + 0.08, 0.48);
      run.targetScored = false;
      return;
    }
    completeRound(true, run.targets.length, run.targets.length);
  }

  function handleRhythmResult() {
    if (!run || run.waitingNext) return;
    const expectedTimes = run.rhythmPattern.flatMap((hit, index) => hit ? [500 + index * run.rhythmStepMs] : []);
    const tolerance = Math.max(150, Math.min(240, run.rhythmStepMs * 0.42));
    const used = new Set();
    let matched = 0;
    for (const target of expectedTimes) {
      let bestIndex = -1;
      let bestDistance = tolerance + 1;
      run.hits.forEach((hit, index) => {
        const distance = Math.abs(hit - target);
        if (!used.has(index) && distance <= tolerance && distance < bestDistance) {
          bestIndex = index;
          bestDistance = distance;
        }
      });
      if (bestIndex >= 0) {
        used.add(bestIndex);
        matched += 1;
      }
    }
    const passed = matched / expectedTimes.length >= 0.75;
    completeRound(passed, matched, expectedTimes.length);
  }

  function recordRhythm(container) {
    if (!run?.micEnabled || run.waitingNext || run.captureRhythm) return;
    const activeRun = run;
    activeRun.captureStart = performance.now();
    activeRun.hits = [];
    activeRun.lastHit = 0;
    activeRun.captureRhythm = true;
    const button = container.querySelector("[data-practice-record]");
    const feedback = container.querySelector("[data-practice-feedback]");
    if (button) button.disabled = true;
    if (feedback) feedback.textContent = "Повтор начнётся через полсекунды. Спой ритм голосом.";
    const duration = 500 + activeRun.rhythmPattern.length * activeRun.rhythmStepMs + 500;
    activeRun.captureTimer = window.setTimeout(() => {
      if (run !== activeRun || !activeRun.captureRhythm) return;
      activeRun.captureRhythm = false;
      handleRhythmResult();
    }, duration);
  }

  function nextRound(container) {
    if (!run?.waitingNext) return;
    const activeRun = run;
    activeRun.round = createRound(activeRun.id, activeRun.level);
    activeRun.level = activeRun.round.level;
    activeRun.targets = activeRun.round.targets;
    activeRun.index = 0;
    activeRun.holdMs = activeRun.round.holdMs;
    activeRun.toleranceHz = activeRun.round.toleranceHz;
    activeRun.rhythmPattern = activeRun.round.rhythmPattern;
    activeRun.rhythmStepMs = activeRun.round.rhythmStepMs;
    activeRun.holdStart = 0;
    activeRun.heldMs = 0;
    activeRun.targetScored = false;
    activeRun.waitingNext = false;
    activeRun.captureRhythm = false;
    activeRun.hits = [];
    activeRun.feedback = activeRun.micEnabled ? "Спой эталонную последовательность." : "Включи микрофон, чтобы начать.";
    container.innerHTML = view();
    if (activeRun.micEnabled) playReference();
  }

  function stopSession(container) {
    if (!run) return;
    const [, title] = modes.find(([id]) => id === run.id);
    const passed = run.score;
    const mistakes = run.mistakes;
    const nextLevel = run.level;
    stop();
    container.innerHTML = `<section class="ear-result"><span class="eyebrow">Игра остановлена</span><h2>${title}</h2><p>За этот заход пройдено уровней: <strong>${passed}</strong>. Ошибок: <strong>${mistakes}</strong>. Следующий уровень — <strong>${nextLevel}</strong>.</p><button class="primary-button" data-practice-return type="button">К упражнениям</button></section>`;
  }

  function handleClick(event, container, callbacks) {
    const card = event.target.closest("[data-practice]");
    if (card) {
      stop();
      const id = card.dataset.practice;
      const level = getPracticeLevel(id);
      const round = createRound(id, level);
      run = {
        ...round,
        container,
        callbacks,
        score: 0,
        mistakes: 0,
        micEnabled: false,
        waitingNext: false,
        feedback: "Включи микрофон, чтобы начать.",
        holdStart: 0,
        heldMs: 0,
        targetScored: false,
        hits: [],
        lastHit: 0,
      };
      container.innerHTML = view();
      return true;
    }
    if (event.target.closest("[data-practice-return]")) {
      container.innerHTML = overview();
      return true;
    }
    if (event.target.closest("[data-practice-stop]")) {
      stopSession(container);
      return true;
    }
    if (event.target.closest("[data-practice-next]")) {
      nextRound(container);
      return true;
    }
    if (!run) return false;
    if (event.target.closest("[data-practice-demo]")) {
      playReference();
      return true;
    }
    if (event.target.closest("[data-practice-enable]")) {
      void enableMic(container);
      return true;
    }
    if (event.target.closest("[data-practice-record]")) {
      recordRhythm(container);
      return true;
    }
    return false;
  }

  window.VQ2Practice = { overview, handleClick, stop };
})();
