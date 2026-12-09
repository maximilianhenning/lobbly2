import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const importLib = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

const hasDump = () =>
  fs.existsSync(path.join(ROOT, 'transparency_register_dump.xml')) ||
  (fs.existsSync(path.join(ROOT, 'data/raw')) &&
    fs.readdirSync(path.join(ROOT, 'data/raw')).some((f) => f.endsWith('.xml')));

test('validation gate passes (refuse-to-ship gate)', () => {
  assert.doesNotThrow(() =>
    execFileSync('node', [path.join(ROOT, 'scripts/validate-bank.mjs')], { cwd: ROOT, stdio: 'pipe' })
  );
});

test('bank rebuild is deterministic given the same snapshot', { skip: !hasDump() }, () => {
  const files = [
    path.join(ROOT, 'src/data/question-bank.json'),
    path.join(ROOT, 'data/provenance.json'),
    path.join(ROOT, 'data/fake-corpus.json'),
  ];
  const before = files.map((f) => fs.readFileSync(f, 'utf8'));
  execFileSync('node', [path.join(ROOT, 'scripts/build-bank.mjs')], { cwd: ROOT, stdio: 'pipe', timeout: 300000 });
  const after = files.map((f) => fs.readFileSync(f, 'utf8'));
  for (let i = 0; i < files.length; i++) {
    assert.equal(after[i], before[i], `rebuild must be byte-identical: ${path.basename(files[i])}`);
  }
});

test('register-io: XML, CSV and JSON samples all parse to the same records', async () => {
  const { parseRegisterDump } = await importLib('scripts/lib/register-io.mjs');
  const shapes = [];
  for (const f of ['xml', 'csv', 'json']) {
    const dump = parseRegisterDump(path.join(ROOT, 'data/samples', `sample-register-dump.${f}`));
    assert.ok(dump.records.length >= 5, `${f}: records parsed`);
    shapes.push(dump);
  }
  const [x, c, j] = shapes;
  assert.equal(x.records.length, c.records.length);
  assert.equal(x.records.length, j.records.length);
  for (let i = 0; i < x.records.length; i++) {
    assert.equal(x.records[i].registerId, c.records[i].registerId, `csv record ${i} matches xml`);
    assert.equal(x.records[i].registerId, j.records[i].registerId, `json record ${i} matches xml`);
    assert.equal(x.records[i].name, c.records[i].name);
    assert.equal(x.records[i].country, c.records[i].country);
    assert.ok(x.records[i].cost, 'cost parsed');
  }
});

test('register-io: fails loudly when a required column is missing', async () => {
  const { parseRegisterDump } = await importLib('scripts/lib/register-io.mjs');
  const bad = path.join(os.tmpdir(), `lobbly-bad-${process.pid}.csv`);
  fs.writeFileSync(bad, 'name,country\r\nSome Organisation,BELGIUM\r\n');
  assert.throws(() => parseRegisterDump(bad), /required register field\(s\) not found: registerid/i);
  fs.unlinkSync(bad);
});

test('bank is exactly 50/50 and every question has provenance in both directions', () => {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
  const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/provenance.json'), 'utf8'));
  const reals = bank.questions.filter((q) => q.answer === 'real');
  const fakes = bank.questions.filter((q) => q.answer === 'fake');
  assert.equal(reals.length, fakes.length, 'exactly 50/50');
  assert.equal(prov.questions.length, bank.questions.length, 'provenance covers 100%');
  const bankIds = new Set(bank.questions.map((q) => q.id));
  for (const p of prov.questions) assert.ok(bankIds.has(p.id), `manifest entry ${p.id} exists in bank`);
  for (const q of bank.questions) {
    const p = prov.questions.find((x) => x.id === q.id);
    assert.ok(p, `question ${q.id} in manifest`);
    if (q.answer === 'real') {
      assert.ok(p.registerUrl.startsWith('https://transparency-register.europa.eu/search-register-or-update/organisation-detail_en?id='));
    } else {
      assert.ok(p.fakeManifestId, `fake ${q.id} manifest pointer`);
    }
  }
});

test('fake corpus manifest: right size, seeded params recorded, covers every bank fake', () => {
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
  const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/fake-corpus.json'), 'utf8'));
  assert.ok(corpus.count >= 1500 && corpus.count <= 3000, 'corpus within the 1500–3000 target');
  assert.equal(corpus.count, corpus.fakes.length);
  assert.ok(corpus.seed, 'seed recorded');
  assert.ok(corpus.params && Array.isArray(corpus.params.families) && corpus.params.families.length > 0, 'generation params recorded');
  assert.ok(corpus.params.collisionCheck, 'collision rule documented');
  const byId = new Map(corpus.fakes.map((f) => [f.id, f]));
  for (const q of bank.questions.filter((q) => q.answer === 'fake')) {
    const f = byId.get(q.fakeManifestId);
    assert.ok(f, `bank fake ${q.id} traceable to manifest entry ${q.fakeManifestId}`);
    assert.equal(f.name, q.name, 'manifest name matches bank name');
  }
});

test('fake texture mix: languages, families, delightful bounds, sector spread', () => {
  const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/fake-corpus.json'), 'utf8'));
  const langs = { en: 0, fr: 0, de: 0 };
  const sectors = new Map();
  for (const f of corpus.fakes) {
    langs[f.lang] = (langs[f.lang] ?? 0) + 1;
    sectors.set(f.sector, (sectors.get(f.sector) ?? 0) + 1);
  }
  assert.ok(langs.en > 0 && langs.fr > 0 && langs.de > 0, 'all three language textures present');
  assert.ok(langs.fr / corpus.count >= 0.05, 'French texture present in meaningful share');
  const delightful = corpus.fakes.filter((f) => f.delightful).length / corpus.count;
  assert.ok(delightful >= 0.2 && delightful <= 0.6, `delightful share in a natural band (got ${(delightful * 100).toFixed(1)}%)`);
  assert.ok(sectors.size >= 10, 'fakes spread across sectors');
  const maxShare = Math.max(...sectors.values()) / corpus.count;
  assert.ok(maxShare <= 0.45, 'no single sector dominates the corpus (sector shortcut impossible)');
});

test('no fake is a real registered name (exact normalised check; fuzzy enforced by the gate)', async () => {
  const { coreNorm } = await importLib('scripts/lib/text.mjs');
  const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
  const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/real-names.json'), 'utf8'));
  const realSet = new Set(real.realNames.map(coreNorm));
  for (const q of bank.questions.filter((q) => q.answer === 'fake')) {
    assert.ok(!realSet.has(coreNorm(q.name)), `fake "${q.name}" is not a real registered name`);
  }
  for (const q of bank.questions.filter((q) => q.answer === 'real')) {
    assert.ok(realSet.has(coreNorm(q.name)), `real "${q.name}" exists in the snapshot`);
  }
});
