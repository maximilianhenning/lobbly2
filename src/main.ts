import './styles.css';
import { t, fmtDate, LANGS, type Lang } from './i18n';
import {
  questionBank, startRun, answer, tierBreakdown, LIVES, DEADLINE_SECONDS, HINT_COST,
  type RunState, type Tier, type Question,
} from './game';
import { loadStats, recordRun, saveStats } from './storage';

const app = document.querySelector<HTMLDivElement>('#app')!;

let lang: Lang = (localStorage.getItem('lobbly.lang') as Lang) || 'en';
let mode: 'classic' | 'deadline' = 'classic';
let state: RunState | null = null;
let revealResult: { correct: boolean; gained: number; chosenIndex: number | null } | null = null;
let stats = loadStats();
let revealedHints = new Set<string>();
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

function tierName(tier: Tier): string {
  return t(lang, `tier.${tier}`);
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
        <input type="checkbox" id="mode" ${mode === 'deadline' ? 'checked' : ''}>
        <span>${t(lang, 'app.deadline')}</span>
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
        ${([1, 2, 3] as Tier[]).map((tier) => {
          const s = stats.tier[tier];
          const pct = s.total ? Math.round((100 * s.correct) / s.total) : 0;
          return `<li><span class="tier-name">${tierName(tier)}</span><span class="bar"><span class="bar-fill t${tier}" style="width:${pct}%"></span></span><span class="pct">${s.total ? pct + '%' : '—'}</span></li>`;
        }).join('')}
      </ul>
      <button class="btn ghost" id="reset-stats">${t(lang, 'app.statsReset')}</button>
    </div>
  </section>`;
}

function questionScreen(): string {
  if (!state) return '';
  const shownIndex = revealResult !== null ? state.index - 1 : state.index;
  const rq = state.order[shownIndex];
  const q = rq.question;
  const tier = tierName(q.tier);
  const showReveal = revealResult !== null;
  return `
  <section class="card game">
    <header class="game-header">
      <div class="lives" aria-label="${t(lang, 'lives.label')}">${starsRow(state.lives)}</div>
      <div class="score">${state.score}</div>
    </header>
    <div class="acronym-block">
      <p class="tier-label">${tier}</p>
      <p class="acronym">${esc(q.acronym)}</p>
      ${hintsBlock(q)}
    </div>
    ${showReveal ? revealPanel() : `
      <p class="options-label" id="options-label">${t(lang, 'card.options')} <span class="muted key-hint">${t(lang, 'card.keyHint')}</span></p>
      <div class="options" role="group" aria-labelledby="options-label">
        ${rq.options.map((o, i) => `<button class="option" data-index="${i}"><span class="key">${i + 1}</span><span class="org-name">${esc(o)}</span></button>`).join('')}
      </div>
      ${state.mode === 'deadline' ? `<div class="deadline"><div class="deadline-bar" style="width:${(deadlineRemaining / DEADLINE_SECONDS) * 100}%"></div><span>${deadlineRemaining}${t(lang, 'card.deadlineLeft')}</span></div>` : ''}
    `}
  </section>`;
}

function hintsBlock(q: Question): string {
  const cell = (key: string, value: string | null, extra = '') => {
    if (revealResult !== null || revealedHints.has(key)) {
      return `<td>${esc(value ?? '—')}${extra}</td>`;
    }
    const label = { budget: 'card.budget', country: 'card.country', category: 'card.category' }[key] ?? key;
    return `<td><button class="hint-reveal" data-hint="${key}" aria-label="${t(lang, 'card.revealHint')} — ${t(lang, label)} (−${HINT_COST})">•••••</button></td>`;
  };
  return `
      <table class="hints" aria-label="${t(lang, 'card.hint')}">
        <tr><th>${t(lang, 'card.budget')}</th>${cell('budget', q.hints.budgetBand, q.hints.financialYear ? ` <span class="muted">(${t(lang, 'card.year')} ${esc(q.hints.financialYear)})</span>` : '')}</tr>
        <tr><th>${t(lang, 'card.country')}</th>${cell('country', q.hints.country)}</tr>
        <tr><th>${t(lang, 'card.category')}</th>${cell('category', q.hints.category)}</tr>
      </table>
      <p class="muted small hint-penalty">${t(lang, 'card.hintPenalty', { n: HINT_COST })}</p>`;
}

function revealPanel(): string {
  if (!state || !revealResult) return '';
  const rq = state.order[state.index - 1];
  const q = rq?.question;
  if (!q) return '';
  const { correct, gained, chosenIndex } = revealResult;
  return `
  <div class="reveal" aria-live="polite">
    <p class="reveal-verdict ${correct ? 'verdict-correct' : 'verdict-wrong'}">
      <span class="verdict-icon" aria-hidden="true">${correct ? '✓' : '✗'}</span>
      <span>${correct ? t(lang, 'reveal.correct') : t(lang, 'reveal.wrong')}</span>
      ${correct ? `<span class="gained">${t(lang, 'reveal.gained', { n: gained })}</span>` : ''}
    </p>
    ${!correct ? `<p class="right-answer"><span>${t(lang, 'reveal.rightAnswer')}:</span> <strong class="org-name">${esc(q.correctName)}</strong></p>` : ''}
    ${chosenIndex !== null && !correct && chosenIndex >= 0 ? `<p class="chosen muted">${esc(rq.options[chosenIndex])}</p>` : ''}
    <p class="description">${esc(q.description ?? '')}</p>
    <dl class="register-details">
      <div><dt>${t(lang, 'reveal.registerId')}</dt><dd>${esc(q.registerId)}</dd></div>
      <div><dt>${t(lang, 'card.budget')}</dt><dd>${esc(q.hints.budgetBand ?? '—')}</dd></div>
      <div><dt>${t(lang, 'card.category')}</dt><dd>${esc(q.hints.category ?? '—')}</dd></div>
    </dl>
    <a class="register-link" href="${q.registerUrl}" target="_blank" rel="noopener noreferrer">${t(lang, 'reveal.registerEntry')}</a>
    <p class="muted small">${t(lang, 'reveal.selfDeclared')}</p>
    <button class="btn primary" id="next">${t(lang, 'reveal.continue')}</button>
  </div>`;
}

function endScreen(): string {
  if (!state) return '';
  const breakdown = tierBreakdown(state);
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
      ${([1, 2, 3] as Tier[]).map((tier) => {
        const s = breakdown[tier];
        return `<li><span class="tier-name">${tierName(tier)}</span><span class="bar"><span class="bar-fill t${tier}" style="width:${s.total ? (100 * s.correct) / s.total : 0}%"></span></span><span class="pct">${s.correct}/${s.total}</span></li>`;
      }).join('')}
    </ul>
    <h2>${t(lang, 'end.missed')}</h2>
    ${missed.length === 0 ? `<p class="muted">${t(lang, 'end.missedEmpty')}</p>` : `
    <ul class="homework">
      ${missed.map((m) => `<li><span class="org-name">${esc(m.question.acronym)}</span> — ${esc(m.question.correctName)} <a href="${m.question.registerUrl}" target="_blank" rel="noopener noreferrer">↗</a></li>`).join('')}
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
      const breakdown = tierBreakdown(state);
      stats = recordRun(stats, {
        score: state.score,
        bestStreak: state.bestStreak,
        learned: state.answered.filter((a) => a.correct).map((a) => a.question.acronym),
        tier: breakdown,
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
  document.getElementById('mode')?.addEventListener('change', (e) => { mode = (e.target as HTMLInputElement).checked ? 'deadline' : 'classic'; });
  document.getElementById('start')?.addEventListener('click', startNewRun);
  document.getElementById('reset-stats')?.addEventListener('click', () => {
    stats = { bestScore: 0, bestStreak: 0, runs: 0, learned: [], tier: { 1: { correct: 0, total: 0 }, 2: { correct: 0, total: 0 }, 3: { correct: 0, total: 0 } } };
    saveStats(stats);
    render();
  });
}

function startNewRun() {
  const seed = Math.floor(Math.random() * 2 ** 31);
  state = startRun(seed, mode, questionBank.questions);
  revealResult = null;
  revealedHints = new Set();
  runRecorded = false;
  if (state.order.length === 0) {
    state = null;
    return;
  }
  render();
  startDeadlineIfNeeded();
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
      submitAnswer(-1);
    }
  }, 1000);
}

function wireQuestion() {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.option');
  buttons.forEach((b) => b.addEventListener('click', () => submitAnswer(Number(b.dataset.index))));
  document.querySelectorAll<HTMLButtonElement>('.hint-reveal').forEach((b) =>
    b.addEventListener('click', () => revealHint(b.dataset.hint ?? ''))
  );
}

function revealHint(key: string) {
  if (!state || revealResult !== null || revealedHints.has(key) || !['budget', 'country', 'category'].includes(key)) return;
  revealedHints.add(key);
  state = { ...state, score: Math.max(0, state.score - HINT_COST) };
  render();
}

function submitAnswer(index: number) {
  if (!state || revealResult) return;
  stopDeadline();
  const res = answer(state, index);
  state = res.state;
  revealResult = { correct: res.correct, gained: res.gained, chosenIndex: index >= 0 ? index : null };
  render();
}

function wireReveal() {
  document.getElementById('next')?.addEventListener('click', () => {
    revealResult = null;
    revealedHints = new Set();
    render();
    if (state && revealResult === null && state.lives > 0 && state.index < state.order.length) {
      startDeadlineIfNeeded();
      document.querySelector<HTMLButtonElement>('.option')?.focus();
    }
  });
}

function wireEnd() {
  document.getElementById('again')?.addEventListener('click', startNewRun);
  document.getElementById('home')?.addEventListener('click', () => { state = null; render(); });
  document.getElementById('share')?.addEventListener('click', async () => {
    const text = state ? `Lobbly — ${state.score} pts, best streak ${state.bestStreak}, ${state.answered.filter((a) => a.correct).length}/${state.answered.length} correct. Data: EU Transparency Register (snapshot ${questionBank.snapshotDate}).` : '';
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
    const n = Number(e.key);
    if (n >= 1 && n <= 4) submitAnswer(n - 1);
    else if (n >= 5 && n <= 7) revealHint(['budget', 'country', 'category'][n - 5]);
    return;
  }
  if (state && revealResult !== null && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    document.getElementById('next')?.click();
  }
});

render();
