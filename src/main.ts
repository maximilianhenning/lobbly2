import './styles.css';
import { t, fmtDate, LANGS, type Lang } from './i18n';
import {
  questionBank, startRun, answer, kindBreakdown, LIVES, DEADLINE_SECONDS, HINT_COST,
  type RunState, type Answer, type Question,
} from './game';
import { loadStats, recordRun, saveStats } from './storage';

const app = document.querySelector<HTMLDivElement>('#app')!;

let lang: Lang = (localStorage.getItem('lobbly.lang') as Lang) || 'en';
let deadlineMode = false;
let proMode = false;
let state: RunState | null = null;
let revealResult: { correct: boolean; gained: number; chosen: Answer | null } | null = null;
let stats = loadStats();
let hintRevealed = false;
let deadlineTimer: number | null = null;
let deadlineRemaining = DEADLINE_SECONDS;
let runRecorded = false;

function esc(s: string): string {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function setLang(l: Lang) {
  lang = l;
  localStorage.setItem('lobbly.lang', l);
  render();
}

function starsRow(lives: number): string {
  let s = '';
  for (let i = 0; i < LIVES; i++) {
    s += `<span class="star ${i < lives ? 'star-on' : 'star-off'}" role="img" aria-label="${i < lives ? t(lang, 'lives.label') + ' ' + (i + 1) : t(lang, 'reveal.wrong')}">★</span>`;
  }
  return s;
}

function nameSizeClass(name: string): string {
  if (name.length <= 40) return 'org-s';
  if (name.length <= 70) return 'org-m';
  return 'org-l';
}

function kindLabel(kind: Answer): string {
  return t(lang, kind === 'real' ? 'kind.real' : 'kind.fake');
}

function homeScreen(): string {
  return `
  <section class="card home">
    <div class="flag"><span class="stars12">${Array.from({ length: 12 }, () => '<span>★</span>').join('')}</span></div>
    <h1>${t(lang, 'app.title')}</h1>
    <p class="tagline">${t(lang, 'app.tagline')}</p>
    <p class="explainer">${t(lang, 'app.explainer')}</p>
    <p class="register-note">${t(lang, 'app.registerNote')}</p>
    <div class="settings">
      <label class="lang-select">
        <span>${t(lang, 'app.language')}</span>
        <select id="lang">
          ${LANGS.map((l) => `<option value="${l.code}" ${l.code === lang ? 'selected' : ''}>${l.label}</option>`).join('')}
        </select>
      </label>
      <label class="mode-toggle">
        <input type="checkbox" id="deadline" ${deadlineMode ? 'checked' : ''}>
        <span>${t(lang, 'app.deadline')}</span>
      </label>
      <label class="mode-toggle">
        <input type="checkbox" id="pro" ${proMode ? 'checked' : ''}>
        <span>${t(lang, 'app.pro')}</span>
      </label>
    </div>
    <button class="btn primary" id="start">${t(lang, 'app.start')}</button>
    <div class="stats-box">
      <h2>${t(lang, 'app.stats')}</h2>
      <dl class="stats-list">
        <div><dt>${t(lang, 'app.bestScore')}</dt><dd>${stats.bestScore}</dd></div>
        <div><dt>${t(lang, 'app.statsLearned')}</dt><dd>${stats.learned.length}</dd></div>
        <div><dt>${t(lang, 'app.statsStreak')}</dt><dd>${stats.bestStreak}</dd></div>
      </dl>
      <h3>${t(lang, 'app.statsAccuracy')}</h3>
      <ul class="tier-stats">
        ${(['real', 'fake'] as Answer[]).map((kind) => {
          const s = stats.kind[kind];
          const pct = s.total ? Math.round((100 * s.correct) / s.total) : 0;
          return `<li><span class="tier-name">${kindLabel(kind)}</span><span class="bar"><span class="bar-fill k-${kind}" style="width:${pct}%"></span></span><span class="pct">${s.total ? pct + '%' : '—'}</span></li>`;
        }).join('')}
      </ul>
      <button class="btn ghost" id="reset-stats">${t(lang, 'app.statsReset')}</button>
    </div>
  </section>`;
}

function questionScreen(): string {
  if (!state) return '';
  const shownIndex = revealResult !== null ? state.index - 1 : state.index;
  const q = state.order[shownIndex].question;
  const showReveal = revealResult !== null;
  return `
  <section class="card game">
    <header class="game-header">
      <div class="lives" aria-label="${t(lang, 'lives.label')}">${starsRow(state.lives)}</div>
      <div class="score">${state.score}</div>
    </header>
    <div class="org-block">
      <p class="org-name ${nameSizeClass(q.name)}">${esc(q.name)}</p>
      ${hintBlock(q)}
    </div>
    ${showReveal ? revealPanel() : `
      <p class="options-label" id="options-label">${t(lang, 'card.question')} <span class="muted key-hint">${t(lang, 'card.keyHint')}</span></p>
      <div class="answers" role="group" aria-labelledby="options-label">
        <button class="answer-btn answer-fake" data-choice="fake" aria-keyshortcuts="ArrowLeft">${t(lang, 'card.fake')} <span class="key">←</span></button>
        <button class="answer-btn answer-real" data-choice="real" aria-keyshortcuts="ArrowRight">${t(lang, 'card.real')} <span class="key">→</span></button>
      </div>
      ${state.mode === 'deadline' ? `<div class="deadline"><div class="deadline-bar" style="width:${(deadlineRemaining / DEADLINE_SECONDS) * 100}%"></div><span>${deadlineRemaining}${t(lang, 'card.deadlineLeft')}</span></div>` : ''}
    `}
  </section>`;
}

function hintBlock(q: Question): string {
  if (state?.pro) return `<p class="muted small hint-penalty">${t(lang, 'card.proMode')}</p>`;
  if (revealResult !== null || hintRevealed) {
    return `
      <table class="hints" aria-label="${t(lang, 'card.hint')}">
        <tr><th>${t(lang, 'card.hint')}</th><td>${esc(q.sector)} · ${esc(q.country)}</td></tr>
      </table>`;
  }
  return `
      <table class="hints" aria-label="${t(lang, 'card.hint')}">
        <tr><th>${t(lang, 'card.hint')}</th><td><button class="hint-reveal" data-hint="sector-country" aria-label="${t(lang, 'card.revealHint')} — ${t(lang, 'card.hint')} (−${HINT_COST})">•••••</button></td></tr>
      </table>
      <p class="muted small hint-penalty">${t(lang, 'card.hintPenalty', { n: HINT_COST })}</p>`;
}

function revealPanel(): string {
  if (!state || !revealResult) return '';
  const rq = state.order[state.index - 1];
  const q = rq?.question;
  if (!q) return '';
  const { correct, gained, chosen } = revealResult;
  const real = q.answer === 'real';
  const details = real ? `
    <p class="reveal-real-since">${esc(q.registeredSince ? t(lang, 'reveal.realSince', { year: q.registeredSince }) : '')}</p>
    <dl class="register-details">
      <div><dt>${t(lang, 'reveal.registerId')}</dt><dd>${esc(q.registerId ?? '')}</dd></div>
      <div><dt>${t(lang, 'reveal.country')}</dt><dd>${esc(q.country)}</dd></div>
      <div><dt>${t(lang, 'reveal.category')}</dt><dd>${esc(q.category ?? '')}</dd></div>
      <div><dt>${t(lang, 'reveal.sector')}</dt><dd>${esc(q.sector)}</dd></div>
    </dl>
    <p class="reveal-band">${esc(q.budgetBand ? t(lang, 'reveal.band', { band: q.budgetBand }) : '')}</p>
    <a class="register-link" href="${q.registerUrl}" target="_blank" rel="noopener noreferrer">${t(lang, 'reveal.registerEntry')}</a>
    <p class="muted small">${t(lang, 'reveal.selfDeclared')}</p>` : `
    <p class="reveal-fake-note">${t(lang, 'reveal.fakeNote')}</p>
    <p class="contrast-title">${t(lang, 'reveal.contrastTitle')}</p>
    <ul class="contrast">
      ${(q.contrast ?? []).map((c) => `<li><span class="org-name">${esc(c.name)}</span> <a href="${c.registerUrl}" target="_blank" rel="noopener noreferrer">↗</a></li>`).join('')}
    </ul>`;
  return `
  <div class="reveal" aria-live="polite">
    <p class="reveal-verdict ${correct ? 'verdict-correct' : 'verdict-wrong'}">
      <span class="verdict-icon" aria-hidden="true">${correct ? '✓' : '✗'}</span>
      <span>${correct ? t(lang, 'reveal.correct') : t(lang, 'reveal.wrong')}</span>
      ${correct ? `<span class="gained">${t(lang, 'reveal.gained', { n: gained })}</span>` : ''}
    </p>
    ${!correct && chosen ? `<p class="chosen muted">${t(lang, 'reveal.youSaid', { choice: kindLabel(chosen) })}</p>` : ''}
    <p class="reveal-kind ${real ? 'kind-real' : 'kind-fake'}">${real ? t(lang, 'reveal.realTitle') : t(lang, 'reveal.fakeTitle')}</p>
    <button class="btn primary" id="next">${t(lang, 'reveal.continue')}</button>
    ${details}
  </div>`;
}

function endScreen(): string {
  if (!state) return '';
  const breakdown = kindBreakdown(state);
  const missed = state.answered.filter((a) => !a.correct);
  const cleared = state.lives > 0;
  return `
  <section class="card end">
    <h1>${t(lang, 'end.title')}</h1>
    <p class="tagline">${cleared ? t(lang, 'end.exhausted') : t(lang, 'end.threeStrikes')}</p>
    <div class="end-grid">
      <div><dt>${t(lang, 'end.score')}</dt><dd>${state.score}</dd></div>
      <div><dt>${t(lang, 'end.bestStreak')}</dt><dd>${state.bestStreak}</dd></div>
    </div>
    <h2>${t(lang, 'end.breakdown')}</h2>
    <ul class="tier-stats">
      ${(['real', 'fake'] as Answer[]).map((kind) => {
        const s = breakdown[kind];
        return `<li><span class="tier-name">${kindLabel(kind)}</span><span class="bar"><span class="bar-fill k-${kind}" style="width:${s.total ? (100 * s.correct) / s.total : 0}%"></span></span><span class="pct">${s.correct}/${s.total}</span></li>`;
      }).join('')}
    </ul>
    <h2>${t(lang, 'end.missed')}</h2>
    ${missed.length === 0 ? `<p class="muted">${t(lang, 'end.missedEmpty')}</p>` : `
    <ul class="homework">
      ${missed.map((m) => m.question.answer === 'real'
        ? `<li><span class="org-name">${esc(m.question.name)}</span> <a href="${m.question.registerUrl}" target="_blank" rel="noopener noreferrer">${t(lang, 'end.wasReal')}</a></li>`
        : `<li><span class="org-name">${esc(m.question.name)}</span> <span class="muted small">${t(lang, 'end.wasFake')}</span></li>`).join('')}
    </ul>`}
    <p class="muted">${t(lang, 'end.seed')}: <code>${state.seed}</code></p>
    <div class="end-actions">
      <button class="btn primary" id="again">${t(lang, 'end.again')}</button>
      <button class="btn" id="share">${t(lang, 'end.share')}</button>
      <button class="btn ghost" id="home">${t(lang, 'end.home')}</button>
    </div>
    <p class="muted small" id="share-copied" hidden>${t(lang, 'end.shareCopied')}</p>
  </section>`;
}

function footer(): string {
  return `
  <footer class="footer">
    <p>${t(lang, 'footer.data', { date: fmtDate(questionBank.snapshotDate, lang) })} <a href="https://transparency-register.europa.eu/" target="_blank" rel="noopener noreferrer">${t(lang, 'footer.source')}</a></p>
    <p class="muted small">${t(lang, 'footer.fakes')}</p>
    <p class="muted small">${t(lang, 'footer.disclaimer')}</p>
  </footer>`;
}

function render() {
  if (!state) {
    app.innerHTML = homeScreen() + footer();
    wireHome();
  } else if (revealResult !== null) {
    app.innerHTML = questionScreen() + footer();
    wireReveal();
  } else if (state.index >= state.order.length || state.lives <= 0) {
    if (!runRecorded) {
      runRecorded = true;
      const breakdown = kindBreakdown(state);
      stats = recordRun(stats, {
        score: state.score,
        bestStreak: state.bestStreak,
        learned: state.answered.filter((a) => a.correct).map((a) => a.question.name),
        kind: breakdown,
      });
    }
    app.innerHTML = endScreen() + footer();
    wireEnd();
  } else {
    app.innerHTML = questionScreen() + footer();
    wireQuestion();
  }
}

function wireHome() {
  document.getElementById('lang')?.addEventListener('change', (e) => setLang((e.target as HTMLSelectElement).value as Lang));
  document.getElementById('deadline')?.addEventListener('change', (e) => { deadlineMode = (e.target as HTMLInputElement).checked; });
  document.getElementById('pro')?.addEventListener('change', (e) => { proMode = (e.target as HTMLInputElement).checked; });
  document.getElementById('start')?.addEventListener('click', startNewRun);
  document.getElementById('reset-stats')?.addEventListener('click', () => {
    stats = { bestScore: 0, bestStreak: 0, runs: 0, learned: [], kind: { real: { correct: 0, total: 0 }, fake: { correct: 0, total: 0 } } };
    saveStats(stats);
    render();
  });
}

function startNewRun() {
  const seed = Math.floor(Math.random() * 2 ** 31);
  state = startRun(seed, deadlineMode ? 'deadline' : 'classic', proMode, questionBank.questions);
  revealResult = null;
  hintRevealed = false;
  runRecorded = false;
  if (state.order.length === 0) {
    state = null;
    return;
  }
  render();
  startDeadlineIfNeeded();
  document.querySelector<HTMLButtonElement>('.answer-real')?.focus();
}

function stopDeadline() {
  if (deadlineTimer !== null) {
    window.clearInterval(deadlineTimer);
    deadlineTimer = null;
  }
}

function startDeadlineIfNeeded() {
  stopDeadline();
  if (!state || state.mode !== 'deadline' || revealResult) return;
  deadlineRemaining = DEADLINE_SECONDS;
  deadlineTimer = window.setInterval(() => {
    deadlineRemaining -= 1;
    const bar = document.querySelector<HTMLDivElement>('.deadline-bar');
    const label = document.querySelector<HTMLElement>('.deadline span');
    if (bar) bar.style.width = `${(deadlineRemaining / DEADLINE_SECONDS) * 100}%`;
    if (label) label.textContent = `${deadlineRemaining}${t(lang, 'card.deadlineLeft')}`;
    if (deadlineRemaining <= 0) {
      stopDeadline();
      submitAnswer('real');
    }
  }, 1000);
}

function wireQuestion() {
  document.querySelectorAll<HTMLButtonElement>('.answer-btn').forEach((b) =>
    b.addEventListener('click', () => submitAnswer(b.dataset.choice as Answer))
  );
  document.querySelectorAll<HTMLButtonElement>('.hint-reveal').forEach((b) =>
    b.addEventListener('click', () => revealHint())
  );
}

function revealHint() {
  if (!state || revealResult !== null || hintRevealed || state.pro) return;
  hintRevealed = true;
  state = { ...state, score: Math.max(0, state.score - HINT_COST) };
  render();
}

function submitAnswer(choice: Answer) {
  if (!state || revealResult) return;
  stopDeadline();
  const res = answer(state, choice);
  state = res.state;
  revealResult = { correct: res.correct, gained: res.gained, chosen: choice };
  render();
}

function wireReveal() {
  document.getElementById('next')?.addEventListener('click', () => {
    revealResult = null;
    hintRevealed = false;
    render();
    if (state && revealResult === null && state.lives > 0 && state.index < state.order.length) {
      startDeadlineIfNeeded();
      document.querySelector<HTMLButtonElement>('.answer-real')?.focus();
    }
  });
}

function wireEnd() {
  document.getElementById('again')?.addEventListener('click', startNewRun);
  document.getElementById('home')?.addEventListener('click', () => { state = null; render(); });
  document.getElementById('share')?.addEventListener('click', async () => {
    const text = state
      ? `Too Real To Be True — ${state.score} pts, best streak ${state.bestStreak}, ${state.answered.filter((a) => a.correct).length}/${state.answered.length} correct. Real names: EU Transparency Register (snapshot ${questionBank.snapshotDate}); fakes made up for the game.`
      : '';
    try {
      await navigator.clipboard.writeText(text);
      const el = document.getElementById('share-copied');
      if (el) el.hidden = false;
    } catch {
      const el = document.getElementById('share-copied');
      if (el) { el.hidden = false; el.textContent = text; }
    }
  });
}

document.addEventListener('keydown', (e) => {
  if (state && revealResult === null && state.lives > 0 && state.index < state.order.length) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); submitAnswer('fake'); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); submitAnswer('real'); }
    else if (e.key === 'h' || e.key === 'H') revealHint();
    return;
  }
  if (state && revealResult !== null && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    document.getElementById('next')?.click();
  }
});

render();
