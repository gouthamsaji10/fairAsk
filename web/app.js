// fairAsk front end: welcome screen, conversation with memory, sources panel / mobile sheet.
// All dynamic text is set with textContent (never innerHTML) so answers can't inject HTML.

const API_URL = '/api/ask';
const MAX_HISTORY = 6; // the API accepts at most 6 turns
const MOBILE = window.matchMedia('(max-width: 900px)');

const app = document.getElementById('app');
const welcome = document.getElementById('welcome');
const chat = document.getElementById('chat');
const thread = document.getElementById('thread');
const welcomeForm = document.getElementById('welcome-form');
const welcomeInput = document.getElementById('welcome-question');
const composerForm = document.getElementById('composer-form');
const composerInput = document.getElementById('composer-question');
const sendBtn = composerForm.querySelector('.send-btn');
const askBtn = welcomeForm.querySelector('.ask-btn');
const stateSelect = document.getElementById('state');
const stateFull = document.getElementById('state-full');
const stateShort = document.getElementById('state-short');
const sourceList = document.getElementById('source-list');
const sourcesFor = document.getElementById('sources-for');
const sourcesCount = document.getElementById('sources-count');
const scrim = document.getElementById('scrim');
const railToggle = document.getElementById('rail-toggle');
const toast = document.getElementById('toast');
const lockableControls = document.querySelectorAll('.toggle, .state-picker');
let toastTimer = null;

const session = {
  audience: 'employee',
  history: [],     // [{role, content}] sent to the API for follow-up questions
  entries: [],     // one per question: {id, question, status, answer, sources, error, el}
  selectedId: null,
  busy: false,
  locked: false,   // role and state are fixed once a conversation starts
  nextId: 1,
};

// ---------- small DOM helpers ----------
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) node.append(child);
  }
  return node;
}
function icon(name, size) {
  return h('img', { src: `icons/${name}.svg`, width: size, height: size, alt: '' });
}

// Accept both the new API shape and the old one (source/snippet) while you migrate.
function normaliseSource(s) {
  return {
    id: s.id,
    title: s.title || s.source || 'Source',
    page: s.page,
    quote: s.quote || s.snippet || '',
    pdfUrl: s.pdf_url || (s.source ? `/files/${encodeURIComponent(s.source)}#page=${s.page}` : null),
    webUrl: s.web_url || null,
    updated: s.updated || null,
    publisher: s.publisher || 'Fair Work Ombudsman',
  };
}

// ---------- view + layout state ----------
function setView(view) {
  app.dataset.view = view;
  welcome.hidden = view !== 'welcome';
  chat.hidden = view !== 'chat';
}
function updateScrim() {
  scrim.hidden = !(app.classList.contains('sheet-open') || app.classList.contains('nav-open'));
}
function openSheet() {
  if (!MOBILE.matches) return;
  app.classList.add('sheet-open');
  updateScrim();
}
function closeOverlays() {
  app.classList.remove('sheet-open', 'nav-open');
  updateScrim();
}
function setBusy(busy) {
  session.busy = busy;
  sendBtn.disabled = busy;
  askBtn.disabled = busy;
}
function scrollToBottom() {
  thread.scrollTop = thread.scrollHeight;
}

// ---------- audience toggle + state picker ----------
document.querySelectorAll('[data-audience]').forEach((btn) => {
  btn.addEventListener('click', () => {
    session.audience = btn.dataset.audience;
    document.querySelectorAll('[data-audience]').forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.audience === session.audience));
    });
  });
});
function syncStateLabel() {
  stateFull.textContent = stateSelect.options[stateSelect.selectedIndex].text;
  stateShort.textContent = stateSelect.value;
}
stateSelect.addEventListener('change', syncStateLabel);
syncStateLabel();

// Role and state lock after the first question, so one conversation never mixes
// an employee and an employer view (or two states). "New conversation" unlocks them.
function setLocked(locked) {
  session.locked = locked;
  document.querySelectorAll('[data-audience]').forEach((b) => { b.disabled = locked; });
  stateSelect.disabled = locked;
  lockableControls.forEach((el) => {
    el.classList.toggle('is-locked', locked);
    el.setAttribute('aria-disabled', String(locked));
    if (locked) el.title = 'Start a new conversation to change this';
    else el.removeAttribute('title');
  });
  if (!locked) hideToast();
}
function showLockedToast() {
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 4000);
}
function hideToast() {
  toast.hidden = true;
  clearTimeout(toastTimer);
}
lockableControls.forEach((el) => {
  el.addEventListener('click', (e) => {
    if (!session.locked) return;
    e.preventDefault();
    showLockedToast();
  });
});

// ---------- rendering the thread ----------
function renderQuestion(question) {
  thread.append(h('div', { className: 'q-row' }, h('div', { className: 'q-bubble', text: question })));
}

function renderEntry(entry) {
  const card = h('article', {
    className: `answer is-${entry.status}`,
    'data-id': entry.id,
    'aria-busy': entry.status === 'loading' ? 'true' : null,
  });
  card.append(h('p', { className: 'answer-label', text: 'fairAsk' }));

  if (entry.status === 'loading') {
    card.append(h('div', { className: 'typing' },
      h('div', { className: 'dots', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
      h('span', { text: 'Searching the Fair Work documents…' })));
  } else if (entry.status === 'busy' || entry.status === 'error') {
    card.append(h('p', { className: 'answer-text', text: entry.error }));
    card.append(h('button', { type: 'button', className: 'retry-btn', text: 'Try again', onclick: (e) => { e.stopPropagation(); retry(entry); } }));
  } else {
    card.append(h('p', { className: 'answer-text', text: entry.answer }));
    if (entry.sources.length) {
      card.append(h('div', { className: 'source-chips' }, entry.sources.map((s, i) =>
        h('button', {
          type: 'button',
          className: 'source-chip',
          'aria-label': `Source ${i + 1}: ${s.title}, page ${s.page}`,
          onclick: (e) => { e.stopPropagation(); selectEntry(entry.id, i); openSheet(); },
        }, icon('file-14', 14), h('span', { text: `${s.title} · p.${s.page}` })))));
    }
    card.append(renderActions(entry));
  }

  card.addEventListener('click', () => {
    if (entry.status === 'ok' || entry.status === 'refusal') selectEntry(entry.id);
  });

  const nodes = [card];
  if (entry.status === 'refusal') nodes.push(helpCard());

  // Replace the previous render of this entry (e.g. loading -> answer), or append a new one.
  if (entry.nodes) {
    entry.nodes[0].replaceWith(...nodes);
    entry.nodes.slice(1).forEach((n) => n.remove());
  } else {
    thread.append(...nodes);
  }
  entry.nodes = nodes;
  entry.el = card;
  card.classList.toggle('is-selected', entry.id === session.selectedId);
}

function renderActions(entry) {
  const copyLabel = h('span', { text: 'Copy' });
  const copyBtn = h('button', { type: 'button', className: 'action-btn' }, icon('copy', 16), copyLabel);
  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const lines = [entry.answer];
    if (entry.sources.length) {
      lines.push('', 'Sources:', ...entry.sources.map((s, i) => `${i + 1}. ${s.title}, page ${s.page}${s.webUrl ? ` (${s.webUrl})` : ''}`));
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      copyLabel.textContent = 'Copied';
    } catch {
      copyLabel.textContent = 'Copy failed';
    }
    setTimeout(() => { copyLabel.textContent = 'Copy'; }, 1600);
  });

  const up = h('button', { type: 'button', className: 'icon-toggle', 'aria-label': 'Helpful', 'aria-pressed': 'false' }, icon('thumbs-up', 16));
  const down = h('button', { type: 'button', className: 'icon-toggle', 'aria-label': 'Not helpful', 'aria-pressed': 'false' }, icon('thumbs-down', 16));
  for (const [btn, other] of [[up, down], [down, up]]) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const pressed = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(pressed));
      if (pressed) other.setAttribute('aria-pressed', 'false');
      entry.feedback = pressed ? (btn === up ? 'up' : 'down') : null; // ready to send to a /api/feedback endpoint later
    });
  }

  return h('div', { className: 'answer-actions' },
    h('div', { className: 'action-group' }, copyBtn),
    h('div', { className: 'helpful' }, h('span', { text: 'Helpful?' }), up, down));
}

function helpCard() {
  return h('div', { className: 'help-card' },
    h('strong', { text: 'Talk to Fair Work' }),
    h('p', {},
      'Call the Fair Work Infoline on ',
      h('a', { href: 'tel:131394', text: '13 13 94' }),
      ', or visit ',
      h('a', { href: 'https://www.fairwork.gov.au', target: '_blank', rel: 'noopener', text: 'fairwork.gov.au' }),
      '.'));
}

// ---------- sources panel ----------
function selectEntry(id, highlightIndex = null) {
  session.selectedId = id;
  session.entries.forEach((e) => e.el && e.el.classList.toggle('is-selected', e.id === id));
  renderPanel(highlightIndex);
}

function renderPanel(highlightIndex = null) {
  const entry = session.entries.find((e) => e.id === session.selectedId);
  sourceList.replaceChildren();
  sourcesFor.replaceChildren();
  sourcesCount.textContent = '';
  if (!entry) {
    sourceList.append(h('p', { className: 'panel-empty', text: 'Ask a question to see the official source behind each answer.' }));
    return;
  }
  sourcesFor.append(
    h('span', { className: 'd-desktop', text: `For your question: “${entry.question}”` }),
    h('span', { className: 'd-mobile', text: `For: “${entry.question}”` }));

  if (entry.status === 'loading') {
    for (let i = 0; i < 2; i += 1) {
      sourceList.append(h('div', { className: 'source-card is-skeleton', 'aria-hidden': 'true' },
        h('div', { className: 'skeleton-line wide' }), h('div', { className: 'skeleton-line mid' }),
        h('div', { className: 'skeleton-line block' }), h('div', { className: 'skeleton-line block' })));
    }
    return;
  }
  if (entry.status === 'busy' || entry.status === 'error') {
    sourceList.append(h('p', { className: 'panel-empty', text: 'Sources will appear here once fairAsk answers.' }));
    return;
  }
  if (!entry.sources.length) {
    sourceList.append(h('p', { className: 'panel-empty', text: 'No sources for this answer. fairAsk only answers when it finds the rule in the Fair Work documents.' }));
    return;
  }

  sourcesCount.textContent = `(${entry.sources.length})`;
  entry.sources.forEach((s, i) => {
    const meta = [s.publisher, `Page ${s.page}`, s.updated ? `Updated ${s.updated}` : null].filter(Boolean).join(' · ');
    const card = h('article', { className: `source-card${i === highlightIndex ? ' is-highlighted' : ''}` },
      h('div', { className: 'source-title-row' },
        h('span', { className: 'source-num', text: String(i + 1) }),
        h('h3', { text: s.title })),
      h('p', { className: 'source-meta', text: meta }),
      s.quote ? h('blockquote', { className: 'source-quote', text: `“${s.quote}”` }) : null,
      h('div', { className: 'source-actions' },
        s.pdfUrl ? h('a', { className: 'btn-tint', href: s.pdfUrl, target: '_blank', rel: 'noopener' }, icon('file-16', 16), h('span', { text: `Open PDF at page ${s.page}` })) : null,
        s.webUrl ? h('a', { className: 'btn-outline', href: s.webUrl, target: '_blank', rel: 'noopener' }, icon('external', 16), h('span', { text: 'View on fairwork.gov.au' })) : null));
    sourceList.append(card);
    if (i === highlightIndex && !MOBILE.matches) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

// ---------- asking ----------
async function runEntry(entry) {
  entry.status = 'loading';
  renderEntry(entry);
  selectEntry(entry.id);
  scrollToBottom();
  setBusy(true);

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: entry.question,
        history: session.history.slice(-MAX_HISTORY),
        audience: entry.audience,
        state: entry.state,
      }),
    });
    let data = {};
    try { data = await res.json(); } catch { /* non-JSON error page */ }

    if (res.status === 429) {
      entry.status = 'busy';
      entry.error = 'fairAsk is busy right now. Please try again in a minute — your question is still here.';
    } else if (!res.ok) {
      entry.status = 'error';
      entry.error = typeof data.detail === 'string' ? data.detail : 'Something went wrong. Please try again.';
    } else {
      entry.answer = data.answer || '';
      entry.sources = (data.sources || []).map(normaliseSource);
      entry.status = entry.sources.length ? 'ok' : 'refusal';
      session.history.push({ role: 'user', content: entry.question }, { role: 'assistant', content: entry.answer });
      if (session.history.length > MAX_HISTORY) session.history.splice(0, session.history.length - MAX_HISTORY);
    }
  } catch {
    entry.status = 'error';
    entry.error = 'Couldn’t reach fairAsk. Check that the server is running, then try again.';
  } finally {
    setBusy(false);
  }

  renderEntry(entry);
  if (session.selectedId === entry.id) renderPanel();
  scrollToBottom();
}

function ask(rawQuestion) {
  const question = rawQuestion.trim();
  if (session.busy || question.length < 3) return false;
  setView('chat');
  setLocked(true);
  closeOverlays();
  renderQuestion(question);
  const entry = {
    id: session.nextId++, question, status: 'loading', answer: '', sources: [],
    audience: session.audience, state: stateSelect.value,
  };
  session.entries.push(entry);
  runEntry(entry);
  composerInput.focus();
  return true;
}

function retry(entry) {
  if (!session.busy) runEntry(entry);
}

function newConversation() {
  session.history = [];
  session.entries = [];
  session.selectedId = null;
  thread.replaceChildren();
  renderPanel();
  closeOverlays();
  app.classList.remove('rail-expanded');
  setLocked(false);
  setView('welcome');
  welcomeInput.focus();
}

// ---------- events ----------
welcomeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (ask(welcomeInput.value)) welcomeInput.value = '';
});
composerForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (ask(composerInput.value)) composerInput.value = '';
});
document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => ask(chip.textContent));
});
document.getElementById('new-chat').addEventListener('click', newConversation);
document.getElementById('toast-new-chat').addEventListener('click', newConversation);
document.getElementById('rail-chat').addEventListener('click', closeOverlays);
document.getElementById('menu-btn').addEventListener('click', () => {
  app.classList.add('nav-open');
  updateScrim();
});
railToggle.addEventListener('click', () => {
  const expanded = app.classList.toggle('rail-expanded');
  railToggle.setAttribute('aria-expanded', String(expanded));
});
document.getElementById('sheet-close').addEventListener('click', closeOverlays);
scrim.addEventListener('click', closeOverlays);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeOverlays();
});
MOBILE.addEventListener('change', closeOverlays);

renderPanel();
