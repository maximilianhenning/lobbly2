import bank from './data/question-bank.json' with { type: 'json' };

export type Tier = 1 | 2 | 3;

export interface Question {
  id: string;
  tier: Tier;
  acronym: string;
  correctName: string;
  distractors: string[];
  hints: {
    country: string | null;
    budgetBand: string | null;
    budgetKind: string | null;
    financialYear: string | null;
    category: string | null;
  };
  description: string | null;
  interests: string[];
  registerId: string;
  registerUrl: string;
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
export const RAMP_STEP = 5;
export const DEADLINE_SECONDS = 10;

export function rampStage(correctCount: number): number {
  return Math.min(Math.floor(correctCount / RAMP_STEP), 3);
}

export function tierMixForStage(stage: number): { tier: Tier; weight: number }[] {
  if (stage <= 0) return [{ tier: 1, weight: 1 }];
  if (stage === 1) return [{ tier: 1, weight: 0.35 }, { tier: 2, weight: 0.65 }];
  if (stage === 2) return [{ tier: 2, weight: 0.55 }, { tier: 3, weight: 0.45 }];
  return [{ tier: 2, weight: 0.2 }, { tier: 3, weight: 0.8 }];
}

export interface RunQuestion {
  question: Question;
  options: string[];
  correctIndex: number;
}

export interface RunState {
  seed: number;
  mode: 'classic' | 'deadline';
  order: RunQuestion[];
  index: number;
  score: number;
  streak: number;
  bestStreak: number;
  lives: number;
  answered: { question: Question; correct: boolean }[];
}

export function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pickQuestionOrder(seed: number, pool: Question[]): RunQuestion[] {
  const rng = mulberry32(seed);
  const remaining = { 1: shuffle(pool.filter((q) => q.tier === 1), rng), 2: shuffle(pool.filter((q) => q.tier === 2), rng), 3: shuffle(pool.filter((q) => q.tier === 3), rng) };
  const order: RunQuestion[] = [];
  let correctCount = 0;
  const take = (tier: Tier): Question | null => {
    const q = remaining[tier].pop();
    if (q) return q;
    for (const t of [tier, 1, 2, 3] as Tier[]) {
      const alt = remaining[t].pop();
      if (alt) return alt;
    }
    return null;
  };
  for (let i = 0; i < QUESTIONS_PER_RUN; i++) {
    const stage = rampStage(correctCount);
    const mix = tierMixForStage(stage);
    const roll = rng();
    let acc = 0;
    let chosenTier: Tier = mix[mix.length - 1].tier;
    for (const m of mix) {
      acc += m.weight;
      if (roll <= acc) {
        chosenTier = m.tier;
        break;
      }
    }
    const q = take(chosenTier);
    if (!q) break;
    const options = shuffle([q.correctName, ...q.distractors], rng);
    order.push({ question: q, options, correctIndex: options.indexOf(q.correctName) });
    correctCount++;
  }
  return order;
}

export function scoreFor(streak: number): number {
  return CORRECT_BASE + Math.min(STREAK_STEP * Math.max(0, streak - 1), STREAK_CAP);
}

export function startRun(seed: number, mode: 'classic' | 'deadline', pool: Question[]): RunState {
  return {
    seed,
    mode,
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

export function answer(state: RunState, optionIndex: number): AnswerResult {
  const rq = state.order[state.index];
  const correct = optionIndex === rq.correctIndex;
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

export function tierBreakdown(state: RunState): Record<Tier, { correct: number; total: number }> {
  const out: Record<Tier, { correct: number; total: number }> = { 1: { correct: 0, total: 0 }, 2: { correct: 0, total: 0 }, 3: { correct: 0, total: 0 } };
  for (const a of state.answered) {
    out[a.question.tier].total += 1;
    if (a.correct) out[a.question.tier].correct += 1;
  }
  return out;
}
