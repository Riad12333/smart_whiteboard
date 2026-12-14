// Pure server-side helpers for Smart Classroom live features:
// 1. Comprehension pulse aggregation ("ok" | "half" | "lost")
// 2. Multi-question Quick Quiz validation, single-submission enforcement, and results/leaderboard

export const PULSE_VALUES = ["ok", "half", "lost"];
export const QUIZ_DURATIONS = [15, 30, 60, 120];

export function isValidPulseValue(value) {
  return typeof value === "string" && PULSE_VALUES.includes(value);
}

export function canChangePulse(lastPulseAt, now, cooldownMs = 1000) {
  return !lastPulseAt || now - lastPulseAt >= cooldownMs;
}

export function computePulseStats(studentsIterable) {
  let ok = 0;
  let half = 0;
  let lost = 0;
  for (const student of studentsIterable) {
    if (student.pulse === "ok") ok++;
    else if (student.pulse === "half") half++;
    else if (student.pulse === "lost") lost++;
  }
  return { ok, half, lost, total: ok + half + lost };
}

export function pulseStatsEqual(a, b) {
  if (!a || !b) return false;
  return a.ok === b.ok && a.half === b.half && a.lost === b.lost && a.total === b.total;
}

function cleanShortText(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function sanitizeQuizStart(msg, id, now = Date.now()) {
  if (!msg || typeof msg !== "object") return null;

  const rawList = Array.isArray(msg.questions)
    ? msg.questions
    : [{ question: msg.question, choices: msg.choices, explanation: msg.explanation }];

  if (rawList.length === 0 || rawList.length > 10) return null;

  const questions = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") return null;
    const question = cleanShortText(item.question, 400);
    if (!question) return null;
    if (!Array.isArray(item.choices) || item.choices.length !== 4) return null;
    const choices = item.choices.map((c) => cleanShortText(c, 160));
    if (choices.some((c) => !c)) return null;
    const explanation = cleanShortText(item.explanation, 400);
    questions.push({ question, choices, explanation });
  }

  const durationSec = Number(msg.durationSec);
  if (!QUIZ_DURATIONS.includes(durationSec)) return null;

  return {
    id,
    questions,
    durationSec,
    showLeaderboard: Boolean(msg.showLeaderboard),
    startedAt: now,
    endsAt: now + durationSec * 1000,
    revealed: false,
    correctIndices: null,
    answers: new Map(),
  };
}

export function toPublicQuiz(quiz) {
  if (!quiz) return null;
  const base = {
    id: quiz.id,
    questions: quiz.questions.map((q) => ({
      question: q.question,
      choices: q.choices,
    })),
    durationSec: quiz.durationSec,
    startedAt: quiz.startedAt,
    endsAt: quiz.endsAt,
    revealed: quiz.revealed,
    showLeaderboard: quiz.showLeaderboard,
  };
  if (quiz.revealed) {
    base.correctIndices = quiz.correctIndices;
    base.explanations = quiz.questions.map((q) => q.explanation || "");
  }
  return base;
}

export function recordQuizAnswer(quiz, studentId, studentName, rawChoices, now = Date.now()) {
  if (!quiz || quiz.revealed) return { ok: false, reason: "quiz_closed" };
  if (now > quiz.endsAt) return { ok: false, reason: "timeout" };
  if (quiz.answers.has(studentId)) {
    return { ok: false, reason: "already_answered" };
  }

  const arr = Array.isArray(rawChoices) ? rawChoices : [rawChoices];
  if (arr.length !== quiz.questions.length) {
    return { ok: false, reason: "invalid_choice" };
  }

  const normalized = [];
  for (let i = 0; i < arr.length; i++) {
    const idx = Number(arr[i]);
    if (!Number.isInteger(idx) || idx < 0 || idx >= quiz.questions[i].choices.length) {
      return { ok: false, reason: "invalid_choice" };
    }
    normalized.push(idx);
  }

  quiz.answers.set(studentId, {
    choices: normalized,
    answeredAt: now,
    name: cleanShortText(studentName, 40) || "Élève",
  });
  return { ok: true, choices: normalized };
}

export function revealQuiz(quiz, rawCorrectIndices, rawExplanations, scoresMap) {
  if (!quiz) return null;
  const arr = Array.isArray(rawCorrectIndices) ? rawCorrectIndices : [rawCorrectIndices];
  if (arr.length !== quiz.questions.length) return null;

  const correctIndices = [];
  for (let i = 0; i < arr.length; i++) {
    const idx = Number(arr[i]);
    if (!Number.isInteger(idx) || idx < 0 || idx >= quiz.questions[i].choices.length) return null;
    correctIndices.push(idx);
  }

  if (!quiz.revealed) {
    quiz.revealed = true;
    quiz.correctIndices = correctIndices;
    if (Array.isArray(rawExplanations)) {
      quiz.questions.forEach((q, i) => {
        const cleaned = cleanShortText(rawExplanations[i], 400);
        if (cleaned) q.explanation = cleaned;
      });
    }
    if (scoresMap) {
      for (const [studentId, ans] of quiz.answers.entries()) {
        const prev = scoresMap.get(studentId) || { name: ans.name, correctCount: 0, totalTimeMs: 0 };
        prev.name = ans.name || prev.name;
        let gained = 0;
        for (let i = 0; i < correctIndices.length; i++) {
          if (ans.choices[i] === correctIndices[i]) gained++;
        }
        if (gained > 0) {
          prev.correctCount += gained;
          prev.totalTimeMs += Math.max(0, ans.answeredAt - quiz.startedAt);
        }
        scoresMap.set(studentId, prev);
      }
    }
  }
  return quiz;
}

export function computeQuizResults(quiz, scoresMap) {
  if (!quiz) return null;
  const questionCounts = quiz.questions.map(() => [0, 0, 0, 0]);
  for (const ans of quiz.answers.values()) {
    ans.choices.forEach((choiceIdx, qIdx) => {
      if (questionCounts[qIdx] && choiceIdx >= 0 && choiceIdx < 4) {
        questionCounts[qIdx][choiceIdx]++;
      }
    });
  }
  const result = {
    id: quiz.id,
    questionCounts,
    totalAnswers: quiz.answers.size,
    revealed: quiz.revealed,
  };
  if (quiz.revealed) {
    result.correctIndices = quiz.correctIndices;
    result.explanations = quiz.questions.map((q) => q.explanation || "");
    if (quiz.showLeaderboard && scoresMap) {
      result.leaderboard = [...scoresMap.values()]
        .filter((s) => s.correctCount > 0)
        .sort((a, b) => b.correctCount - a.correctCount || a.totalTimeMs - b.totalTimeMs)
        .slice(0, 3)
        .map((s) => ({
          name: s.name,
          correctCount: s.correctCount,
          totalTimeMs: s.totalTimeMs,
        }));
    }
  }
  return result;
}
