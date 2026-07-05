import { api } from '../api.js';
import { esc, toast, shuffle } from '../util.js';
import { startDrill } from './player.js';

export async function renderHome(view) {
  const meta = await api.meta();
  const subjects = Object.keys(meta.subjects).sort();

  view.innerHTML = `
    <h1>Start a drill</h1>
    <p class="subtitle">Pick what to practice, put it on the big screen, and quiz the class.</p>

    <div class="card">
      <div class="grid-2">
        <label class="field">
          <span>Subject</span>
          <select id="drill-subject">
            <option value="">All subjects</option>
            ${subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>Difficulty</span>
          <select id="drill-difficulty">
            <option value="">Any difficulty</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </label>
      </div>
      <div class="field">
        <span class="muted small" style="font-weight:600">Topics</span>
        <div class="row" id="topic-chips" style="margin-top:0.4rem">
          <span class="muted">All topics</span>
        </div>
      </div>
      <div class="grid-2">
        <label class="field">
          <span>Number of questions</span>
          <select id="drill-count">
            <option value="5">5 questions</option>
            <option value="10" selected>10 questions</option>
            <option value="15">15 questions</option>
            <option value="20">20 questions</option>
            <option value="0">All matching</option>
          </select>
        </label>
        <label class="field">
          <span>Timer per question</span>
          <select id="drill-timer">
            <option value="0">No timer</option>
            <option value="15">15 seconds</option>
            <option value="30" selected>30 seconds</option>
            <option value="45">45 seconds</option>
            <option value="60">60 seconds</option>
            <option value="90">90 seconds</option>
          </select>
        </label>
      </div>
      <div class="row spread">
        <label class="row" style="gap:0.5rem; cursor:pointer">
          <input type="checkbox" id="drill-shuffle" checked style="width:1.3rem;height:1.3rem" />
          Shuffle question order
        </label>
        <button class="btn btn-primary btn-big" id="start-btn">▶ Start drill</button>
      </div>
      <div class="muted small" id="match-count" style="margin-top:0.6rem"></div>
    </div>

    <div class="stat-tiles">
      <div class="stat-tile"><div class="num">${meta.total}</div><div class="lbl">questions in bank</div></div>
      <div class="stat-tile"><div class="num">${subjects.length}</div><div class="lbl">subjects</div></div>
    </div>

    <h2>Add more questions</h2>
    <div class="row">
      <a class="btn" href="#/import">📄 Import from PDF</a>
      <a class="btn" href="#/generate">✨ Generate with AI</a>
      <a class="btn" href="#/build">✏️ Write your own</a>
    </div>
  `;

  const subjectSel = view.querySelector('#drill-subject');
  const diffSel = view.querySelector('#drill-difficulty');
  const chipsHolder = view.querySelector('#topic-chips');
  const matchCount = view.querySelector('#match-count');
  const selectedTopics = new Set();

  function renderTopicChips() {
    const subject = subjectSel.value;
    selectedTopics.clear();
    if (!subject) {
      chipsHolder.innerHTML = '<span class="muted">All topics</span>';
      return;
    }
    const topics = Object.keys(meta.subjects[subject] || {}).sort();
    chipsHolder.innerHTML = topics
      .map(
        (t) =>
          `<button type="button" class="chip" data-topic="${esc(t)}">${esc(t)} <span class="muted">${meta.subjects[subject][t]}</span></button>`
      )
      .join('');
    chipsHolder.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const t = chip.dataset.topic;
        if (selectedTopics.has(t)) selectedTopics.delete(t);
        else selectedTopics.add(t);
        chip.classList.toggle('on');
        updateCount();
      });
    });
  }

  async function fetchMatching() {
    const filters = {
      subject: subjectSel.value,
      difficulty: diffSel.value,
      topic: [...selectedTopics].join('|'),
    };
    const { questions } = await api.questions(filters);
    return questions;
  }

  async function updateCount() {
    try {
      const questions = await fetchMatching();
      matchCount.textContent = `${questions.length} question${questions.length === 1 ? '' : 's'} match the current filters.`;
    } catch {}
  }

  subjectSel.addEventListener('change', () => {
    renderTopicChips();
    updateCount();
  });
  diffSel.addEventListener('change', updateCount);

  view.querySelector('#start-btn').addEventListener('click', async () => {
    try {
      let questions = await fetchMatching();
      if (!questions.length) {
        toast('No questions match those filters — add some first!', 'error');
        return;
      }
      const wantShuffle = view.querySelector('#drill-shuffle').checked;
      if (wantShuffle) questions = shuffle(questions);
      const count = parseInt(view.querySelector('#drill-count').value, 10);
      if (count > 0) questions = questions.slice(0, count);
      const timer = parseInt(view.querySelector('#drill-timer').value, 10);
      const labelParts = [subjectSel.value || 'All subjects'];
      if (selectedTopics.size) labelParts.push([...selectedTopics].join(', '));
      startDrill(questions, { timerSeconds: timer, label: labelParts.join(' · ') });
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  renderTopicChips();
  updateCount();
}
