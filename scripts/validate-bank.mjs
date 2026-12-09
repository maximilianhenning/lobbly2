#!/usr/bin/env node
// Validation gate — refuses to ship on any violation (build brief §6).
//
// Hard fails:
//   - missing or mismatched artifacts (bank / provenance / fake corpus / real-name index)
//   - bank not exactly 50/50 real/fake
//   - any FAKE colliding with a real registered name or acronym (fuzzy, same
//     rules as the generator — validated, not asserted)
//   - any REAL question without register ID + resolvable register URL
//   - any FAKE question without a fake-corpus manifest entry
//   - any question missing from the provenance manifest (or vice versa)
//   - duplicate ids or names inside the bank
//   - real corpus below the usability floor recorded at build time
//   - fake reveal without at least one contrast register entry

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCollisionIndex, coreNorm } from './lib/text.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REGISTER_URL_PREFIX = 'https://transparency-register.europa.eu/search-register-or-update/organisation-detail_en?id=';

const errors = [];
const push = (msg) => errors.push(msg);

function main() {
  const bankPath = path.join(ROOT, 'src/data/question-bank.json');
  const provPath = path.join(ROOT, 'data/provenance.json');
  const fakesPath = path.join(ROOT, 'data/fake-corpus.json');
  const namesPath = path.join(ROOT, 'data/real-names.json');
  for (const p of [bankPath, provPath, fakesPath, namesPath]) {
    if (!fs.existsSync(p)) { console.error(`FAIL: missing ${p} — run: npm run rebuild`); process.exit(1); }
  }
  const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
  const prov = JSON.parse(fs.readFileSync(provPath, 'utf8'));
  const fakeCorpus = JSON.parse(fs.readFileSync(fakesPath, 'utf8'));
  const real = JSON.parse(fs.readFileSync(namesPath, 'utf8'));

  if (!bank.snapshotDate) push('bank missing snapshotDate');
  if (prov.snapshotDate !== bank.snapshotDate) push('provenance snapshotDate does not match bank');
  if (fakeCorpus.snapshotDate !== bank.snapshotDate) push('fake-corpus snapshotDate does not match bank');
  if (real.snapshotDate !== bank.snapshotDate) push('real-names snapshotDate does not match bank');
  if (prov.eligibleRealCount == null || prov.eligibleRealCount < 300) push(`real corpus unusable: only ${prov.eligibleRealCount} eligible real names recorded at build time`);

  const realSet = new Set(real.realNames.map(coreNorm));
  const collisionIndex = buildCollisionIndex({ names: real.realNames, acronyms: real.realAcronyms });
  const fakeManifestById = new Map(fakeCorpus.fakes.map((f) => [f.id, f]));

  const reals = bank.questions.filter((q) => q.answer === 'real');
  const fakes = bank.questions.filter((q) => q.answer === 'fake');
  if (reals.length === 0) push('bank contains no REAL questions');
  if (reals.length !== fakes.length) push(`bank is not 50/50 (real=${reals.length}, fake=${fakes.length})`);
  if (fakeCorpus.count !== fakeCorpus.fakes.length) push('fake-corpus count does not match its own fakes list');
  if (fakeCorpus.count < 1500 || fakeCorpus.count > 3000) push(`fake corpus size ${fakeCorpus.count} outside the 1500–3000 target`);

  const seenIds = new Set();
  const seenNames = new Set();
  bank.questions.forEach((q, i) => {
    const where = `question[${i}] ${q.id}`;
    if (seenIds.has(q.id)) push(`${where}: duplicate id`);
    seenIds.add(q.id);
    if (seenNames.has(coreNorm(q.name))) push(`${where}: duplicate name in bank`);
    seenNames.add(coreNorm(q.name));
    if (!q.name || q.name.length < 12) push(`${where}: suspicious name`);
    if (!q.sector) push(`${where}: missing sector`);
    if (!q.country) push(`${where}: missing country`);
    if (q.snapshotDate !== bank.snapshotDate) push(`${where}: missing/wrong snapshotDate`);
    if (q.answer === 'real') {
      if (!q.registerId || !/^\d{6,14}-\d{2}$/.test(q.registerId)) push(`${where}: missing/invalid registerId`);
      if (q.registerUrl !== REGISTER_URL_PREFIX + q.registerId) push(`${where}: registerUrl does not match registerId`);
      if (!q.category) push(`${where}: missing category for the reveal`);
      if (!q.budgetBand) push(`${where}: missing budget band for the reveal`);
      if (!realSet.has(coreNorm(q.name))) push(`${where}: real name not found in the register snapshot`);
      if (![1, 2, 3].includes(q.tier)) push(`${where}: invalid tier`);
    } else {
      if (!q.fakeManifestId) push(`${where}: fake question without fakeManifestId`);
      const mf = fakeManifestById.get(q.fakeManifestId);
      if (!mf) push(`${where}: fakeManifestId ${q.fakeManifestId} not present in data/fake-corpus.json`);
      else if (mf.name !== q.name) push(`${where}: bank name differs from fake-corpus manifest entry`);
      const hit = collisionIndex.collides(q.name);
      if (hit) push(`${where}: FAKE "${q.name}" collides with real name "${hit.with}" (${hit.rule})`);
      if (!Array.isArray(q.contrast) || q.contrast.length < 1) push(`${where}: fake reveal without contrast register entries`);
      for (const c of q.contrast ?? []) {
        if (!c.name || !c.registerId || c.registerUrl !== REGISTER_URL_PREFIX + c.registerId) push(`${where}: broken contrast entry`);
        if (!realSet.has(coreNorm(c.name))) push(`${where}: contrast entry "${c.name}" not a real registered name`);
      }
    }
  });

  // Every fake in the whole corpus (not just the bank) must stay non-real.
  for (const f of fakeCorpus.fakes) {
    const hit = collisionIndex.collides(f.name);
    if (hit) push(`fake-corpus ${f.id}: "${f.name}" collides with real name "${hit.with}" (${hit.rule})`);
  }

  // Provenance must cover 100% of questions, in both directions.
  const provById = new Map(prov.questions.map((p) => [p.id, p]));
  for (const q of bank.questions) {
    const p = provById.get(q.id);
    if (!p) { push(`question ${q.id} missing from provenance manifest`); continue; }
    if (p.answer !== q.answer) push(`question ${q.id}: provenance answer disagrees with bank`);
    if (p.answer === 'real' && (p.registerId !== q.registerId || p.registerUrl !== q.registerUrl)) push(`question ${q.id}: provenance register pointer disagrees with bank`);
    if (p.answer === 'fake' && p.fakeManifestId !== q.fakeManifestId) push(`question ${q.id}: provenance fake pointer disagrees with bank`);
  }
  for (const p of prov.questions) if (!bank.questions.some((q) => q.id === p.id)) push(`provenance entry ${p.id} has no question in the bank`);

  if (errors.length) {
    console.error(`VALIDATION FAILED — ${errors.length} problem(s):`);
    for (const e of errors.slice(0, 50)) console.error(' -', e);
    if (errors.length > 50) console.error(` ... and ${errors.length - 50} more`);
    process.exit(1);
  }
  console.log(`VALIDATION OK — ${bank.questions.length} questions (real=${reals.length}, fake=${fakes.length}), fake corpus ${fakeCorpus.count}, manifest covers ${prov.questions.length}, 0 violations.`);
}

main();
