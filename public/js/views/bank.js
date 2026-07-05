import { api } from '../api.js';
import { esc, toast, shuffle, answerSummary, DIFF_LABEL, TYPE_LABEL } from '../util.js';
import { startDrill } from './player.js';

export async function renderBank(view) {
  let meta = await api.meta();
  const subjects = Object.keys(meta.subjects).sort();

  view.innerHTML = `
    <h1>Question bank</h1>
    <p class="subtitle"><span id="bank-count">${meta.total} question${meta.total === 1 ? '' : 's'} saved.</span> Filter, edit, or start a drill straight from a filtered set.</p>

    <div class="card">
      <div class="row">
        <select id="f-subject" style="width:auto;min-width:11rem">
          <option value="">All subjects</option>
          ${subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
        </select>
        <select id="f-topic" style="width:auto;min-width:11rem">
          <option value="">All topics</option>
        </select>
        <select id="f-difficulty" style="width:auto">
          <option value="">Any difficulty</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <input type="text" id="f-search" placeholder="Search…" style="flex:1;min-width:12rem" />
        <button class="btn btn-primary" id="drill-filtered">▶ Drill these</button>
      </div>
    </div>

    <div id="bank-list"></div>
  `;

  const fSubject = view.querySelector('#f-subject');
  const fTopic = view.querySelector('#f-topic');
  const fDifficulty = view.querySelector('#f-difficulty');
  const fSearch = view.querySelector('#f-search');
  const listHolder = view.querySelector('#bank-list');
  let current = [];

  function refreshTopics() {
    const subject = fSubject.value;
    const topics = subject ? Object.keys(meta.subjects[subject] || {}).sort() : [];
    fTopic.innerHTML =
      '<option value="">All topics</option>' +
      topics.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
  }

  // Re-sync the header count and filter dropdowns after the bank changes
  // (e.g. a delete emptied a topic), preserving the current selection.
  async function refreshMeta() {
    meta = await api.meta();
    const countEl = view.querySelector('#bank-count');
    if (countEl) countEl.textContent = `${meta.total} question${meta.total === 1 ? '' : 's'} saved.`;
    const prevSubject = fSubject.value;
    fSubject.innerHTML =
      '<option value="">All subjects</option>' +
      Object.keys(meta.subjects)
        .sort()
        .map((s) => `<option value="${esc(s)}">${esc(s)}</option>`)
        .join('');
    fSubject.value = meta.subjects[prevSubject] ? prevSubject : '';
    const prevTopic = fTopic.value;
    refreshTopics();
    fTopic.value = [...fTopic.options].some((o) => o.value === prevTopic) ? prevTopic : '';
  }

  async function refresh() {
    try {
      const { questions } = await api.questions({
        subject: fSubject.value,
        topic: fTopic.value,
        difficulty: fDifficulty.value,
        q: fSearch.value.trim(),
      });
      current = questions;
      renderList();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function renderList() {
    if (!current.length) {
      listHolder.innerHTML = `<div class="empty-state">Nothing here yet. <a href="#/import">Import a PDF</a>,
        <a href="#/generate">generate with AI</a>, or <a href="#/build">write a question</a>.</div>`;
      return;
    }
    listHolder.innerHTML = current
      .map(
        (q) => `
      <div class="q-item" data-id="${esc(q.id)}">
        <div class="row spread">
          <div class="row" style="gap:0.4rem">
            <span class="badge badge-type">${TYPE_LABEL[q.type] || q.type}</span>
            <span class="badge badge-${esc(q.difficulty)}">${DIFF_LABEL[q.difficulty] || esc(q.difficulty)}</span>
            <span class="badge badge-src">${esc(q.subject)} · ${esc(q.topic)}</span>
            <span class="badge badge-src">${esc(q.source)}</span>
          </div>
          <div class="row">
            <a class="btn btn-ghost" href="#/build?id=${encodeURIComponent(q.id)}">✏️ Edit</a>
            <button class="btn btn-ghost btn-danger" data-delete>🗑</button>
          </div>
        </div>
        <div class="q-text">${esc(q.question)}</div>
        ${
          q.type === 'mcq' || q.type === 'truefalse'
            ? `<div class="muted small">${q.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${esc(o)}`).join(' &nbsp; ')}</div>`
            : ''
        }
        <div class="q-answer">✓ ${esc(answerSummary(q))}</div>
      </div>`
      )
      .join('');

    listHolder.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.closest('.q-item').dataset.id;
        if (!confirm('Delete this question?')) return;
        try {
          await api.deleteQuestion(id);
          toast('Question deleted', 'success');
          await refreshMeta();
          refresh();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  fSubject.addEventListener('change', () => {
    refreshTopics();
    refresh();
  });
  fTopic.addEventListener('change', refresh);
  fDifficulty.addEventListener('change', refresh);
  let searchTimer = null;
  fSearch.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refresh, 250);
  });

  view.querySelector('#drill-filtered').addEventListener('click', () => {
    if (!current.length) {
      toast('No questions to drill with these filters', 'error');
      return;
    }
    const label = [fSubject.value || 'All subjects', fTopic.value].filter(Boolean).join(' · ');
    startDrill(shuffle(current), { timerSeconds: 30, label });
  });

  refreshTopics();
  refresh();

  return () => clearTimeout(searchTimer);
}
