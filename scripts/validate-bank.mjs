#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const normName = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

const STOP = new Set(['the', 'of', 'and', 'for', 'de', 'du', 'des', 'la', 'le', 'les', 'a', 'an', 'in', 'e', 'v', 'eu', 'european', 'international', 'association', 'federation', 'confederation', 'council', 'committee', 'organisation', 'organization', 'forum', 'institute', 'union', 'europe']);
const contentWords = (s) => new Set(normName(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 12) return 99;
  const prev = new Array(n + 1);
  const cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    for (let j = 0; j <= n; j++) prev[j] = cur[j];
  }
  return prev[n];
}

const errors = [];
const push = (msg) => errors.push(msg);

function main() {
  const bankPath = path.join(ROOT, 'src/data/question-bank.json');
  const provPath = path.join(ROOT, 'data/provenance.json');
  const namesPath = path.join(ROOT, 'data/real-names.json');
  for (const p of [bankPath, provPath, namesPath]) {
    if (!fs.existsSync(p)) { console.error(`FAIL: missing ${p}`); process.exit(1); }
  }
  const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
  const prov = JSON.parse(fs.readFileSync(provPath, 'utf8'));
  const real = JSON.parse(fs.readFileSync(namesPath, 'utf8'));

  const realSet = new Set(real.realNames.map(normName));
  const realFuzzy = [...real.realNames, ...real.realAcronyms].filter((n) => n && n.length >= 8);
  const isRealName = (fake) => {
    const nf = normName(fake);
    if (realSet.has(nf)) return true;
    for (const r of realFuzzy) {
      const nr = normName(r);
      if (nr === nf) return true;
      const shorter = Math.min(nr.length, nf.length);
      if (shorter >= 10 && (nr.includes(nf) || nf.includes(nr))) return true;
      const denom = Math.max(nr.length, nf.length);
      if (denom >= 12 && levenshtein(nr, nf) / denom <= 0.08) return true;
    }
    return false;
  };

  if (!bank.snapshotDate) push('bank missing snapshotDate');
  if (prov.snapshotDate !== bank.snapshotDate) push('provenance snapshotDate does not match bank');
  if (!prov.questions || prov.questions.length !== bank.questions.length)
    push('provenance manifest does not cover 100% of questions');

  const seenIds = new Set();
  const seenAcronyms = new Set();
  bank.questions.forEach((q, i) => {
    const where = `question[${i}] ${q.acronym}`;
    if (seenIds.has(q.id)) push(`${where}: duplicate id`);
    seenIds.add(q.id);
    if (seenAcronyms.has(normName(q.acronym))) push(`${where}: duplicate acronym in bank`);
    seenAcronyms.add(normName(q.acronym));
    if (!q.registerId || !/^\d{6,14}-\d{2}$/.test(q.registerId)) push(`${where}: missing/invalid registerId`);
    const expectedUrl = `https://transparency-register.europa.eu/search-register-or-update/organisation-detail_en?id=${q.registerId}`;
    if (q.registerUrl !== expectedUrl) push(`${where}: registerUrl does not match registerId`);
    if (!q.snapshotDate || q.snapshotDate !== bank.snapshotDate) push(`${where}: missing/wrong snapshotDate`);
    if (![1, 2, 3].includes(q.tier)) push(`${where}: invalid tier`);
    if (!q.correctName || q.correctName.length < 12) push(`${where}: suspicious correctName`);
    if (normName(q.acronym) === normName(q.correctName)) push(`${where}: acronym equals expansion`);
    if (!Array.isArray(q.distractors) || q.distractors.length !== 3) push(`${where}: needs exactly 3 distractors`);
    if (!q.hints?.country) push(`${where}: missing country hint`);
    if (!q.hints?.budgetBand) push(`${where}: missing budget band hint`);
    if (!q.hints?.category) push(`${where}: missing category hint`);
    if (!q.description) push(`${where}: missing description`);
    if (isRealName(q.correctName) === false) push(`${where}: correct name not found in register snapshot`);
    const options = [q.correctName, ...(q.distractors ?? [])].map(normName);
    if (new Set(options).size !== options.length) push(`${where}: duplicate options`);
    const correctWords = contentWords(q.correctName);
    for (let d = 0; d < (q.distractors ?? []).length; d++) {
      const fake = q.distractors[d];
      if (isRealName(fake)) push(`${where}: distractor "${fake}" collides with a real registered name`);
      const fw = contentWords(fake);
      let diff = 0;
      for (const w of fw) if (!correctWords.has(w)) diff++;
      for (const w of correctWords) if (!fw.has(w)) diff++;
      if (diff < 2) push(`${where}: distractor "${fake}" differs from correct answer by fewer than two content words`);
    }
  });

  const provIds = new Set(prov.questions.map((p) => p.id));
  for (const q of bank.questions) {
    if (!provIds.has(q.id)) push(`question ${q.id} missing from provenance manifest`);
  }

  if (errors.length) {
    console.error(`VALIDATION FAILED — ${errors.length} problem(s):`);
    for (const e of errors.slice(0, 50)) console.error(' -', e);
    if (errors.length > 50) console.error(` ... and ${errors.length - 50} more`);
    process.exit(1);
  }
  console.log(`VALIDATION OK — ${bank.questions.length} questions, manifest covers ${prov.questions.length}, 0 violations.`);
}

main();
