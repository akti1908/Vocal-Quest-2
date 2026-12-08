(function () {
  const noteNames = ["До", "До♯", "Ре", "Ре♯", "Ми", "Фа", "Фа♯", "Соль", "Соль♯", "Ля", "Ля♯", "Си"];
  const minMidi = 36;
  const maxMidi = 84;
  const chartSeconds = 30;
  let run = null;
  let reference = null;
  let importedAudioUrl = "";
  let permissionRequest = 0;

  const midiName = (midi) => `${noteNames[((midi % 12) + 12) % 12]} ${Math.floor(midi / 12) - 1}`;
  const frequencyToMidi = (hz) => Math.round(69 + 12 * Math.log2(hz / 440));
  const frequencyToMidiFloat = (hz) => 69 + 12 * Math.log2(hz / 440);
  const formatTime = (seconds) => {
    const safeSeconds = Math.max(0, seconds || 0);
    const minutes = Math.floor(safeSeconds / 60);
    const remainder = Math.floor(safeSeconds % 60);
    return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  };

  function getMicrophoneConstraints() {
    return { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };
  }

  function render() {
    return `
      <section class="recorder-screen" data-recorder-screen aria-label="Диктофон с анализом нот">
        <p class="theory-intro recorder-intro">Записывай напетую мелодию: график показывает высоту и частоту основной ноты в герцах, а после остановки здесь появятся ноты с временем начала и длительностью. Нажми на ноту в таблице или её участок на графике, чтобы начать воспроизведение с этого момента; запись продолжится до конца. Обработка микрофона выполняется локально на компьютере.</p>
        <div class="recorder-toolbar">
          <div class="recorder-actions">
            <button class="primary-button" type="button" data-recorder-start>● Начать запись</button>
            <button class="primary-button recorder-stop" type="button" data-recorder-stop disabled>■ Остановить</button>
            <a class="recorder-download" data-recorder-download hidden download="vocal-quest-recording.webm">Скачать аудио</a>
          </div>
          <span class="recorder-status" data-recorder-status role="status" aria-live="polite">Готово к записи</span>
        </div>
        <div class="recorder-playback" data-recorder-playback></div>

        <section class="youtube-import recorder-panel">
          <div class="recorder-panel-heading"><div><span class="eyebrow">Твой ролик</span><h2>Скачать аудио с YouTube</h2><p>Вставь ссылку на свой ролик, доступный без авторизации: Vocal Quest 2 сохранит MP3 в папку «Загрузки» и сразу начнёт разделение. Приватные видео можно выгрузить через YouTube Studio и импортировать ниже.</p></div></div>
          <div class="youtube-import-controls"><label for="youtube-url">Ссылка на YouTube</label><div><input id="youtube-url" type="url" data-youtube-url placeholder="https://www.youtube.com/watch?v=…" autocomplete="url"><button class="primary-button" type="button" data-youtube-start>Скачать MP3 и разделить</button><button class="secondary-button" type="button" data-youtube-cancel hidden>Отменить</button></div></div>
          <p class="reference-status" data-youtube-status role="status" aria-live="polite">При первом запуске загрузятся yt-dlp, FFmpeg и Node.js с официальных сайтов; это может занять несколько минут.</p>
        </section>

        <section class="reference-import recorder-panel">
          <div class="recorder-panel-heading"><div><span class="eyebrow">Эталонная запись</span><h2>Разобрать песню или видео</h2><p>Выбери аудиофайл или MP4, выгруженный из YouTube Studio. Для видео приложение сначала извлечёт аудиодорожку, затем выделит вокал и инструментал.</p></div></div>
          <div class="reference-import-controls"><label class="primary-button reference-file-label">Выбрать аудио или MP4<input type="file" data-reference-file accept="audio/*,video/mp4,.mp3,.mp4,.wav,.m4a" hidden></label><span data-reference-filename>Файл не выбран</span><button class="primary-button" type="button" data-reference-separate disabled>Извлечь аудио и разделить</button></div>
          <p class="reference-status" data-reference-status role="status" aria-live="polite">Выгрузи свой ролик через YouTube Studio и выбери полученный MP4. Файл обрабатывается на этом компьютере.</p>
          <div class="reference-stems" data-reference-stems hidden></div>
        </section>

        <div class="recorder-live-card">
          <div><span class="eyebrow">Сейчас звучит</span><div class="recorder-live-note" data-recorder-note>—</div><span class="recorder-live-hz" data-recorder-hz>— Гц</span></div>
          <div class="recorder-live-meta"><span data-recorder-clock>00:00</span><small data-recorder-confidence>Нота появится, когда микрофон услышит устойчивый звук</small></div>
        </div>

        <section class="recorder-comparison" aria-label="Сравнение моей записи и эталонной вокальной дорожки">
          <div class="recorder-comparison-column" data-compare-side="own">
            <h2 class="recorder-comparison-title">Моя запись</h2>
            <section class="recorder-panel" aria-labelledby="recorder-chart-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Высота, не громкость</span><h2 id="recorder-chart-title">График нот и частоты</h2></div><span class="recorder-chart-key"><i></i> основная частота</span></div><div class="recorder-chart" data-recorder-chart></div><p class="recorder-chart-caption">Вертикальная ось — высота ноты по герцам; горизонтальная — время записи.</p></section>
            <section class="recorder-panel recorder-analysis" aria-labelledby="recorder-analysis-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Разбор записи</span><h2 id="recorder-analysis-title">Ноты по времени</h2></div><span class="recorder-note-count" data-recorder-count>0 нот</span></div><div class="recorder-table-wrap" data-recorder-table></div></section>
          </div>
          <div class="recorder-comparison-column" data-compare-side="reference">
            <h2 class="recorder-comparison-title">Эталонная акапелла</h2>
            <div class="reference-vocal-player" data-reference-vocal-player><p class="recorder-empty-analysis">Добавь MP3, чтобы построить график эталонной вокальной партии.</p></div>
            <section class="recorder-panel" aria-labelledby="reference-chart-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Высота вокальной дорожки</span><h2 id="reference-chart-title">График нот и частоты</h2></div><span class="recorder-chart-key"><i></i> основная частота</span></div><div class="recorder-chart" data-reference-chart></div><p class="recorder-chart-caption">Нажми на ноту в таблице или график, чтобы начать проигрывание акапеллы с этого момента.</p></section>
            <section class="recorder-panel recorder-analysis" aria-labelledby="reference-analysis-title"><div class="recorder-panel-heading"><div><span class="eyebrow">Разбор эталона</span><h2 id="reference-analysis-title">Ноты по времени</h2></div><span class="recorder-note-count" data-reference-count>0 нот</span></div><div class="recorder-table-wrap" data-reference-table><p class="recorder-empty-analysis">Разбор появится после обработки MP3.</p></div></section>
          </div>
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
    const empty = recording.samples.some((sample) => sample.hz !== null) ? "" : `<text class="recorder-chart-empty" x="${plotWidth / 2}" y="${height / 2}" text-anchor="middle">${recording.recording ? "Напой устойчивую ноту — частота появится здесь" : "Начни запись, чтобы построить график"}</text>`;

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
    if (!segments.length) return `<p class="recorder-empty-analysis">${recording.recording ? "Пойте или напевайте мелодию. Устойчивые ноты появятся здесь." : "После записи здесь появятся ноты и их длительность."}</p>`;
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
    container.querySelectorAll(`[data-recorder-side="${recording.side || "own"}"]`).forEach((row) => {
      row.classList.toggle("is-playing", Number(row.dataset.recorderSeek) === index && index >= 0);
    });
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
      confidence.textContent = recording.recording ? "Жду устойчивую ноту" : "Нота появится, когда микрофон услышит устойчивый звук";
    }
    if (status) status.textContent = recording.recording ? `Идёт запись · ${formatTime(recording.elapsed)}` : recording.starting ? "Запрашиваю доступ к микрофону…" : recording.error || (recording.finished ? `Запись завершена · ${formatTime(recording.elapsed)}` : "Готово к записи");
    container.querySelector("[data-recorder-start]").disabled = recording.recording || recording.starting;
    container.querySelector("[data-recorder-stop]").disabled = !recording.recording;

    const playback = container.querySelector("[data-recorder-playback]");
    if (recording.audioUrl && playback && !playback.querySelector("audio")) {
      playback.innerHTML = `<h2>Прослушать запись</h2><audio controls preload="metadata" src="${recording.audioUrl}"></audio>`;
      const audio = playback.querySelector("audio");
      const updateChartPosition = () => {
        highlightPlayingNote(recording, audio.currentTime);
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
      const updateChartPosition = () => highlightPlayingNote(reference, audio.currentTime);
      audio.addEventListener("timeupdate", updateChartPosition);
      audio.addEventListener("seeking", updateChartPosition);
      audio.addEventListener("seeked", updateChartPosition);
    } else {
      table.innerHTML = `<p class="recorder-empty-analysis">Разбор появится после обработки MP3.</p>`;
      count.textContent = "0 нот";
      player.innerHTML = `<p class="recorder-empty-analysis">Добавь MP3, чтобы построить график эталонной вокальной партии.</p>`;
    }
    if (status) status.textContent = reference ? `Готово · ${reference.name} · ${formatTime(reference.elapsed)}` : status.textContent;
  }

  function escapeText(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
  }

  async function analyzeReference(vocalsUrl, name, container) {
    const response = await fetch(vocalsUrl);
    const bytes = await response.arrayBuffer();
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
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      if (active && active.end - active.start >= 0.09) notes.push(active);
      reference?.container?.querySelector("[data-reference-vocal-player] audio")?.pause();
      if (reference?.audioUrl && reference.audioUrl !== vocalsUrl) URL.revokeObjectURL(reference.audioUrl);
      reference = { container, side: "reference", audioSelector: "[data-reference-vocal-player] audio", name, audioUrl: vocalsUrl, elapsed: decoded.duration, finished: true, recording: false, samples, notes };
      refreshReference(container);
    } finally {
      await context.close().catch(() => {});
    }
  }

  function isVideoFile(file) {
    return file.type.startsWith("video/") || /\.mp4$/i.test(file.name);
  }

  async function extractAudioTrack(file, status) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass || !window.MediaRecorder) throw new Error("Извлечение аудио из MP4 недоступно в этой версии приложения.");

    const videoUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    const audio = new AudioContextClass();
    video.preload = "auto";
    video.playsInline = true;
    video.src = videoUrl;
    let recorder = null;
    let stream = null;
    const chunks = [];

    try {
      await new Promise((resolve, reject) => {
        video.addEventListener("loadedmetadata", resolve, { once: true });
        video.addEventListener("error", () => reject(new Error("Не удалось открыть MP4. Выгрузи видео из YouTube Studio ещё раз и попробуй снова.")), { once: true });
        video.load();
      });
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error("В MP4 не удалось определить длительность видео.");

      await audio.resume();
      const source = audio.createMediaElementSource(video);
      const destination = audio.createMediaStreamDestination();
      source.connect(destination);
      stream = destination.stream;

      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      const recordedAudio = new Promise((resolve, reject) => {
        recorder.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        recorder.onerror = (event) => reject(event.error || new Error("Не удалось извлечь аудиодорожку из MP4."));
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
        video.addEventListener("ended", () => {
          if (recorder.state === "recording") recorder.stop();
        }, { once: true });
        video.addEventListener("timeupdate", () => {
          const percent = Math.min(100, Math.round(video.currentTime / video.duration * 100));
          status.textContent = `Извлекаю аудио из видео · ${percent}%`;
        });
      });

      status.textContent = "Извлекаю аудио из видео · 0%";
      recorder.start(250);
      await video.play();
      const blob = await recordedAudio;
      if (!blob.size) throw new Error("В видео не найдена звуковая дорожка.");
      return blob;
    } finally {
      video.pause();
      if (recorder?.state === "recording") recorder.stop();
      stream?.getTracks().forEach((track) => track.stop());
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(videoUrl);
      await audio.close().catch(() => {});
    }
  }

  async function separateReference(container) {
    const input = container.querySelector("[data-reference-file]");
    const status = container.querySelector("[data-reference-status]");
    const button = container.querySelector("[data-reference-separate]");
    const stemsBox = container.querySelector("[data-reference-stems]");
    const file = input?.files?.[0];
    if (!file || !window.VQ2Separator) return;
    button.disabled = true;
    status.textContent = isVideoFile(file) ? "Готовлю аудио из видео…" : "Загружаю модель разделения… При первом запуске это может занять несколько минут.";
    stemsBox.hidden = true;
    try {
      if (importedAudioUrl) URL.revokeObjectURL(importedAudioUrl);
      let audioFile = file;
      if (isVideoFile(file)) {
        const extractedAudio = await extractAudioTrack(file, status);
        const extractedType = extractedAudio.type || "audio/webm";
        const extractedExtension = extractedType.includes("ogg") ? ".ogg" : ".webm";
        audioFile = new File([extractedAudio], file.name.replace(/\.mp4$/i, extractedExtension), { type: extractedType });
      }
      await separateAudioFile(audioFile, file.name, container, status, stemsBox);
    } catch (error) {
      status.textContent = `Не удалось разобрать файл: ${error.message || "проверь формат аудио и подключение к интернету"}`;
    } finally {
      button.disabled = false;
    }
  }

  async function separateAudioFile(audioFile, sourceName, container, status, stemsBox) {
    if (importedAudioUrl) URL.revokeObjectURL(importedAudioUrl);
    importedAudioUrl = URL.createObjectURL(audioFile);
    status.textContent = "Загружаю модель разделения… При первом запуске это может занять несколько минут.";
    const stems = await window.VQ2Separator.separate(importedAudioUrl, (progress) => {
      if (progress.stage === "loading-model") status.textContent = "Загружаю модель разделения вокала…";
      else if (progress.stage === "demixing") status.textContent = `Разделяю дорожки · обработан фрагмент ${progress.chunk || 1} из ${progress.totalChunks || "…"}`;
      else status.textContent = "Сохраняю вокал и инструментал…";
    });
    const baseName = sourceName.replace(/\.[^.]+$/, "");
    stemsBox.innerHTML = `<div><strong>Инструментал</strong><audio controls preload="metadata" src="${stems.instrumentalUrl}"></audio><a class="recorder-download" href="${stems.instrumentalUrl}" download="${escapeText(baseName)}-instrumental.wav">Скачать инструментал</a></div><div><strong>Акапелла</strong><audio controls preload="metadata" src="${stems.vocalsUrl}"></audio><a class="recorder-download" href="${stems.vocalsUrl}" download="${escapeText(baseName)}-acapella.wav">Скачать акапеллу</a></div>`;
    stemsBox.hidden = false;
    await analyzeReference(stems.vocalsUrl, sourceName, container);
  }

  async function downloadYoutubeAndSeparate(container) {
    const input = container.querySelector("[data-youtube-url]");
    const button = container.querySelector("[data-youtube-start]");
    const cancel = container.querySelector("[data-youtube-cancel]");
    const status = container.querySelector("[data-youtube-status]");
    const stemsBox = container.querySelector("[data-reference-stems]");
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
    stemsBox.hidden = true;
    let removeProgress = () => {};
    try {
      removeProgress = window.VQ2Youtube.onProgress((progress) => {
        status.textContent = progress.message;
        if (progress.stage === "saving" || progress.stage === "separate") cancel.hidden = true;
      });
      const result = await window.VQ2Youtube.downloadMp3(url);
      removeProgress();
      removeProgress = () => {};
      cancel.hidden = true;
      const audioFile = new File([result.audio], result.fileName, { type: "audio/mpeg" });
      status.textContent = `MP3 сохранён в «Загрузки\\Vocal Quest 2» · ${result.fileName}. Запускаю разделение…`;
      await separateAudioFile(audioFile, result.fileName, container, status, stemsBox);
    } catch (error) {
      status.textContent = `Не удалось скачать или разобрать ролик: ${error.message || "проверь ссылку и подключение к интернету"}`;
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
    if (run?.audioUrl) URL.revokeObjectURL(run.audioUrl);
    container.querySelector("[data-recorder-playback]").innerHTML = "";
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
        recording.audioUrl = URL.createObjectURL(blob);
        recording.finished = true;
        recording.recording = false;
        recording.starting = false;
        recording.stream?.getTracks().forEach((track) => track.stop());
        recording.audio?.close().catch(() => {});
        if (run === recording && recording.renderOnStop) refreshView(recording);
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
      refreshReference(container);
    }
    const input = container.querySelector("[data-reference-file]");
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      container.querySelector("[data-reference-filename]").textContent = file ? file.name : "Файл не выбран";
      const button = container.querySelector("[data-reference-separate]");
      button.disabled = !file;
      button.textContent = file && isVideoFile(file) ? "Извлечь аудио и разделить" : "Выделить вокал и инструментал";
      container.querySelector("[data-reference-status]").textContent = file
        ? `${isVideoFile(file) ? "Выбрано видео" : "Выбран аудиофайл"} · ${(file.size / 1024 / 1024).toFixed(1)} МБ`
        : "Выгрузи свой ролик через YouTube Studio и выбери полученный MP4. Файл обрабатывается на этом компьютере.";
    });
  }

  function handleClick(event, container) {
    if (event.target.closest("[data-youtube-start]")) {
      void downloadYoutubeAndSeparate(container);
      return true;
    }
    if (event.target.closest("[data-youtube-cancel]")) {
      void window.VQ2Youtube?.cancelDownload();
      container.querySelector("[data-youtube-status]").textContent = "Останавливаю загрузку…";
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
    if (event.target.closest("[data-reference-separate]")) {
      void separateReference(container);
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

  function handleKeydown(event) {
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

  window.VQ2Recorder = { mount, handleClick, handleKeydown, leave };
})();
