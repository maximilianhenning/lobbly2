import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

async function startServer(root) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(root, p);
    if (!path.resolve(file).startsWith(path.resolve(root)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return { server, url: `http://127.0.0.1:${port}/` };
}

async function waitFor(doc, sel, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = doc.querySelector(sel);
    if (el) return el;
    await sleep(150);
  }
  return null;
}

async function ensureBuild() {
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) {
    spawn('npm', ['run', 'build'], { cwd: ROOT, stdio: 'ignore', shell: process.platform === 'win32' });
    for (let i = 0; i < 240 && !fs.existsSync(path.join(ROOT, 'dist/index.html')); i++) await sleep(500);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/index.html')), 'vite build produced dist/index.html');
}

test('UI smoke: start → hint → keyboard answer → reveal → three wrongs → end screen', async () => {
  await ensureBuild();
  const { server, url } = await startServer(path.join(ROOT, 'dist'));
  try {
    const errors = [];
    const dom = await JSDOM.fromURL(url, { resources: 'usable', runScripts: 'dangerously', pretendToBeVisual: true });
    const { window } = dom;
    window.addEventListener('error', (e) => errors.push(String(e.message)));
    const doc = window.document;

    const home = await waitFor(doc, '.card.home');
    assert.ok(home, 'home screen renders');
    const footerText = doc.querySelector('.footer').textContent;
    assert.ok(footerText.includes('EU Transparency Register'), 'footer names the data source');
    assert.ok(/\d{2}[/.]\d{2}[/.]\d{4}/.test(footerText), 'footer cites the snapshot date');
    assert.ok(footerText.includes('invented for this game'), 'footer states the fakes disclaimer');
    assert.ok(doc.querySelectorAll('.mode-toggle input').length >= 2, 'deadline and pro mode toggles offered');

    doc.getElementById('start').click();
    await waitFor(doc, '.org-name');
    assert.ok(doc.querySelector('.org-name').textContent.length > 10, 'organisation name shown large');
    assert.equal(doc.querySelectorAll('.answer-btn').length, 2, 'exactly two answer buttons');
    assert.ok(doc.querySelector('.answer-real') && doc.querySelector('.answer-fake'), 'REAL and FAKE buttons present');
    assert.equal(doc.querySelectorAll('.hint-reveal').length, 1, 'single masked hint before answering');

    const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/question-bank.json'), 'utf8'));
    const currentQuestion = () => {
      const name = doc.querySelector('.org-name').textContent.trim();
      const q = bank.questions.find((x) => x.name === name);
      assert.ok(q, `name "${name}" comes from the bank`);
      return q;
    };

    // Reveal the hint: costs 25, floored at 0 on a fresh run.
    doc.querySelector('.hint-reveal').click();
    await sleep(200);
    assert.equal(doc.querySelectorAll('.hint-reveal').length, 0, 'hint unmasked after revealing');
    assert.ok(doc.querySelector('.hints td').textContent.includes('·'), 'claimed sector & country visible');
    assert.equal(Number(doc.querySelector('.score').textContent), 0, 'hint penalty floors the score at zero');

    // Keyboard: ArrowRight answers REAL.
    let q = currentQuestion();
    doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: q.answer === 'real' ? 'ArrowRight' : 'ArrowLeft', bubbles: true }));
    let reveal = await waitFor(doc, '.reveal');
    assert.ok(reveal, 'reveal panel shows after keyboard answer');

    // Continue; then answer correctly via clicks.
    const next = await waitFor(doc, '#next');
    next.click();
    await waitFor(doc, '.answer-real');
    q = currentQuestion();
    doc.querySelector(q.answer === 'real' ? '.answer-real' : '.answer-fake').click();
    reveal = await waitFor(doc, '.reveal');
    assert.ok(doc.querySelector('.reveal-verdict').textContent.includes('Correct'), 'correct answer acknowledged');
    // First correct answer scored 100 (score was floored at 0 by the hint
    // penalty), the second correct answer adds the streak bonus: 100 + 125.
    assert.equal(Number(doc.querySelector('.score').textContent), 225, 'two corrects in a row score 100 + 125');
    if (q.answer === 'real') {
      const link = doc.querySelector('.register-link');
      assert.ok(link && link.href.startsWith('https://transparency-register.europa.eu/'), 'real reveal links to the register');
      assert.ok(doc.querySelector('.register-details'), 'real reveal shows register details');
    } else {
      const contrast = doc.querySelectorAll('.contrast li');
      assert.ok(contrast.length >= 1, 'fake reveal shows contrast entries');
      assert.ok([...contrast].every((li) => li.querySelector('a[href^="https://transparency-register.europa.eu/"]')), 'contrast links point at the register');
      assert.ok(doc.querySelector('.reveal-fake-note'), 'fake reveal says it was made up');
    }

    // Three wrong answers end the run.
    let wrongCount = 0;
    while (wrongCount < 3) {
      const n = await waitFor(doc, '#next');
      assert.ok(n, 'reveal offers a next button');
      n.click();
      await waitFor(doc, '.answer-real');
      q = currentQuestion();
      doc.querySelector(q.answer === 'real' ? '.answer-fake' : '.answer-real').click();
      await waitFor(doc, '.reveal');
      wrongCount++;
      assert.equal(doc.querySelectorAll('.star-off').length, wrongCount, `star ${wrongCount} dimmed`);
    }

    const n2 = await waitFor(doc, '#next');
    n2.click();
    const end = await waitFor(doc, '.card.end');
    assert.ok(end, 'end screen renders after the third wrong answer');
    assert.equal(doc.querySelectorAll('.homework li').length, 3, 'all three misses listed as homework');
    assert.ok([...doc.querySelectorAll('.homework li')].some((li) => li.textContent.includes('verify') || li.textContent.includes('made up') || li.textContent.includes('invented')), 'homework states the truth per question');
    assert.ok(doc.querySelector('.card.end code'), 'run seed shown on end screen');
    assert.equal(doc.querySelectorAll('.tier-stats li').length, 2, 'real vs fake breakdown bars shown');
    assert.ok(doc.querySelectorAll('.bar-fill.k-real, .bar-fill.k-fake').length >= 2, 'breakdown uses kind bars');
    assert.deepEqual(errors, [], 'no JS errors');
    window.close();
  } finally {
    server.close();
  }
});
