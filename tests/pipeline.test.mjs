import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('question bank passes validation gate', () => {
  assert.doesNotThrow(() =>
    execFileSync('node', [path.join(ROOT, 'scripts/validate-bank.mjs')], { cwd: ROOT, stdio: 'pipe' })
  );
});

test('bank rebuild is deterministic given the same snapshot', { skip: !hasRaw() }, () => {
  const bankPath = path.join(ROOT, 'src/data/question-bank.json');
  const before = fs.readFileSync(bankPath, 'utf8');
  execFileSync('node', [path.join(ROOT, 'scripts/build-bank.mjs')], { cwd: ROOT, stdio: 'pipe' });
  const after = fs.readFileSync(bankPath, 'utf8');
  assert.equal(after, before, 'rebuild must produce byte-identical output');
});

function hasRaw() {
  try {
    return fs.readdirSync(path.join(ROOT, 'data/raw')).some((f) => f.endsWith('.xml'));
  } catch {
    return false;
  }
}

test('every distractor expands to the same initials as the acronym', () => {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
  const CONN = new Set(['of', 'and', 'for', 'the', 'de', 'des', 'du', 'la', 'le', 'les', 'et', 'und', 'pour', 'für']
    .map((w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
  const initials = (s) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u00df/g, 'ss')
      .replace(/[^A-Za-z ]/g, ' ').split(/\s+/).filter(Boolean)
      .filter((w) => w.length > 1 && !CONN.has(w.toLowerCase()))
      .map((w) => w[0].toUpperCase()).join('');
  for (const q of bank.questions) {
    const letters = q.acronym.replace(/[^A-Za-z]/g, '').toUpperCase();
    for (const d of q.distractors) {
      assert.equal(initials(d), letters, `distractor "${d}" does not match acronym ${q.acronym}`);
    }
  }
});

test('no distractor is a real registered organisation name or acronym expansion', () => {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
  const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/real-names.json'), 'utf8'));
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const realNames = new Set(real.realNames.map(norm));
  const realAcronyms = new Set(real.realAcronyms.map(norm));
  for (const q of bank.questions) {
    for (const d of q.distractors) {
      assert.ok(!realNames.has(norm(d)), `distractor "${d}" is a real registered name`);
      assert.ok(!realAcronyms.has(norm(d)), `distractor "${d}" is a registered acronym`);
      assert.notEqual(norm(d), norm(q.correctName));
    }
  }
});

test('provenance manifest covers 100% of questions with register IDs and URLs', () => {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
  const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/provenance.json'), 'utf8'));
  assert.equal(prov.questions.length, bank.questions.length);
  const byId = new Map(prov.questions.map((p) => [p.id, p]));
  for (const q of bank.questions) {
    const p = byId.get(q.id);
    assert.ok(p, `manifest entry for ${q.id}`);
    assert.equal(p.registerId, q.registerId);
    assert.equal(p.registerUrl, q.registerUrl);
    assert.ok(p.registerUrl.startsWith('https://transparency-register.europa.eu/'));
  }
});
