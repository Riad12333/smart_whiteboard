import test from "node:test";
import assert from "node:assert/strict";

import {
  clusterQuestionsLocally,
  parseLiveQuizJson,
  parseQuestionThemesJson,
} from "./liveAiParsers.ts";

test("parseLiveQuizJson repairs fenced JSON and validates 4 choices", () => {
  const raw = 'Voici le quiz:\n```json\n{"question":"Que fait DLT ?","choices":["A","B","C","D",],"correctIndex":1,"explanation":"Calcule H",}\n```';
  const parsed = parseLiveQuizJson(raw);
  assert.ok(parsed);
  assert.equal(parsed.question, "Que fait DLT ?");
  assert.equal(parsed.choices.length, 4);
  assert.equal(parsed.correctIndex, 1);
  assert.equal(parsed.explanation, "Calcule H");

  assert.equal(parseLiveQuizJson('{"question":"Q","choices":["A","B"],"correctIndex":0}'), null);
  assert.equal(parseLiveQuizJson('{"question":"Q","choices":["A","B","C","D"],"correctIndex":9}'), null);
});

test("parseQuestionThemesJson ignores unknown IDs and places unclassified into Autres", () => {
  const raw = `{"themes":[{"title":"Homographie","questionIds":["q1","q999","q2"],"summary":"Questions sur H"}]}`;
  const res = parseQuestionThemesJson(raw, ["q1", "q2", "q3"]);
  assert.ok(res);
  assert.equal(res.themes.length, 2);
  assert.deepEqual(res.themes[0].questionIds, ["q1", "q2"]);
  assert.equal(res.themes[1].title, "Autres");
  assert.deepEqual(res.themes[1].questionIds, ["q3"]);
});

test("clusterQuestionsLocally groups similar questions and puts unrelated ones in Autres", () => {
  const res = clusterQuestionsLocally([
    { id: "q1", text: "Comment fonctionne la calibration homographie ?" },
    { id: "q2", text: "Pourquoi la calibration utilise 4 coins ?" },
    { id: "q3", text: "Quelle est la date de l'examen ?" },
  ]);
  assert.equal(res.themes.length, 2);
  assert.deepEqual(res.themes[0].questionIds, ["q1", "q2"]);
  assert.equal(res.themes[1].title, "Autres");
  assert.deepEqual(res.themes[1].questionIds, ["q3"]);
});

