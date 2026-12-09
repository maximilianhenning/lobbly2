import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 4199;
const URL = `http://127.0.0.1:${PORT}/`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(doc, sel, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = doc.querySelector(sel);
    if (el) return el;
    await sleep(150);
  }
  return null;
}

async function startServer() {
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) {
    spawn('npm', ['run', 'build'], { cwd: ROOT, stdio: 'ignore' });
    for (let i = 0; i < 120 && !fs.existsSync(path.join(ROOT, 'dist/index.html')); i++) await sleep(500);
  }
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', path.join(ROOT, 'dist')], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(URL);
      if (res.ok) return srv;
    } catch {
      await sleep(200);
    }
  }
  return srv;
}

test('UI smoke: start → answer → reveal → three wrongs → end screen', async () => {
  const srv = await startServer();
  try {
    const errors = [];
    const dom = await JSDOM.fromURL(URL, { resources: 'usable', runScripts: 'dangerously', pretendToBeVisual: true });
    const { window } = dom;
    window.addEventListener('error', (e) => errors.push(String(e.message)));
    const doc = window.document;

    const home = await waitFor(doc, '.card.home');
    assert.ok(home, 'home screen renders');
    assert.ok(doc.querySelector('.footer').textContent.includes('EU Transparency Register'), 'footer names the data source');
    assert.ok(/\d{2}[/.]\d{2}[/.]\d{4}/.test(doc.querySelector('.footer').textContent), 'footer cites the snapshot date');

    doc.getElementById('start').click();
    await waitFor(doc, '.acronym');
    assert.equal(doc.querySelectorAll('.option').length, 4, 'four options');
    assert.equal(doc.querySelectorAll('.hints tr').length, 3, 'hint rows always laid out');
    assert.equal(doc.querySelectorAll('.hint-reveal').length, 3, 'all three hint values masked');

    doc.querySelector('.hint-reveal[data-hint="budget"]').click();
    await sleep(200);
    assert.equal(doc.querySelectorAll('.hint-reveal').length, 2, 'other hints still masked after revealing one');
    assert.ok(doc.querySelector('.hints tr td').textContent.includes('€'), 'revealed budget value visible');
    const scoreAfterHint = Number(doc.querySelector('.score').textContent);
    assert.ok(scoreAfterHint === 0, 'hint penalty floors the score at zero on a fresh run');

    const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
    const ask = async (pickCorrect) => {
      const acronym = doc.querySelector('.acronym').textContent.trim();
      const q = bank.questions.find((x) => x.acronym === acronym);
      assert.ok(q, `acronym "${acronym}" comes from the bank`);
      const optionEls = [...doc.querySelectorAll('.option .org-name')];
      const el = pickCorrect
        ? optionEls.find((e) => e.textContent === q.correctName)
        : optionEls.find((e) => e.textContent !== q.correctName);
      assert.ok(el, 'target option exists');
      el.closest('.option').click();
      const reveal = await waitFor(doc, '.reveal');
      assert.ok(reveal, 'reveal panel shows after answering');
      assert.equal(doc.querySelectorAll('.hint-reveal').length, 0, 'all hint values shown after answering');
      const verdict = doc.querySelector('.reveal-verdict').textContent;
      assert.ok(verdict.length > 3, 'verdict text present');
      const link = doc.querySelector('.register-link');
      assert.ok(link && link.href.startsWith('https://transparency-register.europa.eu/'), 'register link present');
      return q;
    };

    await ask(true);
    assert.equal(Number(doc.querySelector('.score').textContent), 100, 'correct answer scores 100');

    let wrongCount = 0;
    while (wrongCount < 3) {
      const next = await waitFor(doc, '#next');
      assert.ok(next, 'reveal offers a next button');
      next.click();
      await waitFor(doc, '.acronym');
      if (wrongCount === 0) {
        doc.querySelector('.hint-reveal[data-hint="country"]').click();
        await sleep(200);
        assert.equal(Number(doc.querySelector('.score').textContent), 75, 'revealing a hint costs 25 points');
      }
      await ask(false);
      wrongCount++;
      assert.equal(doc.querySelectorAll('.star-off').length, wrongCount, `star ${wrongCount} dimmed`);
    }

    const next = await waitFor(doc, '#next');
    next.click();
    const end = await waitFor(doc, '.card.end');
    assert.ok(end, 'end screen renders after the third wrong answer');
    assert.equal(Number(doc.querySelector('.end-grid dd').textContent), 75, 'final score reflects the hint penalty');
    assert.ok(doc.querySelector('.card.end code'), 'run seed shown on end screen');
    assert.equal(doc.querySelectorAll('.homework li').length, 3, 'all three misses listed as homework');
    assert.ok([...doc.querySelectorAll('.homework a')].every((a) => a.href.startsWith('https://transparency-register.europa.eu/')), 'homework links point at the register');
    assert.deepEqual(errors, [], 'no JS errors');
    window.close();
  } finally {
    srv.kill();
  }
});
