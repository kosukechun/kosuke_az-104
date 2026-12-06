'use strict';

const app = document.querySelector('#app');
const homeButton = document.querySelector('#home');
const themeButton = document.querySelector('#theme');
const themeRoot = document.documentElement;

function readSetting(key, fallback) {
  try { return JSON.parse(localStorage.getItem('az104.' + key)) ?? fallback; }
  catch { return fallback; }
}

function saveSetting(key, value) {
  try {
    localStorage.setItem('az104.' + key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

const remembered = readSetting('wrong', []);
const wrong = new Set(Array.isArray(remembered) ? remembered : []);
let questions = [];
let session = null;

function updateTheme() {
  const dark = themeRoot.dataset.theme === 'dark';
  themeButton.textContent = dark ? 'ライトモード' : 'ダークモード';
  themeButton.setAttribute('aria-label', dark ? 'ライトモードに切り替える' : 'ダークモードに切り替える');
}

themeButton.addEventListener('click', () => {
  const theme = themeRoot.dataset.theme === 'dark' ? 'light' : 'dark';
  themeRoot.dataset.theme = theme;
  try { localStorage.setItem('az104.theme', theme); } catch {}
  updateTheme();
});
updateTheme();

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function modeButton(title, caption, action) {
  const el = node('button', '', 'mode');
  el.type = 'button';
  el.append(node('strong', title), node('small', caption));
  el.addEventListener('click', action);
  return el;
}

function show(id) {
  app.replaceChildren(document.querySelector('#' + id).content.cloneNode(true));
  return selector => app.querySelector(selector);
}

function focusHeading() {
  window.scrollTo(0, 0);
  app.querySelector('h1')?.focus({preventScroll: true});
}

function shuffled(items, length = items.length) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.slice(0, length);
}

function acceptedAnswers(q) {
  return [q.answer ?? [], ...(q.alternatives ?? [])];
}

function sessionKey(label) {
  const chapter = /^(Q[1-5])( 順番どおり)?$/.exec(label);
  if (!chapter) return 'session';
  return 'session.' + chapter[1] + (chapter[2] ? '.sequence' : '');
}

function migrateChapterSession() {
  const saved = readSetting('session', null);
  if (typeof saved?.label !== 'string') return;
  const key = sessionKey(saved.label);
  if (key !== 'session' && (readSetting(key, null) || saveSetting(key, saved))) {
    saveSetting('session', null);
  }
}

function saveSession() {
  saveSetting(sessionKey(session.label), {
    label: session.label,
    index: session.index,
    items: session.items.map(({question, choiceOrder}) => ({
      id: question.id,
      choiceOrder,
      chosen: session.results.get(question.id)?.chosen ?? [],
    })),
  });
}

function loadSession(key = 'session') {
  const saved = readSetting(key, null);
  if (!saved || typeof saved.label !== 'string' || !Array.isArray(saved.items)
    || !Number.isInteger(saved.index) || saved.index < 0 || saved.index >= saved.items.length) return null;

  const byId = new Map(questions.map(q => [q.id, q]));
  const items = [];
  const results = new Map();
  for (const entry of saved.items) {
    if (!entry) return null;
    const {id, choiceOrder, chosen} = entry;
    const question = byId.get(id);
    if (!question || results.has(id) || !Array.isArray(choiceOrder) || !Array.isArray(chosen)) return null;
    const validIndex = i => Number.isInteger(i) && i >= 0 && i < question.choices.length;
    const required = question.answer?.length ?? 0;
    if (choiceOrder.length !== question.choices.length || new Set(choiceOrder).size !== choiceOrder.length
      || !choiceOrder.every(validIndex) || chosen.length > required
      || new Set(chosen).size !== chosen.length || !chosen.every(validIndex)) return null;

    const done = required > 0 && chosen.length === required;
    const correct = done && acceptedAnswers(question).some(answer => chosen.every(i => answer.includes(i)));
    items.push({question, choiceOrder});
    results.set(id, {chosen, done, correct});
  }
  return {label: saved.label, index: saved.index, items, results};
}

function start(label, questions, {length = questions.length, sequential = false} = {}) {
  const order = sequential ? [...questions].sort((a, b) => a.number - b.number) : shuffled(questions, length);
  const items = order.map(question => ({
    question,
    choiceOrder: shuffled(question.choices.map((_, index) => index)),
  }));
  session = {label, items, index: 0, results: new Map()};
  renderQuiz();
}

function renderChapters(container, order) {
  container.replaceChildren();
  const sequential = order === 'sequence';
  for (let set = 1; set <= 5; set++) {
    const label = 'Q' + set;
    const sessionLabel = sequential ? label + ' 順番どおり' : label;
    const list = questions.filter(q => q.set === set);
    const verified = list.filter(q => q.answer?.length).length;
    const caption = verified === list.length ? list.length + ' 問' : verified + ' / ' + list.length + ' 問を採点可';
    const chapter = loadSession(sessionKey(sessionLabel));
    const startChapter = () => start(sessionLabel, list, {sequential});
    const card = node('div', '', 'chapter');
    const button = chapter
      ? modeButton(label, '途中から再開 · ' + (chapter.index + 1) + '/' + chapter.items.length + '問', () => {
        session = chapter;
        renderQuiz();
      })
      : modeButton(label, caption, startChapter);
    button.disabled = list.length === 0;
    card.append(button);
    if (chapter) {
      const restart = node('button', '最初から', 'secondary');
      restart.type = 'button';
      restart.setAttribute('aria-label', label + ' を最初から');
      restart.onclick = startChapter;
      card.append(restart);
    }
    container.append(card);
  }
}

function renderHome(focus = false) {
  if (!questions.length) {
    if (focus) window.scrollTo(0, 0);
    return;
  }
  session = null;
  const get = show('home-view');
  const saved = loadSession();
  if (saved) {
    get('[data-resume-panel]').hidden = false;
    get('[data-resume-position]').textContent = saved.label + ' · ' + (saved.index + 1) + '/' + saved.items.length + '問';
    get('[data-resume]').onclick = () => {
      session = saved;
      renderQuiz();
    };
  }
  const groups = get('[data-groups]');
  const order = readSetting('chapterOrder', 'random') === 'sequence' ? 'sequence' : 'random';
  for (const input of app.querySelectorAll('input[name="chapter-order"]')) {
    input.checked = input.value === order;
    input.onchange = () => {
      saveSetting('chapterOrder', input.value);
      renderChapters(groups, input.value);
    };
  }
  renderChapters(groups, order);
  const ready = questions.filter(q => q.answer?.length);
  for (const count of [40, 80, 120, 160]) {
    const available = ready.length >= count;
    const button = modeButton(count + ' 問', available ? '全セットから出題' : '採点可能な問題を確認中', () => {
      start('ランダム ' + count + ' 問', ready, {length: count});
    });
    button.disabled = !available;
    get('[data-random]').append(button);
  }
  const missed = ready.filter(q => wrong.has(q.id));
  get('[data-review-count]').textContent = missed.length
    ? missed.length + ' 問を復習できます。'
    : '間違えた問題はこのブラウザに保存されます。';
  const review = get('[data-review]');
  review.disabled = missed.length === 0;
  review.onclick = () => start('間違えた問題', missed);
  if (focus) focusHeading();
}

function paragraphs(target, text) {
  for (const block of text?.split(/\n\s*\n/) ?? []) {
    if (block.trim()) target.append(node('p', block.trim()));
  }
}

function appendPrompt(target, text) {
  for (const block of text.split(/\n\s*\n/)) {
    const markers = [...block.matchAll(/(^|[\s。、])(?:[（(](\d+)[）)]|(\d+)[.．][ \t]+|([①-⑳]))[ \t]*/g)];
    const numbered = markers.length > 1 && markers.every((marker, index) => {
      const number = marker[4] ? marker[4].charCodeAt(0) - '①'.charCodeAt(0) + 1 : Number(marker[2] ?? marker[3]);
      return number === index + 1;
    });
    if (!numbered) {
      paragraphs(target, block);
      continue;
    }

    const startOf = marker => marker.index + marker[1].length;
    paragraphs(target, block.slice(0, startOf(markers[0])));
    const list = node('ol', '', 'question-steps');
    list.setAttribute('role', 'list');
    for (const [index, marker] of markers.entries()) {
      const next = markers[index + 1];
      const step = node('li');
      const label = marker[0].slice(marker[1].length).trim();
      const text = block.slice(marker.index + marker[0].length, next ? startOf(next) : block.length).trim();
      step.append(node('span', label, 'step-label'), node('span', next ? text.replace(/、$/, '') : text));
      list.append(step);
    }
    target.append(list);
  }
}

function appendImages(container, images, prefix) {
  images.forEach((path, i) => {
    const figure = node('figure', '', 'figure');
    const img = node('img');
    img.src = path;
    img.alt = prefix + ' ' + (i + 1);
    img.loading = 'lazy';
    img.decoding = 'async';
    figure.append(img);
    container.append(figure);
  });
}

function appendCaseContext(target, q) {
  if (!q.caseContext) return;
  const context = node('section', '', 'quiz-detail');
  context.append(node('h3', 'ケースの共通条件'));
  paragraphs(context, q.caseContext);
  appendImages(context, q.caseFigures ?? [], 'ケースの図表');
  target.append(context);
}

function appendExplanationDetails(target, q) {
  const detailsText = q.detail === q.note ? '' : q.detail;
  if (!detailsText && !q.refs?.length) return;
  const detail = node('section', '', 'quiz-detail');
  detail.append(node('h3', '詳しい解説'));
  paragraphs(detail, detailsText);
  for (const link of q.refs ?? []) {
    const url = new URL(link);
    const publisher = url.hostname === 'learn.microsoft.com' ? 'Microsoft Learn' : url.hostname;
    const article = url.pathname.split('/').filter(Boolean).at(-1) ?? url.hostname;
    const a = node('a', publisher + ' · ' + decodeURI(article));
    a.href = link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    detail.append(node('p'));
    detail.lastChild.append(a);
  }
  target.append(detail);
}

function setProgress(get) {
  const values = [...session.results.values()];
  const scored = values.filter(r => r.done);
  const count = scored.filter(r => r.correct).length;
  get('[data-score]').textContent = '正解 ' + count + ' / 回答 ' + scored.length;
  const progress = get('[data-progress]');
  progress.max = session.items.length;
  progress.value = scored.length;
}

function paintOutcome(get, q, choiceOrder, result) {
  const available = Boolean(q.answer?.length);
  const required = q.answer?.length ?? 0;
  const feedback = get('[data-feedback]');
  const explanation = get('[data-explanation]');
  get('[data-retry]').hidden = !result.chosen.length;
  const buttons = [...get('[data-choices]').children];
  for (const [position, button] of buttons.entries()) {
    const index = choiceOrder[position];
    const picked = result.chosen.includes(index);
    const right = available && acceptedAnswers(q).some(answer => answer.includes(index));
    button.disabled = !available || (result.done && !picked);
    button.setAttribute('aria-disabled', String(result.done || picked || !available));
    button.setAttribute('aria-pressed', String(picked));
    const state = button.querySelector('.choice-state');
    delete button.dataset.state;
    state.textContent = '';
    if (picked) {
      button.dataset.state = right ? 'right' : 'wrong';
      state.textContent = right ? '正しい選択' : '誤った選択';
    } else if (result.done && right) {
      button.dataset.state = 'right';
      state.textContent = '正答';
    }
  }
  if (!available || !result.chosen.length) {
    feedback.replaceChildren();
    explanation.replaceChildren();
    setProgress(get);
    return;
  }
  const callout = node('p', '', 'feedback');
  if (!result.done) {
    const latest = result.chosen.at(-1);
    const right = acceptedAnswers(q).some(answer => answer.includes(latest));
    callout.dataset.state = right ? 'right' : 'wrong';
    callout.textContent = (right ? '正しい選択です。' : '誤った選択です。') + ' あと ' + (required - result.chosen.length) + ' つ選んでください。';
  } else {
    callout.dataset.state = result.correct ? 'right' : 'wrong';
    const letters = acceptedAnswers(q).map(answer =>
      choiceOrder.flatMap((index, position) => answer.includes(index)
        ? [String.fromCharCode(65 + position)] : []).join('、')
    ).join(' または ');
    callout.textContent = (result.correct ? '正解' : '不正解') + ' · 正答 ' + letters;
    const summary = node('div', '', 'summary-text');
    summary.append(node('h3', '要点'));
    paragraphs(summary, q.summary);
    explanation.replaceChildren(summary);
    appendExplanationDetails(explanation, q);
  }
  feedback.replaceChildren(callout);
  setProgress(get);
}

function renderQuiz() {
  saveSession();
  const {question: q, choiceOrder} = session.items[session.index];
  const get = show('quiz-view');
  get('[data-mode]').textContent = session.label;
  get('[data-position]').textContent = (session.index + 1) + '/' + session.items.length + '問';
  get('[data-label]').textContent = 'Q' + q.set + ' · 問題 ' + q.number;
  setProgress(get);
  const body = get('[data-question]');
  appendPrompt(body, q.prompt);
  if (q.figures?.length) {
    const figures = node('section', '', 'quiz-detail');
    figures.append(node('h3', '図表'));
    appendImages(figures, q.figures, '問題の図表');
    body.append(figures);
  }
  appendCaseContext(body, q);

  const scored = Boolean(q.answer?.length);
  const result = session.results.get(q.id) ?? {chosen: [], done: false, correct: false};
  get('[data-retry]').onclick = () => {
    result.chosen = [];
    result.done = false;
    result.correct = false;
    session.results.delete(q.id);
    saveSession();
    paintOutcome(get, q, choiceOrder, result);
    const firstChoice = get('.choice');
    firstChoice.focus({preventScroll: true});
    firstChoice.scrollIntoView({block: 'nearest'});
  };
  get('[data-instructions]').textContent = scored
    ? (q.answer.length > 1 ? q.answer.length + ' つ選んでください。' : '1 つ選んでください。')
    : '正答の確認が必要なため、この問題は閲覧のみです。';
  for (const [position, index] of choiceOrder.entries()) {
    const button = node('button', '', 'choice');
    button.type = 'button';
    const letter = node('span', String.fromCharCode(65 + position), 'choice-label');
    const label = node('span', q.choices[index]);
    label.append(node('span', '', 'choice-state'));
    button.append(letter, label);
    button.onclick = () => {
      if (result.done || result.chosen.includes(index)) return;
      result.chosen.push(index);
      const possible = acceptedAnswers(q).some(answer => result.chosen.every(selected => answer.includes(selected)));
      if (!possible) wrong.add(q.id);
      if (result.chosen.length === q.answer.length) {
        result.done = true;
        result.correct = possible;
        if (result.correct) wrong.delete(q.id);
      }
      saveSetting('wrong', [...wrong]);
      session.results.set(q.id, result);
      saveSession();
      paintOutcome(get, q, choiceOrder, result);
      if (result.done) {
        const summary = get('.summary-text');
        summary.scrollIntoView({block: 'nearest'});
      }
    };
    get('[data-choices]').append(button);
  }
  paintOutcome(get, q, choiceOrder, result);
  if (!scored && q.note) {
    const note = node('p', q.note, 'feedback');
    get('[data-feedback]').replaceChildren(note);
    appendExplanationDetails(get('[data-explanation]'), q);
  }
  const prev = get('[data-prev]');
  prev.disabled = session.index === 0;
  prev.onclick = () => { session.index--; renderQuiz(); };
  const next = get('[data-next]');
  const last = session.index + 1 >= session.items.length;
  next.textContent = last ? '結果を見る' : '次の問題';
  next.onclick = () => {
    if (last) renderResults();
    else { session.index++; renderQuiz(); }
  };
  focusHeading();
}

function renderResults() {
  saveSetting(sessionKey(session.label), null);
  const panel = node('section', '', 'panel status-panel');
  const heading = node('h1', '演習結果');
  heading.tabIndex = -1;
  const results = [...session.results.values()].filter(r => r.done);
  const right = results.filter(r => r.correct).length;
  const stats = node('div', '', 'stats');
  stats.append(node('strong', '正解 ' + right + ' / ' + results.length + ' 問'),
    node('p', '未回答・採点対象外 ' + (session.items.length - results.length) + ' 問', 'muted'));
  const home = node('button', 'ホームに戻る', 'primary');
  home.type = 'button';
  home.onclick = () => renderHome(true);
  panel.append(heading, node('p', session.label, 'muted'), stats, home);
  app.replaceChildren(panel);
  focusHeading();
}

homeButton.onclick = () => renderHome(true);

fetch('./questions.json')
  .then(response => {
    if (!response.ok) throw Error('Question file unavailable');
    return response.json();
  })
  .then(data => {
    if (!Array.isArray(data) || !data.length) throw Error('Question file empty');
    questions = data;
    migrateChapterSession();
    app.setAttribute('aria-busy', 'false');
    renderHome();
  })
  .catch(() => {
    app.setAttribute('aria-busy', 'false');
    app.replaceChildren(node('p', '問題を読み込めませんでした。ページを再読み込みしてください。', 'panel'));
  });
