const sectionTitles = {
  home: "Главная",
  diagnostics: "Аудиоредактор",
  theory: "Теория",
  ear: "Слух",
  practice: "Практика",
  recorder: "Диктофон",
  questionnaire: "Опросник",
  profile: "Профиль",
};

const sectionTitle = document.querySelector("#section-title");
const workspaceCanvas = document.querySelector("#workspace-canvas");
const navigationItems = document.querySelectorAll(".nav-item");
const theoryLevels = window.THEORY_LEVELS ?? [];
const progressService = window.VQ2Progress;
const xpHud = document.querySelector("#xp-hud");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character]);
}

function renderLessonSection(section) {
  const paragraphs = (section.paragraphs ?? [])
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join("");
  const example = section.example
    ? `<div class="lesson-example"><span>Пример</span><p>${escapeHtml(section.example)}</p></div>`
    : "";
  const table = section.table
    ? `<div class="lesson-table-wrap"><table class="lesson-table"><thead><tr>${section.table.headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${section.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : "";

  return `<section class="lesson-section"><h3>${escapeHtml(section.heading)}</h3>${paragraphs}${table}${example}</section>`;
}

function renderTheoryOverview() {
  const theoryProgress = progressService.getTheoryProgress();
  const completedCount = Object.values(theoryProgress.completed).filter(Boolean).length;
  const completionPercent = Math.round((completedCount / theoryLevels.length) * 100);
  workspaceCanvas.innerHTML = `
    <section class="theory-overview" aria-label="Уровни теории">
      <p class="theory-intro">Вводный курс по музыкальной теории: от первых нот до построения мелодии. Выбери уровень, изучи материал и ответь на вопросы внизу урока.</p>
      <div class="theory-progress-summary"><div><strong>Прогресс курса</strong><span>${completedCount} из ${theoryLevels.length} уровней пройдено</span></div><div class="theory-progress-track"><span style="width:${completionPercent}%"></span></div></div>
      <div class="theory-level-grid">
        ${theoryLevels.map((level, index) => {
          const completed = Boolean(theoryProgress.completed[index]);
          const visited = Boolean(theoryProgress.visited[index]);
          const status = completed ? "Пройдено" : visited ? "В процессе" : "Не начато";
          const cardProgress = completed ? 100 : visited ? 50 : 0;
          return `
          <button class="level-card ${completed ? "is-complete" : visited ? "is-in-progress" : ""}" type="button" data-open-level="${index}">
            <span class="level-number">Уровень ${String(index + 1).padStart(2, "0")}</span>
            <span class="level-title">${escapeHtml(level.title)}</span>
            <span class="level-summary">${escapeHtml(level.summary)}</span>
            <span class="level-status">${status}</span>
            <span class="level-progress-track"><span style="width:${cardProgress}%"></span></span>
            <span class="level-arrow" aria-hidden="true">↗</span>
          </button>
        `;}).join("")}
      </div>
    </section>
  `;
}

function renderXpHud() {
  const snapshot = progressService.getSnapshot();
  xpHud.innerHTML = `
    <span class="xp-level">Уровень ${snapshot.level}</span>
    <span class="xp-meter" role="progressbar" aria-label="Опыт до следующего уровня" aria-valuemin="0" aria-valuemax="${snapshot.nextLevelXp}" aria-valuenow="${snapshot.currentLevelXp}">
      <span style="width:${Math.round(snapshot.progress * 100)}%"></span>
    </span>
    <span class="xp-count">${snapshot.currentLevelXp} / ${snapshot.nextLevelXp} XP</span>
  `;
}

function renderProfile() {
  const snapshot = progressService.getSnapshot();
  const history = snapshot.history.length
    ? `<ul class="xp-history">${snapshot.history.slice(0, 12).map((entry) => {
      const date = new Date(entry.date);
      const dateLabel = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(date);
      return `<li><span><strong>${escapeHtml(entry.label)}</strong><small>${escapeHtml(dateLabel)} · точность ${Math.round(entry.accuracy * 100)}%</small></span><b>+${entry.earnedXp} XP</b></li>`;
    }).join("")}</ul>`
    : `<p class="xp-empty">Заверши первый урок или упражнение, чтобы получить опыт.</p>`;

  workspaceCanvas.innerHTML = `
    <section class="profile-progress">
      <div class="profile-level-card">
        <span class="eyebrow">Твой прогресс</span>
        <h2>Уровень ${snapshot.level}</h2>
        <p>Всего накоплено <strong>${snapshot.totalXp} XP</strong></p>
        <div class="profile-progress-track"><span style="width:${Math.round(snapshot.progress * 100)}%"></span></div>
        <small>${snapshot.currentLevelXp} из ${snapshot.nextLevelXp} XP до следующего уровня</small>
      </div>
      <div class="profile-history-card">
        <h2>История опыта</h2>
        ${history}
      </div>
    </section>
  `;
}

function renderQuiz(level, index) {
  return `
    <section class="quiz-panel" aria-labelledby="quiz-title">
      <div class="quiz-heading">
        <span class="eyebrow">Проверка знаний · ${level.quiz.length} вопроса</span>
        <h3 id="quiz-title">Опросник по теме</h3>
        <p>Выбери один ответ в каждом вопросе и нажми «Проверить ответы».</p>
      </div>
      <form class="quiz-form" data-quiz-level="${index}">
        ${level.quiz.map((question, questionIndex) => `
          <fieldset class="quiz-question">
            <legend><span class="question-number">${String(questionIndex + 1).padStart(2, "0")}</span>${escapeHtml(question.prompt)}</legend>
            <div class="quiz-options">
              ${question.options.map((option, optionIndex) => {
                const inputId = `q-${index}-${questionIndex}-${optionIndex}`;
                return `<label class="quiz-option" for="${inputId}"><input id="${inputId}" type="radio" name="question-${questionIndex}" value="${optionIndex}"><span>${escapeHtml(option)}</span></label>`;
              }).join("")}
            </div>
          </fieldset>
        `).join("")}
        <button class="primary-button" type="submit">Проверить ответы</button>
        <div class="quiz-result" data-quiz-result role="status" aria-live="polite"></div>
      </form>
    </section>
  `;
}

function renderLesson(index) {
  const level = theoryLevels[index];
  if (!level) return;
  progressService.markTheoryVisited(index);

  const previousButton = index > 0
    ? `<button class="text-button" type="button" data-open-level="${index - 1}">← Предыдущий уровень</button>`
    : "<span></span>";
  const nextButton = index < theoryLevels.length - 1
    ? `<button class="text-button" type="button" data-open-level="${index + 1}">Следующий уровень →</button>`
    : `<button class="text-button" type="button" data-show-levels>К списку уровней ↑</button>`;

  workspaceCanvas.innerHTML = `
    <article class="theory-lesson">
      <button class="back-button" type="button" data-show-levels>← Все уровни</button>
      <header class="lesson-header">
        <span class="eyebrow">Уровень ${String(index + 1).padStart(2, "0")} / ${String(theoryLevels.length).padStart(2, "0")}</span>
        <h2>${escapeHtml(level.title)}</h2>
        <p>${escapeHtml(level.summary)}</p>
      </header>
      <div class="lesson-content">
        ${level.sections.map(renderLessonSection).join("")}
      </div>
      ${renderQuiz(level, index)}
      <nav class="lesson-pagination" aria-label="Навигация по уровням">
        ${previousButton}${nextButton}
      </nav>
    </article>
  `;
}

function selectSection(section) {
  window.VQ2Recorder.stopHomePitchMeter();
  window.VQ2Recorder.leave();
  window.VQ2Practice.stop();
  window.VQ2AudioEditor.leave();
  sectionTitle.textContent = sectionTitles[section] ?? sectionTitles.home;

  for (const item of navigationItems) {
    if (item.dataset.section === section) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  }

  if (section === "home") {
    workspaceCanvas.innerHTML = `
      <section class="home-pitch-meter" aria-label="Счётчик герц">
        <div class="home-pitch-copy"><span class="eyebrow">Счётчик герц</span><p data-home-pitch-status>Подключаю микрофон…</p></div>
        <div class="home-pitch-readout"><strong data-home-pitch-note>—</strong><span data-home-pitch-hz>— Гц</span></div>
      </section>
    `;
    void window.VQ2Recorder.mountHomePitchMeter(workspaceCanvas);
  } else if (section === "theory") {
    const lastLevel = progressService.getTheoryProgress().lastLevel;
    if (Number.isInteger(lastLevel) && theoryLevels[lastLevel]) renderLesson(lastLevel);
    else renderTheoryOverview();
  } else if (section === "ear") {
    workspaceCanvas.innerHTML = window.VQ2Ear.overview();
  } else if (section === "practice") {
    workspaceCanvas.innerHTML = window.VQ2Practice.overview();
  } else if (section === "recorder") {
    window.VQ2Recorder.mount(workspaceCanvas);
  } else if (section === "diagnostics") {
    window.VQ2AudioEditor.mount(workspaceCanvas);
  } else if (section === "profile") {
    renderProfile();
  } else {
    workspaceCanvas.innerHTML = `
      <section class="empty-section" aria-label="Раздел ${escapeHtml(sectionTitles[section] ?? sectionTitles.home)}">
        <span class="eyebrow">Vocal Quest 2</span>
        <h2>${escapeHtml(sectionTitles[section] ?? sectionTitles.home)}</h2>
        <p>Этот раздел будет наполнен следующими этапами проекта.</p>
      </section>
    `;
  }
}

renderXpHud();
selectSection("home");

document.querySelector(".primary-nav").addEventListener("click", (event) => {
  const item = event.target.closest(".nav-item");
  if (item) selectSection(item.dataset.section);
});

document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  selectSection("home");
});

const themeToggle = document.querySelector("#theme-toggle");
const savedTheme = localStorage.getItem("vocal-quest-2-theme");
if (savedTheme === "light" || savedTheme === "dark") {
  document.documentElement.dataset.theme = savedTheme;
}

function updateThemeToggle() {
  const isDark = document.documentElement.dataset.theme === "dark";
  themeToggle.setAttribute("aria-label", `Переключить на ${isDark ? "светлую" : "тёмную"} тему`);
  themeToggle.innerHTML = `${isDark ? "☼" : "☾"} <span>${isDark ? "Светлая тема" : "Тёмная тема"}</span>`;
}

updateThemeToggle();
themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = nextTheme;
  localStorage.setItem("vocal-quest-2-theme", nextTheme);
  updateThemeToggle();
});

workspaceCanvas.addEventListener("click", (event) => {
  if (window.VQ2AudioEditor.handleClick(event, workspaceCanvas)) return;
  if (window.VQ2Recorder.handleClick(event, workspaceCanvas)) return;
  if (window.VQ2Ear.handleClick(event, workspaceCanvas, {
    award: (activity) => progressService.awardXp(activity),
    refreshXp: renderXpHud,
  })) return;
  if (window.VQ2Practice.handleClick(event, workspaceCanvas, {
    award: (activity) => progressService.awardXp(activity),
    refreshXp: renderXpHud,
  })) return;

  const levelButton = event.target.closest("[data-open-level]");
  if (levelButton) {
    renderLesson(Number(levelButton.dataset.openLevel));
    workspaceCanvas.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  if (event.target.closest("[data-show-levels]")) {
    renderTheoryOverview();
    workspaceCanvas.scrollIntoView({ behavior: "smooth", block: "start" });
  }
});

workspaceCanvas.addEventListener("keydown", (event) => {
  window.VQ2Recorder.handleKeydown(event);
});

workspaceCanvas.addEventListener("input", (event) => {
  window.VQ2AudioEditor.handleInput(event);
});

workspaceCanvas.addEventListener("submit", (event) => {
  const form = event.target.closest(".quiz-form");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.attemptSubmitted === "true") return;

  const levelIndex = Number(form.dataset.quizLevel);
  const level = theoryLevels[levelIndex];
  const selectedAnswers = level.quiz.map((_, questionIndex) => {
    const selected = form.querySelector(`input[name="question-${questionIndex}"]:checked`);
    return selected ? Number(selected.value) : null;
  });
  const result = form.querySelector("[data-quiz-result]");

  if (selectedAnswers.some((answer) => answer === null)) {
    result.className = "quiz-result is-incomplete";
    result.textContent = "Ответь на каждый вопрос, чтобы проверить результат.";
    return;
  }

  const score = selectedAnswers.reduce((total, answer, questionIndex) => total + Number(answer === level.quiz[questionIndex].answer), 0);
  const details = level.quiz.map((question, questionIndex) => {
    const correct = selectedAnswers[questionIndex] === question.answer;
    const answerText = question.options[question.answer];
    return `<li class="${correct ? "is-correct" : "is-incorrect"}"><strong>${correct ? "Верно" : "Посмотри ещё раз"} · ${questionIndex + 1}.</strong> ${correct ? escapeHtml(question.explanation) : `Правильный ответ: ${escapeHtml(answerText)}. ${escapeHtml(question.explanation)}`}</li>`;
  }).join("");

  const reward = progressService.awardXp({
    activityId: `theory-level-${String(levelIndex + 1).padStart(2, "0")}`,
    label: `Теория · ${level.title}`,
    difficulty: levelIndex + 1,
    correct: score,
    total: level.quiz.length,
  });
  progressService.markTheoryCompleted(levelIndex);
  form.dataset.attemptSubmitted = "true";
  form.querySelector('button[type="submit"]').disabled = true;
  renderXpHud();
  const levelUpMessage = reward.levelUp ? ` Новый уровень: ${reward.level}!` : "";
  result.className = `quiz-result ${score === level.quiz.length ? "is-perfect" : "is-checked"}`;
  result.innerHTML = `<p class="quiz-score">Результат: ${score} из ${level.quiz.length} · Получено +${reward.earnedXp} XP.${levelUpMessage}</p><ul>${details}</ul>`;
});

workspaceCanvas.addEventListener("change", (event) => {
  if (window.VQ2AudioEditor.handleChange(event)) return;
  if (window.VQ2Recorder.handleChange(event, workspaceCanvas)) return;
  const form = event.target.closest(".quiz-form");
  if (!form || event.target.type !== "radio") return;
  form.dataset.attemptSubmitted = "false";
  form.querySelector('button[type="submit"]').disabled = false;
});
