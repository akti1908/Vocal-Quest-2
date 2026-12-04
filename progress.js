(function () {
  const storageKey = "vocal-quest-2-progress-v1";

  function emptyProgress() {
    return { totalXp: 0, activities: {}, history: [], theory: { lastLevel: null, visited: {}, completed: {} } };
  }

  function readProgress() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (!stored || typeof stored.totalXp !== "number") return emptyProgress();
      return {
        totalXp: Math.max(0, Math.floor(stored.totalXp)),
        activities: stored.activities && typeof stored.activities === "object" ? stored.activities : {},
        history: Array.isArray(stored.history) ? stored.history : [],
        theory: stored.theory && typeof stored.theory === "object"
          ? { lastLevel: Number.isInteger(stored.theory.lastLevel) ? stored.theory.lastLevel : null, visited: stored.theory.visited || {}, completed: stored.theory.completed || {} }
          : { lastLevel: null, visited: {}, completed: {} },
      };
    } catch {
      return emptyProgress();
    }
  }

  function saveProgress(progress) {
    localStorage.setItem(storageKey, JSON.stringify(progress));
  }

  function getTheoryProgress() {
    return readProgress().theory;
  }

  function markTheoryVisited(index) {
    const progress = readProgress();
    progress.theory.lastLevel = index;
    progress.theory.visited[index] = true;
    saveProgress(progress);
  }

  function markTheoryCompleted(index) {
    const progress = readProgress();
    progress.theory.lastLevel = index;
    progress.theory.visited[index] = true;
    progress.theory.completed[index] = true;
    saveProgress(progress);
  }

  function xpAtLevel(level) {
    const completedLevels = Math.max(0, Math.floor(level) - 1);
    return 100 * completedLevels + 25 * completedLevels * (completedLevels - 1);
  }

  function xpForNextLevel(level) {
    return 100 + (Math.max(1, Math.floor(level)) - 1) * 50;
  }

  function getSnapshot() {
    const progress = readProgress();
    let level = 1;
    while (progress.totalXp >= xpAtLevel(level + 1)) level += 1;
    const startXp = xpAtLevel(level);
    const needed = xpForNextLevel(level);
    return {
      totalXp: progress.totalXp,
      level,
      currentLevelXp: progress.totalXp - startXp,
      nextLevelXp: needed,
      progress: Math.min(1, (progress.totalXp - startXp) / needed),
      history: progress.history,
    };
  }

  function awardXp({ activityId, label, difficulty = 1, correct = 0, total = 1 }) {
    if (!activityId || !Number.isFinite(correct) || !Number.isFinite(total) || total < 1) {
      throw new Error("Для начисления XP нужны activityId и результат завершённого задания.");
    }

    const progress = readProgress();
    const previousLevel = getSnapshot().level;
    const activity = progress.activities[activityId] || { attempts: 0 };
    const accuracy = Math.max(0, Math.min(1, correct / total));
    const taskDifficulty = Math.max(1, Math.min(20, Math.floor(difficulty)));
    const firstAttemptReward = 5 + taskDifficulty + Math.round(accuracy * 6);
    const repeatMultiplier = activity.attempts === 0 ? 1 : 0.5;
    const earnedXp = Math.max(1, Math.round(firstAttemptReward * repeatMultiplier));

    activity.attempts += 1;
    activity.bestAccuracy = Math.max(activity.bestAccuracy || 0, accuracy);
    progress.activities[activityId] = activity;
    progress.totalXp += earnedXp;
    progress.history.unshift({
      activityId,
      label: label || "Полезная практика",
      earnedXp,
      accuracy,
      date: new Date().toISOString(),
    });
    progress.history = progress.history.slice(0, 40);
    saveProgress(progress);

    const snapshot = getSnapshot();
    return { earnedXp, accuracy, level: snapshot.level, levelUp: snapshot.level > previousLevel, snapshot };
  }

  window.VQ2Progress = { getSnapshot, awardXp, xpAtLevel, xpForNextLevel, getTheoryProgress, markTheoryVisited, markTheoryCompleted };
})();
