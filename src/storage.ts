import type { Tier } from './game';

const KEY = 'lobbly.v1';

export interface StoredStats {
  bestScore: number;
  bestStreak: number;
  runs: number;
  learned: string[];
  tier: Record<Tier, { correct: number; total: number }>;
}

const emptyStats = (): StoredStats => ({
  bestScore: 0,
  bestStreak: 0,
  runs: 0,
  learned: [],
  tier: { 1: { correct: 0, total: 0 }, 2: { correct: 0, total: 0 }, 3: { correct: 0, total: 0 } },
});

export function loadStats(): StoredStats {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyStats();
    const parsed = JSON.parse(raw) as Partial<StoredStats>;
    const base = emptyStats();
    return {
      bestScore: parsed.bestScore ?? base.bestScore,
      bestStreak: parsed.bestStreak ?? base.bestStreak,
      runs: parsed.runs ?? base.runs,
      learned: Array.isArray(parsed.learned) ? [...new Set(parsed.learned)] : [],
      tier: { 1: parsed.tier?.[1] ?? base.tier[1], 2: parsed.tier?.[2] ?? base.tier[2], 3: parsed.tier?.[3] ?? base.tier[3] },
    };
  } catch {
    return emptyStats();
  }
}

export function saveStats(stats: StoredStats): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    return;
  }
}

export function recordRun(stats: StoredStats, run: { score: number; bestStreak: number; learned: string[]; tier: Record<Tier, { correct: number; total: number }> }): StoredStats {
  const next: StoredStats = {
    bestScore: Math.max(stats.bestScore, run.score),
    bestStreak: Math.max(stats.bestStreak, run.bestStreak),
    runs: stats.runs + 1,
    learned: [...new Set([...stats.learned, ...run.learned])],
    tier: { 1: { correct: 0, total: 0 }, 2: { correct: 0, total: 0 }, 3: { correct: 0, total: 0 } },
  };
  for (const t of [1, 2, 3] as Tier[]) {
    next.tier[t] = { correct: stats.tier[t].correct + run.tier[t].correct, total: stats.tier[t].total + run.tier[t].total };
  }
  saveStats(next);
  return next;
}
