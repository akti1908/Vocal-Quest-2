(function () {
  const noteNames = ["До", "До♯", "Ре", "Ре♯", "Ми", "Фа", "Фа♯", "Соль", "Соль♯", "Ля", "Ля♯", "Си"];
  const naturalNotes = [0, 2, 4, 5, 7, 9, 11];
  const storageKey = "vq2-ear-training-checkpoints-v2";
  const modes = [
    { id: "pitch", title: "Различие высоты звука", desc: "Сравнивай звуки, пока разница между ними становится всё тоньше.", game: "Выше или ниже?", difficulty: 1 },
    { id: "interval", title: "Интервальный слух", desc: "Определяй расстояние между нотами в коротких и длинных последовательностях.", game: "Узнай интервал", difficulty: 3 },
    { id: "tonality", title: "Чувство тональности", desc: "Находи тонику в гаммах, которые становятся длиннее и разнообразнее.", game: "Найди тонику", difficulty: 4 },
    { id: "harmony", title: "Гармонический слух", desc: "Различай трезвучия и более плотные созвучия.", game: "Узнай аккорд", difficulty: 4 },
    { id: "melody", title: "Мелодический слух", desc: "Запоминай всё более длинные мелодические контуры.", game: "Повтори контур", difficulty: 5 },
    { id: "rhythm", title: "Ритмический слух", desc: "Сравнивай ритмические рисунки, которые становятся длиннее и быстрее.", game: "Сравни ритм", difficulty: 4 },
    { id: "absolute", title: "Абсолютный слух", desc: "Определяй ноты во всё более широком диапазоне и среди звуковых отвлечений.", game: "Назови ноту", difficulty: 5 },
  ];
  const theoryGuides = {
    pitch: { intro: "Разберись, как сравнивать высоту звуков, отделять её от громкости и слышать небольшие интервалы.", levels: [0, 5, 8], extras: [
      { heading: "Как сравнивать близкие высоты", paragraphs: ["Полутон равен 100 центам. В начале игры расстояние между звуками большое, а по мере уровней оно постепенно уменьшается. Слушай именно направление: второй звук выше или ниже первого; громкость и тембр на высоту не влияют."], example: "Сначала сравни направление, затем повтори оба звука про себя на одинаковой громкости." },
    ] },
    interval: { intro: "Изучи, как считать расстояние между звуками, различать качество интервала и узнавать его на слух.", levels: [8, 9] },
    tonality: { intro: "Пойми, как устроены мажор и минор, что такое тоника и как разные лады меняют звучание гаммы.", levels: [6, 7, 10], extras: [
      { heading: "Лады, которые встречаются в игре", paragraphs: ["Для простоты считай интервалы от первой ступени в полутонах. Мажор: 0–2–4–5–7–9–11–12. Натуральный минор: 0–2–3–5–7–8–10–12. В гармоническом миноре седьмую ступень повышают: 0–2–3–5–7–8–11–12.", "Дорийский лад похож на минор, но у него повышенная шестая ступень: 0–2–3–5–7–9–10–12. Миксолидийский похож на мажор, но у него пониженная седьмая: 0–2–4–5–7–9–10–12. В игре найди начальную ноту гаммы и слушай, к какой ноте её мелодия возвращается."], example: "Если ноты гаммы идут от до: до–ре–ми–фа–соль–ля–си — это до мажор; до–ре–ми♭–фа–соль–ля♭–си♭ — до натуральный минор." },
    ] },
    harmony: { intro: "Разбери состав трезвучий и септаккордов, их обращения и гармоническое движение.", levels: [11, 12, 13, 14], extras: [
      { heading: "Аккорды на продвинутых уровнях", paragraphs: ["На первых уровнях сравниваются четыре трезвучия: мажорное 4+3, минорное 3+4, уменьшённое 3+3 и увеличенное 4+4 полутона. Позже добавятся задержания: sus2 — 2+5, sus4 — 5+2.", "В септаккорде четыре звука. От основного тона формулы такие: мажорный септаккорд 4+3+4, минорный 3+4+3, доминантсептаккорд 4+3+3, полууменьшённый 3+3+4, уменьшённый 3+3+3. Мажорный аккорд с большой септимой и ноной содержит ступени 0, 4, 7, 11 и 14 полутонов.", "В игре звуки аккорда звучат одновременно. Сначала улови общий характер и терцию, затем отличай малую септиму от большой. На высоких уровнях могут добавляться посторонние звуки: определи основной аккорд созвучия."], example: "От до: до–ми–соль — C; до–ми♭–соль — Cm; до–ми–соль–си♭ — C7." },
    ] },
    melody: { intro: "Научись слышать движение мелодии, интервальные скачки, мотивы и фразы.", levels: [19, 8, 9] },
    rhythm: { intro: "Разберись в пульсе, темпе, длительностях, паузах, размерах и синкопах.", levels: [15, 16, 17] },
    absolute: { intro: "Повтори названия нот, диезы и бемоли, частоты и октавы — это нужно, чтобы узнавать отдельную ноту без опоры.", levels: [0, 1, 3, 4, 5], extras: [
      { heading: "Как тренировать узнавание отдельной ноты", paragraphs: ["Нота — это класс высоты и октава. Например, до повторяется во всех октавах, но звучит выше или ниже. В этой игре сначала нужно назвать класс ноты; на продвинутом этапе — ещё и октаву. Сначала появляются натуральные ноты, затем добавляются диезы, а позже расширяется диапазон.", "Абсолютное распознавание не то же самое, что сравнение двух соседних звуков. Полезно выучить надёжный внутренний ориентир — например, ля первой октавы A4 около 440 Гц — и регулярно проверять его по внешнему источнику, чтобы память о высоте не смещалась."], example: "До♯ и ре♭ в равномерно темперированном строе обычно звучат одинаково; в этой игре высота подписывается как до-диез." },
    ] },
  };
  const scales = [
    { name: "мажорной", notes: [0, 2, 4, 5, 7, 9, 11] },
    { name: "натуральной минорной", notes: [0, 2, 3, 5, 7, 8, 10] },
    { name: "гармонической минорной", notes: [0, 2, 3, 5, 7, 8, 11] },
    { name: "дорийской", notes: [0, 2, 3, 5, 7, 9, 10] },
    { name: "миксолидийской", notes: [0, 2, 4, 5, 7, 9, 10] },
  ];
  const chords = [
    { name: "Мажорное трезвучие", notes: [0, 4, 7] },
    { name: "Минорное трезвучие", notes: [0, 3, 7] },
    { name: "Уменьшённое трезвучие", notes: [0, 3, 6] },
    { name: "Увеличенное трезвучие", notes: [0, 4, 8] },
    { name: "Трезвучие с задержанием 2", notes: [0, 2, 7] },
    { name: "Трезвучие с задержанием 4", notes: [0, 5, 7] },
    { name: "Мажорный септаккорд", notes: [0, 4, 7, 11] },
    { name: "Минорный септаккорд", notes: [0, 3, 7, 10] },
    { name: "Доминантсептаккорд", notes: [0, 4, 7, 10] },
    { name: "Полууменьшённый септаккорд", notes: [0, 3, 6, 10] },
    { name: "Уменьшённый септаккорд", notes: [0, 3, 6, 9] },
    { name: "Мажорный аккорд с большой септимой и ноной", notes: [0, 4, 7, 11, 14] },
  ];
  const intervalNames = [
    "малая секунда", "большая секунда", "малая терция", "большая терция", "чистая кварта", "тритон",
    "чистая квинта", "малая секста", "большая секста", "малая септима", "большая септима", "октава",
    "малая нона", "большая нона", "малая децима", "большая децима", "чистая ундецима", "увеличенная ундецима",
    "чистая дуодецима", "малая терцдецима", "большая терцдецима", "малая квартдецима", "большая квартдецима", "две октавы",
  ];
  let session = null;
  let audioContext;
  let savedLevels = readSavedLevels();

  const choose = (items) => items[Math.floor(Math.random() * items.length)];
  const shuffle = (items) => {
    const result = [...items];
    for (let index = result.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [result[index], result[swap]] = [result[swap], result[index]];
    }
    return result;
  };
  const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const noteIndex = (midi) => ((midi % 12) + 12) % 12;
  const noteWithOctave = (midi) => `${noteNames[noteIndex(midi)]} ${Math.floor(midi / 12) - 1}`;
  const growth = (level) => Math.floor(Math.sqrt(Math.max(0, level - 1)));
  const toneDuration = (level) => 0.15 + 0.23 / Math.sqrt(level);
  const noteSpacing = (level) => toneDuration(level) + 0.17;
  const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));

  function readSavedLevels() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || "{}");
      return Object.fromEntries(modes.map((mode) => {
        const level = Number(stored[mode.id]);
        return [mode.id, Number.isSafeInteger(level) && level > 0 ? level : 0];
      }));
    } catch {
      return Object.fromEntries(modes.map((mode) => [mode.id, 0]));
    }
  }

  function saveCheckpoint(id, level) {
    const previousLevel = savedLevels[id] || 0;
    savedLevels[id] = level;
    try {
      localStorage.setItem(storageKey, JSON.stringify(savedLevels));
      return true;
    } catch {
      savedLevels[id] = previousLevel;
      return false;
    }
  }

  function answerOptions(correct, candidates, count) {
    const unique = [...new Set(candidates.map(String))].filter((item) => item !== String(correct));
    const options = shuffle([String(correct), ...shuffle(unique).slice(0, count - 1)]);
    return { options, answer: options.indexOf(String(correct)) };
  }

  function createPitchQuestion(level) {
    const radius = Math.min(36, 7 + growth(level) * 2);
    const first = randomInt(60 - radius, 60 + radius);
    const cents = 700 / (1 + (level - 1) * 0.018);
    const direction = Math.random() < 0.5 ? -1 : 1;
    return {
      audio: [first, first + direction * cents / 100],
      options: ["Вторая выше", "Вторая ниже"],
      answer: direction > 0 ? 0 : 1,
      prompt: "Какая нота звучит выше?",
      toneDuration: toneDuration(level),
      noteStep: 0.42 + 0.18 / Math.sqrt(level),
    };
  }

  function createIntervalQuestion(level) {
    const extra = growth(level);
    const maxSemitones = Math.min(intervalNames.length, 7 + extra);
    const semitones = randomInt(1, maxSemitones);
    const root = randomInt(48, Math.max(48, 84 - semitones));
    const background = Array.from({ length: extra }, () => randomInt(50, 76));
    const label = intervalNames[semitones - 1];
    const choices = answerOptions(label, intervalNames.slice(0, maxSemitones), Math.min(6, 4 + Math.floor(extra / 3)));
    return {
      ...choices,
      audio: [...background, root, root + semitones],
      prompt: "Какой интервал образуют последние две ноты?",
      toneDuration: toneDuration(level),
      noteStep: noteSpacing(level),
    };
  }

  function createTonalityQuestion(level) {
    const extra = growth(level);
    const scale = choose(scales.slice(0, Math.min(scales.length, 1 + Math.floor(extra / 2))));
    const root = randomInt(48, 59);
    const scaleNotes = [...scale.notes, 12];
    const audio = [];
    for (let repeat = 0; repeat <= extra; repeat += 1) {
      const phrase = repeat % 2 === 0 ? scaleNotes : [...scaleNotes].reverse();
      audio.push(...phrase.map((semitone) => root + semitone));
    }
    const tonic = noteNames[noteIndex(root)];
    const choices = answerOptions(tonic, noteNames, Math.min(12, 3 + extra));
    return {
      ...choices,
      audio,
      prompt: `Какая нота была тоникой — центром ${scale.name} гаммы?`,
      toneDuration: toneDuration(level),
      noteStep: noteSpacing(level),
    };
  }

  function createHarmonyQuestion(level) {
    const extra = growth(level);
    const available = chords.slice(0, Math.min(chords.length, 3 + Math.floor(extra / 2)));
    const chord = choose(available);
    const root = randomInt(48, 59);
    const audio = chord.notes.map((semitone) => root + semitone);
    const colorNotes = [1, 2, 5, 6, 8, 9, 10, 11];
    const colorToneCount = Math.max(0, extra - 1);
    for (let index = 0; index < colorToneCount; index += 1) {
      const interval = colorNotes[index % colorNotes.length];
      const octave = (Math.floor(index / colorNotes.length) % 3 - 1) * 12;
      audio.push(root + interval + octave);
    }
    const choices = answerOptions(chord.name, available.map((item) => item.name), Math.min(6, available.length));
    return {
      ...choices,
      audio,
      chord: true,
      prompt: colorToneCount ? "Какой аккорд лежит в основе плотного созвучия?" : "Какой тип аккорда прозвучал?",
      toneDuration: 0.2 + 0.7 / Math.sqrt(level),
    };
  }

  function contourLabel(directions) {
    return directions.map((direction) => direction > 0 ? "↑" : "↓").join("  ");
  }

  function createMelodyQuestion(level) {
    const extra = growth(level);
    const stepCount = 3 + extra;
    const maxLeap = Math.min(10, 2 + extra);
    const audio = [randomInt(57, 63)];
    for (let index = 0; index < stepCount; index += 1) {
      const direction = Math.random() < 0.5 ? -1 : 1;
      const leap = randomInt(1, maxLeap);
      let next = audio[audio.length - 1] + direction * leap;
      if (next < 48 || next > 84) next = audio[audio.length - 1] - direction * leap;
      audio.push(next);
    }
    const directions = audio.slice(1).map((note, index) => Math.sign(note - audio[index]));
    const patterns = [directions];
    const labels = new Set([contourLabel(directions)]);
    while (patterns.length < 4) {
      const distractor = Array.from({ length: stepCount }, () => Math.random() < 0.5 ? -1 : 1);
      const label = contourLabel(distractor);
      if (!labels.has(label)) {
        labels.add(label);
        patterns.push(distractor);
      }
    }
    const options = shuffle(patterns.map(contourLabel));
    return {
      audio,
      options,
      answer: options.indexOf(contourLabel(directions)),
      prompt: "Как двигалась мелодия? ↑ — вверх, ↓ — вниз.",
      toneDuration: toneDuration(level),
      noteStep: noteSpacing(level),
    };
  }

  function makeRhythmPattern(length, density) {
    const pattern = Array(length).fill(0);
    pattern[0] = 1;
    for (let index = 1; index < length; index += 1) {
      const accent = index % 2 === 0 ? 1 : 0.75;
      if (Math.random() < density * accent) pattern[index] = 1;
    }
    if (!pattern.includes(1, 1)) pattern[length - 1] = 1;
    return pattern;
  }

  function createRhythmQuestion(level) {
    const extra = growth(level);
    const length = 8 + extra * 2;
    const density = 0.3 + 0.2 * (1 - 1 / Math.sqrt(level));
    const target = makeRhythmPattern(length, density);
    const patterns = [target];
    const keys = new Set([target.join("")]);
    let attempts = 0;
    while (patterns.length < 4) {
      const distractor = target.slice();
      const flips = Math.min(length - 1, 1 + randomInt(0, Math.min(6, extra + 1)));
      for (let index = 0; index < flips; index += 1) {
        const position = randomInt(1, length - 1);
        distractor[position] = 1 - distractor[position];
      }
      const key = distractor.join("");
      if (!keys.has(key)) {
        keys.add(key);
        patterns.push(distractor);
      }
      attempts += 1;
      if (attempts > 100 && patterns.length < 4) {
        const fallback = target.slice();
        fallback[patterns.length] = 1 - fallback[patterns.length];
        const fallbackKey = fallback.join("");
        if (!keys.has(fallbackKey)) {
          keys.add(fallbackKey);
          patterns.push(fallback);
        }
      }
    }
    const options = shuffle(patterns.map((pattern) => pattern.map((hit) => hit ? "●" : "·").join(" ")));
    const targetLabel = target.map((hit) => hit ? "●" : "·").join(" ");
    const stepDuration = 0.12 + 0.16 / Math.sqrt(level);
    return {
      audio: target,
      options,
      answer: options.indexOf(targetLabel),
      prompt: "Какой рисунок совпадает с услышанным?",
      rhythm: true,
      stepDuration,
      hitDuration: stepDuration * 0.48,
    };
  }

  function createAbsoluteQuestion(level) {
    const extra = growth(level);
    const chromatic = level >= 4;
    const includeOctave = level >= 12;
    const range = Math.min(36, 8 + Math.floor(extra * 1.5));
    const low = Math.max(36, 60 - range);
    const high = Math.min(96, 72 + range);
    const allowedClasses = chromatic ? Array.from({ length: 12 }, (_, index) => index) : naturalNotes;
    const candidateMidis = Array.from({ length: high - low + 1 }, (_, index) => low + index)
      .filter((midi) => allowedClasses.includes(noteIndex(midi)));
    const target = choose(candidateMidis);
    const labelFor = (midi) => includeOctave ? noteWithOctave(midi) : noteNames[noteIndex(midi)];
    const correct = labelFor(target);
    const candidates = includeOctave
      ? Array.from({ length: high - low + 1 }, (_, index) => labelFor(low + index))
      : allowedClasses.map((pitchClass) => noteNames[pitchClass]);
    const optionCount = includeOctave ? Math.min(12, 7 + extra) : candidates.length;
    const choices = answerOptions(correct, candidates, optionCount);
    const context = Array.from({ length: extra }, () => randomInt(low, high));
    return {
      ...choices,
      audio: [...context, target],
      prompt: includeOctave
        ? "Назови ноту и октаву последнего звука."
        : context.length ? "Назови последнюю ноту последовательности." : "Как называется эта нота?",
      toneDuration: toneDuration(level),
      noteStep: noteSpacing(level),
    };
  }

  function createChallenge(id, level) {
    if (id === "pitch") return createPitchQuestion(level);
    if (id === "interval") return createIntervalQuestion(level);
    if (id === "tonality") return createTonalityQuestion(level);
    if (id === "harmony") return createHarmonyQuestion(level);
    if (id === "melody") return createMelodyQuestion(level);
    if (id === "rhythm") return createRhythmQuestion(level);
    return createAbsoluteQuestion(level);
  }

  async function play(challenge) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audioContext ||= new Context();
    if (audioContext.state === "suspended") await audioContext.resume();
    const tone = (midi, when, duration = 0.38, wave = "sine") => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = wave;
      oscillator.frequency.value = typeof midi === "number" && midi > 0 ? frequency(midi) : 880;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(0.22, when + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(when);
      oscillator.stop(when + duration + 0.02);
    };
    const now = audioContext.currentTime + 0.08;
    if (challenge.rhythm) {
      challenge.audio.forEach((hit, index) => {
        if (hit) tone(0, now + index * challenge.stepDuration, challenge.hitDuration, "triangle");
      });
      return;
    }
    if (challenge.chord) {
      challenge.audio.forEach((midi) => tone(midi, now, challenge.toneDuration));
      return;
    }
    const spacing = challenge.noteStep || (challenge.audio.length > 4 ? 0.32 : 0.65);
    challenge.audio.forEach((midi, index) => tone(midi, now + index * spacing, challenge.toneDuration || 0.34));
  }

  function overview() {
    return `<section class="ear-overview"><p class="theory-intro">Каждый заход начинается с уровня 1, если ты отдельно не сохранил контрольную точку. За правильные ответы открываются новые уровни и растёт сложность; ошибки можно исправить повторной попыткой. Опыт сохраняется автоматически независимо от сохранения уровня.</p><div class="ear-grid">${modes.map((mode) => {
      const checkpoint = savedLevels[mode.id] || 1;
      const hasCheckpoint = checkpoint > 0;
      return `<div class="ear-card-wrap"><button class="ear-theory-button" data-ear-theory="${mode.id}" type="button">Пройти теорию</button><button class="ear-card" data-ear-category="${mode.id}" type="button"><span class="eyebrow">${hasCheckpoint ? `Сохранено · продолжить с уровня ${checkpoint}` : "Новый заход · уровень 1"}</span><h2>${esc(mode.title)}</h2><p>${esc(mode.desc)}</p><b>${esc(mode.game)} →</b></button></div>`;
    }).join("")}</div></section>`;
  }

  function courseSectionHtml(section) {
    const paragraphs = (section.paragraphs || []).map((paragraph) => `<p>${esc(paragraph)}</p>`).join("");
    const table = section.table
      ? `<div class="lesson-table-wrap"><table class="lesson-table"><thead><tr>${section.table.headers.map((cell) => `<th scope="col">${esc(cell)}</th>`).join("")}</tr></thead><tbody>${section.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
      : "";
    const example = section.example ? `<div class="lesson-example"><span>Пример</span><p>${esc(section.example)}</p></div>` : "";
    return `<section class="lesson-section"><h3>${esc(section.heading)}</h3>${paragraphs}${table}${example}</section>`;
  }

  function courseQuizHtml(level, levelIndex) {
    if (!Array.isArray(level.quiz) || !level.quiz.length) return "";
    return `<section class="quiz-panel"><div class="quiz-heading"><span class="eyebrow">Проверка знаний</span><h3>Проверь себя</h3><p>Ответь на вопросы по теме «${esc(level.title)}».</p></div><form class="quiz-form" data-quiz-level="${levelIndex}">${level.quiz.map((question, questionIndex) => `<fieldset class="quiz-question"><legend><span class="question-number">${String(questionIndex + 1).padStart(2, "0")}</span>${esc(question.prompt)}</legend><div class="quiz-options">${question.options.map((option, optionIndex) => {
      const inputId = `ear-theory-${levelIndex}-${questionIndex}-${optionIndex}`;
      return `<label class="quiz-option" for="${inputId}"><input id="${inputId}" type="radio" name="question-${questionIndex}" value="${optionIndex}"><span>${esc(option)}</span></label>`;
    }).join("")}</div></fieldset>`).join("")}<button class="primary-button" type="submit">Проверить ответы</button><div class="quiz-result" data-quiz-result role="status" aria-live="polite"></div></form></section>`;
  }

  function theoryHtml(id) {
    const mode = modes.find((item) => item.id === id);
    const guide = theoryGuides[id];
    const lessons = window.THEORY_LEVELS || [];
    if (!mode || !guide) return overview();
    const content = guide.levels.map((levelIndex) => {
      const level = lessons[levelIndex];
      if (!level) return "";
      return `<article class="ear-theory-unit"><header class="lesson-header"><span class="eyebrow">Тема ${String(levelIndex + 1).padStart(2, "0")}</span><h3>${esc(level.title)}</h3><p>${esc(level.summary)}</p></header><div class="lesson-content">${level.sections.map(courseSectionHtml).join("")}</div>${courseQuizHtml(level, levelIndex)}</article>`;
    }).join("");
    const extras = guide.extras?.length
      ? `<article class="ear-theory-unit"><header class="lesson-header"><span class="eyebrow">Полезно для этой игры</span><h3>Дополнительные понятия</h3></header><div class="lesson-content">${guide.extras.map(courseSectionHtml).join("")}</div></article>`
      : "";
    return `<section class="ear-theory"><button class="back-button" data-ear-theory-back type="button">← К направлениям слуха</button><header class="lesson-header"><span class="eyebrow">Теория перед игрой · ${esc(mode.title)}</span><h2>${esc(mode.game)}</h2><p>${esc(guide.intro)} Изучи темы и ответь на вопросы, чтобы закрепить материал.</p></header><div class="ear-theory-content">${content}${extras}</div><div class="ear-theory-actions"><button class="primary-button" data-ear-theory-start="${id}" type="button">Начать игру</button><button class="secondary-button" data-ear-theory-back type="button">Вернуться к играм</button></div></section>`;
  }

  function saveProgressControlHtml() {
    const saved = savedLevels[session.id] > 0 && savedLevels[session.id] === session.level;
    return `<div class="ear-save-progress"><button class="secondary-button" data-ear-save-progress type="button" ${saved ? "disabled" : ""}>${saved ? "Прогресс сохранён" : "Сохранить прогресс"}</button><small data-ear-save-status>${saved ? `Контрольная точка: уровень ${session.level}.` : "Этот забег пока не сохранён."}</small></div>`;
  }

  function updateSaveProgressControl(container) {
    const button = container.querySelector("[data-ear-save-progress]");
    const status = container.querySelector("[data-ear-save-status]");
    if (!button || !session) return;
    const saved = savedLevels[session.id] > 0 && savedLevels[session.id] === session.level;
    button.disabled = saved;
    button.textContent = saved ? "Прогресс сохранён" : "Сохранить прогресс";
    if (status) status.textContent = saved ? `Контрольная точка: уровень ${session.level}.` : "Этот забег пока не сохранён.";
  }

  function sessionProgressHtml() {
    return `<div class="ear-session-progress" data-ear-session-progress><div class="ear-session-stats"><span>Пройдено за игру: <strong data-ear-run-score>${session.score}</strong></span><span>Открыт уровень: <strong data-ear-current-level>${session.level}</strong></span></div>${saveProgressControlHtml()}</div>`;
  }

  function gameHtml() {
    const mode = modes.find((item) => item.id === session.id);
    const question = session.question;
    return `<section class="ear-game ear-endless-game"><button class="back-button" data-ear-stop type="button">Остановить игру</button><header class="lesson-header"><span class="eyebrow">${esc(mode.title)} · уровень ${session.level}</span><h2>${esc(mode.game)}</h2><p>${esc(question.prompt)} Можно слушать пример несколько раз.</p></header>${sessionProgressHtml()}<div class="ear-play-panel"><button class="primary-button ear-play" data-ear-play type="button">▶ Слушать</button></div><div class="ear-answer-grid">${question.options.map((option, index) => `<button class="ear-answer" data-ear-answer="${index}" type="button">${question.rhythm ? `<span class="rhythm-pattern">${esc(option)}</span>` : esc(option)}</button>`).join("")}</div><div class="ear-feedback" data-ear-feedback aria-live="polite"></div><button class="primary-button ear-next" data-ear-next type="button" hidden>Следующий уровень →</button></section>`;
  }

  function finishSession(container) {
    const mode = modes.find((item) => item.id === session.id);
    const passed = session.score;
    const nextLevel = session.level;
    const firstLevel = session.startingLevel;
    const mistakes = session.mistakes;
    session.finished = true;
    const range = passed ? `Пройдены уровни ${firstLevel}–${nextLevel - 1}. ` : "";
    container.innerHTML = `<section class="ear-result"><span class="eyebrow">Игра остановлена</span><h2>${esc(mode.title)}</h2><p>За этот заход пройдено уровней: <strong>${passed}</strong>. ${range}Ошибок: <strong>${mistakes}</strong>. Следующий уровень — <strong>${nextLevel}</strong>. Опыт за каждый пройденный уровень уже добавлен.</p>${saveProgressControlHtml()}<button class="primary-button" data-ear-back type="button">К направлениям слуха</button></section>`;
  }

  function start(id, container) {
    const level = savedLevels[id] || 1;
    session = { id, level, startingLevel: level, score: 0, mistakes: 0, question: createChallenge(id, level), answered: false, finished: false };
    container.innerHTML = gameHtml();
    void play(session.question);
  }

  function handleClick(event, container, callbacks) {
    const theoryButton = event.target.closest("[data-ear-theory]");
    if (theoryButton) {
      session = null;
      container.innerHTML = theoryHtml(theoryButton.dataset.earTheory);
      return true;
    }
    if (event.target.closest("[data-ear-theory-back]")) {
      session = null;
      container.innerHTML = overview();
      return true;
    }
    const theoryStart = event.target.closest("[data-ear-theory-start]");
    if (theoryStart) {
      start(theoryStart.dataset.earTheoryStart, container);
      return true;
    }
    const category = event.target.closest("[data-ear-category]");
    if (category) {
      start(category.dataset.earCategory, container);
      return true;
    }
    if (event.target.closest("[data-ear-back]")) {
      session = null;
      container.innerHTML = overview();
      return true;
    }
    if (event.target.closest("[data-ear-save-progress]")) {
      const saved = saveCheckpoint(session.id, session.level);
      updateSaveProgressControl(container);
      if (!saved) {
        const status = container.querySelector("[data-ear-save-status]");
        if (status) status.textContent = "Не удалось записать сохранение на этом устройстве.";
      }
      return true;
    }
    if (!session) return false;
    if (session.finished) return false;
    if (event.target.closest("[data-ear-stop]")) {
      finishSession(container);
      return true;
    }
    if (event.target.closest("[data-ear-play]")) {
      void play(session.question);
      return true;
    }
    const answerButton = event.target.closest("[data-ear-answer]");
    if (answerButton) {
      if (session.answered) return true;
      session.answered = true;
      const selected = Number(answerButton.dataset.earAnswer);
      const question = session.question;
      const correct = selected === question.answer;
      container.querySelectorAll("[data-ear-answer]").forEach((button, index) => {
        button.disabled = true;
        if (index === question.answer) button.classList.add("is-correct");
        else if (index === selected) button.classList.add("is-incorrect");
      });
      const feedback = container.querySelector("[data-ear-feedback]");
      const nextButton = container.querySelector("[data-ear-next]");
      if (correct) {
        const passedLevel = session.level;
        const mode = modes.find((item) => item.id === session.id);
        session.score += 1;
        session.level += 1;
        updateSaveProgressControl(container);
        const runScore = container.querySelector("[data-ear-run-score]");
        const currentLevel = container.querySelector("[data-ear-current-level]");
        if (runScore) runScore.textContent = String(session.score);
        if (currentLevel) currentLevel.textContent = String(session.level);
        let rewardText = "";
        try {
          const reward = callbacks.award({
            activityId: `ear-${session.id}-endless`,
            label: `Слух · ${mode.title} · уровень ${passedLevel}`,
            difficulty: Math.min(20, mode.difficulty + Math.floor(Math.log2(passedLevel))),
            correct: 1,
            total: 1,
          });
          rewardText = ` · +${reward.earnedXp} XP`;
          callbacks.refreshXp();
        } catch {}
        feedback.textContent = `Верно! Уровень ${passedLevel} пройден${rewardText}. Открыт уровень ${session.level}.`;
        nextButton.textContent = "Следующий уровень →";
      } else {
        session.mistakes += 1;
        feedback.textContent = `Пока не совпало. Правильный ответ: ${question.options[question.answer]}. Ошибка не завершает игру — повтори уровень ${session.level}.`;
        nextButton.textContent = `Повторить уровень ${session.level}`;
      }
      nextButton.hidden = false;
      return true;
    }
    if (event.target.closest("[data-ear-next]")) {
      session.question = createChallenge(session.id, session.level);
      session.answered = false;
      container.innerHTML = gameHtml();
      void play(session.question);
      return true;
    }
    return false;
  }

  window.VQ2Ear = { overview, handleClick };
})();
