// Shared name-normalisation and fuzzy-collision helpers.
// Used by build-bank.mjs AND validate-bank.mjs so the shipped bank and the
// validation gate can never disagree about what a "collision" is.

// Legal-form suffixes that Brussels organisations bolt onto their names.
// Stripped before any comparison ("... aisbl" === "... AISBL" === "...").
const LEGAL_FORMS = new Set([
  'aisbl', 'asbl', 'ivzw', 'vzw', 'eeig', 'gie', 'giee', 'sprl', 'scrl', 'bvba',
  'srl', 'nv', 'sa', 'sas', 'saru', 'sarl', 'scs', 'sci', 'gmbh', 'mbh', 'ug',
  'ag', 'se', 'ose', 'oy', 'ab', 'as', 'aps', 'kyr', 'fmba', 'amba', 'stiftung',
  'fonds', 'trust', 'ltd', 'limited', 'plc', 'inc', 'llc', 'llp', 'lp', 'eurl',
  'pte', 'pvt', 'zrt', 'kft', 'spz', 'oop', 'vse', 'ev', 'tsdd', 'tdyt', 'ddsi',
]);

export function normName(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Strip trailing legal-form tokens, e.g. "European Voice aisbl" -> "European Voice".
export function stripLegalForms(s) {
  let words = normName(s).split(' ');
  while (words.length > 1 && LEGAL_FORMS.has(words[words.length - 1])) words.pop();
  return words.join(' ');
}

// The identity a name is compared under: case-, accent-, punctuation- and
// legal-form-insensitive.
export function coreNorm(s) {
  return stripLegalForms(s);
}

// Words too generic to carry an organisation's identity.
const STOP = new Set([
  'the', 'of', 'and', 'for', 'de', 'du', 'des', 'la', 'le', 'les', 'un', 'une',
  'a', 'an', 'in', 'e', 'v', 'eu', 'european', 'europe', 'europeenne', 'europa',
  'international', 'inter', 'association', 'federation', 'confederation',
  'council', 'committee', 'organisation', 'organization', 'org', 'forum',
  'institute', 'union', 'bureau', 'platform', 'alliance', 'network',
  'initiative', 'foundation', 'centre', 'center', 'chamber', 'guild', 'league',
  'roundtable', 'group', 'der', 'die', 'das', 'den', 'dem', 'des', 'ein',
  'eine', 'und', 'fur', 'verlag', 'el', 'del', 'los', 'las', 'y', 'et', 'ou',
  'conseil', 'comite', 'confederation', 'plateforme', 'reseau', 'verband',
  'vereinigung', 'netwerk', 'unione', 'alleanza',
]);

// Singular/plural fold: "producers" and "producer" are the same content word.
function foldWord(w) {
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function contentWords(s) {
  return new Set(
    coreNorm(s)
      .split(' ')
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map(foldWord),
  );
}

export function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 16) return 999;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

// Pairwise fuzzy similarity. Returns the rule that fired, or null.
// Rules, in order:
//   exact     — identical after normalisation and legal-form stripping
//   substring — one name contains the other (>= 10 chars)
//   edit      — edit distance <= 8% of the longer name (>= 12 chars)
//   overlap   — 3+ shared content words covering >= 75% of the shorter name,
//               or 2 shared words covering >= 80% (catches "changed one word")
export function similarityRule(a, b) {
  const na = coreNorm(a);
  const nb = coreNorm(b);
  if (!na || !nb) return null;
  if (na === nb) return 'exact';
  const shorter = Math.min(na.length, nb.length);
  if (shorter >= 10 && (na.includes(nb) || nb.includes(na))) return 'substring';
  const denom = Math.max(na.length, nb.length);
  if (denom >= 12 && levenshtein(na, nb) / denom <= 0.08) return 'edit';
  const wa = contentWords(a);
  const wb = contentWords(b);
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  const minSize = Math.min(wa.size, wb.size);
  if (minSize === 0) return null;
  const ratio = common / minSize;
  if ((common >= 3 && ratio >= 0.75) || (common >= 2 && ratio >= 0.8)) return 'overlap';
  return null;
}

export function namesSimilar(a, b) {
  return similarityRule(a, b) !== null;
}

// Collision index over the full REAL corpus (every registered name and acronym).
// Blocking: candidates are only names sharing at least one content word with
// the probe, plus an exact coreNorm hash set — every rule in similarityRule
// fires within that candidate set (substring and containment share words by
// definition; the exact rule is hashed). Keeps 15k-name checks fast.
export function buildCollisionIndex({ names, acronyms }) {
  const cleanNames = [...new Set((names ?? []).filter(Boolean))];
  const exact = new Set(cleanNames.map(coreNorm));
  const byWord = new Map();
  const index = (name) => {
    for (const w of contentWords(name)) {
      if (!byWord.has(w)) byWord.set(w, []);
      byWord.get(w).push(name);
    }
  };
  for (const n of cleanNames) index(n);
  const acronymSet = new Set((acronyms ?? []).filter(Boolean).map((a) => coreNorm(a)));
  return {
    size: cleanNames.length,
    names: cleanNames,
    collides(name) {
      const nc = coreNorm(name);
      if (exact.has(nc)) return { rule: 'exact', with: name };
      if (acronymSet.has(nc)) return { rule: 'acronym', with: name };
      const seen = new Set();
      for (const w of contentWords(name)) {
        for (const cand of byWord.get(w) ?? []) {
          if (seen.has(cand)) continue;
          seen.add(cand);
          const rule = similarityRule(name, cand);
          if (rule) return { rule, with: cand };
        }
      }
      return null;
    },
  };
}
