(function () {
  const eqBands = [
    ["eq63", "Низкие · 63 Гц", 63],
    ["eq160", "Бас · 160 Гц", 160],
    ["eq400", "Низкая середина · 400 Гц", 400],
    ["eq1000", "Середина · 1 кГц", 1000],
    ["eq3000", "Присутствие · 3 кГц", 3000],
    ["eq8000", "Воздух · 8 кГц", 8000],
  ];
  const state = {
    context: null,
    buffer: null,
    fileName: "",
    trimStart: 0,
    trimEnd: 0,
    cursor: 0,
    playback: null,
    frame: 0,
    exportTask: null,
    container: null,
    loadedHistoryId: "",
    recordingHistory: [],
    historyLoaded: false,
    historyError: "",
    historyExpanded: false,
    historyRequest: 0,
    loadRequest: 0,
  };

  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
  const formatTime = (seconds) => {
    const safe = Math.max(0, Number(seconds) || 0);
    const minutes = Math.floor(safe / 60);
    const wholeSeconds = Math.floor(safe % 60);
    const hundredths = Math.floor((safe % 1) * 100);
    return `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
  };
  function getContext() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error("Web Audio API недоступен в этой версии приложения.");
    if (!state.context || state.context.state === "closed") state.context = new Context();
    return state.context;
  }

  function historyPanel() {
    const count = state.historyLoaded ? state.recordingHistory.length : "…";
    return `<details class="audio-editor-panel audio-editor-history" data-editor-history-panel${state.historyExpanded ? " open" : ""}><summary class="audio-editor-history-summary"><span class="audio-editor-history-title"><span class="eyebrow">Диктофон</span><strong>История моих записей · <span data-editor-history-count>${count}</span></strong></span><span class="audio-editor-history-toggle"><span class="is-collapsed">Показать</span><span class="is-expanded">Скрыть</span></span></summary><div class="audio-editor-history-content"><div class="audio-editor-history-toolbar"><span>Выбери запись, чтобы обработать её</span><button class="secondary-button" type="button" data-editor-history-refresh>Обновить</button></div><div class="audio-editor-history-list" data-editor-history-list>Загружаю список записей…</div></div></details>`;
  }

  function renderRecordingHistory() {
    const list = state.container?.querySelector("[data-editor-history-list]");
    if (!list) return;
    const count = state.container.querySelector("[data-editor-history-count]");
    if (count) count.textContent = state.historyLoaded ? String(state.recordingHistory.length) : "…";
    if (!window.VQ2OwnRecordings) {
      list.innerHTML = `<p class="audio-editor-history-empty">История Диктофона недоступна в этой версии.</p>`;
      return;
    }
    if (!state.historyLoaded) {
      list.innerHTML = `<p class="audio-editor-history-empty">${escapeHtml(state.historyError || "Загружаю список записей…")}</p>`;
      return;
    }
    if (state.historyError) {
      list.innerHTML = `<p class="audio-editor-history-empty">${escapeHtml(state.historyError)}</p>`;
      return;
    }
    if (!state.recordingHistory.length) {
      list.innerHTML = `<p class="audio-editor-history-empty">Пока нет записей. Сохрани вокал в разделе «Диктофон», затем обнови список.</p>`;
      return;
    }
    list.innerHTML = state.recordingHistory.map((entry) => {
      const date = new Date(entry.createdAt);
      const dateLabel = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
      const noteCount = Math.max(0, Number(entry.noteCount) || 0);
      const noteLabel = noteCount % 10 === 1 && noteCount % 100 !== 11 ? "нота" : noteCount % 10 >= 2 && noteCount % 10 <= 4 && !(noteCount % 100 >= 12 && noteCount % 100 <= 14) ? "ноты" : "нот";
      const current = entry.id === state.loadedHistoryId;
      return `<div class="audio-editor-history-row ${current ? "is-current" : ""}"><div class="audio-editor-history-meta"><strong>${escapeHtml(entry.name || "Моя запись")}</strong><small>${escapeHtml(dateLabel)} · ${formatTime(entry.elapsed)} · ${noteCount} ${noteLabel}</small></div><button class="secondary-button" type="button" data-editor-history-open="${escapeHtml(entry.id)}">${current ? "Выбрана" : "Обработать"}</button></div>`;
    }).join("");
  }

  async function refreshRecordingHistory() {
    const requestId = ++state.historyRequest;
    if (!window.VQ2OwnRecordings) {
      state.historyLoaded = true;
      state.historyError = "История доступна после установки обновлённой версии приложения.";
      renderRecordingHistory();
      return;
    }
    state.historyError = "";
    renderRecordingHistory();
    try {
      const entries = await window.VQ2OwnRecordings.list();
      if (requestId !== state.historyRequest) return;
      state.recordingHistory = Array.isArray(entries) ? entries : [];
      state.historyLoaded = true;
      state.historyError = "";
    } catch (error) {
      if (requestId !== state.historyRequest) return;
      state.recordingHistory = [];
      state.historyLoaded = true;
      state.historyError = `Не удалось загрузить историю: ${error.message || "ошибка чтения"}`;
    }
    renderRecordingHistory();
  }

  function installAudioBuffer(buffer, fileName, historyId, message) {
    stopPlayback();
    state.buffer = buffer;
    state.fileName = fileName;
    state.loadedHistoryId = historyId || "";
    state.trimStart = 0;
    state.trimEnd = buffer.duration;
    state.cursor = 0;
    state.waveformCache = null;
    render();
    setStatus(message);
  }

  async function loadHistoryRecording(id) {
    if (!window.VQ2OwnRecordings) {
      setStatus("История Диктофона недоступна.");
      return;
    }
    const requestId = ++state.loadRequest;
    stopPlayback();
    setStatus("Загружаю запись из истории Диктофона…");
    try {
      const saved = await window.VQ2OwnRecordings.load(id);
      if (requestId !== state.loadRequest) return;
      const context = getContext();
      if (context.state === "suspended") await context.resume();
      const audioBlob = new Blob([saved.audio], { type: saved.mimeType || "audio/webm" });
      const buffer = await context.decodeAudioData(await audioBlob.arrayBuffer());
      if (requestId !== state.loadRequest) return;
      installAudioBuffer(buffer, saved.name || "Запись из диктофона", id, "Запись открыта из истории Диктофона. Настрой обработку и экспортируй результат.");
      renderRecordingHistory();
    } catch (error) {
      if (requestId !== state.loadRequest) return;
      setStatus(`Не удалось открыть запись из истории: ${error.message || "ошибка чтения"}`);
    }
  }

  function emptyView(message = "Перетащи аудиофайл сюда или выбери его на компьютере.") {
    return `<section class="audio-editor" aria-label="Вокальный аудиоредактор">
      <div class="audio-editor-intro"><span class="eyebrow">Вокальная обработка</span><h2>Аудиоредактор</h2><p>Загрузи аудио, настрой темп и тембр с помощью эквалайзера, выдели фрагмент и выгрузи обработанный WAV. Оригинальный файл остаётся без изменений.</p></div>
      ${historyPanel()}
      <label class="audio-editor-dropzone" data-editor-dropzone><input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac" data-editor-file><span class="audio-editor-upload-icon" aria-hidden="true">♫</span><strong>${escapeHtml(message)}</strong><small>MP3, WAV, M4A, AAC, OGG, FLAC</small><span class="primary-button">Выбрать аудиофайл</span></label>
      <p class="audio-editor-status" data-editor-status role="status" aria-live="polite">Аудио обрабатывается на этом компьютере.</p>
    </section>`;
  }

  function rangeControl({ id, label, min, max, step, value, output, suffix = "", hint = "" }) {
    return `<label class="audio-editor-control"><span class="audio-editor-control-heading"><span>${label}</span><output data-editor-output="${id}">${output}</output></span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-editor-param="${id}">${hint ? `<small>${hint}</small>` : ""}</label>`;
  }

  function loadedView() {
    const duration = state.buffer.duration;
    const eqControls = eqBands.map(([id, label]) => rangeControl({ id, label, min: -12, max: 12, step: 0.5, value: 0, output: "0 дБ" })).join("");
    return `<section class="audio-editor" aria-label="Вокальный аудиоредактор">
      <div class="audio-editor-intro"><span class="eyebrow">Вокальная обработка</span><h2>Аудиоредактор</h2><p>Все изменения применяются к предпрослушиванию и экспорту. Исходник на диске не меняется.</p></div>
      ${historyPanel()}
      <section class="audio-editor-panel audio-editor-file-panel"><div class="audio-editor-file-name"><span class="audio-editor-file-icon" aria-hidden="true">♫</span><div><strong data-editor-name>${escapeHtml(state.fileName)}</strong><small data-editor-file-meta>${state.buffer.numberOfChannels} канала · ${state.buffer.sampleRate} Гц · ${formatTime(duration)}</small><small data-editor-origin>${state.loadedHistoryId ? "Источник: история Диктофона" : "Источник: аудиофайл с компьютера"}</small></div></div><div class="audio-editor-file-actions"><label class="secondary-button audio-editor-file-button">Заменить<input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac" data-editor-file></label><button class="text-button" type="button" data-editor-clear>Очистить</button></div></section>
      <section class="audio-editor-panel"><div class="audio-editor-panel-heading"><div><span class="eyebrow">Форма волны</span><h3>Фрагмент и позиция</h3></div><span class="audio-editor-duration" data-editor-time>${formatTime(0)} / ${formatTime(duration)}</span></div><div class="audio-editor-wave-wrap"><canvas data-editor-waveform aria-label="Форма волны аудиофайла"></canvas></div>
        <div class="audio-editor-trim-row"><label>Начало <input type="number" min="0" max="${duration.toFixed(2)}" step="0.01" value="0.00" data-editor-trim="start"> с</label><label>Конец <input type="number" min="0.01" max="${duration.toFixed(2)}" step="0.01" value="${duration.toFixed(2)}" data-editor-trim="end"> с</label><button class="secondary-button" type="button" data-editor-trim-reset>Весь файл</button><span class="audio-editor-selected-length" data-editor-selected-length>${formatTime(duration)}</span></div>
        <label class="audio-editor-scrub"><span class="visually-hidden">Позиция воспроизведения</span><input type="range" min="0" max="1000" value="0" data-editor-scrub><output data-editor-scrub-time>${formatTime(0)}</output></label>
        <div class="audio-editor-transport"><button class="primary-button" type="button" data-editor-play>▶ Воспроизвести</button><button class="secondary-button" type="button" data-editor-stop disabled>■ Остановить</button><span data-editor-playback-state>Готово к прослушиванию</span></div>
      </section>
      <div class="audio-editor-columns">
        <section class="audio-editor-panel"><div class="audio-editor-panel-heading"><div><span class="eyebrow">Тон и время</span><h3>Основные настройки</h3></div></div>
          ${rangeControl({ id: "speed", label: "Скорость", min: 0.5, max: 1.5, step: 0.01, value: 1, output: "1,00×", hint: "Изменение скорости также меняет высоту." })}
          ${rangeControl({ id: "semitones", label: "Сдвиг тона", min: -12, max: 12, step: 1, value: 0, output: "0 полутонов", hint: "Сдвигает высоту вместе с длительностью." })}
        </section>
        <section class="audio-editor-panel"><div class="audio-editor-panel-heading"><div><span class="eyebrow">Формирование тембра</span><h3>6-полосный эквалайзер</h3></div><button class="secondary-button" type="button" data-editor-eq-reset>Сбросить полосы</button></div>
          <div class="audio-editor-eq-grid">${eqControls}</div>
          <p class="audio-editor-hint">Каждая полоса усиливает или ослабляет свою область частот на ±12 дБ.</p>
        </section>
        <section class="audio-editor-panel"><div class="audio-editor-panel-heading"><div><span class="eyebrow">Динамика и пространство</span><h3>Дополнительная обработка</h3></div></div>
          <label class="audio-editor-checkbox"><input type="checkbox" data-editor-param="compressor"><span>Мягкий компрессор</span></label>
          ${rangeControl({ id: "reverb", label: "Реверберация", min: 0, max: 50, step: 1, value: 0, output: "0%", hint: "Добавляет отражения помещения." })}
          ${rangeControl({ id: "distance", label: "Расстояние до микрофона", min: 0, max: 100, step: 1, value: 0, output: "Близко", hint: "Дальше — тише прямой звук, больше отражений и меньше высоких частот." })}
          ${rangeControl({ id: "volume", label: "Выходная громкость", min: 0, max: 150, step: 1, value: 100, output: "100%" })}
        </section>
      </div>
      <section class="audio-editor-export audio-editor-panel"><div><span class="eyebrow">Результат</span><h3>Экспорт фрагмента</h3><p>Экспорт записывает обработанный звук в реальном времени, затем сохраняет его как WAV.</p></div><button class="primary-button" type="button" data-editor-export>↓ Скачать WAV</button></section>
      <p class="audio-editor-status" data-editor-status role="status" aria-live="polite">Выдели нужный фрагмент, настрой звучание и нажми «Скачать WAV».</p>
    </section>`;
  }

  function setStatus(message) {
    const status = state.container?.querySelector("[data-editor-status]");
    if (status) status.textContent = message;
  }

  function setPlaybackState(message) {
    const label = state.container?.querySelector("[data-editor-playback-state]");
    if (label) label.textContent = message;
  }

  function setExporting(exporting) {
    const controls = state.container?.querySelectorAll("[data-editor-param], [data-editor-trim], [data-editor-scrub], [data-editor-trim-reset], [data-editor-file], [data-editor-clear], [data-editor-history-open], [data-editor-history-refresh], [data-editor-eq-reset]") || [];
    controls.forEach((control) => { control.disabled = exporting; });
    const button = state.container?.querySelector("[data-editor-export]");
    if (button) button.textContent = exporting ? "Отменить экспорт" : "↓ Скачать WAV";
  }

  function drawWaveform() {
    const canvas = state.container?.querySelector("[data-editor-waveform]");
    if (!canvas || !state.buffer) return;
    const bounds = canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.floor(bounds.width * dpr));
    const height = Math.max(1, Math.floor(bounds.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext("2d");
    let cache = state.waveformCache;
    const cacheMatches = cache && cache.buffer === state.buffer && cache.width === width && cache.height === height && cache.trimStart === state.trimStart && cache.trimEnd === state.trimEnd;
    if (!cacheMatches) {
      const base = document.createElement("canvas");
      base.width = width;
      base.height = height;
      const baseContext = base.getContext("2d");
      baseContext.fillStyle = "#1c1e27";
      baseContext.fillRect(0, 0, width, height);
      const data = state.buffer.getChannelData(0);
      const samplesPerPixel = Math.max(1, Math.floor(data.length / width));
      const stride = Math.max(1, Math.floor(samplesPerPixel / 2048));
      const center = height / 2;
      const lowX = state.trimStart / state.buffer.duration * width;
      const highX = state.trimEnd / state.buffer.duration * width;
      baseContext.fillStyle = "rgba(9, 11, 17, .62)";
      baseContext.fillRect(0, 0, Math.max(0, lowX), height);
      baseContext.fillRect(highX, 0, Math.max(0, width - highX), height);
      baseContext.strokeStyle = "#8274e5";
      baseContext.lineWidth = Math.max(1, dpr);
      baseContext.beginPath();
      for (let x = 0; x < width; x += 1) {
        const start = x * samplesPerPixel;
        const end = Math.min(data.length, start + samplesPerPixel);
        let peak = 0;
        for (let sample = start; sample < end; sample += stride) peak = Math.max(peak, Math.abs(data[sample]));
        const amplitude = Math.max(1, peak * center * 0.9);
        baseContext.moveTo(x, center - amplitude);
        baseContext.lineTo(x, center + amplitude);
      }
      baseContext.stroke();
      baseContext.strokeStyle = "#d1caff";
      baseContext.lineWidth = Math.max(1, 2 * dpr);
      baseContext.beginPath();
      baseContext.moveTo(lowX, 0);
      baseContext.lineTo(lowX, height);
      baseContext.moveTo(highX, 0);
      baseContext.lineTo(highX, height);
      baseContext.stroke();
      cache = { canvas: base, buffer: state.buffer, width, height, trimStart: state.trimStart, trimEnd: state.trimEnd };
      state.waveformCache = cache;
    }
    context.clearRect(0, 0, width, height);
    context.drawImage(cache.canvas, 0, 0);
    const playheadX = state.cursor / state.buffer.duration * width;
    context.strokeStyle = "#f0bc70";
    context.lineWidth = Math.max(1, 2 * dpr);
    context.beginPath();
    context.moveTo(playheadX, 0);
    context.lineTo(playheadX, height);
    context.stroke();
  }

  function drawWhenReady() {
    window.requestAnimationFrame(drawWaveform);
  }

  function syncTrimControls() {
    if (!state.buffer || !state.container) return;
    const duration = state.buffer.duration;
    const minimumRange = Math.min(0.05, duration);
    state.trimStart = Math.max(0, Math.min(state.trimStart, duration - minimumRange));
    state.trimEnd = Math.max(state.trimStart + minimumRange, Math.min(state.trimEnd, duration));
    const startInput = state.container.querySelector('[data-editor-trim="start"]');
    const endInput = state.container.querySelector('[data-editor-trim="end"]');
    if (startInput) {
      startInput.max = String(Math.max(0, state.trimEnd - minimumRange));
      startInput.value = state.trimStart.toFixed(2);
    }
    if (endInput) {
      endInput.min = String(Math.min(duration, state.trimStart + minimumRange));
      endInput.max = String(duration);
      endInput.value = state.trimEnd.toFixed(2);
    }
    const selectedLength = state.container.querySelector("[data-editor-selected-length]");
    if (selectedLength) selectedLength.textContent = formatTime(state.trimEnd - state.trimStart);
    drawWaveform();
  }

  function syncPlayhead(value = state.cursor) {
    if (!state.buffer || !state.container) return;
    state.cursor = Math.max(0, Math.min(state.buffer.duration, value));
    const slider = state.container.querySelector("[data-editor-scrub]");
    const sliderTime = state.container.querySelector("[data-editor-scrub-time]");
    const time = state.container.querySelector("[data-editor-time]");
    if (slider) slider.value = String(Math.round(state.cursor / state.buffer.duration * 1000));
    if (sliderTime) sliderTime.textContent = formatTime(state.cursor);
    if (time) time.textContent = `${formatTime(state.cursor)} / ${formatTime(state.buffer.duration)}`;
    drawWaveform();
  }

  function makeImpulseResponse(context) {
    const seconds = 1.6;
    const length = Math.floor(context.sampleRate * seconds);
    const impulse = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
      const samples = impulse.getChannelData(channel);
      for (let index = 0; index < length; index += 1) {
        const fade = (1 - index / length) ** 2.4;
        samples[index] = (Math.random() * 2 - 1) * fade;
      }
    }
    return impulse;
  }

  function createGraph(startAt, recording) {
    const context = getContext();
    const source = context.createBufferSource();
    source.buffer = state.buffer;
    const eqFilters = {};
    let lastEqNode = source;
    for (const [id, _label, frequency] of eqBands) {
      const filter = context.createBiquadFilter();
      filter.type = "peaking";
      filter.frequency.value = frequency;
      filter.Q.value = 1.0;
      lastEqNode.connect(filter);
      lastEqNode = filter;
      eqFilters[id] = filter;
    }
    const compressor = context.createDynamicsCompressor();
    compressor.attack.value = 0.006;
    compressor.release.value = 0.2;
    compressor.knee.value = 22;
    const dry = context.createGain();
    const distanceFilter = context.createBiquadFilter();
    distanceFilter.type = "lowpass";
    const reverbDamping = context.createBiquadFilter();
    reverbDamping.type = "lowpass";
    const convolver = context.createConvolver();
    convolver.buffer = makeImpulseResponse(context);
    const reverbDelay = context.createDelay(0.08);
    const reverb = context.createGain();
    const master = context.createGain();
    const outputAnalyser = context.createAnalyser();
    const monitor = context.createGain();
    const streamOutput = context.createMediaStreamDestination();
    if (context.state === "suspended") void context.resume();

    lastEqNode.connect(compressor);
    compressor.connect(distanceFilter).connect(dry).connect(master);
    compressor.connect(reverbDamping).connect(convolver).connect(reverbDelay).connect(reverb).connect(master);
    master.connect(outputAnalyser);
    outputAnalyser.connect(monitor).connect(context.destination);
    outputAnalyser.connect(streamOutput);

    const playback = { source, eqFilters, compressor, dry, distanceFilter, reverbDamping, reverbDelay, reverb, master, monitor, streamOutput, startAt, startedAt: context.currentTime, recording, cancelled: false, stopped: false };
    state.playback = playback;
    applySettings();
    const speed = getParam("speed", 1);
    const semitones = getParam("semitones", 0);
    source.playbackRate.value = speed * 2 ** (semitones / 12);
    source.start(0, startAt, state.trimEnd - startAt);
    source.onended = () => finishPlayback(playback, true);
    return playback;
  }

  function getParam(name, fallback = 0) {
    const input = state.container?.querySelector(`[data-editor-param="${name}"]`);
    return input ? (input.type === "checkbox" ? input.checked : Number(input.value)) : fallback;
  }

  function formatParam(name, value) {
    if (name === "speed") return `${Number(value).toFixed(2).replace(".", ",")}×`;
    if (name === "semitones") return `${Number(value) > 0 ? "+" : ""}${value} ${Math.abs(value) === 1 ? "полутон" : "полутонов"}`;
    if (name.startsWith("eq")) return `${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(1).replace(".", ",")} дБ`;
    if (name === "distance") return value <= 0 ? "Близко" : value >= 100 ? "Далеко" : `${Math.round(value)}%`;
    return `${Math.round(value)}%`;
  }

  function applySettings() {
    const playback = state.playback;
    if (!playback || playback.stopped) return;
    const context = getContext();
    for (const [id, filter] of Object.entries(playback.eqFilters)) {
      filter.gain.setTargetAtTime(getParam(id), context.currentTime, 0.025);
    }
    const compressorEnabled = getParam("compressor", false);
    playback.compressor.threshold.setTargetAtTime(compressorEnabled ? -22 : 0, context.currentTime, 0.025);
    playback.compressor.ratio.setTargetAtTime(compressorEnabled ? 3.5 : 1, context.currentTime, 0.025);
    playback.compressor.attack.setTargetAtTime(compressorEnabled ? 0.006 : 0.003, context.currentTime, 0.025);
    const distance = Math.max(0, Math.min(1, getParam("distance") / 100));
    const reverbLevel = Math.min(0.9, getParam("reverb") / 100 + distance * 0.45);
    playback.dry.gain.setTargetAtTime(1 - distance * 0.7, context.currentTime, 0.04);
    playback.distanceFilter.frequency.setTargetAtTime(20000 * Math.pow(0.075, distance), context.currentTime, 0.04);
    playback.reverbDamping.frequency.setTargetAtTime(9000 * Math.pow(0.2, distance), context.currentTime, 0.04);
    playback.reverbDelay.delayTime.setTargetAtTime(distance * 0.035, context.currentTime, 0.04);
    playback.reverb.gain.setTargetAtTime(reverbLevel, context.currentTime, 0.04);
    playback.master.gain.setTargetAtTime(getParam("volume", 100) / 100, context.currentTime, 0.025);
    const speed = getParam("speed", 1);
    const semitones = getParam("semitones", 0);
    playback.source.playbackRate.setTargetAtTime(speed * 2 ** (semitones / 12), context.currentTime, 0.035);
    playback.monitor.gain.setTargetAtTime(playback.recording ? 0 : 1, context.currentTime, 0.025);
  }

  function updateTransport() {
    const playback = state.playback;
    if (!playback || playback.stopped) return;
    const context = getContext();
    const elapsed = Math.max(0, context.currentTime - playback.startedAt);
    const baseRate = getParam("speed", 1) * 2 ** (getParam("semitones", 0) / 12);
    const position = Math.min(state.trimEnd, playback.startAt + elapsed * baseRate);
    syncPlayhead(position);
    if (playback.recording) setPlaybackState(`Экспорт: ${formatTime(position - playback.startAt)} из ${formatTime(state.trimEnd - playback.startAt)}`);
    state.frame = window.requestAnimationFrame(updateTransport);
  }

  function startPlayback(startAt = state.cursor, recording = false) {
    if (!state.buffer) return;
    stopPlayback(false);
    const safeStart = Math.max(state.trimStart, Math.min(state.trimEnd - 0.03, startAt));
    try {
      const playback = createGraph(safeStart, recording);
      if (recording) startExportRecording(playback);
      const playButton = state.container.querySelector("[data-editor-play]");
      const stopButton = state.container.querySelector("[data-editor-stop]");
      if (playButton) playButton.textContent = "Ⅱ Пауза";
      if (stopButton) stopButton.disabled = false;
      setPlaybackState(recording ? "Готовлю файл…" : "Воспроизведение");
      setStatus(recording ? "Записываю обработанный фрагмент… Не закрывай этот раздел до завершения экспорта." : "Прослушивается обработанный звук.");
      state.frame = window.requestAnimationFrame(updateTransport);
    } catch (error) {
      if (state.playback) stopPlayback();
      setStatus(`Не удалось воспроизвести аудио: ${error.message || "ошибка"}`);
    }
  }

  function stopPlayback(reset = true) {
    const playback = state.playback;
    if (state.frame) window.cancelAnimationFrame(state.frame);
    state.frame = 0;
    if (!playback) return;
    state.playback = null;
    playback.stopped = true;
    playback.source.onended = null;
    try { playback.source.stop(); } catch {}
    if (playback.recording && state.exportTask) {
      const task = state.exportTask;
      task.cancelled = true;
      if (task.tailTimer) window.clearTimeout(task.tailTimer);
      if (task.recorder?.state !== "inactive") task.recorder.stop();
      state.exportTask = null;
      setExporting(false);
    }
    const playButton = state.container?.querySelector("[data-editor-play]");
    const stopButton = state.container?.querySelector("[data-editor-stop]");
    if (playButton) playButton.textContent = "▶ Воспроизвести";
    if (stopButton) stopButton.disabled = true;
    if (reset && state.buffer) syncPlayhead(state.trimStart);
    setPlaybackState("Готово к прослушиванию");
  }

  function finishPlayback(playback, naturalEnd) {
    if (state.playback !== playback) return;
    state.playback = null;
    playback.stopped = true;
    if (state.frame) window.cancelAnimationFrame(state.frame);
    state.frame = 0;
    const playButton = state.container?.querySelector("[data-editor-play]");
    const stopButton = state.container?.querySelector("[data-editor-stop]");
    if (playButton) playButton.textContent = "▶ Воспроизвести";
    if (stopButton) stopButton.disabled = true;
    if (naturalEnd) syncPlayhead(state.trimEnd);
    if (playback.recording && state.exportTask) {
      const task = state.exportTask;
      task.completed = true;
      setPlaybackState("Фрагмент записан · завершаю файл");
      setStatus("Дозаписываю хвост эффектов и создаю WAV…");
      task.tailTimer = window.setTimeout(() => {
        if (state.exportTask === task && task.recorder.state !== "inactive") task.recorder.stop();
      }, getParam("reverb") > 0 ? 1700 : 120);
    } else {
      setPlaybackState(naturalEnd ? "Фрагмент прослушан" : "Готово к прослушиванию");
    }
  }

  function startExportRecording(playback) {
    if (!window.MediaRecorder) throw new Error("Экспорт аудио не поддерживается в этой версии приложения.");
    const stream = playback.streamOutput.stream;
    const preferred = "audio/webm;codecs=opus";
    const mimeType = MediaRecorder.isTypeSupported?.(preferred) ? preferred : "audio/webm";
    const recorder = new MediaRecorder(stream, { mimeType });
    const task = { recorder, chunks: [], cancelled: false, completed: false };
    state.exportTask = task;
    recorder.ondataavailable = (event) => {
      if (event.data?.size) task.chunks.push(event.data);
    };
    recorder.onerror = () => {
      if (state.exportTask === task) {
        task.cancelled = true;
        state.exportTask = null;
        setExporting(false);
        if (state.playback === playback) stopPlayback(false);
        setStatus("Не удалось записать результат экспорта.");
      }
    };
    recorder.onstop = () => { void finishExport(task); };
    recorder.start(250);
    setExporting(true);
  }

  async function finishExport(task) {
    if (state.exportTask !== task) return;
    if (task.cancelled || !task.completed || !task.chunks.length) {
      state.exportTask = null;
      setExporting(false);
      setStatus("Экспорт отменён.");
      return;
    }
    setStatus("Создаю WAV-файл…");
    try {
      const webm = new Blob(task.chunks, { type: task.recorder.mimeType || "audio/webm" });
      const decoded = await getContext().decodeAudioData(await webm.arrayBuffer());
      if (task.cancelled) {
        state.exportTask = null;
        setExporting(false);
        setStatus("Экспорт отменён.");
        return;
      }
      const wav = encodeWav(decoded);
      const url = URL.createObjectURL(wav);
      const link = document.createElement("a");
      link.href = url;
      const baseName = state.fileName.replace(/\.[^.]+$/, "") || "vocal-quest-edit";
      link.download = `${baseName}-edited.wav`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      state.exportTask = null;
      setStatus("Готово: обработанный фрагмент сохранён в WAV.");
      setPlaybackState("Экспорт завершён");
      setExporting(false);
    } catch (error) {
      state.exportTask = null;
      setStatus(`Не удалось создать WAV: ${error.message || "ошибка декодирования"}`);
      setExporting(false);
    }
  }

  function encodeWav(buffer) {
    const channelCount = buffer.numberOfChannels;
    const bytesPerSample = 2;
    const blockAlign = channelCount * bytesPerSample;
    const dataLength = buffer.length * blockAlign;
    const arrayBuffer = new ArrayBuffer(44 + dataLength);
    const view = new DataView(arrayBuffer);
    const writeString = (offset, value) => {
      for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
    };
    writeString(0, "RIFF");
    view.setUint32(4, 36 + dataLength, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channelCount, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, dataLength, true);
    const channels = Array.from({ length: channelCount }, (_, index) => buffer.getChannelData(index));
    let offset = 44;
    for (let frame = 0; frame < buffer.length; frame += 1) {
      for (let channel = 0; channel < channelCount; channel += 1) {
        const sample = Math.max(-1, Math.min(1, channels[channel][frame] || 0));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += bytesPerSample;
      }
    }
    return new Blob([arrayBuffer], { type: "audio/wav" });
  }

  async function loadFile(file) {
    if (!file) return;
    const requestId = ++state.loadRequest;
    stopPlayback();
    setStatus(`Загружаю аудио: ${file.name}…`);
    try {
      const context = getContext();
      if (context.state === "suspended") await context.resume();
      const buffer = await context.decodeAudioData(await file.arrayBuffer());
      if (requestId !== state.loadRequest) return;
      installAudioBuffer(buffer, file.name, "", "Файл загружен. Выдели фрагмент или сразу прослушай звук.");
    } catch (error) {
      if (requestId !== state.loadRequest) return;
      if (state.container) {
        setStatus(`Не удалось открыть аудиофайл. Попробуй WAV или MP3. ${error.message || ""}`);
      }
    }
  }

  function bindDropzone() {
    state.container?.querySelectorAll("[data-editor-dropzone]").forEach((zone) => {
      zone.addEventListener("dragover", (event) => {
        event.preventDefault();
        zone.classList.add("is-dragover");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("is-dragover"));
      zone.addEventListener("drop", (event) => {
        event.preventDefault();
        zone.classList.remove("is-dragover");
        void loadFile(event.dataTransfer?.files?.[0]);
      });
    });
  }

  function render() {
    if (!state.container) return;
    const historyPanel = state.container.querySelector("[data-editor-history-panel]");
    if (historyPanel) state.historyExpanded = historyPanel.open;
    state.container.innerHTML = state.buffer ? loadedView() : emptyView();
    bindDropzone();
    renderRecordingHistory();
    if (state.buffer) {
      syncTrimControls();
      syncPlayhead(state.cursor);
      if (!state.resizeListenerBound) {
        window.addEventListener("resize", drawWhenReady, { passive: true });
        state.resizeListenerBound = true;
      }
    }
  }

  function mount(container) {
    state.container = container;
    render();
    void refreshRecordingHistory();
  }

  function clearProject() {
    state.loadRequest += 1;
    stopPlayback();
    state.buffer = null;
    state.fileName = "";
    state.loadedHistoryId = "";
    state.trimStart = 0;
    state.trimEnd = 0;
    state.cursor = 0;
    state.waveformCache = null;
    render();
    setStatus("Аудиофайл удалён из редактора.");
  }

  function updateParamDisplay(input) {
    const output = state.container?.querySelector(`[data-editor-output="${input.dataset.editorParam}"]`);
    if (output) output.textContent = formatParam(input.dataset.editorParam, input.type === "checkbox" ? input.checked : input.value);
  }

  function handleTrimInput(input) {
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      syncTrimControls();
      return;
    }
    stopPlayback(false);
    const minimumRange = Math.min(0.05, state.buffer.duration);
    if (input.dataset.editorTrim === "start") state.trimStart = Math.max(0, Math.min(value, state.trimEnd - minimumRange));
    else state.trimEnd = Math.min(state.buffer.duration, Math.max(value, state.trimStart + minimumRange));
    if (state.cursor < state.trimStart || state.cursor > state.trimEnd) syncPlayhead(state.trimStart);
    syncTrimControls();
  }

  function handleInput(event) {
    if (!event.target.closest(".audio-editor")) return false;
    const input = event.target;
    if (input.matches("[data-editor-param]")) {
      updateParamDisplay(input);
      if (state.playback) applySettings();
      return true;
    }
    if (input.matches("[data-editor-trim]")) {
      return true;
    }
    if (input.matches("[data-editor-scrub]")) {
      if (!state.buffer) return true;
      if (state.playback?.recording) return true;
      const next = Number(input.value) / 1000 * state.buffer.duration;
      syncPlayhead(next);
      if (state.playback) startPlayback(Math.max(state.trimStart, next), state.playback.recording);
      return true;
    }
    return false;
  }

  function handleChange(event) {
    const input = event.target;
    if (input.matches?.("[data-editor-file]")) {
      void loadFile(input.files?.[0]);
      return true;
    }
    if (input.matches?.("[data-editor-trim]")) {
      if (state.buffer) handleTrimInput(input);
      return true;
    }
    return handleInput(event);
  }

  function handleClick(event) {
    const target = event.target;
    if (target.closest("[data-editor-eq-reset]")) {
      state.container?.querySelectorAll('[data-editor-param^="eq"]').forEach((input) => {
        input.value = "0";
        updateParamDisplay(input);
      });
      applySettings();
      return true;
    }
    const historyOpen = target.closest("[data-editor-history-open]");
    if (historyOpen) {
      void loadHistoryRecording(historyOpen.dataset.editorHistoryOpen);
      return true;
    }
    if (target.closest("[data-editor-history-refresh]")) {
      void refreshRecordingHistory();
      return true;
    }
    if (target.closest("[data-editor-clear]")) {
      clearProject();
      return true;
    }
    if (target.closest("[data-editor-play]")) {
      if (state.playback) {
        const elapsed = Math.max(0, getContext().currentTime - state.playback.startedAt);
        const rate = getParam("speed", 1) * 2 ** (getParam("semitones", 0) / 12);
        const position = Math.min(state.trimEnd, state.playback.startAt + elapsed * rate);
        stopPlayback(false);
        syncPlayhead(position);
        setStatus("Воспроизведение приостановлено.");
      } else startPlayback(state.cursor >= state.trimEnd - 0.03 ? state.trimStart : state.cursor);
      return true;
    }
    if (target.closest("[data-editor-stop]")) {
      stopPlayback(true);
      setStatus("Воспроизведение остановлено.");
      return true;
    }
    if (target.closest("[data-editor-trim-reset]")) {
      if (state.buffer) {
        stopPlayback();
        state.trimStart = 0;
        state.trimEnd = state.buffer.duration;
        syncTrimControls();
      }
      return true;
    }
    if (target.closest("[data-editor-export]")) {
      if (state.exportTask) {
        const task = state.exportTask;
        task.cancelled = true;
        if (task.tailTimer) window.clearTimeout(task.tailTimer);
        if (state.playback?.recording) stopPlayback();
        else {
          if (task.recorder?.state !== "inactive") task.recorder.stop();
          state.exportTask = null;
          setExporting(false);
        }
        setStatus("Экспорт отменён.");
      } else if (state.buffer) startPlayback(state.trimStart, true);
      return true;
    }
    return Boolean(target.closest(".audio-editor"));
  }

  function leave() {
    stopPlayback();
  }

  window.VQ2AudioEditor = { mount, handleClick, handleInput, handleChange, leave };
})();
