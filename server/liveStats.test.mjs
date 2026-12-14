import test from "node:test";
import assert from "node:assert/strict";

import {
  canChangePulse,
  computePulseStats,
  computeQuizResults,
  isValidPulseValue,
  pulseStatsEqual,
  recordQuizAnswer,
  revealQuiz,
  sanitizeQuizStart,
  toPublicQuiz,
} from "./liveStats.js";

test("pulse validation, rate limiting, and aggregation", () => {
  assert.equal(isValidPulseValue("ok"), true);
  assert.equal(isValidPulseValue("half"), true);
  assert.equal(isValidPulseValue("lost"), true);
  assert.equal(isValidPulseValue("other"), false);

  assert.equal(canChangePulse(0, 5000, 1000), true);
  assert.equal(canChangePulse(4500, 5000, 1000), false);
  assert.equal(canChangePulse(4000, 5000, 1000), true);

  const students = [
    { pulse: "ok" },
    { pulse: "ok" },
    { pulse: "half" },
    { pulse: "lost" },
    { pulse: null },
  ];
  const stats = computePulseStats(students);
  assert.deepEqual(stats, { ok: 2, half: 1, lost: 1, total: 4 });
  assert.equal(pulseStatsEqual(stats, { ok: 2, half: 1, lost: 1, total: 4 }), true);
  assert.equal(pulseStatsEqual(stats, { ok: 1, half: 1, lost: 2, total: 4 }), false);
});

test("sanitizeQuizStart validates multi-question quiz and toPublicQuiz hides answers", () => {
  assert.equal(sanitizeQuizStart({ questions: [], durationSec: 30 }, "q1"), null);
  assert.equal(sanitizeQuizStart({ question: "Q?", choices: ["a", "b"], durationSec: 30 }, "q1"), null);
  assert.equal(sanitizeQuizStart({ question: "Q?", choices: ["a", "b", "c", "d"], durationSec: 45 }, "q1"), null);

  const quiz = sanitizeQuizStart(
    {
      questions: [
        { question: "Q1?", choices: ["3", "4", "5", "6"], explanation: "2+2=4" },
        { question: "Q2?", choices: ["A", "B", "C", "D"], explanation: "C" },
      ],
      durationSec: 60,
      showLeaderboard: true,
    },
    "quiz-1",
    1000
  );
  assert.ok(quiz);
  assert.equal(quiz.questions.length, 2);
  assert.equal(quiz.endsAt, 61000);

  const pub = toPublicQuiz(quiz);
  assert.equal("correctIndices" in pub, false);
  assert.equal("explanations" in pub, false);
});

test("recordQuizAnswer enforces one full submission per student, valid indices, and deadline", () => {
  const quiz = sanitizeQuizStart(
    {
      questions: [
        { question: "Q1?", choices: ["A", "B", "C", "D"] },
        { question: "Q2?", choices: ["1", "2", "3", "4"] },
      ],
      durationSec: 30,
      showLeaderboard: true,
    },
    "quiz-2",
    1000
  );

  // Invalid choices
  assert.equal(recordQuizAnswer(quiz, "s1", "Ali", [5, 0], 2000).ok, false);
  assert.equal(recordQuizAnswer(quiz, "s1", "Ali", [0], 2000).ok, false);

  // Valid submission
  assert.equal(recordQuizAnswer(quiz, "s1", "Ali", [1, 2], 2000).ok, true);
  // Duplicate submission rejected
  assert.equal(recordQuizAnswer(quiz, "s1", "Ali", [0, 0], 3000).reason, "already_answered");

  // Second student (1/2 right)
  assert.equal(recordQuizAnswer(quiz, "s2", "Sara", [1, 0], 5000).ok, true);
  // Timeout rejected
  assert.equal(recordQuizAnswer(quiz, "s3", "Nabil", [1, 2], 35000).reason, "timeout");

  const scores = new Map();
  revealQuiz(quiz, [1, 2], ["B", "3"], scores);
  const res = computeQuizResults(quiz, scores);
  assert.deepEqual(res.questionCounts[0], [0, 2, 0, 0]);
  assert.deepEqual(res.questionCounts[1], [1, 0, 1, 0]);
  assert.equal(res.totalAnswers, 2);
  assert.deepEqual(res.correctIndices, [1, 2]);
  assert.equal(res.leaderboard.length, 2);
  assert.equal(res.leaderboard[0].name, "Ali");
  assert.equal(res.leaderboard[0].correctCount, 2);
  assert.equal(res.leaderboard[1].name, "Sara");
  assert.equal(res.leaderboard[1].correctCount, 1);
});
