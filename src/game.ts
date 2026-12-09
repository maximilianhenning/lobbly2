import bank from './data/question-bank.json' with { type: 'json' };

export type Answer = 'real' | 'fake';
export type Tier = 1 | 2 | 3;

export interface ContrastEntry {
  name: string;
  registerId: string;
  registerUrl: string;
}

export interface Question {
  id: string;
  name: string;
  answer: Answer;
  tier?: Tier;
  sector: string;
  country: string;
  registerId?: string;
  registerUrl?: string;
  category?: string;
  budgetBand?: string | null;
  financialYear?: string | null;
  registeredSince?: string | null;
  fakeManifestId?: string;
  contrast?: ContrastEntry[];
  snapshotDate: string;
}

export interface Bank {
  snapshotDate: string;
  generatedFrom: string;
  questions: Question[];
}

export const questionBank = bank as Bank;

export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const QUESTIONS_PER_RUN = 20;
export const CORRECT_BASE = 100;
export const HINT_COST = 25;
export const STREAK_STEP = 25;
export const STREAK_CAP = 150;
export const LIVES = 3;
export const DEADLINE_SECONDS = 10;
export const MAX_KIND_RUN = 3;

export function scoreFor(streak: number): number {
  return CORRECT_BASE + Math.min(STREAK_STEP * Math.max(0, streak - 1), STREAK_CAP);
}

export function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface RunQuestion {
  question: Question;
}

export interface RunState {
  seed: number;
  mode: 'classic' | 'deadline';
  pro: boolean;
  order: RunQuestion[];
  index: number;
  score: number;
  streak: number;
  bestStreak: number;
  lives: number;
  answered: { question: Question; correct: boolean }[];
}

// Merge the real and fake queues so that the run draws exactly 50/50 and
// never more than MAX_KIND_RUN of the same kind in a row.
//
// The kind pattern is scheduled UP FRONT as strictly alternating blocks
// (R-block, F-block, R-block, …), with both kinds partitioned into the same
// number of blocks. Same-kind blocks are therefore never adjacent, so the
// cap holds structurally — a naive greedy merge can strand itself (empty
// queue popped after a full same-kind run) or chain tail blocks into long
// runs. When the ratio is unschedulable under the cap (one kind outnumbering
// the other beyond 3:1), the minority is spread as breakers and the cap is
// best-effort — this never happens in the game, which always draws 10+10.
function partitionIntoBlocks(total: number, blocks: number, rng: () => number): number[] {
  const parts: number[] = [];
  let remaining = total;
  for (let i = 0; i < blocks; i++) {
    const left = blocks - i - 1;
    const lo = Math.max(1, remaining - MAX_KIND_RUN * left);
    const hi = Math.min(MAX_KIND_RUN, remaining - left);
    const size = lo + Math.floor(rng() * (hi - lo + 1));
    parts.push(size);
    remaining -= size;
  }
  return parts;
}

export function balancedInterleave(reals: Question[], fakes: Question[], rng: () => number): Question[] {
  const out: Question[] = [];
  const nR = reals.length;
  const nF = fakes.length;
  if (!nR && !nF) return out;

  const kMin = Math.max(Math.ceil(nR / MAX_KIND_RUN), Math.ceil(nF / MAX_KIND_RUN), 1);
  const kMax = Math.min(nR, nF) || 0;
  if (kMax === 0 || kMin > kMax) {
    // Unschedulable or one-sided: spread the minority as breakers, then the rest.
    const minor = nR < nF ? reals : fakes;
    const major = nR < nF ? fakes : reals;
    while (minor.length && major.length >= MAX_KIND_RUN) {
      for (let i = 0; i < MAX_KIND_RUN && major.length; i++) out.push(major.pop()!);
      out.push(minor.pop()!);
    }
    while (major.length) out.push(major.pop()!);
    while (minor.length) out.push(minor.pop()!);
    return out;
  }

  const blocks = kMin + Math.floor(rng() * (kMax - kMin + 1));
  const rParts = partitionIntoBlocks(nR, blocks, rng);
  const fParts = partitionIntoBlocks(nF, blocks, rng);
  const realFirst = rng() < 0.5;
  for (let i = 0; i < blocks; i++) {
    const take = (queue: Question[], count: number) => {
      for (let j = 0; j < count; j++) out.push(queue.pop()!);
    };
    if (realFirst) {
      take(reals, rParts[i]);
      take(fakes, fParts[i]);
    } else {
      take(fakes, fParts[i]);
      take(reals, rParts[i]);
    }
  }
  return out;
}

export function pickQuestionOrder(seed: number, pool: Question[]): RunQuestion[] {
  const rng = mulberry32(seed);
  const perKind = Math.floor(QUESTIONS_PER_RUN / 2);
  const shuffled = shuffle(pool, rng);
  const reals = shuffled.filter((q) => q.answer === 'real');
  const fakes = shuffled.filter((q) => q.answer === 'fake');
  const order = balancedInterleave(reals.slice(0, perKind), fakes.slice(0, perKind), rng);
  return order.map((question) => ({ question }));
}

export function startRun(seed: number, mode: 'classic' | 'deadline', pro: boolean, pool: Question[]): RunState {
  return {
    seed,
    mode,
    pro,
    order: pickQuestionOrder(seed, pool),
    index: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    lives: LIVES,
    answered: [],
  };
}

export interface AnswerResult {
  state: RunState;
  correct: boolean;
  gained: number;
  runOver: boolean;
}

export function answer(state: RunState, choice: Answer): AnswerResult {
  const rq = state.order[state.index];
  const correct = choice === rq.question.answer;
  const next: RunState = { ...state, answered: [...state.answered], index: state.index + 1 };
  let gained = 0;
  if (correct) {
    next.streak += 1;
    next.bestStreak = Math.max(next.bestStreak, next.streak);
    gained = scoreFor(next.streak);
    next.score += gained;
  } else {
    next.streak = 0;
    next.lives -= 1;
  }
  next.answered.push({ question: rq.question, correct });
  return { state: next, correct, gained, runOver: next.lives <= 0 || next.index >= next.order.length };
}

export function kindBreakdown(state: RunState): Record<Answer, { correct: number; total: number }> {
  const out: Record<Answer, { correct: number; total: number }> = { real: { correct: 0, total: 0 }, fake: { correct: 0, total: 0 } };
  for (const a of state.answered) {
    out[a.question.answer].total += 1;
    if (a.correct) out[a.question.answer].correct += 1;
  }
  return out;
}

export function maxKindRunInOrder(order: RunQuestion[]): number {
  let max = 0;
  let run = 0;
  let last: Answer | null = null;
  for (const rq of order) {
    if (rq.question.answer === last) run++;
    else {
      last = rq.question.answer;
      run = 1;
    }
    max = Math.max(max, run);
  }
  return max;
}
