// Deterministic PRNG helpers shared by the offline pipeline.
// mulberry32 — same generator the game runtime uses, so build and runtime
// agree on what a seed means.

export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(...parts) {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x9e3779b9;
  }
  return h | 0;
}

export function rngFor(...parts) {
  return mulberry32(hashSeed(...parts));
}

export function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pickWeighted(rng, weightedPairs) {
  // weightedPairs: [[value, weight], ...]
  const total = weightedPairs.reduce((s, [, w]) => s + w, 0);
  let roll = rng() * total;
  for (const [v, w] of weightedPairs) {
    roll -= w;
    if (roll <= 0) return v;
  }
  return weightedPairs[weightedPairs.length - 1][0];
}
