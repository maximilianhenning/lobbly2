import type { Answer } from './game';

const KEY = 'lobbly.v2';

export interface StoredStats {
  bestScore: number;
  bestStreak: number;
  runs: number;
  learned: string[];
  kind: Record<Answer, { correct: number; total: number }>;
}

const emptyStats = (): StoredStats => ({
  bestScore: 0,
  bestStreak: 0,
  runs: 0,
  learned: [],
  kind: { real: { correct: 0, total: 0 }, fake: { correct: 0, total: 0 } },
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
      kind: {
        real: parsed.kind?.real ?? base.kind.real,
        fake: parsed.kind?.fake ?? base.kind.fake,
      },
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

export function recordRun(
  stats: StoredStats,
  run: { score: number; bestStreak: number; learned: string[]; kind: Record<Answer, { correct: number; total: number }> },
): StoredStats {
  const next: StoredStats = {
    bestScore: Math.max(stats.bestScore, run.score),
    bestStreak: Math.max(stats.bestStreak, run.bestStreak),
    runs: stats.runs + 1,
    learned: [...new Set([...stats.learned, ...run.learned])],
    kind: { real: { correct: 0, total: 0 }, fake: { correct: 0, total: 0 } },
  };
  for (const k of ['real', 'fake'] as Answer[]) {
    next.kind[k] = { correct: stats.kind[k].correct + run.kind[k].correct, total: stats.kind[k].total + run.kind[k].total };
  }
  saveStats(next);
  return next;
}
