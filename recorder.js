(function () {
  const noteNames = ["До", "До♯", "Ре", "Ре♯", "Ми", "Фа", "Фа♯", "Соль", "Соль♯", "Ля", "Ля♯", "Си"];
  const minMidi = 36;
  const maxMidi = 84;
  const chartSeconds = 30;
  let run = null;
  let reference = null;
  let referenceHistory = [];
  let ownRecordingHistory = [];
  let ownHistoryLoadPromise = null;
  let ownHistoryLoaded = false;
  let ownHistoryLoadError = "";
  let ownHistorySelectionRequest = 0;
  let activeReferenceId = "";
  let historyLoadPromise = null;
  let historyLoaded = false;
  let historyLoadError = "";
  let historySelectionRequest = 0;
  let importedAudioUrl = "";
  let comparisonOffset = 0;
  let comparisonClips = { referenceId: "", ownId: "", referenceStart: 0, referenceEnd: 0, ownStart: 0, ownEnd: 0 };
  let comparisonVolumes = { reference: 1, own: 1 };
  let comparisonPlayback = null;
  let comparisonPlaybackRequest = 0;
  let permissionRequest = 0;
  let homePitchMeter = null;

  const midiName = (midi) => `${noteNames[((midi % 12) + 12) % 12]} ${Math.floor(midi / 12) - 1}`;
  const frequencyToMidi = (hz) => Math.round(69 + 12 * Math.log2(hz / 440));
  const frequencyToMidiFloat = (hz) => 69 + 12 * Math.log2(hz / 440);
  const formatTime = (seconds) => {
    const safeSeconds = Math.max(0, seconds || 0);
    const minutes = Math.floor(safeSeconds / 60);
    const remainder = Math.floor(safeSeconds % 60);
    return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  };

  function setYoutubeProgress(container, message, percent, reset = false) {
    const status = container.querySelector("[data-youtube-status]");
    const wrap = container.querySelector("[data-youtube-progress-wrap]");
    const progressBar = container.querySelector("[data-youtube-progress]");
    const valueLabel = container.querySelector("[data-youtube-progress-value]");
    if (!status) return;
    if (reset) container.dataset.youtubeProgress = "0";
    const previous = Number(container.dataset.youtubeProgress) || 0;
    const value = Math.max(previous, Math.min(100, Math.round(percent || 0)));
    container.dataset.youtubeProgress = String(value);
    status.textContent = `${message} · ${value}%`;
    if (wrap) wrap.hidden = false;
    if (progressBar) progressBar.value = value;
    if (valueLabel) valueLabel.textContent = `${value}%`;
  }

  function estimateWorkflowProgress(progress) {
    const fraction = Math.max(0, Math.min(100, Number(progress.percent) || 0));
    if (progress.stage === "setup-ytdlp") return 2 + fraction * 0.04;
    if (progress.stage === "setup-ffmpeg") return 6 + fraction * 0.11;
    if (progress.stage === "setup-node") return 17 + fraction * 0.06;
    if (progress.stage === "setup") return 2;
    if (progress.stage === "download") return 23 + fraction * 0.31;
    if (progress.stage === "retry") return 28;
    if (progress.stage === "convert") return 56;
    if (progress.stage === "saving") return 60;
    if (progress.stage === "separate") return 63;
    return Number(progress.percent) || 0;
  }

  function getMicrophoneConstraints() {
    return { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };
  }

  function stopHomePitchMeter() {
    const meter = homePitchMeter;
    homePitchMeter = null;
    if (!meter) return;
    if (meter.timer) window.clearInterval(meter.timer);
    meter.stream?.getTracks().forEach((track) => track.stop());
    meter.audio?.close().catch(() => {});
  }

  async function mountHomePitchMeter(container) {
    stopHomePitchMeter();
    const noteLabel = container.querySelector("[data-home-pitch-note]");
    const hzLabel = container.querySelector("[data-home-pitch-hz]");
    const status = container.querySelector("[data-home-pitch-status]");
    if (!noteLabel || !hzLabel || !status) return;

    const meter = { container, stream: null, audio: null, analyser: null, timer: null, pitchWindow: [], silentFrames: 0 };
    homePitchMeter = meter;
    status.textContent = "Подключаю микрофон…";
    noteLabel.textContent = "—";
    hzLabel.textContent = "— Гц";

    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Микрофон недоступен в этой версии приложения.");
      const stream = await navigator.mediaDevices.getUserMedia(getMicrophoneConstraints());
      if (homePitchMeter !== meter || !container.contains(noteLabel)) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("Анализ микрофона недоступен.");
      meter.stream = stream;
      meter.audio = new AudioContextClass();
      await meter.audio.resume();
      if (homePitchMeter !== meter) return;
      const source = meter.audio.createMediaStreamSource(stream);
      meter.analyser = meter.audio.createAnalyser();
      meter.analyser.fftSize = 4096;
      meter.analyser.smoothingTimeConstant = 0;
      source.connect(meter.analyser);
      status.textContent = "Микрофон активен";
      meter.timer = window.setInterval(() => {
        if (homePitchMeter !== meter || !meter.analyser) return;
        const buffer = new Float32Array(meter.analyser.fftSize);
        meter.analyser.getFloatTimeDomainData(buffer);
        const { rms, pitch } = detectPitch(buffer, meter.audio.sampleRate);
        if (pitch && rms >= 0.012) {
          meter.pitchWindow.push(pitch);
          if (meter.pitchWindow.length > 5) meter.pitchWindow.shift();
          meter.silentFrames = 0;
          const sorted = [...meter.pitchWindow].sort((a, b) => a - b);
          const hz = sorted[Math.floor(sorted.length / 2)];
          noteLabel.textContent = midiName(frequencyToMidi(hz));
          hzLabel.textContent = `${hz.toFixed(1)} Гц`;
        } else {
          meter.silentFrames += 1;
          if (meter.silentFrames >= 3) {
            meter.pitchWindow = [];
            noteLabel.textContent = "—";
            hzLabel.textContent = "— Гц";
          }
        }
      }, 120);
    } catch (error) {
      if (homePitchMeter !== meter) return;
      stopHomePitchMeter();
      status.textContent = error.name === "NotAllowedError"
        ? "Нет доступа к микрофону. Проверь разрешение в Windows."
        : error.message || "Не удалось подключить микрофон.";
    }
  }

  function render() {
    return `
      <section class="recorder-screen" data-recorder-screen aria-label="Диктофон с анализом нот">
        <div class="recorder-toolbar">
          <div class="recorder-actions">
            <button class="primary-button" type="button" data-recorder-start>● Начать запись</button>
            <button class="primary-button recorder-stop" type="button" data-recorder-stop disabled>■ Остановить</button>
            <a class="recorder-download" data-recorder-download hidden download="vocal-quest-recording.webm">Скачать аудио</a>
          </div>
          <span class="recorder-status" data-recorder-status role="status" aria-live="polite">Готово к записи</span>
        </div>
        <details class="recorder-own-history" data-own-history>
          <summary data-own-history-summary>История моих записей · загружаю…</summary>
          <div class="recorder-own-history-content">
            <div class="recorder-own-history-actions"><button class="secondary-button" type="button" data-own-select-all>Выбрать все</button><button class="secondary-button" type="button" data-own-delete-selected disabled>Удалить выбранные · <span data-own-selected-count>0</span></button></div>
            <div class="recorder-own-history-list" data-own-history-list><p class="recorder-empty-analysis">Загружаю историю записей…</p></div>
          </div>
        </details>
        <details class="recorder-hints">
          <summary>Подсказки</summary>
          <div class="recorder-hints-content">
            <section><h3>Запись</h3><p>Начни запись, спой в микрофон и останови её, когда закончишь. Обработка микрофона выполняется локально на компьютере. Нота и график показывают основную высоту звука. После записи появятся ноты с временем начала и длительностью; нажми на строку или график, чтобы прослушать этот момент. Запись сохраняется в историю, где её можно открыть снова или удалить.</p></section>
            <section><h3>YouTube и история</h3><p>Вставь ссылку на доступный без авторизации ролик. Приложение сохранит MP3 в папку «Загрузки» и начнёт разделение на вокал и инструментал. При первом запуске автоматически загружаются yt-dlp, FFmpeg и Node.js. Выбери обработанную песню в истории, чтобы восстановить её графики и дорожки.</p></section>
            <section><h3>Графики и сравнение</h3><p>Вертикальная ось графика показывает высоту ноты в герцах, горизонтальная — время. Нажми на график или ноту, чтобы прослушать дорожку с выбранного места. На совмещённом графике можно передвинуть свою партию ползунком и слушать обе дорожки вместе. Нота считается совпавшей, если разница высоты не больше 50 центов.</p></section>
          </div>
        </details>
        <section class="youtube-import recorder-panel">
          <div class="recorder-panel-heading"><div><span class="eyebrow">Твой ролик</span><h2>Скачать аудио с YouTube</h2></div></div>
          <div class="youtube-import-controls"><label for="youtube-url">Ссылка на YouTube</label><div><input id="youtube-url" type="url" data-youtube-url placeholder="https://www.youtube.com/watch?v=…" autocomplete="url"><button class="primary-button" type="button" data-youtube-start>Скачать MP3 и разделить</button><button class="secondary-button" type="button" data-youtube-cancel hidden>Отменить</button></div></div>
          <div class="recorder-history" data-reference-history-wrap><label for="recorder-reference-history" data-reference-history-label>История обработанных песен</label><select id="recorder-reference-history" data-reference-history disabled><option value="">Загружаю сохранённые обработки…</option></select></div>
          <p class="reference-status" data-youtube-status role="status" aria-live="polite">Готово к загрузке.</p>
          <div class="youtube-progress" data-youtube-progress-wrap hidden><progress max="100" value="0" data-youtube-progress></progress><span data-youtube-progress-value>0%</span></div>
          <div class="reference-stems" data-reference-stems hidden></div>
          <p class="reference-status" data-reference-status role="status" aria-live="polite">Эталон не выбран.</p>
        </section>

        <div class="recorder-live-card">
          <div><span class="eyebrow">Сейчас звучит</span><div class="recorder-live-note" data-recorder-note>—</div><span class="recorder-live-hz" data-recorder-hz>— Гц</span></div>
          <div class="recorder-live-meta"><span data-recorder-clock>00:00</span><small data-recorder-confidence>Нет ноты</small></div>
        </div>

        <section class="recorder-comparison" aria-label="Сравнение моей записи и эталонной вокальной дорожки">
          <div class="recorder-comparison-column" data-compare-side="own">
            <h2 class="recorder-comparison-title">Моя запись</h2>
            <div class="reference-vocal-player recorder-own-player" data-recorder-playback><p class="recorder-empty-analysis">Запись пока отсутствует.</p></div>
            <section class="recorder-panel" aria-labelledby="recorder-chart-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Высота, не громкость</span><h2 id="recorder-chart-title">График нот и частоты</h2></div><span class="recorder-chart-key"><i></i> основная частота</span></div><div class="recorder-chart" data-recorder-chart></div></section>
            <section class="recorder-panel recorder-analysis" aria-labelledby="recorder-analysis-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Разбор записи</span><h2 id="recorder-analysis-title">Ноты по времени</h2></div><span class="recorder-note-count" data-recorder-count>0 нот</span></div><div class="recorder-table-wrap" data-recorder-table></div></section>
          </div>
          <div class="recorder-comparison-column" data-compare-side="reference">
            <h2 class="recorder-comparison-title">Эталонная акапелла</h2>
            <div class="reference-vocal-player" data-reference-vocal-player><p class="recorder-empty-analysis">Эталонная акапелла не выбрана.</p></div>
            <section class="recorder-panel" aria-labelledby="reference-chart-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Высота вокальной дорожки</span><h2 id="reference-chart-title">График нот и частоты</h2></div><span class="recorder-chart-key"><i></i> основная частота</span></div><div class="recorder-chart" data-reference-chart></div></section>
            <section class="recorder-panel recorder-analysis" aria-labelledby="reference-analysis-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Разбор эталона</span><h2 id="reference-analysis-title">Ноты по времени</h2></div><span class="recorder-note-count" data-reference-count>0 нот</span></div><div class="recorder-table-wrap" data-reference-table><p class="recorder-empty-analysis">Нет данных.</p></div></section>
          </div>
        </section>

        <section class="recorder-overlay-panel recorder-panel" aria-labelledby="recorder-overlay-title">
          <div class="recorder-panel-heading"><div><span class="eyebrow">Сравнение партий</span><h2 id="recorder-overlay-title">Совмещённый график нот</h2></div></div>
          <div class="recorder-overlay-toolbar">
            <div class="recorder-overlay-legend"><span><i class="recorder-overlay-swatch reference"></i> Эталонная акапелла</span><span><i class="recorder-overlay-swatch own"></i> Моя запись</span></div>
            <div class="recorder-comparison-transport"><button class="primary-button" type="button" data-comparison-play disabled>▶ Слушать фрагменты</button><button class="secondary-button" type="button" data-comparison-stop disabled>■ Остановить</button></div>
          </div>
          <div class="recorder-clip-controls" aria-label="Выбор фрагментов для сравнения">
            <fieldset class="recorder-clip-row"><legend>Фрагмент эталонной акапеллы</legend><label>От <input type="number" min="0" step="0.01" value="0" data-comparison-clip-start="reference" disabled> с</label><label>До <input type="number" min="0.01" step="0.01" value="0" data-comparison-clip-end="reference" disabled> с</label><output data-comparison-clip-duration="reference">—</output><button class="secondary-button" type="button" data-comparison-clip-reset="reference" disabled>Вся запись</button></fieldset>
            <fieldset class="recorder-clip-row"><legend>Фрагмент моей записи</legend><label>От <input type="number" min="0" step="0.01" value="0" data-comparison-clip-start="own" disabled> с</label><label>До <input type="number" min="0.01" step="0.01" value="0" data-comparison-clip-end="own" disabled> с</label><output data-comparison-clip-duration="own">—</output><button class="secondary-button" type="button" data-comparison-clip-reset="own" disabled>Вся запись</button></fieldset>
          </div>
          <div class="recorder-comparison-volumes" aria-label="Громкость дорожек">
            <label><span>Громкость эталона</span><input type="range" min="0" max="100" value="100" data-comparison-volume="reference" disabled><output data-comparison-volume-value="reference">100%</output></label>
            <label><span>Громкость моей записи</span><input type="range" min="0" max="100" value="100" data-comparison-volume="own" disabled><output data-comparison-volume-value="own">100%</output></label>
          </div>
          <div class="recorder-alignment">
            <label for="recorder-alignment-offset">Сдвиг моей записи относительно эталона</label>
            <div class="recorder-alignment-controls"><button class="secondary-button" type="button" data-alignment-step="-0.1" aria-label="Сдвинуть мою запись влево на 0,1 секунды" disabled>−0,1 с</button><input id="recorder-alignment-offset" type="range" min="0" max="1000" step="1" value="500" data-comparison-offset disabled><button class="secondary-button" type="button" data-alignment-step="0.1" aria-label="Сдвинуть мою запись вправо на 0,1 секунды" disabled>+0,1 с</button><output data-comparison-offset-value>0,0 с</output><button class="secondary-button" type="button" data-alignment-reset disabled>Сбросить</button></div>
          </div>
          <div class="recorder-overlay-chart" data-comparison-chart></div>
          <p class="reference-status" data-comparison-status role="status" aria-live="polite">Нет данных для сравнения.</p>
        </section>

        <section class="recorder-note-comparison recorder-panel" aria-labelledby="recorder-note-comparison-title">
          <div class="recorder-panel-heading"><div><span class="eyebrow">Итоговое сопоставление</span><h2 id="recorder-note-comparison-title">Какие ноты совпали</h2></div></div>
          <div class="recorder-match-summary" data-note-comparison-summary></div>
          <div class="recorder-table-wrap" data-note-comparison-table><p class="recorder-empty-analysis">Нет данных для сравнения.</p></div>
        </section>
      </section>
    `;
  }

  function median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function detectPitch(buffer, sampleRate) {
    let mean = 0;
    for (let index = 0; index < buffer.length; index += 1) mean += buffer[index];
    mean /= buffer.length;

    let rms = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      const sample = buffer[index] - mean;
      rms += sample * sample;
    }
    rms = Math.sqrt(rms / buffer.length);
    if (rms < 0.012) return { rms, pitch: null, clarity: 0 };

    const minLag = Math.floor(sampleRate / 1000);
    const maxLag = Math.min(Math.floor(sampleRate / 65), Math.floor(buffer.length / 2));
    const maxOffset = buffer.length - maxLag;
    const difference = new Float64Array(maxLag + 1);
    let runningDifference = 0;

    for (let lag = 1; lag <= maxLag; lag += 1) {
      let sum = 0;
      for (let index = 0; index < maxOffset; index += 1) {
        const first = buffer[index] - mean;
        const second = buffer[index + lag] - mean;
        const delta = first - second;
        sum += delta * delta;
      }
      runningDifference += sum;
      difference[lag] = sum;
      difference[lag] = runningDifference > 0 ? sum * lag / runningDifference : 1;
    }

    let bestLag = -1;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      if (difference[lag] < 0.18) {
        while (lag + 1 <= maxLag && difference[lag + 1] < difference[lag]) lag += 1;
        bestLag = lag;
        break;
      }
    }
    if (bestLag < 0) {
      let best = Infinity;
      for (let lag = minLag; lag <= maxLag; lag += 1) {
        if (difference[lag] < best) {
          best = difference[lag];
          bestLag = lag;
        }
      }
      if (best > 0.36) return { rms, pitch: null, clarity: 0 };
    }

    const left = difference[Math.max(minLag, bestLag - 1)];
    const center = difference[bestLag];
    const right = difference[Math.min(maxLag, bestLag + 1)];
    const denominator = left - 2 * center + right;
    const adjustment = denominator ? 0.5 * (left - right) / denominator : 0;
    const refinedLag = bestLag + Math.max(-0.5, Math.min(0.5, adjustment));
    const pitch = sampleRate / refinedLag;
    return { rms, pitch: pitch >= 65 && pitch <= 1000 ? pitch : null, clarity: Math.max(0, 1 - center) };
  }

  function xPosition(seconds, from, to, width) {
    return width * (seconds - from) / Math.max(0.01, to - from);
  }

  function yPosition(hz, height) {
    const midi = Math.max(minMidi, Math.min(maxMidi, frequencyToMidiFloat(hz)));
    return height - (midi - minMidi) / (maxMidi - minMidi) * height;
  }

  function chartMarkup(recording) {
    const width = 900;
    const height = 258;
    const elapsed = recording.elapsed || 0;
    const to = Math.max(10, elapsed);
    const from = recording.finished ? 0 : Math.max(0, to - chartSeconds);
    const plotWidth = recording.finished ? Math.max(900, (to - from) * 30) : width;
    const plotSamples = recording.samples.filter((sample) => sample.time >= from && sample.time <= to);
    const groups = [];
    let current = [];
    for (const sample of plotSamples) {
      if (sample.hz === null) {
        if (current.length) groups.push(current);
        current = [];
      } else {
        current.push(sample);
      }
    }
    if (current.length) groups.push(current);

    const paths = groups.map((group) => {
      const commands = group.map((sample) => `${xPosition(sample.time, from, to, plotWidth).toFixed(1)},${yPosition(sample.hz, height).toFixed(1)}`);
      return commands.length > 1 ? `<polyline class="recorder-pitch-line" points="${commands.join(" ")}" />` : "";
    }).join("");
    const playhead = recording.finished
      ? `<line class="recorder-playhead" data-recorder-playhead x1="0" y1="0" x2="0" y2="${height}" />`
      : "";
    const noteTicks = [];
    const plotGridLines = [];
    for (let midi = minMidi; midi <= maxMidi; midi += 3) {
      const y = yPosition(440 * 2 ** ((midi - 69) / 12), height);
      const isC = midi % 12 === 0;
      const hz = 440 * 2 ** ((midi - 69) / 12);
      noteTicks.push(`<g class="recorder-y-tick"><line x1="72" y1="${y.toFixed(1)}" x2="80" y2="${y.toFixed(1)}"/><text x="70" y="${(y + 4).toFixed(1)}" text-anchor="end">${isC ? `${midiName(midi)} · ${hz.toFixed(0)} Hz` : `${hz.toFixed(0)} Hz`}</text></g>`);
      plotGridLines.push(`<g class="recorder-y-tick"><line x1="0" y1="${y.toFixed(1)}" x2="${plotWidth}" y2="${y.toFixed(1)}"/></g>`);
    }
    const tickInterval = to <= 30 ? 5 : to <= 120 ? 10 : to <= 600 ? 30 : 60;
    const firstTick = Math.ceil(from / tickInterval) * tickInterval;
    const timeTicks = [];
    for (let time = firstTick; time <= to; time += tickInterval) {
      const x = xPosition(time, from, to, plotWidth);
      timeTicks.push(`<g class="recorder-x-tick"><line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${height}"/><text x="${x.toFixed(1)}" y="${height + 22}" text-anchor="middle">${formatTime(time)}</text></g>`);
    }
    const empty = recording.samples.some((sample) => sample.hz !== null) ? "" : `<text class="recorder-chart-empty" x="${plotWidth / 2}" y="${height / 2}" text-anchor="middle">Нет данных</text>`;

    return `<div class="recorder-chart-axis" aria-hidden="true"><svg viewBox="0 0 80 310" width="80" height="310"><g transform="translate(0 12)">${noteTicks.join("")}</g></svg></div><div class="recorder-chart-scroller"><svg class="recorder-svg ${recording.finished ? "is-playable" : ""}" viewBox="0 0 ${plotWidth} 310" style="width:${plotWidth}px" data-svg-width="${plotWidth}" data-plot-width="${plotWidth}" data-chart-from="${from}" data-chart-to="${to}" role="img" aria-label="График высоты нот по времени в герцах. Нажми на участок ноты, чтобы воспроизвести запись с её начала"><g transform="translate(0 12)">${plotGridLines.join("")}${timeTicks.join("")}${paths}${playhead}</g>${empty}<text class="recorder-x-label" x="${plotWidth / 2}" y="304" text-anchor="middle">Время от начала записи</text></svg></div>`;
  }

  function liveSegments(recording) {
    const segments = [...recording.notes];
    if (recording.current) {
      segments.push({
        midi: recording.current.midi,
        start: recording.current.start,
        end: recording.elapsed,
        hz: median(recording.current.frequencies) || 440 * 2 ** ((recording.current.midi - 69) / 12),
        live: true,
      });
    }
    return segments;
  }

  function noteTableMarkup(recording) {
    const segments = liveSegments(recording);
    if (!segments.length) return `<p class="recorder-empty-analysis">Нет нот.</p>`;
    return `<table class="recorder-table"><thead><tr><th>Нота</th><th>Начало</th><th>Конец</th><th>Длительность</th><th>Частота</th></tr></thead><tbody>${segments.map((segment, index) => {
      const duration = Math.max(0, segment.end - segment.start);
      const seek = recording.finished && !segment.live ? `data-recorder-seek="${index}" data-recorder-side="${recording.side || "own"}" tabindex="0" role="button" aria-label="Воспроизвести запись начиная с ноты ${midiName(segment.midi)}, ${segment.start.toFixed(2)} секунды"` : "";
      return `<tr class="${seek ? "recorder-note-row" : ""}" ${seek}><td><strong>${midiName(segment.midi)}</strong>${segment.live ? `<small>звучит</small>` : ""}</td><td>${segment.start.toFixed(2)} с</td><td>${segment.live ? "сейчас" : `${segment.end.toFixed(2)} с`}</td><td>${duration.toFixed(2)} с</td><td>${segment.hz.toFixed(1)} Гц</td></tr>`;
    }).join("")}</tbody></table>`;
  }

  function highlightPlayingNote(recording, time) {
    const container = recording.container;
    if (!container?.querySelector("[data-recorder-screen]")) return;
    const index = recording.notes.findIndex((segment) => time >= segment.start && time <= segment.end);
    const side = recording.side || "own";
    const rows = container.querySelectorAll(`[data-recorder-side="${side}"][data-recorder-seek]`);
    rows.forEach((row) => {
      row.classList.toggle("is-playing", Number(row.dataset.recorderSeek) === index && index >= 0);
      if (Number(row.dataset.recorderSeek) === index && index >= 0) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    });
    const activeRow = index >= 0 ? container.querySelector(`[data-recorder-side="${side}"][data-recorder-seek="${index}"]`) : null;
    if (index >= 0 && recording.highlightedNoteIndex !== index && activeRow) {
      const tableWrap = activeRow.closest(".recorder-table-wrap");
      if (tableWrap) {
        const rowTop = activeRow.getBoundingClientRect().top - tableWrap.getBoundingClientRect().top + tableWrap.scrollTop;
        const nextTop = Math.max(0, rowTop - (tableWrap.clientHeight - activeRow.offsetHeight) / 2);
        tableWrap.scrollTo({ top: nextTop, behavior: "smooth" });
      }
    }
    recording.highlightedNoteIndex = index;
    const svg = container.querySelector(recording.side === "reference" ? "[data-reference-chart] .recorder-svg" : "[data-recorder-chart] .recorder-svg");
    const playhead = svg?.querySelector("[data-recorder-playhead]");
    if (!svg || !playhead) return;
    const from = Number(svg.dataset.chartFrom);
    const to = Number(svg.dataset.chartTo);
    const inView = time >= from && time <= to;
    const x = xPosition(time, from, to, Number(svg.dataset.plotWidth));
    playhead.setAttribute("x1", String(x));
    playhead.setAttribute("x2", String(x));
    playhead.style.opacity = inView ? "1" : "0";
    const scroller = svg.closest(".recorder-chart-scroller");
    if (inView && scroller?.clientWidth) {
      const visibleWidth = scroller.clientWidth;
      const margin = visibleWidth * 0.18;
      const visibleRight = scroller.scrollLeft + visibleWidth;
      if (x < scroller.scrollLeft + margin || x > visibleRight - margin) {
        scroller.scrollLeft = Math.max(0, Math.min(scroller.scrollWidth - visibleWidth, x - visibleWidth * 0.68));
      }
    }
  }

  function playFromNote(recording, index) {
    const segment = recording.notes[index];
    const audio = recording.container?.querySelector(recording.audioSelector || "[data-recorder-playback] audio");
    if (!segment || !audio || !recording.finished) return;

    const seekAndPlay = () => {
      if (run !== recording && reference !== recording) return;
      try {
        recording.playingSegmentIndex = undefined;
        audio.currentTime = Math.min(segment.start, Math.max(0, (audio.duration || segment.start) - 0.02));
        const playback = audio.play();
        if (playback?.catch) playback.catch(() => {
          const status = recording.container?.querySelector("[data-recorder-status]");
          if (status) status.textContent = "Не удалось воспроизвести аудио. Нажми кнопку запуска в плеере.";
        });
      } catch {
        const status = recording.container?.querySelector("[data-recorder-status]");
        if (status) status.textContent = "Не удалось перейти к выбранной ноте.";
      }
    };

    if (audio.readyState >= 1) seekAndPlay();
    else {
      const status = recording.container?.querySelector("[data-recorder-status]");
      if (status) status.textContent = `Загружаю запись к ноте ${midiName(segment.midi)} · ${segment.start.toFixed(2)} с`;
      audio.addEventListener("loadedmetadata", seekAndPlay, { once: true });
      audio.load();
    }
  }

  function updateOwnHistorySelectionControls(container) {
    const checkboxes = [...container.querySelectorAll("[data-own-history-check]")];
    const selected = checkboxes.filter((checkbox) => checkbox.checked).length;
    const count = container.querySelector("[data-own-selected-count]");
    const deleteButton = container.querySelector("[data-own-delete-selected]");
    const selectAllButton = container.querySelector("[data-own-select-all]");
    if (count) count.textContent = String(selected);
    if (deleteButton) deleteButton.disabled = selected === 0;
    if (selectAllButton) selectAllButton.textContent = checkboxes.length > 0 && selected === checkboxes.length ? "Снять выбор" : "Выбрать все";
  }

  function refreshOwnHistory(container) {
    const summary = container.querySelector("[data-own-history-summary]");
    const list = container.querySelector("[data-own-history-list]");
    if (!summary || !list) return;
    summary.textContent = `История моих записей · ${ownHistoryLoaded ? ownRecordingHistory.length : "…"}`;
    if (!ownHistoryLoaded) {
      list.innerHTML = `<p class="recorder-empty-analysis">${escapeText(ownHistoryLoadError || "Загружаю историю записей…")}</p>`;
    } else if (!ownRecordingHistory.length) {
      list.innerHTML = `<p class="recorder-empty-analysis">Пока нет сохранённых записей.</p>`;
    } else {
      list.innerHTML = ownRecordingHistory.map((entry) => {
        const date = new Date(entry.createdAt);
        const dateLabel = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
        const noteCount = Number(entry.noteCount) || 0;
        const noteLabel = noteCount % 10 === 1 && noteCount % 100 !== 11 ? "нота" : noteCount % 10 >= 2 && noteCount % 10 <= 4 && !(noteCount % 100 >= 12 && noteCount % 100 <= 14) ? "ноты" : "нот";
        const current = run?.id === entry.id;
        return `<div class="recorder-own-history-row ${current ? "is-current" : ""}"><label class="recorder-own-history-check"><input type="checkbox" data-own-history-check value="${escapeText(entry.id)}" aria-label="Выбрать запись ${escapeText(entry.name)}"><span class="recorder-own-history-meta"><strong>${escapeText(entry.name)}</strong><small>${escapeText(dateLabel)} · ${formatTime(entry.elapsed)} · ${noteCount} ${noteLabel}</small></span></label><div class="recorder-own-history-row-actions"><button class="secondary-button" type="button" data-own-history-open="${escapeText(entry.id)}">${current ? "Открыта" : "Показать"}</button><button class="secondary-button recorder-history-delete" type="button" data-own-history-delete="${escapeText(entry.id)}" aria-label="Удалить запись ${escapeText(entry.name)}">Удалить</button></div></div>`;
      }).join("");
    }
    updateOwnHistorySelectionControls(container);
  }

  async function loadOwnRecordingHistory(container) {
    if (!window.VQ2OwnRecordings) {
      ownHistoryLoaded = true;
      ownHistoryLoadError = "История доступна после установки новой версии приложения.";
      refreshOwnHistory(container);
      return;
    }
    if (ownHistoryLoaded) {
      refreshOwnHistory(container);
      return;
    }
    if (!ownHistoryLoadPromise) {
      ownHistoryLoadPromise = window.VQ2OwnRecordings.list()
        .then((records) => {
          ownRecordingHistory = Array.isArray(records) ? records : [];
          ownHistoryLoaded = true;
          ownHistoryLoadError = "";
        })
        .catch((error) => {
          ownHistoryLoaded = true;
          ownHistoryLoadError = `Не удалось загрузить историю: ${error.message || "ошибка чтения"}`;
          ownRecordingHistory = [];
        })
        .finally(() => { ownHistoryLoadPromise = null; });
    }
    await ownHistoryLoadPromise;
    refreshOwnHistory(container);
  }

  async function persistOwnRecording(recording, audioBlob) {
    try {
      await loadOwnRecordingHistory(recording.container);
      const audio = new Uint8Array(await audioBlob.arrayBuffer());
      const saved = await window.VQ2OwnRecordings.save({
        id: recording.id,
        name: recording.name,
        createdAt: recording.createdAt,
        elapsed: recording.elapsed,
        mimeType: recording.mimeType || audioBlob.type || "audio/webm",
        samples: recording.samples,
        notes: recording.notes,
        audio,
      });
      ownRecordingHistory = [saved, ...ownRecordingHistory.filter((entry) => entry.id !== saved.id)];
      ownHistoryLoaded = true;
      ownHistoryLoadError = "";
      refreshOwnHistory(recording.container);
      if (run === recording) {
        const status = recording.container?.querySelector("[data-recorder-status]");
        if (status) status.textContent = "Запись сохранена в истории.";
      }
    } catch (error) {
      if (run === recording) {
        const status = recording.container?.querySelector("[data-recorder-status]");
        if (status) status.textContent = `Не удалось сохранить запись в историю: ${error.message || "ошибка записи"}`;
      }
    }
  }

  async function openOwnRecording(id, container) {
    if (!window.VQ2OwnRecordings) return;
    if (run?.recording || run?.starting) stop(false);
    const requestId = ++ownHistorySelectionRequest;
    const status = container.querySelector("[data-recorder-status]");
    if (status) status.textContent = "Загружаю запись из истории…";
    try {
      const saved = await window.VQ2OwnRecordings.load(id);
      if (requestId !== ownHistorySelectionRequest) return;
      const { audio, ...metadata } = saved;
      run?.container?.querySelector("[data-recorder-playback] audio")?.pause();
      if (run?.audioUrl) URL.revokeObjectURL(run.audioUrl);
      const blob = new Blob([audio], { type: metadata.mimeType || "audio/webm" });
      run = {
        ...metadata,
        container,
        side: "own",
        audioSelector: "[data-recorder-playback] audio",
        audioUrl: URL.createObjectURL(blob),
        finished: true,
        recording: false,
        starting: false,
        error: "",
        liveHz: null,
        liveMidi: null,
        persisted: true,
        renderOnStop: true,
      };
      refreshView(run);
      refreshOwnHistory(container);
      if (status) status.textContent = `Открыта запись · ${run.name}`;
    } catch (error) {
      if (status) status.textContent = `Не удалось открыть запись: ${error.message || "ошибка чтения"}`;
    }
  }

  function clearOwnRecordingView(container) {
    const playback = container.querySelector("[data-recorder-playback]");
    playback?.querySelector("audio")?.pause();
    if (playback) playback.innerHTML = `<p class="recorder-empty-analysis">Запись пока отсутствует.</p>`;
    const chart = container.querySelector("[data-recorder-chart]");
    const table = container.querySelector("[data-recorder-table]");
    if (chart) chart.innerHTML = "";
    if (table) table.innerHTML = `<p class="recorder-empty-analysis">Нет нот.</p>`;
    const count = container.querySelector("[data-recorder-count]");
    if (count) count.textContent = "0 нот";
    const note = container.querySelector("[data-recorder-note]");
    const hz = container.querySelector("[data-recorder-hz]");
    const clock = container.querySelector("[data-recorder-clock]");
    const confidence = container.querySelector("[data-recorder-confidence]");
    if (note) note.textContent = "—";
    if (hz) hz.textContent = "— Гц";
    if (clock) clock.textContent = "00:00";
    if (confidence) confidence.textContent = "Нет ноты";
  }

  async function deleteOwnRecordings(ids, container) {
    const uniqueIds = [...new Set(ids)].filter((id) => ownRecordingHistory.some((entry) => entry.id === id));
    if (!uniqueIds.length || !window.VQ2OwnRecordings) return;
    const status = container.querySelector("[data-recorder-status]");
    try {
      const deletedIds = await window.VQ2OwnRecordings.deleteMany(uniqueIds);
      if (run?.id && deletedIds.includes(run.id)) {
        run.container?.querySelector("[data-recorder-playback] audio")?.pause();
        if (run.audioUrl) URL.revokeObjectURL(run.audioUrl);
        run = null;
        clearOwnRecordingView(container);
      }
      ownRecordingHistory = ownRecordingHistory.filter((entry) => !deletedIds.includes(entry.id));
      refreshOwnHistory(container);
      refreshComparison(container);
      if (status) status.textContent = `Удалено записей: ${deletedIds.length}.`;
    } catch (error) {
      if (status) status.textContent = `Не удалось удалить записи: ${error.message || "ошибка удаления"}`;
    }
  }

  function refreshView(recording) {
    const container = recording.container;
    if (!container?.querySelector("[data-recorder-screen]")) return;
    const chart = container.querySelector("[data-recorder-chart]");
    const table = container.querySelector("[data-recorder-table]");
    const note = container.querySelector("[data-recorder-note]");
    const hzLabel = container.querySelector("[data-recorder-hz]");
    const clock = container.querySelector("[data-recorder-clock]");
    const confidence = container.querySelector("[data-recorder-confidence]");
    const status = container.querySelector("[data-recorder-status]");
    const count = container.querySelector("[data-recorder-count]");
    if (!chart || !table || !note || !hzLabel) return;

    chart.innerHTML = chartMarkup(recording);
    table.innerHTML = noteTableMarkup(recording);
    const total = liveSegments(recording).length;
    const lastTwo = total % 100;
    const lastOne = total % 10;
    const noun = lastTwo >= 11 && lastTwo <= 14 ? "нот" : lastOne === 1 ? "нота" : lastOne >= 2 && lastOne <= 4 ? "ноты" : "нот";
    count.textContent = `${total} ${noun}`;
    clock.textContent = formatTime(recording.elapsed);
    if (recording.liveHz) {
      note.textContent = midiName(recording.liveMidi);
      hzLabel.textContent = `${recording.liveHz.toFixed(1)} Гц`;
      confidence.textContent = "Высота основной ноты";
    } else {
      note.textContent = "—";
      hzLabel.textContent = "— Гц";
      confidence.textContent = recording.recording ? "Жду ноту" : "Нет ноты";
    }
    if (status) status.textContent = recording.recording ? `Идёт запись · ${formatTime(recording.elapsed)}` : recording.starting ? "Запрашиваю доступ к микрофону…" : recording.error || (recording.finished ? `Запись завершена · ${formatTime(recording.elapsed)}` : "Готово к записи");
    container.querySelector("[data-recorder-start]").disabled = recording.recording || recording.starting;
    container.querySelector("[data-recorder-stop]").disabled = !recording.recording;

    const playback = container.querySelector("[data-recorder-playback]");
    const existingAudio = playback?.querySelector("audio");
    const recordingKey = recording.id || recording.audioUrl;
    if (recording.audioUrl && playback && existingAudio?.dataset.recordingKey !== recordingKey) {
      playback.innerHTML = `<h2>${escapeText(recording.name || "Моя запись")}</h2><audio controls preload="metadata" src="${recording.audioUrl}"></audio>`;
      const audio = playback.querySelector("audio");
      audio.dataset.recordingKey = recordingKey;
      applyComparisonVolumes(container);
      const updateChartPosition = () => {
        highlightPlayingNote(recording, audio.currentTime);
        updateComparisonPlayheads(container);
      };
      audio.addEventListener("timeupdate", updateChartPosition);
      audio.addEventListener("seeking", updateChartPosition);
      audio.addEventListener("seeked", updateChartPosition);
      audio.addEventListener("play", () => {
        const selected = recording.notes.find((segment) => audio.currentTime >= segment.start && audio.currentTime <= segment.end);
        if (selected && status) status.textContent = `Воспроизведение · ${midiName(selected.midi)} · ${selected.start.toFixed(2)} с`;
      });
      audio.addEventListener("pause", () => {
        if (recording.finished && status) status.textContent = `Запись завершена · ${formatTime(recording.elapsed)}`;
      });
      audio.addEventListener("ended", () => {
        recording.playingSegmentIndex = undefined;
        highlightPlayingNote(recording, -1);
      });
    }
    const download = container.querySelector("[data-recorder-download]");
    if (download && recording.audioUrl) {
      download.href = recording.audioUrl;
      download.hidden = false;
      download.download = `vocal-quest-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.webm`;
    }
    if (recording.finished) refreshComparison(container);
  }

  function refreshReference(container) {
    const status = container.querySelector("[data-reference-status]");
    const chart = container.querySelector("[data-reference-chart]");
    const table = container.querySelector("[data-reference-table]");
    const count = container.querySelector("[data-reference-count]");
    const player = container.querySelector("[data-reference-vocal-player]");
    if (!chart || !table || !count || !player) return;
    chart.innerHTML = reference ? chartMarkup(reference) : "";
    if (reference) {
      table.innerHTML = noteTableMarkup(reference);
      const total = reference.notes.length;
      const lastTwo = total % 100;
      const lastOne = total % 10;
      count.textContent = `${total} ${lastTwo >= 11 && lastTwo <= 14 ? "нот" : lastOne === 1 ? "нота" : lastOne >= 2 && lastOne <= 4 ? "ноты" : "нот"}`;
      player.innerHTML = `<h3>${escapeText(reference.name)} · акапелла</h3><audio controls preload="metadata" src="${reference.audioUrl}"></audio>`;
      const audio = player.querySelector("audio");
      applyComparisonVolumes(container);
      const updateChartPosition = () => {
        highlightPlayingNote(reference, audio.currentTime);
        updateComparisonPlayheads(container);
      };
      audio.addEventListener("timeupdate", updateChartPosition);
      audio.addEventListener("seeking", updateChartPosition);
      audio.addEventListener("seeked", updateChartPosition);
    } else {
      table.innerHTML = `<p class="recorder-empty-analysis">Нет эталонных нот.</p>`;
      count.textContent = "0 нот";
      player.innerHTML = `<p class="recorder-empty-analysis">Эталонная акапелла не выбрана.</p>`;
    }
    if (status) status.textContent = reference ? `Готово · ${reference.name} · ${formatTime(reference.elapsed)}` : status.textContent;
  }

  function pitchLineMarkup(samples, timeShift, from, to, width, height, className) {
    const groups = [];
    let current = [];
    const finishGroup = () => {
      if (current.length) groups.push(current);
      current = [];
    };
    for (const sample of samples) {
      const time = sample.time + timeShift;
      if (sample.hz === null || time < from || time > to) {
        finishGroup();
        continue;
      }
      current.push(`${xPosition(time, from, to, width).toFixed(1)},${yPosition(sample.hz, height).toFixed(1)}`);
    }
    finishGroup();
    return groups.map((points) => points.length > 1
      ? `<polyline class="${className}" points="${points.join(" ")}"/>`
      : `<circle class="${className}" cx="${points[0].split(",")[0]}" cy="${points[0].split(",")[1]}" r="2.4"/>`
    ).join("");
  }

  function ensureComparisonClips() {
    const referenceId = reference?.id || reference?.name || "reference";
    const ownId = run?.id || run?.name || "own";
    if (comparisonClips.referenceId !== referenceId) {
      comparisonClips.referenceId = referenceId;
      comparisonClips.referenceStart = 0;
      comparisonClips.referenceEnd = reference.elapsed;
    }
    if (comparisonClips.ownId !== ownId) {
      comparisonClips.ownId = ownId;
      comparisonClips.ownStart = 0;
      comparisonClips.ownEnd = run.elapsed;
    }
    comparisonClips.referenceStart = Math.max(0, Math.min(reference.elapsed, comparisonClips.referenceStart));
    comparisonClips.referenceEnd = Math.max(comparisonClips.referenceStart, Math.min(reference.elapsed, comparisonClips.referenceEnd));
    comparisonClips.ownStart = Math.max(0, Math.min(run.elapsed, comparisonClips.ownStart));
    comparisonClips.ownEnd = Math.max(comparisonClips.ownStart, Math.min(run.elapsed, comparisonClips.ownEnd));
  }

  function updateComparisonClipControls(container, disabled) {
    const fields = [
      { side: "reference", start: comparisonClips.referenceStart, end: comparisonClips.referenceEnd, duration: reference?.elapsed || 0 },
      { side: "own", start: comparisonClips.ownStart, end: comparisonClips.ownEnd, duration: run?.elapsed || 0 },
    ];
    for (const field of fields) {
      const startInput = container.querySelector(`[data-comparison-clip-start="${field.side}"]`);
      const endInput = container.querySelector(`[data-comparison-clip-end="${field.side}"]`);
      const resetButton = container.querySelector(`[data-comparison-clip-reset="${field.side}"]`);
      const durationOutput = container.querySelector(`[data-comparison-clip-duration="${field.side}"]`);
      for (const control of [startInput, endInput, resetButton]) if (control) control.disabled = disabled;
      if (startInput) {
        startInput.max = String(field.duration);
        startInput.value = field.start.toFixed(2);
      }
      if (endInput) {
        endInput.max = String(field.duration);
        endInput.value = field.end.toFixed(2);
        endInput.min = String(Math.min(field.duration, field.start + 0.01));
      }
      if (durationOutput) durationOutput.textContent = disabled ? "—" : `${Math.max(0, field.end - field.start).toFixed(2)} с`;
    }
  }

  function comparisonChartMarkup() {
    const from = Math.min(0, comparisonOffset);
    const to = Math.max(10, reference.elapsed, run.elapsed + comparisonOffset);
    const range = Math.max(1, to - from);
    const width = Math.max(1200, range * 30);
    const height = 258;
    const ticks = [];
    const grid = [];
    for (let midi = minMidi; midi <= maxMidi; midi += 3) {
      const y = yPosition(440 * 2 ** ((midi - 69) / 12), height);
      const isC = midi % 12 === 0;
      const hz = 440 * 2 ** ((midi - 69) / 12);
      ticks.push(`<g class="recorder-y-tick"><line x1="72" y1="${y.toFixed(1)}" x2="80" y2="${y.toFixed(1)}"/><text x="70" y="${(y + 4).toFixed(1)}" text-anchor="end">${isC ? `${midiName(midi)} · ${hz.toFixed(0)} Hz` : `${hz.toFixed(0)} Hz`}</text></g>`);
      grid.push(`<g class="recorder-y-tick"><line x1="0" y1="${y.toFixed(1)}" x2="${width}" y2="${y.toFixed(1)}"/></g>`);
    }
    const interval = range <= 30 ? 5 : range <= 120 ? 10 : range <= 600 ? 30 : 60;
    const timeTicks = [];
    for (let time = Math.ceil(from / interval) * interval; time <= to; time += interval) {
      const x = xPosition(time, from, to, width);
      const shownTime = time < 0 ? `−${formatTime(-time)}` : formatTime(time);
      timeTicks.push(`<g class="recorder-x-tick"><line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${height}"/><text x="${x.toFixed(1)}" y="${height + 22}" text-anchor="middle">${shownTime}</text></g>`);
    }
    const referenceClipStartX = xPosition(comparisonClips.referenceStart, from, to, width);
    const referenceClipEndX = xPosition(comparisonClips.referenceEnd, from, to, width);
    const ownClipStartX = xPosition(comparisonClips.ownStart + comparisonOffset, from, to, width);
    const ownClipEndX = xPosition(comparisonClips.ownEnd + comparisonOffset, from, to, width);
    const clips = `<rect class="recorder-overlay-selection reference" x="${referenceClipStartX.toFixed(1)}" y="0" width="${Math.max(0, referenceClipEndX - referenceClipStartX).toFixed(1)}" height="${height}"/><rect class="recorder-overlay-selection own" x="${ownClipStartX.toFixed(1)}" y="0" width="${Math.max(0, ownClipEndX - ownClipStartX).toFixed(1)}" height="${height}"/>`;
    const referencePath = pitchLineMarkup(reference.samples, 0, from, to, width, height, "recorder-overlay-pitch-reference");
    const ownPath = pitchLineMarkup(run.samples, comparisonOffset, from, to, width, height, "recorder-overlay-pitch-own");
    return `<div class="recorder-chart-axis" aria-hidden="true"><svg viewBox="0 0 80 310" width="80" height="310"><g transform="translate(0 12)">${ticks.join("")}</g></svg></div><div class="recorder-chart-scroller"><svg class="recorder-svg recorder-overlay-svg is-playable" viewBox="0 0 ${width} 310" style="width:${width}px" data-svg-width="${width}" data-plot-width="${width}" data-chart-from="${from}" data-chart-to="${to}" role="img" tabindex="0" aria-label="Совмещённые графики эталонной акапеллы и моей записи. Нажми на время, чтобы услышать обе версии"><g transform="translate(0 12)">${clips}${grid.join("")}${timeTicks.join("")}${referencePath}${ownPath}<line class="recorder-overlay-playhead-reference" data-comparison-reference-playhead x1="0" y1="0" x2="0" y2="${height}"/><line class="recorder-overlay-playhead-own" data-comparison-own-playhead x1="0" y1="0" x2="0" y2="${height}"/></g><text class="recorder-x-label" x="${width / 2}" y="304" text-anchor="middle">Время относительно эталона</text></svg></div>`;
  }

  function comparisonOffsetRange(slider) {
    return { min: Number(slider.dataset.minOffset), max: Number(slider.dataset.maxOffset) };
  }

  function applyComparisonVolumes(container) {
    const referenceAudio = container.querySelector("[data-reference-vocal-player] audio");
    const ownAudio = container.querySelector("[data-recorder-playback] audio");
    if (referenceAudio) referenceAudio.volume = comparisonVolumes.reference;
    if (ownAudio) ownAudio.volume = comparisonVolumes.own;
    for (const side of ["reference", "own"]) {
      const input = container.querySelector(`[data-comparison-volume="${side}"]`);
      const output = container.querySelector(`[data-comparison-volume-value="${side}"]`);
      if (input) input.value = String(Math.round(comparisonVolumes[side] * 100));
      if (output) output.textContent = `${Math.round(comparisonVolumes[side] * 100)}%`;
    }
  }

  function formatOffset(value) {
    const sign = value > 0.04 ? "+" : "";
    return `${sign}${value.toFixed(1).replace(".", ",")} с`;
  }

  function refreshComparison(container) {
    const chart = container.querySelector("[data-comparison-chart]");
    const status = container.querySelector("[data-comparison-status]");
    const slider = container.querySelector("[data-comparison-offset]");
    const value = container.querySelector("[data-comparison-offset-value]");
    const playButton = container.querySelector("[data-comparison-play]");
    const stopButton = container.querySelector("[data-comparison-stop]");
    const volumeInputs = container.querySelectorAll("[data-comparison-volume]");
    const stepButtons = container.querySelectorAll("[data-alignment-step], [data-alignment-reset]");
    if (!chart || !status || !slider || !value || !playButton) return;

    const ready = Boolean(run?.finished && reference?.finished && run.container === container && reference.container === container);
    if (!ready) {
      if (comparisonPlayback?.container === container) finishComparisonPlayback(container, "");
      const missingReference = !reference?.finished;
      const missingRun = !run?.finished;
      status.textContent = missingReference && missingRun
        ? "Нет эталона и записи."
        : missingReference
          ? "Нет эталона."
          : "Нет записи.";
      chart.innerHTML = `<div class="recorder-overlay-empty">${status.textContent}</div>`;
      slider.disabled = true;
      stepButtons.forEach((button) => { button.disabled = true; });
      playButton.disabled = true;
      if (stopButton) stopButton.disabled = !comparisonPlayback;
      volumeInputs.forEach((input) => { input.disabled = true; });
      updateComparisonClipControls(container, true);
      refreshNoteComparison(container, false);
      return;
    }

    ensureComparisonClips();
    const minOffset = -Math.max(0, run.elapsed);
    const maxOffset = Math.max(0, reference.elapsed);
    comparisonOffset = Math.max(minOffset, Math.min(maxOffset, comparisonOffset));
    slider.dataset.minOffset = String(minOffset);
    slider.dataset.maxOffset = String(maxOffset);
    slider.value = String(maxOffset > minOffset ? Math.round((comparisonOffset - minOffset) / (maxOffset - minOffset) * 1000) : 500);
    slider.disabled = false;
    stepButtons.forEach((button) => { button.disabled = false; });
    volumeInputs.forEach((input) => { input.disabled = false; });
    updateComparisonClipControls(container, false);
    value.textContent = formatOffset(comparisonOffset);
    playButton.disabled = comparisonClips.referenceEnd - comparisonClips.referenceStart < 0.01 || comparisonClips.ownEnd - comparisonClips.ownStart < 0.01;
    if (stopButton) stopButton.disabled = !comparisonPlayback || comparisonPlayback.container !== container;
    applyComparisonVolumes(container);
    chart.innerHTML = comparisonChartMarkup();
    updateComparisonPlayheads(container);
    refreshNoteComparison(container, true);
  }

  function comparisonSeconds(value) {
    return `${Number(value).toFixed(2).replace(".", ",")} с`;
  }

  function comparisonFrequency(note) {
    return note.hz || 440 * 2 ** ((note.midi - 69) / 12);
  }

  function refreshNoteComparison(container, ready) {
    const summary = container.querySelector("[data-note-comparison-summary]");
    const table = container.querySelector("[data-note-comparison-table]");
    if (!summary || !table) return;
    if (!ready) {
      summary.innerHTML = "";
      table.innerHTML = `<p class="recorder-empty-analysis">Сравнение пока недоступно.</p>`;
      return;
    }
    const expectedNotes = reference.notes || [];
    const ownNotes = (run.notes || []).map((note, index) => ({
      ...note,
      start: note.start + comparisonOffset,
      end: note.end + comparisonOffset,
      originalStart: note.start,
      sourceIndex: index,
    })).sort((first, second) => first.start - second.start);
    if (!expectedNotes.length && !ownNotes.length) {
      summary.innerHTML = "";
      table.innerHTML = `<p class="recorder-empty-analysis">В обеих дорожках не получилось определить устойчивые ноты.</p>`;
      return;
    }

    const usedOwnNotes = new Set();
    const rows = [];
    let firstCandidate = 0;
    for (const expected of expectedNotes) {
      const expectedDuration = Math.max(0, expected.end - expected.start);
      const tolerance = Math.max(0.18, Math.min(0.65, expectedDuration * 0.5));
      while (firstCandidate < ownNotes.length && ownNotes[firstCandidate].end < expected.start - 0.65) firstCandidate += 1;
      let bestIndex = -1;
      let bestOverlap = -1;
      let bestGap = Number.POSITIVE_INFINITY;
      for (let index = firstCandidate; index < ownNotes.length; index += 1) {
        const own = ownNotes[index];
        if (own.start > expected.end + 0.65) break;
        const overlap = Math.max(0, Math.min(expected.end, own.end) - Math.max(expected.start, own.start));
        const gap = Math.max(0, own.start - expected.end, expected.start - own.end);
        if (gap > tolerance || (usedOwnNotes.has(index) && overlap === 0)) continue;
        if (overlap > bestOverlap || (overlap === bestOverlap && gap < bestGap)) {
          bestIndex = index;
          bestOverlap = overlap;
          bestGap = gap;
        }
      }
      if (bestIndex < 0) {
        rows.push({ kind: "missing", expected, own: null, status: "Нет своей ноты", seekTime: expected.start });
        continue;
      }
      const own = ownNotes[bestIndex];
      usedOwnNotes.add(bestIndex);
      const cents = 1200 * Math.log2(comparisonFrequency(own) / comparisonFrequency(expected));
      const matched = Math.abs(cents) <= 50;
      const pitchStatus = matched ? "Совпало" : `${cents > 0 ? "Выше" : "Ниже"} на ${Math.abs(cents).toFixed(0)} центов`;
      rows.push({ kind: matched ? "match" : "pitch", expected, own, cents, pitchStatus, seekTime: expected.start });
    }
    const extraNotes = ownNotes.filter((_, index) => !usedOwnNotes.has(index));
    extraNotes.forEach((own) => rows.push({ kind: "extra", expected: null, own, seekTime: own.start }));

    const matchedCount = rows.filter((row) => row.kind === "match").length;
    const pitchMissCount = rows.filter((row) => row.kind === "pitch").length;
    const missingCount = rows.filter((row) => row.kind === "missing").length;
    summary.innerHTML = `<div class="recorder-match-stat is-match"><strong>${matchedCount}</strong><span>совпало</span></div><div class="recorder-match-stat is-pitch"><strong>${pitchMissCount}</strong><span>мимо по высоте</span></div><div class="recorder-match-stat is-missing"><strong>${missingCount}</strong><span>не спето</span></div><div class="recorder-match-stat is-extra"><strong>${extraNotes.length}</strong><span>лишних нот</span></div>`;
    const rowMarkup = rows.map((row, index) => {
      const expectedLabel = row.expected ? midiName(row.expected.midi) : "—";
      const ownLabel = row.own ? midiName(row.own.midi) : "—";
      const time = row.expected ? row.expected.start : row.own.start;
      const startDifference = row.expected && row.own ? comparisonSeconds(row.own.start - row.expected.start) : "—";
      const pitchDifference = Number.isFinite(row.cents) ? `${row.cents > 0 ? "+" : ""}${row.cents.toFixed(0)} ¢` : "—";
      const result = row.kind === "match" ? "Совпало" : row.kind === "pitch" ? row.pitchStatus : row.kind === "missing" ? "Нет своей ноты" : "Лишняя нота";
      const ownTime = row.own ? ` · ${comparisonSeconds(row.own.originalStart)}` : "";
      const timeLabel = row.expected ? comparisonSeconds(row.expected.start) : comparisonSeconds(row.own.start);
      const label = `Сравнение на ${timeLabel}: ${result}`;
      return `<tr class="recorder-match-row is-${row.kind}" data-comparison-seek="${row.seekTime.toFixed(3)}" tabindex="0" role="button" aria-label="${escapeText(label)}"><td>${index + 1}</td><td>${comparisonSeconds(time)}</td><td>${expectedLabel}</td><td>${ownLabel}${ownTime}</td><td>${startDifference}</td><td>${pitchDifference}</td><td><span class="recorder-match-badge">${escapeText(result)}</span></td></tr>`;
    }).join("");
    table.innerHTML = rows.length
      ? `<table class="recorder-table recorder-match-table"><thead><tr><th>№</th><th>Время</th><th>Эталон</th><th>Моя нота</th><th>Сдвиг начала</th><th>Разница высоты</th><th>Итог</th></tr></thead><tbody>${rowMarkup}</tbody></table>`
      : `<p class="recorder-empty-analysis">Не удалось сопоставить ноты в этих дорожках.</p>`;
  }

  function updateComparisonPlayheads(container) {
    const svg = container.querySelector("[data-comparison-chart] .recorder-overlay-svg");
    if (!svg || !run?.finished || !reference?.finished) return;
    const from = Number(svg.dataset.chartFrom);
    const to = Number(svg.dataset.chartTo);
    const width = Number(svg.dataset.plotWidth);
    const refAudio = container.querySelector("[data-reference-vocal-player] audio");
    const ownAudio = container.querySelector("[data-recorder-playback] audio");
    const refTime = refAudio?.currentTime ?? 0;
    const ownTimeOnReference = (ownAudio?.currentTime ?? 0) + comparisonOffset;
    const updateHead = (selector, time) => {
      const head = svg.querySelector(selector);
      if (!head) return;
      const inside = time >= from && time <= to;
      const x = xPosition(time, from, to, width);
      head.setAttribute("x1", String(x));
      head.setAttribute("x2", String(x));
      head.style.opacity = inside ? "1" : "0";
    };
    updateHead("[data-comparison-reference-playhead]", refTime);
    updateHead("[data-comparison-own-playhead]", ownTimeOnReference);

    const scroller = svg.closest(".recorder-chart-scroller");
    if (!scroller?.clientWidth) return;
    const followTime = refAudio && !refAudio.paused ? refTime : ownAudio && !ownAudio.paused ? ownTimeOnReference : null;
    if (followTime === null || followTime < from || followTime > to) return;
    const x = xPosition(followTime, from, to, width);
    const visibleWidth = scroller.clientWidth;
    const margin = visibleWidth * 0.18;
    if (x < scroller.scrollLeft + margin || x > scroller.scrollLeft + visibleWidth - margin) {
      scroller.scrollLeft = Math.max(0, Math.min(scroller.scrollWidth - visibleWidth, x - visibleWidth * 0.68));
    }
  }

  function comparisonAudioDuration(audio, fallback) {
    return audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallback;
  }

  function finishComparisonPlayback(container, message = "Воспроизведение остановлено.") {
    if (comparisonPlayback?.timer) window.clearInterval(comparisonPlayback.timer);
    comparisonPlayback = null;
    comparisonPlaybackRequest += 1;
    container.querySelector("[data-reference-vocal-player] audio")?.pause();
    container.querySelector("[data-recorder-playback] audio")?.pause();
    const status = container.querySelector("[data-comparison-status]");
    const stopButton = container.querySelector("[data-comparison-stop]");
    if (status && message) status.textContent = message;
    if (stopButton) stopButton.disabled = true;
    updateComparisonPlayheads(container);
  }

  function watchComparisonPlayback(container, players, startLabel) {
    if (comparisonPlayback?.timer) window.clearInterval(comparisonPlayback.timer);
    const playback = { container, players, timer: null };
    comparisonPlayback = playback;
    const stopButton = container.querySelector("[data-comparison-stop]");
    if (stopButton) stopButton.disabled = false;
    playback.timer = window.setInterval(() => {
      if (comparisonPlayback !== playback) return;
      const reachedEnd = players.some((player) => player.audio.currentTime >= player.endTime - 0.025 || player.audio.ended);
      const pausedByUser = players.some((player) => player.audio.paused && player.audio.currentTime < player.endTime - 0.025);
      if (reachedEnd) finishComparisonPlayback(container, `Фрагмент сравнения завершён · ${startLabel}.`);
      else if (pausedByUser) finishComparisonPlayback(container, "Совместное воспроизведение остановлено.");
    }, 40);
  }

  function playComparisonAt(referenceTime, container, maxDuration = Infinity) {
    const status = container.querySelector("[data-comparison-status]");
    if (!run?.finished || !reference?.finished) return;
    ensureComparisonClips();
    const refAudio = container.querySelector("[data-reference-vocal-player] audio");
    const ownAudio = container.querySelector("[data-recorder-playback] audio");
    if (!refAudio || !ownAudio) {
      status.textContent = "Не удалось открыть оба аудиоплеера.";
      return;
    }
    finishComparisonPlayback(container, "");
    const ownTime = referenceTime - comparisonOffset;
    const refLimit = Math.min(comparisonClips.referenceEnd, comparisonAudioDuration(refAudio, reference.elapsed));
    const ownLimit = Math.min(comparisonClips.ownEnd, comparisonAudioDuration(ownAudio, run.elapsed));
    const refValid = referenceTime >= comparisonClips.referenceStart && referenceTime < refLimit;
    const ownValid = ownTime >= comparisonClips.ownStart && ownTime < ownLimit;
    const players = [];
    if (refValid) players.push({ audio: refAudio, time: referenceTime, remaining: refLimit - referenceTime, name: "эталон" });
    if (ownValid) players.push({ audio: ownAudio, time: ownTime, remaining: ownLimit - ownTime, name: "моя запись" });
    if (!players.length) {
      status.textContent = "Эта точка находится за пределами выбранных фрагментов.";
      return;
    }
    const duration = Math.min(maxDuration, ...players.map((player) => player.remaining));
    if (!Number.isFinite(duration) || duration <= 0) {
      status.textContent = "Выбери фрагменты длиннее 0,01 секунды.";
      return;
    }
    for (const player of players) {
      try {
        player.audio.currentTime = player.time;
        player.endTime = player.time + duration;
        player.playback = player.audio.play();
      } catch (error) {
        player.playback = Promise.reject(error);
      }
    }
    updateComparisonPlayheads(container);
    const requestId = ++comparisonPlaybackRequest;
    Promise.allSettled(players.map((player) => player.playback)).then((results) => {
      if (requestId !== comparisonPlaybackRequest) return;
      const failed = results.filter((result) => result.status === "rejected");
      if (failed.length) {
        finishComparisonPlayback(container, "Не удалось запустить совместное воспроизведение.");
        return;
      }
      const message = players.length === 2
        ? `Играют оба фрагмента · ${formatTime(referenceTime)} по эталону.`
        : `Играет фрагмент: ${players[0].name} · ${formatTime(players[0].time)}.`;
      if (status) status.textContent = message;
      watchComparisonPlayback(container, players, formatTime(referenceTime));
    });
  }

  function playSelectedComparisonClips(container) {
    if (!run?.finished || !reference?.finished) return;
    ensureComparisonClips();
    const referenceLength = comparisonClips.referenceEnd - comparisonClips.referenceStart;
    const ownLength = comparisonClips.ownEnd - comparisonClips.ownStart;
    const sharedLength = Math.min(referenceLength, ownLength);
    if (sharedLength < 0.01) {
      container.querySelector("[data-comparison-status]").textContent = "Выбери фрагменты длиннее 0,01 секунды.";
      return;
    }
    comparisonOffset = comparisonClips.referenceStart - comparisonClips.ownStart;
    refreshComparison(container);
    playComparisonAt(comparisonClips.referenceStart, container, sharedLength);
  }

  function handleComparisonClipChange(event, container) {
    const input = event.target;
    const startSide = input.dataset.comparisonClipStart;
    const endSide = input.dataset.comparisonClipEnd;
    if (!startSide && !endSide) return false;
    if (!run?.finished || !reference?.finished) return true;
    ensureComparisonClips();
    const side = startSide || endSide;
    const duration = side === "reference" ? reference.elapsed : run.elapsed;
    const startKey = side === "reference" ? "referenceStart" : "ownStart";
    const endKey = side === "reference" ? "referenceEnd" : "ownEnd";
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      refreshComparison(container);
      return true;
    }
    if (startSide) {
      comparisonClips[startKey] = Math.max(0, Math.min(value, Math.max(0, comparisonClips[endKey] - 0.01)));
    } else {
      comparisonClips[endKey] = Math.max(Math.min(duration, comparisonClips[startKey] + 0.01), Math.min(duration, value));
      if (comparisonClips[endKey] < comparisonClips[startKey]) comparisonClips[startKey] = Math.max(0, comparisonClips[endKey] - 0.01);
    }
    refreshComparison(container);
    return true;
  }

  function bindComparisonControls(container) {
    const slider = container.querySelector("[data-comparison-offset]");
    if (!slider) return;
    slider.addEventListener("input", () => {
      const { min, max } = comparisonOffsetRange(slider);
      comparisonOffset = min + (Number(slider.value) / 1000) * (max - min);
      refreshComparison(container);
    });
    container.querySelectorAll("[data-comparison-volume]").forEach((input) => {
      input.addEventListener("input", () => {
        comparisonVolumes[input.dataset.comparisonVolume] = Math.max(0, Math.min(1, Number(input.value) / 100));
        applyComparisonVolumes(container);
      });
    });
  }

  function refreshHistoryPicker(container) {
    const wrap = container.querySelector("[data-reference-history-wrap]");
    const select = container.querySelector("[data-reference-history]");
    if (!wrap || !select) return;
    referenceHistory.sort((first, second) => second.createdAt - first.createdAt);
    const label = container.querySelector("[data-reference-history-label]");
    const count = referenceHistory.length;
    wrap.hidden = false;
    select.disabled = count === 0;
    if (label) label.textContent = count ? `История обработанных песен · ${count}` : "История обработанных песен";
    select.innerHTML = count ? `<option value="">Выбери песню из истории</option>${referenceHistory.map((entry) => {
      const date = new Date(entry.createdAt).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      return `<option value="${escapeText(entry.id)}">${escapeText(entry.name)} · ${date}</option>`;
    }).join("")}` : `<option value="">${historyLoadError ? "История временно недоступна" : historyLoaded ? "Нет обработанных песен" : "Загружаю историю…"}</option>`;
    if (count) select.value = activeReferenceId;
  }

  function renderReferenceStems(entry, container) {
    const stemsBox = container.querySelector("[data-reference-stems]");
    if (!stemsBox || !entry?.audioUrl || !entry?.instrumentalUrl) return;
    stemsBox.innerHTML = `<div><strong>Инструментал</strong><audio controls preload="metadata" src="${escapeText(entry.instrumentalUrl)}"></audio></div><div><strong>Акапелла</strong><audio controls preload="metadata" src="${escapeText(entry.audioUrl)}"></audio></div>`;
    stemsBox.hidden = false;
  }

  function releaseInactiveHistoryEntry(entry, nextId) {
    if (!entry || entry.id === nextId) return;
    entry.container?.querySelectorAll("[data-reference-vocal-player] audio, [data-reference-stems] audio").forEach((audio) => audio.pause());
    if (!entry.persisted) return;
    if (entry.audioUrl) URL.revokeObjectURL(entry.audioUrl);
    if (entry.instrumentalUrl) URL.revokeObjectURL(entry.instrumentalUrl);
    entry.audioUrl = "";
    entry.instrumentalUrl = "";
    entry.vocalsBlob = null;
    entry.instrumentalBlob = null;
    entry.samples = null;
    entry.notes = null;
    entry.loaded = false;
  }

  function activateReferenceHistoryEntry(entry, container) {
    if (!entry?.loaded) return;
    if (reference?.id !== entry.id) {
      reference?.container?.querySelector("[data-reference-vocal-player] audio")?.pause();
      releaseInactiveHistoryEntry(reference, entry.id);
    }
    entry.container = container;
    entry.side = "reference";
    entry.audioSelector = "[data-reference-vocal-player] audio";
    entry.finished = true;
    entry.recording = false;
    reference = entry;
    activeReferenceId = entry.id;
    try { localStorage.setItem("vq2-active-reference", activeReferenceId); } catch {}
    refreshHistoryPicker(container);
    renderReferenceStems(entry, container);
    refreshReference(container);
    refreshComparison(container);
  }

  async function selectReferenceHistoryEntry(id, container) {
    const entry = referenceHistory.find((record) => record.id === id);
    if (!entry) return;
    const requestId = ++historySelectionRequest;
    if (entry.loaded) {
      activateReferenceHistoryEntry(entry, container);
      return;
    }
    const status = container.querySelector("[data-reference-status]");
    if (status) status.textContent = `Загружаю «${entry.name}» из истории…`;
    try {
      const saved = await window.VQ2History.load(entry.id);
      if (requestId !== historySelectionRequest) return;
      const { vocals, instrumental, ...metadata } = saved;
      const vocalsBlob = new Blob([vocals], { type: "audio/wav" });
      const instrumentalBlob = new Blob([instrumental], { type: "audio/wav" });
      Object.assign(entry, metadata, {
        audioUrl: URL.createObjectURL(vocalsBlob),
        instrumentalUrl: URL.createObjectURL(instrumentalBlob),
        vocalsBlob,
        instrumentalBlob,
        loaded: true,
      });
      activateReferenceHistoryEntry(entry, container);
    } catch (error) {
      if (status) status.textContent = `Не удалось открыть песню из истории: ${error.message || "ошибка чтения"}`;
      refreshHistoryPicker(container);
    }
  }

  async function loadReferenceHistory(container) {
    if (!window.VQ2History) {
      historyLoaded = true;
      historyLoadError = "История недоступна в этой сборке приложения. Установи последнюю версию Vocal Quest 2.";
      refreshHistoryPicker(container);
      return;
    }
    if (!historyLoadPromise) {
      historyLoadPromise = window.VQ2History.list().catch((error) => {
        historyLoadPromise = null;
        throw error;
      });
    }
    try {
      const records = await historyLoadPromise;
      historyLoaded = true;
      historyLoadError = "";
      for (const record of records) {
        const existing = referenceHistory.find((entry) => entry.id === record.id);
        if (existing) Object.assign(existing, { name: record.name, createdAt: record.createdAt, elapsed: record.elapsed, persisted: true });
        else referenceHistory.push({ ...record, persisted: true, loaded: false });
      }
      refreshHistoryPicker(container);
      const preferredId = (() => { try { return localStorage.getItem("vq2-active-reference") || ""; } catch { return ""; } })();
      const preferred = referenceHistory.find((entry) => entry.id === preferredId) || referenceHistory[0];
      if (preferred && !reference) await selectReferenceHistoryEntry(preferred.id, container);
    } catch (error) {
      historyLoaded = true;
      historyLoadError = `Не удалось загрузить историю: ${error.message || "ошибка чтения"}`;
      refreshHistoryPicker(container);
      const status = container.querySelector("[data-reference-status]");
      if (status) status.textContent = `Не удалось загрузить историю песен: ${error.message || "ошибка чтения"}`;
    }
  }

  async function persistReferenceHistory(entry, container) {
    setYoutubeProgress(container, "Сохраняю песню в историю…", 98);
    try {
      const [vocals, instrumental] = await Promise.all([
        entry.vocalsBlob.arrayBuffer(),
        entry.instrumentalBlob.arrayBuffer(),
      ]);
      await window.VQ2History.save({
        id: entry.id,
        name: entry.name,
        createdAt: entry.createdAt,
        elapsed: entry.elapsed,
        samples: entry.samples,
        notes: entry.notes,
        vocals: new Uint8Array(vocals),
        instrumental: new Uint8Array(instrumental),
      });
      entry.persisted = true;
      setYoutubeProgress(container, "Готово · песня сохранена в истории", 100);
      const status = container.querySelector("[data-reference-status]");
      if (status) status.textContent = `Выбрана · ${entry.name} · доступна в истории`;
    } catch (error) {
      entry.persisted = false;
      setYoutubeProgress(container, "Готово · песня останется в истории до закрытия приложения", 100);
      const status = container.querySelector("[data-reference-status]");
      if (status) status.textContent = `Песня готова, но не удалось сохранить историю: ${error.message || "ошибка записи"}`;
    }
  }

  function escapeText(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
  }

  async function analyzeReference(vocalsUrl, name, container, stemAssets) {
    const vocalsBlob = stemAssets.vocalsBlob || await fetch(vocalsUrl).then((response) => {
      if (!response.ok) throw new Error("Не удалось прочитать вокальную дорожку для анализа.");
      return response.blob();
    });
    const instrumentalBlob = stemAssets.instrumentalBlob || await fetch(stemAssets.instrumentalUrl).then((response) => {
      if (!response.ok) throw new Error("Не удалось прочитать инструментальную дорожку для истории.");
      return response.blob();
    });
    const bytes = await vocalsBlob.arrayBuffer();
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass();
    try {
      const decoded = await context.decodeAudioData(bytes);
      const mono = new Float32Array(decoded.length);
      for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
        const data = decoded.getChannelData(channel);
        for (let index = 0; index < data.length; index += 1) mono[index] += data[index] / decoded.numberOfChannels;
      }
      const reduction = Math.max(1, Math.round(decoded.sampleRate / 11025));
      const analysisRate = decoded.sampleRate / reduction;
      const reduced = new Float32Array(Math.ceil(mono.length / reduction));
      for (let index = 0; index < reduced.length; index += 1) {
        const start = index * reduction;
        const end = Math.min(mono.length, start + reduction);
        let sum = 0;
        for (let sample = start; sample < end; sample += 1) sum += mono[sample];
        reduced[index] = sum / Math.max(1, end - start);
      }
      const frameSize = Math.round(analysisRate * 0.093);
      const hopSize = Math.round(analysisRate * 0.046);
      const samples = [];
      const notes = [];
      let active = null;
      const total = Math.max(1, Math.ceil((reduced.length - frameSize) / hopSize));
      for (let frame = 0; frame < total; frame += 1) {
        const offset = frame * hopSize;
        const window = new Float32Array(frameSize);
        window.set(reduced.subarray(offset, Math.min(reduced.length, offset + frameSize)));
        const time = offset / analysisRate;
        const { pitch, rms } = detectPitch(window, analysisRate);
        const midi = pitch && rms >= 0.012 ? frequencyToMidi(pitch) : null;
        samples.push({ time, hz: midi === null ? null : pitch, midi, clarity: 0 });
        if (midi === null) {
          if (active) {
            active.end = time;
            if (active.end - active.start >= 0.09) notes.push(active);
            active = null;
          }
        } else if (!active || active.midi !== midi) {
          if (active) {
            active.end = time;
            if (active.end - active.start >= 0.09) notes.push(active);
          }
          active = { midi, start: time, end: time + hopSize / analysisRate, hz: pitch };
        } else {
          active.end = time + hopSize / analysisRate;
          active.hz = (active.hz + pitch) / 2;
        }
        if (frame % 16 === 0) {
          const percent = Math.round(frame / total * 100);
          const status = container.querySelector("[data-reference-status]");
          if (status) status.textContent = `Анализ вокальной дорожки · ${percent}%`;
          setYoutubeProgress(container, "Анализирую вокал", 90 + percent * 0.08);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      if (active && active.end - active.start >= 0.09) notes.push(active);
      const entry = {
        id: window.crypto.randomUUID(),
        name,
        createdAt: Date.now(),
        container,
        side: "reference",
        audioSelector: "[data-reference-vocal-player] audio",
        audioUrl: vocalsUrl,
        instrumentalUrl: stemAssets.instrumentalUrl,
        vocalsBlob,
        instrumentalBlob,
        elapsed: decoded.duration,
        finished: true,
        recording: false,
        samples,
        notes,
        loaded: true,
        persisted: false,
      };
      referenceHistory = [entry, ...referenceHistory.filter((record) => record.id !== entry.id)];
      activateReferenceHistoryEntry(entry, container);
      await persistReferenceHistory(entry, container);
    } finally {
      await context.close().catch(() => {});
    }
  }

  async function separateAudioFile(audioFile, sourceName, container) {
    if (importedAudioUrl) URL.revokeObjectURL(importedAudioUrl);
    importedAudioUrl = URL.createObjectURL(audioFile);
    setYoutubeProgress(container, "Загружаю модель разделения вокала…", 64);
    const stems = await window.VQ2Separator.separate(importedAudioUrl, (progress) => {
      if (progress.stage === "loading-model") {
        setYoutubeProgress(container, "Загружаю модель разделения вокала…", 68);
      } else if (progress.stage === "demixing") {
        const chunk = Number(progress.chunk) || 1;
        const totalChunks = Math.max(1, Number(progress.totalChunks) || chunk);
        setYoutubeProgress(container, `Разделяю дорожки · фрагмент ${chunk} из ${totalChunks}`, 70 + Math.min(1, chunk / totalChunks) * 18);
      } else {
        setYoutubeProgress(container, "Сохраняю вокал и инструментал…", 89);
      }
    });
    const [vocalsBlob, instrumentalBlob] = await Promise.all([
      fetch(stems.vocalsUrl).then((response) => {
        if (!response.ok) throw new Error("Не удалось подготовить вокальную дорожку.");
        return response.blob();
      }),
      fetch(stems.instrumentalUrl).then((response) => {
        if (!response.ok) throw new Error("Не удалось подготовить инструментальную дорожку.");
        return response.blob();
      }),
    ]);
    setYoutubeProgress(container, "Готовлю график эталона…", 90);
    await analyzeReference(stems.vocalsUrl, sourceName, container, {
      vocalsBlob,
      instrumentalBlob,
      instrumentalUrl: stems.instrumentalUrl,
    });
  }

  async function downloadYoutubeAndSeparate(container) {
    const input = container.querySelector("[data-youtube-url]");
    const button = container.querySelector("[data-youtube-start]");
    const cancel = container.querySelector("[data-youtube-cancel]");
    const status = container.querySelector("[data-youtube-status]");
    const url = input?.value?.trim();
    if (!url) {
      status.textContent = "Вставь ссылку на свой ролик YouTube.";
      input?.focus();
      return;
    }
    if (!window.VQ2Youtube) {
      status.textContent = "Загрузчик не подключён. Перезапусти Vocal Quest 2 после установки обновления.";
      return;
    }

    button.disabled = true;
    cancel.hidden = false;
    setYoutubeProgress(container, "Подготавливаю загрузку…", 0, true);
    let removeProgress = () => {};
    try {
      removeProgress = window.VQ2Youtube.onProgress((progress) => {
        setYoutubeProgress(container, progress.message, estimateWorkflowProgress(progress));
        if (progress.stage === "saving" || progress.stage === "separate") cancel.hidden = true;
      });
      const result = await window.VQ2Youtube.downloadMp3(url);
      removeProgress();
      removeProgress = () => {};
      cancel.hidden = true;
      const audioFile = new File([result.audio], result.fileName, { type: "audio/mpeg" });
      setYoutubeProgress(container, `MP3 сохранён · ${result.fileName}. Запускаю разделение…`, 63);
      await separateAudioFile(audioFile, result.fileName, container);
    } catch (error) {
      setYoutubeProgress(container, `Не удалось скачать или разобрать ролик: ${error.message || "проверь ссылку и подключение к интернету"}`, Number(container.dataset.youtubeProgress) || 0);
    } finally {
      removeProgress();
      cancel.hidden = true;
      button.disabled = false;
    }
  }

  function closeSegment(recording, endTime) {
    if (!recording.current) return;
    const end = Math.max(recording.current.start, endTime);
    const duration = end - recording.current.start;
    if (duration >= 0.08) {
      recording.notes.push({
        midi: recording.current.midi,
        start: recording.current.start,
        end,
        hz: median(recording.current.frequencies) || 440 * 2 ** ((recording.current.midi - 69) / 12),
      });
    }
    recording.current = null;
  }

  function beginSegment(recording, candidate) {
    recording.current = {
      midi: candidate.midi,
      start: candidate.start,
      lastSeen: candidate.lastSeen,
      frequencies: candidate.frequencies,
    };
    recording.candidate = null;
  }

  function updateSegments(recording, time, hz, midi) {
    if (midi === null) {
      recording.candidate = null;
      if (recording.current && time - recording.current.lastSeen > 0.13) closeSegment(recording, recording.current.lastSeen);
      return;
    }

    if (recording.current?.midi === midi) {
      recording.current.lastSeen = time;
      recording.current.frequencies.push(hz);
      if (recording.current.frequencies.length > 80) recording.current.frequencies.shift();
      recording.candidate = null;
      return;
    }

    if (recording.candidate?.midi === midi) {
      recording.candidate.count += 1;
      recording.candidate.lastSeen = time;
      recording.candidate.frequencies.push(hz);
    } else {
      recording.candidate = { midi, start: time, lastSeen: time, count: 1, frequencies: [hz] };
    }

    if (recording.candidate.count >= 2) {
      if (recording.current) closeSegment(recording, recording.candidate.start);
      beginSegment(recording, recording.candidate);
    }
  }

  function samplePitch(recording) {
    if (run !== recording || !recording.recording || !recording.analyser) return;
    const buffer = new Float32Array(recording.analyser.fftSize);
    recording.analyser.getFloatTimeDomainData(buffer);
    const { rms, pitch, clarity } = detectPitch(buffer, recording.audio.sampleRate);
    const time = (performance.now() - recording.startTime) / 1000;
    recording.elapsed = time;

    if (pitch && rms >= 0.012) {
      recording.pitchWindow.push(pitch);
      if (recording.pitchWindow.length > 3) recording.pitchWindow.shift();
      const filteredHz = median(recording.pitchWindow) || pitch;
      const midi = frequencyToMidi(filteredHz);
      recording.liveHz = filteredHz;
      recording.liveMidi = midi;
      recording.samples.push({ time, hz: filteredHz, midi, clarity });
      updateSegments(recording, time, filteredHz, midi);
    } else {
      recording.pitchWindow = [];
      recording.liveHz = null;
      recording.liveMidi = null;
      recording.samples.push({ time, hz: null, midi: null, clarity: 0 });
      updateSegments(recording, time, null, null);
    }
    if (recording.samples.length > 90000) recording.samples.splice(0, recording.samples.length - 90000);
    refreshView(recording);
  }

  async function start(container) {
    if (run?.recording || run?.starting) return;
    run?.container?.querySelector("[data-recorder-playback] audio")?.pause();
    if (run?.audioUrl) URL.revokeObjectURL(run.audioUrl);
    container.querySelector("[data-recorder-playback]").innerHTML = `<p class="recorder-empty-analysis">Запись идёт…</p>`;
    const oldDownload = container.querySelector("[data-recorder-download]");
    oldDownload.hidden = true;
    oldDownload.removeAttribute("href");
    const currentRequest = ++permissionRequest;
    const recording = {
      container,
      starting: true,
      recording: false,
      finished: false,
      error: "",
      stream: null,
      audio: null,
      analyser: null,
      mediaRecorder: null,
      chunks: [],
      samples: [],
      notes: [],
      current: null,
      candidate: null,
      pitchWindow: [],
      elapsed: 0,
      liveHz: null,
      liveMidi: null,
      timer: null,
      audioUrl: "",
      renderOnStop: true,
    };
    run = recording;
    refreshView(recording);
    refreshComparison(container);

    try {
      const stream = await navigator.mediaDevices.getUserMedia(getMicrophoneConstraints());
      if (run !== recording || currentRequest !== permissionRequest || !container.querySelector("[data-recorder-screen]")) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass || !window.MediaRecorder) throw new Error("Запись аудио недоступна в этой версии приложения.");
      recording.stream = stream;
      recording.audio = new AudioContextClass();
      await recording.audio.resume();
      const source = recording.audio.createMediaStreamSource(stream);
      recording.analyser = recording.audio.createAnalyser();
      recording.analyser.fftSize = 4096;
      recording.analyser.smoothingTimeConstant = 0;
      source.connect(recording.analyser);

      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      recording.mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recording.mediaRecorder.ondataavailable = (event) => {
        if (event.data.size) recording.chunks.push(event.data);
      };
      recording.mediaRecorder.onstop = () => {
        closeSegment(recording, recording.elapsed);
        const blob = new Blob(recording.chunks, { type: recording.mediaRecorder.mimeType || "audio/webm" });
        recording.id = window.crypto.randomUUID();
        recording.createdAt = Date.now();
        recording.name = `Запись · ${new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(recording.createdAt)}`;
        recording.mimeType = blob.type;
        recording.audioUrl = URL.createObjectURL(blob);
        recording.finished = true;
        recording.recording = false;
        recording.starting = false;
        recording.stream?.getTracks().forEach((track) => track.stop());
        recording.audio?.close().catch(() => {});
        if (run === recording && recording.renderOnStop) refreshView(recording);
        void persistOwnRecording(recording, blob);
      };
      recording.mediaRecorder.start(250);
      recording.startTime = performance.now();
      recording.starting = false;
      recording.recording = true;
      recording.timer = window.setInterval(() => samplePitch(recording), 60);
      refreshView(recording);
    } catch (error) {
      recording.starting = false;
      recording.recording = false;
      recording.error = error.name === "NotAllowedError"
        ? "Нет доступа к микрофону. Проверь разрешение для Vocal Quest 2 в Windows."
        : error.message || "Не удалось начать запись. Проверь подключение микрофона.";
      recording.stream?.getTracks().forEach((track) => track.stop());
      recording.audio?.close().catch(() => {});
      refreshView(recording);
    }
  }

  function stop(shouldRender = true) {
    if (!run) return;
    const recording = run;
    permissionRequest += 1;
    recording.renderOnStop = shouldRender;
    recording.elapsed = recording.recording ? (performance.now() - recording.startTime) / 1000 : recording.elapsed;
    recording.recording = false;
    recording.starting = false;
    recording.liveHz = null;
    recording.liveMidi = null;
    if (recording.timer) window.clearInterval(recording.timer);
    recording.timer = null;
    closeSegment(recording, recording.elapsed);
    if (recording.mediaRecorder?.state === "recording") {
      recording.mediaRecorder.stop();
    } else {
      recording.stream?.getTracks().forEach((track) => track.stop());
      recording.audio?.close().catch(() => {});
      if (shouldRender) refreshView(recording);
    }
  }

  function mount(container) {
    container.innerHTML = render();
    if (run) {
      run.container = container;
      run.renderOnStop = true;
      refreshView(run);
    }
    if (reference) {
      reference.container = container;
      renderReferenceStems(reference, container);
      refreshReference(container);
    }
    bindComparisonControls(container);
    const historySelect = container.querySelector("[data-reference-history]");
    historySelect?.addEventListener("change", () => {
      if (historySelect.value) void selectReferenceHistoryEntry(historySelect.value, container);
    });
    refreshHistoryPicker(container);
    refreshComparison(container);
    void loadReferenceHistory(container);
    refreshOwnHistory(container);
    void loadOwnRecordingHistory(container);
  }

  function handleClick(event, container) {
    const deleteOwnButton = event.target.closest("[data-own-history-delete]");
    if (deleteOwnButton) {
      void deleteOwnRecordings([deleteOwnButton.dataset.ownHistoryDelete], container);
      return true;
    }
    if (event.target.closest("[data-own-delete-selected]")) {
      const ids = [...container.querySelectorAll("[data-own-history-check]:checked")].map((checkbox) => checkbox.value);
      void deleteOwnRecordings(ids, container);
      return true;
    }
    if (event.target.closest("[data-own-select-all]")) {
      const checkboxes = [...container.querySelectorAll("[data-own-history-check]")];
      const selectAll = checkboxes.length > 0 && checkboxes.some((checkbox) => !checkbox.checked);
      checkboxes.forEach((checkbox) => { checkbox.checked = selectAll; });
      updateOwnHistorySelectionControls(container);
      return true;
    }
    const openOwnButton = event.target.closest("[data-own-history-open]");
    if (openOwnButton) {
      void openOwnRecording(openOwnButton.dataset.ownHistoryOpen, container);
      return true;
    }
    if (event.target.closest("[data-youtube-start]")) {
      void downloadYoutubeAndSeparate(container);
      return true;
    }
    if (event.target.closest("[data-youtube-cancel]")) {
      void window.VQ2Youtube?.cancelDownload();
      setYoutubeProgress(container, "Останавливаю загрузку…", Number(container.dataset.youtubeProgress) || 0);
      return true;
    }
    if (event.target.closest("[data-comparison-play]")) {
      playSelectedComparisonClips(container);
      return true;
    }
    if (event.target.closest("[data-comparison-stop]")) {
      finishComparisonPlayback(container);
      return true;
    }
    const resetClipButton = event.target.closest("[data-comparison-clip-reset]");
    if (resetClipButton && run?.finished && reference?.finished) {
      ensureComparisonClips();
      const side = resetClipButton.dataset.comparisonClipReset;
      if (side === "reference") {
        comparisonClips.referenceStart = 0;
        comparisonClips.referenceEnd = reference.elapsed;
      } else {
        comparisonClips.ownStart = 0;
        comparisonClips.ownEnd = run.elapsed;
      }
      refreshComparison(container);
      return true;
    }
    const offsetStep = event.target.closest("[data-alignment-step]");
    if (offsetStep) {
      const slider = container.querySelector("[data-comparison-offset]");
      const { min, max } = comparisonOffsetRange(slider);
      comparisonOffset = Math.max(min, Math.min(max, comparisonOffset + Number(offsetStep.dataset.alignmentStep)));
      refreshComparison(container);
      return true;
    }
    if (event.target.closest("[data-alignment-reset]")) {
      comparisonOffset = 0;
      refreshComparison(container);
      return true;
    }
    const overlayChart = event.target.closest(".recorder-overlay-svg.is-playable");
    if (overlayChart) {
      const bounds = overlayChart.getBoundingClientRect();
      const viewX = (event.clientX - bounds.left) / bounds.width * Number(overlayChart.dataset.svgWidth);
      const ratio = Math.max(0, Math.min(1, viewX / Number(overlayChart.dataset.plotWidth)));
      const from = Number(overlayChart.dataset.chartFrom);
      const to = Number(overlayChart.dataset.chartTo);
      playComparisonAt(from + ratio * (to - from), container);
      return true;
    }
    const comparisonRow = event.target.closest("[data-comparison-seek]");
    if (comparisonRow) {
      playComparisonAt(Number(comparisonRow.dataset.comparisonSeek), container);
      return true;
    }
    const noteRow = event.target.closest("[data-recorder-seek]");
    if (noteRow) {
      const recording = noteRow.dataset.recorderSide === "reference" ? reference : run;
      if (recording) playFromNote(recording, Number(noteRow.dataset.recorderSeek));
      return true;
    }
    const chart = event.target.closest(".recorder-svg.is-playable");
    const chartRecording = chart?.closest("[data-compare-side=reference]") ? reference : run;
    if (chart && chartRecording?.finished) {
      const bounds = chart.getBoundingClientRect();
      const viewX = (event.clientX - bounds.left) / bounds.width * Number(chart.dataset.svgWidth);
      const ratio = Math.max(0, Math.min(1, viewX / Number(chart.dataset.plotWidth)));
      const from = Number(chart.dataset.chartFrom);
      const to = Number(chart.dataset.chartTo);
      const time = from + ratio * (to - from);
      let noteIndex = chartRecording.notes.findIndex((segment) => time >= segment.start && time <= segment.end);
      if (noteIndex < 0) {
        noteIndex = chartRecording.notes.reduce((closest, segment, index) => {
          if (closest < 0) return index;
          return Math.abs(segment.start - time) < Math.abs(chartRecording.notes[closest].start - time) ? index : closest;
        }, -1);
      }
      playFromNote(chartRecording, noteIndex);
      return true;
    }
    if (event.target.closest("[data-recorder-start]")) {
      void start(container);
      return true;
    }
    if (event.target.closest("[data-recorder-stop]")) {
      stop(true);
      return true;
    }
    return false;
  }

  function handleChange(event, container) {
    if (handleComparisonClipChange(event, container)) return true;
    if (event.target.matches?.("[data-own-history-check]")) {
      updateOwnHistorySelectionControls(container);
      return true;
    }
    return false;
  }

  function handleKeydown(event) {
    const overlayChart = event.target.closest?.(".recorder-overlay-svg.is-playable");
    if (overlayChart && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      const container = event.target.closest("[data-recorder-screen]");
      const referenceAudio = container?.querySelector("[data-reference-vocal-player] audio");
      const start = referenceAudio?.currentTime || Math.max(0, comparisonOffset);
      if (container) playComparisonAt(start, container);
      return true;
    }
    const comparisonRow = event.target.closest?.("[data-comparison-seek]");
    if (comparisonRow && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      const container = comparisonRow.closest("[data-recorder-screen]");
      if (container) playComparisonAt(Number(comparisonRow.dataset.comparisonSeek), container);
      return true;
    }
    const noteRow = event.target.closest?.("[data-recorder-seek]");
    if (!noteRow || !["Enter", " "].includes(event.key)) return false;
    event.preventDefault();
    const recording = noteRow.dataset.recorderSide === "reference" ? reference : run;
    if (recording) playFromNote(recording, Number(noteRow.dataset.recorderSeek));
    return true;
  }

  function leave() {
    if (run?.recording || run?.starting) stop(false);
    else run?.container?.querySelector("[data-recorder-playback] audio")?.pause();
    reference?.container?.querySelector("[data-reference-vocal-player] audio")?.pause();
  }

  window.VQ2Recorder = { mount, handleClick, handleChange, handleKeydown, leave, mountHomePitchMeter, stopHomePitchMeter };
})();
