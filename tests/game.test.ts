import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  questionBank, startRun, answer, tierBreakdown, rampStage, tierMixForStage,
  scoreFor, pickQuestionOrder, mulberry32, LIVES, QUESTIONS_PER_RUN,
} from '../src/game.ts';

test('bank is non-empty and validated shape', () => {
  assert.ok(questionBank.questions.length >= 100);
  assert.ok(questionBank.snapshotDate.match(/^\d{4}-\d{2}-\d{2}$/));
  for (const q of questionBank.questions) {
    assert.ok(q.registerId, 'registerId present');
    assert.ok(q.registerUrl.includes(q.registerId), 'url embeds registerId');
    assert.equal(q.distractors.length, 3);
    assert.ok(q.hints.budgetBand, 'budget band present');
    assert.ok(q.hints.country, 'country present');
    assert.ok([1, 2, 3].includes(q.tier));
  }
});

test('ramp stage and tier mix follow the 5-correct rule', () => {
  assert.equal(rampStage(0), 0);
  assert.equal(rampStage(4), 0);
  assert.equal(rampStage(5), 1);
  assert.equal(rampStage(10), 2);
  assert.equal(rampStage(15), 3);
  assert.equal(rampStage(500), 3);
  const s0 = tierMixForStage(0);
  assert.equal(s0.length, 1);
  assert.equal(s0[0].tier, 1);
  const s3 = tierMixForStage(3);
  assert.ok(s3.some((m) => m.tier === 3));
});

test('run order: no repeats, correct option always present, seed deterministic', () => {
  for (const seed of [1, 42, 999999]) {
    const order = pickQuestionOrder(seed, questionBank.questions);
    assert.ok(order.length <= QUESTIONS_PER_RUN);
    const ids = order.map((o) => o.question.id);
    assert.equal(new Set(ids).size, ids.length, 'no repeated questions within a run');
    const acros = order.map((o) => o.question.acronym.toLowerCase());
    assert.equal(new Set(acros).size, acros.length, 'no repeated acronyms within a run');
    for (const o of order) {
      assert.equal(o.options.length, 4);
      assert.ok(o.options.includes(o.question.correctName));
      assert.equal(o.options[o.correctIndex], o.question.correctName);
    }
    const order2 = pickQuestionOrder(seed, questionBank.questions);
    assert.deepEqual(order2.map((o) => o.question.id), order.map((o) => o.question.id));
  }
});

test('tier ramp shifts toward higher tiers as correct answers accumulate', () => {
  const seed = 7;
  const order = pickQuestionOrder(seed, questionBank.questions);
  const firstFive = order.slice(0, 5).map((o) => o.question.tier);
  assert.ok(firstFive.every((t) => t === 1), 'starts in tier 1');
  const late = order.slice(10, 15).map((o) => o.question.tier);
  assert.ok(late.some((t) => t >= 2), 'shifts up after correct answers');
});

test('three lives: run ends exactly on the third wrong answer', () => {
  const run = startRun(123, 'classic', questionBank.questions);
  let s = run;
  let wrongCount = 0;
  for (let i = 0; i < run.order.length; i++) {
    const rq = s.order[s.index];
    const wrongIndex = (rq.correctIndex + 1) % 4;
    const res = answer(s, wrongIndex);
    wrongCount++;
    assert.equal(res.state.lives, LIVES - wrongCount);
    assert.equal(res.runOver, wrongCount >= 3);
    s = res.state;
    if (res.runOver) break;
  }
  assert.equal(wrongCount, 3);
});

test('scoring with streak bonus', () => {
  assert.equal(scoreFor(1), 100);
  assert.equal(scoreFor(2), 125);
  assert.equal(scoreFor(7), 250);
  assert.equal(scoreFor(30), 250);
  const run = startRun(5, 'classic', questionBank.questions);
  const r1 = answer(run, run.order[0].correctIndex);
  assert.equal(r1.gained, 100);
  const r2 = answer(r1.state, r1.state.order[1].correctIndex);
  assert.equal(r2.gained, 125);
  assert.equal(r2.state.score, 225);
  assert.equal(r2.state.bestStreak, 2);
});

test('wrong answer resets streak and counts in tier breakdown', () => {
  const run = startRun(9, 'classic', questionBank.questions);
  const r1 = answer(run, run.order[0].correctIndex);
  const wrongIndex = (r1.state.order[1].correctIndex + 1) % 4;
  const r2 = answer(r1.state, wrongIndex);
  assert.equal(r2.state.streak, 0);
  assert.equal(r2.state.lives, LIVES - 1);
  const bd = tierBreakdown(r2.state);
  const totals = bd[1].total + bd[2].total + bd[3].total;
  assert.equal(totals, 2);
});

test('mulberry32 is deterministic', () => {
  const a = mulberry32(77);
  const b = mulberry32(77);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});
