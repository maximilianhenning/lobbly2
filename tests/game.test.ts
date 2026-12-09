import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  questionBank, startRun, answer, kindBreakdown, pickQuestionOrder, balancedInterleave, maxKindRunInOrder,
  scoreFor, mulberry32, LIVES, QUESTIONS_PER_RUN, MAX_KIND_RUN,
  type Answer, type Question,
} from '../src/game.ts';

test('bank is non-empty, exactly 50/50, and well-formed per kind', () => {
  const qs = questionBank.questions;
  assert.ok(qs.length >= 1000, 'bank has at least 1000 questions');
  assert.ok(questionBank.snapshotDate.match(/^\d{4}-\d{2}-\d{2}$/));
  const reals = qs.filter((q) => q.answer === 'real');
  const fakes = qs.filter((q) => q.answer === 'fake');
  assert.equal(reals.length, fakes.length, 'bank is exactly 50/50');
  for (const q of qs) {
    assert.ok(q.name && q.name.length >= 12, 'name present');
    assert.ok(q.sector, 'sector present');
    assert.ok(q.country, 'country present');
    assert.ok(q.snapshotDate === questionBank.snapshotDate);
    if (q.answer === 'real') {
      assert.ok(q.registerId && /^\d{6,14}-\d{2}$/.test(q.registerId), 'real has registerId');
      assert.ok(q.registerUrl?.includes(q.registerId), 'real has registerUrl embedding the id');
      assert.ok(q.budgetBand, 'real has budget band for the reveal');
      assert.ok(q.category, 'real has category for the reveal');
      assert.ok([1, 2, 3].includes(q.tier as number), 'real has a tier');
    } else {
      assert.ok(q.fakeManifestId, 'fake has fakeManifestId');
      assert.ok(Array.isArray(q.contrast) && q.contrast.length >= 1, 'fake has contrast entries');
      for (const c of q.contrast ?? []) {
        assert.ok(c.name && c.registerId && c.registerUrl?.includes(c.registerId));
      }
      assert.ok(!q.registerId, 'fake carries no register pointer');
    }
  }
});

test('run order: exactly 50/50, no more than three same-kind in a row, deterministic, no repeats', () => {
  for (const seed of [1, 42, 999999, 20251209]) {
    const order = pickQuestionOrder(seed, questionBank.questions);
    assert.equal(order.length, QUESTIONS_PER_RUN);
    const ids = order.map((o) => o.question.id);
    assert.equal(new Set(ids).size, ids.length, 'no repeated questions within a run');
    const kinds = order.map((o) => o.question.answer);
    assert.equal(kinds.filter((k) => k === 'real').length, QUESTIONS_PER_RUN / 2, 'exactly half real');
    assert.equal(kinds.filter((k) => k === 'fake').length, QUESTIONS_PER_RUN / 2, 'exactly half fake');
    assert.ok(maxKindRunInOrder(order) <= MAX_KIND_RUN, 'no more than three of a kind in a row');
    const order2 = pickQuestionOrder(seed, questionBank.questions);
    assert.deepEqual(order2.map((o) => o.question.id), ids, 'same seed → same order');
  }
});

test('balancedInterleave never breaks the three-in-a-row rule under stress', () => {
  // The naive proportional merge stranded itself on rare seeds (empty queue
  // popped after a full same-kind run) — sweep many seeds and skewed ratios.
  for (let s = 0; s < 200; s++) {
    const rng = mulberry32(10_000 + s);
    const pool = questionBank.questions;
    const shuffled = [...pool].sort(() => rng() - 0.5);
    const nR = 5 + (s % 40);
    const nF = 5 + (s % 23);
    const reals = shuffled.filter((q) => q.answer === 'real').slice(0, nR);
    const fakes = shuffled.filter((q) => q.answer === 'fake').slice(0, nF);
    const merged = balancedInterleave(reals, fakes, rng);
    assert.equal(merged.length, nR + nF, `seed variant ${s}: merge preserves every question`);
    const maxRun = maxKindRunInOrder(merged.map((question) => ({ question })));
    const schedulable = Math.max(nR, nF) <= MAX_KIND_RUN * (Math.min(nR, nF) + 1);
    if (schedulable) {
      assert.ok(maxRun <= MAX_KIND_RUN, `seed variant ${s} (${nR}/${nF}): no more than three of a kind`);
    }
  }
});

test('three lives: run ends exactly on the third wrong answer', () => {
  const run = startRun(123, 'classic', false, questionBank.questions);
  let s = run;
  let wrongCount = 0;
  for (let i = 0; i < run.order.length; i++) {
    const rq = s.order[s.index];
    const wrongChoice: Answer = rq.question.answer === 'real' ? 'fake' : 'real';
    const res = answer(s, wrongChoice);
    wrongCount++;
    assert.equal(res.state.lives, LIVES - wrongCount);
    assert.equal(res.runOver, wrongCount >= 3);
    s = res.state;
    if (res.runOver) break;
  }
  assert.equal(wrongCount, 3);
});

test('scoring with streak bonus, unchanged from the original game', () => {
  assert.equal(scoreFor(1), 100);
  assert.equal(scoreFor(2), 125);
  assert.equal(scoreFor(7), 250);
  assert.equal(scoreFor(30), 250);
  const run = startRun(5, 'classic', false, questionBank.questions);
  const r1 = answer(run, run.order[0].question.answer);
  assert.equal(r1.gained, 100);
  const r2 = answer(r1.state, r1.state.order[1].question.answer);
  assert.equal(r2.gained, 125);
  assert.equal(r2.state.score, 225);
  assert.equal(r2.state.bestStreak, 2);
});

test('binary answer: correct iff choice matches the question kind; breakdown counts per kind', () => {
  const run = startRun(9, 'classic', false, questionBank.questions);
  const q0 = run.order[0].question as Question;
  const right = answer(run, q0.answer);
  assert.ok(right.correct);
  assert.equal(right.state.answered[0].correct, true);
  const wrong = answer(right.state, right.state.order[1].question.answer === 'real' ? 'fake' : 'real');
  assert.ok(!wrong.correct);
  assert.equal(wrong.state.streak, 0);
  assert.equal(wrong.state.lives, LIVES - 1);
  const bd = kindBreakdown(wrong.state);
  assert.equal(bd.real.total + bd.fake.total, 2);
  assert.equal(bd[q0.answer].correct, 1);
});

test('mulberry32 is deterministic', () => {
  const a = mulberry32(77);
  const b = mulberry32(77);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});
