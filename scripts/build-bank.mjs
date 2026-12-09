#!/usr/bin/env node
// Offline pipeline: register dump → REAL/FAKE question bank.
//
// Stages (build brief §6):
//   1. Ingest    — parse the register dump (XML/CSV/JSON, auto-detected), map
//                  fields defensively, fail loudly on missing required fields.
//   2. REAL      — eligibility filter (organisation-style names only),
//                  duplicate + near-duplicate removal.
//   3. FAKE      — deterministic, seeded generator with a closed vocabulary;
//                  every candidate collision-checked against the full REAL
//                  corpus; emits an auditable fake-corpus manifest.
//   4. VALIDATE  — zero real↔fake collisions, provenance for 100% of
//                  questions, exactly 50/50 bank composition.
//   5. EMIT      — question bank (bundled), provenance manifest, real-name
//                  index, fake-corpus manifest.
//
// Deterministic: same snapshot + same seed → byte-identical output.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRegisterDump } from './lib/register-io.mjs';
import { buildCollisionIndex, namesSimilar, contentWords, normName } from './lib/text.mjs';
import { mulberry32, hashSeed, shuffle } from './lib/rng.mjs';
import { generateFakes, GENERATOR_PARAMS, SECTORS } from './lib/fakegen.mjs';
import { sectorOfRecord } from './lib/sectors.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const BUILD_SEED = 20251209;
const FAKE_CORPUS_TARGET = 1800; // brief: ~1500–3000
const BANK_PER_KIND = 600; // shipped questions: 600 real + 600 fake
const MAX_DECLARED_COST = 20_000_000; // implausible-as-lobby-costs guardrail (see README)
const MIN_ELIGIBLE_REALS = 300; // below this the real corpus counts as unusable
const REGISTER_URL = (id) =>
  `https://transparency-register.europa.eu/search-register-or-update/organisation-detail_en?id=${id}`;

function defaultDumpFile() {
  const candidates = [path.join(ROOT, 'transparency_register_dump.xml')];
  try {
    for (const f of fs.readdirSync(path.join(ROOT, 'data/raw'))) {
      if (f.endsWith('.xml')) candidates.push(path.join(ROOT, 'data/raw', f));
    }
  } catch { /* no data/raw */ }
  const existing = candidates.filter((c) => fs.existsSync(c));
  if (!existing.length) {
    console.error(
      'No register dump found. Either:\n' +
      '  - place a dump at transparency_register_dump.xml or in data/raw/ (see README "Register dump schema"),\n' +
      '  - or run: make fetch',
    );
    process.exit(1);
  }
  existing.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return existing[0];
}

const RAW_FILE = process.argv[2] ?? defaultDumpFile();

// ── Stage 1: ingest ─────────────────────────────────────────────────────────

function stageIngest() {
  console.log(`Ingesting ${RAW_FILE} ...`);
  const dump = parseRegisterDump(RAW_FILE);
  const snapshotDate = dump.exportDate ? dump.exportDate.slice(0, 10) : null;
  console.log(`  format=${dump.format}  records=${dump.records.length}` +
    (dump.declaredCount != null ? `  declared=${dump.declaredCount}` : '') +
    (snapshotDate ? `  exportDate=${snapshotDate}` : '  exportDate=unknown'));
  if (!snapshotDate) {
    console.error('FAIL: the dump does not declare an export/snapshot date. The game footer must cite a snapshot date.');
    process.exit(1);
  }
  const noId = dump.records.filter((r) => !r.registerId).length;
  if (noId > dump.records.length * 0.05) {
    console.error(`FAIL: ${noId}/${dump.records.length} records have no register ID — wrong file or schema drift?`);
    process.exit(1);
  }
  return { dump, snapshotDate };
}

// ── Stage 2: real corpus ────────────────────────────────────────────────────

const INSTITUTIONAL_MARKERS = new Set([
  'association', 'federation', 'confederation', 'organisation', 'organization',
  'council', 'conseil', 'committee', 'comite', 'bureau', 'platform',
  'plateforme', 'alliance', 'network', 'reseau', 'forum', 'institute',
  'institut', 'institution', 'union', 'unione', 'liga', 'league', 'chamber',
  'chambre', 'kammer', 'guild', 'foundation', 'fondation', 'stiftung',
  'centre', 'center', 'centrum', 'initiative', 'verband', 'verein',
  'vereinigung', 'syndicat', 'syndicate', 'gewerkschaft', 'asociacion',
  'federacion', 'confederacion', 'organizacion', 'asociacao', 'federacao',
  'confederacao', 'confederazione', 'associazione', 'organizzazione',
  'federazione', 'sindicato', 'collegio', 'colegio', 'mutuelle',
  'cooperative', 'cooperativa', 'genossenschaft', 'association', 'asbl',
  'aisbl', 'ivzw', 'vzw', 'eeig',
]);

function bandOf(cost) {
  if (!cost) return null;
  const fmt = (n) => '€' + n.toLocaleString('en-GB');
  if (cost.kind === 'absolute') return { display: fmt(cost.value), kind: 'absolute' };
  let { min, max } = cost;
  if (max != null && min != null && max < min) { const t = max; max = min; min = t; }
  if (min != null && max != null) return { display: `${fmt(min)} – ${fmt(max)}`, kind: 'range', min, max };
  if (max != null) return { display: `< ${fmt(max + 1)}`, kind: 'range', max };
  if (min != null) return { display: `≥ ${fmt(min)}`, kind: 'range', min };
  return null;
}

function tierOf(cost) {
  if (!cost) return null;
  if (cost.kind === 'absolute') {
    if (cost.value >= 1_000_000) return 1;
    if (cost.value >= 100_000) return 2;
    return 3;
  }
  let hi = cost.max, lo = cost.min;
  if (hi != null && lo != null && hi < lo) { const t = hi; hi = lo; lo = t; }
  const upper = hi ?? lo;
  const lower = lo ?? hi;
  if (upper == null) return null;
  if (upper >= 1_000_000) return 1;
  if (upper >= 100_000) return 2;
  if (lower < 100_000) return 3;
  return 3;
}

function realEligible(r) {
  if (!r.name || !r.registerId) return false;
  if (r.category === 'Self-employed individuals') return false;
  if (!r.country || !r.category) return false;
  const name = r.name.trim();
  if (name.length < 12 || name.length > 110) return false;
  const words = name.split(/\s+/);
  if (words.length < 2) return false;
  const n = normName(name);
  // Institutional texture: an organisation-type word must appear, otherwise
  // the entry is a person's name or a plain company name (unfun REALs).
  const tokens = n.split(' ');
  if (!tokens.some((t) => INSTITUTIONAL_MARKERS.has(t))) return false;
  if (r.acronym && n === normName(r.acronym)) return false;
  const band = bandOf(r.cost);
  if (!band) return false; // reveal needs a budget band
  const upper = r.cost.kind === 'absolute' ? r.cost.value : (r.cost.max ?? r.cost.min ?? Infinity);
  if (upper > MAX_DECLARED_COST) return false;
  return true;
}

function stageRealCorpus(dump, snapshotDate) {
  const records = dump.records.filter(realEligible);
  console.log(`  eligible (organisation-style, full reveal data, cost ≤ €20M): ${records.length}/${dump.records.length}`);
  if (records.length < MIN_ELIGIBLE_REALS) {
    console.error(`FAIL: only ${records.length} usable real names (minimum ${MIN_ELIGIBLE_REALS}). The real corpus is unusable — check the dump schema.`);
    process.exit(1);
  }
  // Deterministic order, then drop near-duplicates against already-kept names.
  records.sort((a, b) => a.registerId.localeCompare(b.registerId));
  const kept = [];
  const byWord = new Map();
  let nearDups = 0;
  for (const rec of records) {
    const words = contentWords(rec.name);
    const seen = new Set();
    let dup = false;
    for (const w of words) {
      for (const other of byWord.get(w) ?? []) {
        if (seen.has(other)) continue;
        seen.add(other);
        if (namesSimilar(rec.name, other.name)) { dup = true; break; }
      }
      if (dup) break;
    }
    if (dup) { nearDups++; continue; }
    kept.push(rec);
    for (const w of words) {
      if (!byWord.has(w)) byWord.set(w, []);
      byWord.get(w).push(rec);
    }
  }
  console.log(`  near-duplicate removal: dropped ${nearDups}, kept ${kept.length}`);
  const withSector = kept.map((r) => ({ ...r, sector: sectorOfRecord(r) }));
  return { reals: withSector, nearDups };
}

// ── Stage 3: fake corpus ────────────────────────────────────────────────────

function stageFakeCorpus(dump, reals, snapshotDate) {
  const collisionIndex = buildCollisionIndex({
    names: dump.records.map((r) => r.name),
    acronyms: dump.records.map((r) => r.acronym),
  });
  // Rebuild flag: a new snapshot may have registered a name that matches a
  // previously shipped fake. Detect it loudly before regenerating.
  const prevFakePath = path.join(ROOT, 'data/fake-corpus.json');
  if (fs.existsSync(prevFakePath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(prevFakePath, 'utf8'));
      if (prev.snapshotDate !== snapshotDate && Array.isArray(prev.fakes)) {
        const nowColliding = prev.fakes.filter((f) => collisionIndex.collides(f.name));
        if (nowColliding.length) {
          console.warn(`\n** REBUILD FLAG ** ${nowColliding.length} previously shipped fake(s) now match real names in the new snapshot:`);
          for (const f of nowColliding.slice(0, 10)) console.warn(`   - ${f.name}`);
          if (nowColliding.length > 10) console.warn(`   ... and ${nowColliding.length - 10} more`);
          console.warn('The corpus is regenerated below; the old fakes are retired.\n');
        }
      }
    } catch { /* unreadable previous manifest — regenerating anyway */ }
  }

  // Sector quotas mirror the real corpus, so fakes cannot be shortcut by sector.
  const sectorQuotas = {};
  const sectorTotals = new Map();
  for (const r of reals) sectorTotals.set(r.sector, (sectorTotals.get(r.sector) ?? 0) + 1);
  const total = reals.length;
  for (const [sector, count] of sectorTotals) sectorQuotas[sector] = count / total;
  for (const s of SECTORS) if (!(s in sectorQuotas)) sectorQuotas[s] = 0;

  // Claimed countries mirror the real corpus distribution (Belgium-heavy, as in the register).
  const countryTotals = new Map();
  for (const r of reals) countryTotals.set(r.country, (countryTotals.get(r.country) ?? 0) + 1);
  const countries = [];
  for (const [c, count] of countryTotals) for (let i = 0; i < Math.ceil((count / total) * 1000); i++) countries.push(c);

  const { fakes, stats } = generateFakes({
    seed: BUILD_SEED,
    target: FAKE_CORPUS_TARGET,
    sectorQuotas,
    countries: countries.length ? countries : ['BELGIUM'],
    collides: (name) => collisionIndex.collides(name),
  });
  console.log(`  fake corpus: ${fakes.length} generated (attempts ${stats.attempts}; rejected: collision=${stats.rejected.collision} dup=${stats.rejected.dup} quality=${stats.rejected.quality})`);
  if (fakes.length < FAKE_CORPUS_TARGET * 0.8) {
    console.error(`FAIL: fake generator only produced ${fakes.length}/${FAKE_CORPUS_TARGET} names — vocabulary exhausted or collision rate too high.`);
    process.exit(1);
  }
  const bySector = {};
  for (const f of fakes) bySector[f.sector] = (bySector[f.sector] ?? 0) + 1;
  const langs = { en: 0, fr: 0, de: 0 };
  for (const f of fakes) langs[f.lang] = (langs[f.lang] ?? 0) + 1;
  console.log(`  fakes by sector: ${Object.entries(bySector).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s}=${n}`).join(', ')}`);
  console.log(`  fakes by language: en=${langs.en} fr=${langs.fr} de=${langs.de}; delightful=${fakes.filter((f) => f.delightful).length}`);

  // Zero-collision guarantee, re-checked over the full corpus before anything ships.
  let leaks = 0;
  for (const f of fakes) {
    if (collisionIndex.collides(f.name)) {
      console.error(`FAIL: fake "${f.name}" collides with the real corpus — generator/validation disagreement.`);
      leaks++;
      if (leaks > 5) break;
    }
  }
  if (leaks) process.exit(1);
  return { fakes, collisionIndex, stats };
}

// ── Stages 4+5: bank emission + provenance ──────────────────────────────────

function stageEmitBank(dump, reals, fakes, snapshotDate) {
  const rng = mulberry32(hashSeed(BUILD_SEED, 'bank'));
  const realPick = shuffle(reals, rng).slice(0, BANK_PER_KIND);
  const fakePick = shuffle(fakes, rng).slice(0, BANK_PER_KIND);
  if (realPick.length < BANK_PER_KIND || fakePick.length < BANK_PER_KIND) {
    console.error(`FAIL: not enough material for a ${BANK_PER_KIND}+${BANK_PER_KIND} bank (real=${realPick.length}, fake=${fakePick.length}).`);
    process.exit(1);
  }

  const realsBySector = new Map();
  for (const r of reals) {
    if (!realsBySector.has(r.sector)) realsBySector.set(r.sector, []);
    realsBySector.get(r.sector).push(r);
  }

  const questions = [];
  for (const rec of realPick) {
    const band = bandOf(rec.cost);
    questions.push({
      id: `q-r-${rec.registerId}`,
      name: rec.name.trim(),
      answer: 'real',
      tier: tierOf(rec.cost),
      sector: rec.sector,
      country: rec.country,
      registerId: rec.registerId,
      registerUrl: REGISTER_URL(rec.registerId),
      category: rec.category,
      budgetBand: band ? band.display : null,
      financialYear: rec.financialYear && rec.financialYear.start !== rec.financialYear.end ? `${rec.financialYear.start}–${rec.financialYear.end}` : rec.financialYear?.start ?? null,
      registeredSince: rec.registrationDate ?? null,
      snapshotDate,
    });
  }
  for (const f of fakePick) {
    // Teaching by contrast: 1–2 REAL register entries from the same sector.
    const pool = realsBySector.get(f.sector) ?? reals;
    const shuffledPool = shuffle(pool, mulberry32(hashSeed(BUILD_SEED, 'contrast', f.id)));
    const contrast = [];
    for (const r of shuffledPool) {
      if (contrast.length >= 2) break;
      if (namesSimilar(f.name, r.name)) continue;
      contrast.push({ name: r.name.trim(), registerId: r.registerId, registerUrl: REGISTER_URL(r.registerId) });
    }
    questions.push({
      id: `q-f-${f.id}`,
      name: f.name,
      answer: 'fake',
      sector: f.sector,
      country: f.country,
      fakeManifestId: f.id,
      contrast,
      snapshotDate,
    });
  }
  // Deterministic question order in the file (stable diffs), runtime shuffles anyway.
  questions.sort((a, b) => a.id.localeCompare(b.id));
  const realCount = questions.filter((q) => q.answer === 'real').length;
  console.log(`  bank: ${questions.length} questions (real=${realCount}, fake=${questions.length - realCount})`);
  if (realCount !== questions.length - realCount) {
    console.error('FAIL: bank is not exactly 50/50.');
    process.exit(1);
  }

  const provenance = {
    generator: 'lobbly/build-bank',
    game: 'Too Real To Be True',
    source: 'EU Transparency Register open data export (ODP XML)',
    sourceUrl: 'https://ec.europa.eu/transparencyregister/public/files/ODP/download/XML/latest',
    exportDate: dump.exportDate ?? null,
    snapshotDate,
    declaredRecordCount: dump.declaredCount ?? null,
    parsedRecordCount: dump.records.length,
    eligibleRealCount: reals.length,
    realCorpusRules: [
      'name has institutional texture (association/federation/council/… in any EU language)',
      'register ID, country, category and a declared budget band are present',
      'declared costs ≤ €20,000,000 (implausible whole-budget declarations excluded)',
      'name is 12–110 characters, at least two words, not equal to its acronym',
      'duplicates and near-duplicates removed (same organisation re-registered under variants)',
    ],
    costCapNote:
      'Non-commercial registrants (universities, public broadcasters, research institutes, NGOs) declare their whole annual organisation budget rather than lobby costs, which produces entries like a public broadcaster at €877,000,000. Such entries are excluded from the game.',
    fakeCorpus: {
      seed: BUILD_SEED,
      target: FAKE_CORPUS_TARGET,
      generated: fakes.length,
      manifestFile: 'data/fake-corpus.json',
      params: GENERATOR_PARAMS,
      rejectionStatsNote: 'candidates rejected on collision/duplicate/quality are regenerated deterministically; see build log',
    },
    balance: {
      realQuestions: realCount,
      fakeQuestions: questions.length - realCount,
      rule: 'bank ships exactly 50/50; each run draws 10 real + 10 fake, seeded, never more than three of a kind in a row',
    },
    collisionRules: [
      'exact match after normalisation (case, accents, punctuation, legal forms aisbl/ASBL/EEIG/IVZW/… stripped)',
      'substring containment ≥ 10 chars',
      'edit distance ≤ 8% of the longer name (≥ 12 chars)',
      'content-word overlap: 3+ shared words covering ≥75% of the shorter name, or 2 shared covering ≥80% (catches changed-one-word mutations)',
    ],
    disclaimer: 'All register figures are self-declared by registrants and have not been independently verified.',
    fakesDisclaimer: 'Fake organisation names are invented for this game and are not claimed to exist or to be registered anywhere.',
    questions: questions.map((q) => ({
      id: q.id,
      name: q.name,
      answer: q.answer,
      sector: q.sector,
      country: q.country,
      ...(q.answer === 'real'
        ? { registerId: q.registerId, registerUrl: q.registerUrl }
        : { fakeManifestId: q.fakeManifestId }),
    })),
  };

  const bank = {
    snapshotDate,
    generatedFrom: 'EU Transparency Register snapshot + deterministic fake corpus (see data/provenance.json and data/fake-corpus.json)',
    questions,
  };

  const fakeCorpusManifest = {
    generator: 'lobbly/fakegen',
    seed: BUILD_SEED,
    snapshotDate,
    target: FAKE_CORPUS_TARGET,
    params: GENERATOR_PARAMS,
    count: fakes.length,
    fakes,
  };

  const realNames = {
    snapshotDate,
    realNames: dump.records.map((r) => r.name).filter(Boolean),
    realAcronyms: dump.records.map((r) => r.acronym).filter(Boolean),
  };

  const outBank = path.join(ROOT, 'src/data/question-bank.json');
  const outProv = path.join(ROOT, 'data/provenance.json');
  const outFakes = path.join(ROOT, 'data/fake-corpus.json');
  const outNames = path.join(ROOT, 'data/real-names.json');
  fs.mkdirSync(path.dirname(outBank), { recursive: true });
  fs.writeFileSync(outBank, JSON.stringify(bank, null, 2) + '\n');
  fs.writeFileSync(outProv, JSON.stringify(provenance, null, 2) + '\n');
  fs.writeFileSync(outFakes, JSON.stringify(fakeCorpusManifest, null, 2) + '\n');
  fs.writeFileSync(outNames, JSON.stringify(realNames) + '\n');
  console.log(`  wrote ${path.relative(ROOT, outBank)}, ${path.relative(ROOT, outProv)}, ${path.relative(ROOT, outFakes)}, ${path.relative(ROOT, outNames)}`);
  return { bank, provenance };
}

function main() {
  console.log('Stage 1/4: ingest register dump');
  const { dump, snapshotDate } = stageIngest();
  console.log('Stage 2/4: build real corpus');
  const { reals } = stageRealCorpus(dump, snapshotDate);
  console.log('Stage 3/4: generate + collision-validate fake corpus');
  const { fakes } = stageFakeCorpus(dump, reals, snapshotDate);
  console.log('Stage 4/4: emit bank + provenance');
  stageEmitBank(dump, reals, fakes, snapshotDate);
  console.log(`\nQuestion bank rebuilt from ${RAW_FILE} (snapshot ${snapshotDate}).`);
  console.log('Commit src/data/question-bank.json, data/provenance.json, data/fake-corpus.json and data/real-names.json to ship it.');
}

main();
