import { api } from '../api.js';
import { esc, toast } from '../util.js';

export async function renderBuilder(view, params) {
  const editId = params.get('id');
  let editing = null;

  if (editId) {
    const { questions } = await api.questions();
    editing = questions.find((q) => q.id === editId) || null;
    if (!editing) {
      toast('Question not found', 'error');
      location.hash = '#/bank';
      return;
    }
  }

  const meta = await api.meta();
  const q = editing || {
    type: 'mcq',
    question: '',
    options: ['', '', '', ''],
    answerIndex: null,
    answer: '',
    explanation: '',
    subject: '',
    topic: '',
    difficulty: 'medium',
  };
  const state = {
    type: q.type,
    question: q.question,
    options: q.options && q.options.length ? q.options.slice() : ['', '', '', ''],
    answerIndex: q.answerIndex,
    answer: q.answer || '',
  };

  view.innerHTML = `
    <h1>${editing ? 'Edit question' : 'Write a question'}</h1>
    <p class="subtitle">${editing ? 'Update and save — changes apply immediately.' : 'Add a single question to the bank.'}</p>

    <div class="card">
      <div class="grid-2">
        <label class="field"><span>Type</span>
          <select id="b-type">
            <option value="mcq">Multiple choice</option>
            <option value="truefalse">True / False</option>
            <option value="short">Short answer</option>
          </select>
        </label>
        <label class="field"><span>Difficulty</span>
          <select id="b-difficulty">
            <option value="easy">Easy (1 pt)</option>
            <option value="medium">Medium (2 pts)</option>
            <option value="hard">Hard (3 pts)</option>
          </select>
        </label>
      </div>
      <label class="field"><span>Question</span>
        <textarea id="b-question" rows="3" placeholder="Type the question as it should appear on the screen…">${esc(state.question)}</textarea>
      </label>
      <div id="b-answers"></div>
      <label class="field"><span>Explanation (optional)</span>
        <input type="text" id="b-explanation" value="${esc(q.explanation || '')}" placeholder="Shown after the answer is revealed" />
      </label>
      <div class="grid-2">
        <label class="field"><span>Subject</span>
          <input type="text" id="b-subject" value="${esc(q.subject)}" placeholder="e.g. Math" list="subject-list" />
        </label>
        <label class="field"><span>Topic</span>
          <input type="text" id="b-topic" value="${esc(q.topic)}" placeholder="e.g. Fractions" />
        </label>
      </div>
      <div class="row spread">
        <a class="btn btn-ghost" href="#/bank">Cancel</a>
        <button class="btn btn-primary btn-big" id="b-save">💾 ${editing ? 'Save changes' : 'Add to bank'}</button>
      </div>
    </div>
    <datalist id="subject-list">
      ${Object.keys(meta.subjects)
        .sort()
        .map((s) => `<option value="${esc(s)}"></option>`)
        .join('')}
    </datalist>
  `;

  view.querySelector('#b-type').value = state.type;
  view.querySelector('#b-difficulty').value = q.difficulty || 'medium';

  const answersHolder = view.querySelector('#b-answers');

  function renderAnswers() {
    if (state.type === 'mcq') {
      answersHolder.innerHTML = `
        <div class="field"><span class="muted small" style="font-weight:600">Options — tick the correct one</span>
          ${state.options
            .map(
              (opt, i) => `
            <div class="opt-row">
              <input type="radio" name="b-ans" data-oi="${i}" ${state.answerIndex === i ? 'checked' : ''} />
              <span class="opt-letter">${String.fromCharCode(65 + i)}</span>
              <input type="text" data-opt="${i}" value="${esc(opt)}" placeholder="Option ${String.fromCharCode(65 + i)}" />
              ${state.options.length > 2 ? `<button class="btn btn-ghost" data-del-opt="${i}">✕</button>` : ''}
            </div>`
            )
            .join('')}
          <div class="row" style="margin-top:0.6rem">
            ${state.options.length < 8 ? '<button class="btn btn-ghost" id="b-add-opt">+ Add option</button>' : ''}
          </div>
        </div>`;
    } else if (state.type === 'truefalse') {
      answersHolder.innerHTML = `
        <div class="field"><span class="muted small" style="font-weight:600">Correct answer</span>
          <div class="row" style="margin-top:0.4rem">
            <label class="chip ${state.answerIndex === 0 ? 'on' : ''}" data-tf="0">True</label>
            <label class="chip ${state.answerIndex === 1 ? 'on' : ''}" data-tf="1">False</label>
          </div>
        </div>`;
    } else {
      answersHolder.innerHTML = `
        <label class="field"><span>Answer</span>
          <input type="text" id="b-short-answer" value="${esc(state.answer)}" placeholder="Expected answer" />
        </label>`;
    }

    answersHolder.querySelectorAll('[data-opt]').forEach((input) => {
      input.addEventListener('input', () => {
        state.options[Number(input.dataset.opt)] = input.value;
      });
    });
    answersHolder.querySelectorAll('input[name="b-ans"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        state.answerIndex = Number(radio.dataset.oi);
      });
    });
    answersHolder.querySelectorAll('[data-del-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const oi = Number(btn.dataset.delOpt);
        state.options.splice(oi, 1);
        if (state.answerIndex === oi) state.answerIndex = null;
        else if (state.answerIndex != null && state.answerIndex > oi) state.answerIndex -= 1;
        renderAnswers();
      });
    });
    const addBtn = answersHolder.querySelector('#b-add-opt');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        state.options.push('');
        renderAnswers();
      });
    }
    answersHolder.querySelectorAll('[data-tf]').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.answerIndex = Number(chip.dataset.tf);
        renderAnswers();
      });
    });
    const shortInput = answersHolder.querySelector('#b-short-answer');
    if (shortInput) {
      shortInput.addEventListener('input', () => {
        state.answer = shortInput.value;
      });
    }
  }

  view.querySelector('#b-type').addEventListener('change', (e) => {
    state.type = e.target.value;
    // Any type change invalidates the previous answer selection — otherwise a
    // leftover True/False index silently pre-marks option A or B as correct.
    state.answerIndex = null;
    renderAnswers();
  });

  view.querySelector('#b-save').addEventListener('click', async () => {
    // Client-side answer checks so the teacher gets an immediate, specific
    // message instead of a server validation round-trip.
    if (state.type === 'truefalse' && state.answerIndex !== 0 && state.answerIndex !== 1) {
      toast('Select True or False as the answer', 'error');
      return;
    }
    if (state.type === 'mcq' && remappedAnswerIndex() === undefined) {
      toast('Tick the correct option', 'error');
      return;
    }
    if (state.type === 'short' && !state.answer.trim()) {
      toast('Enter the answer', 'error');
      return;
    }
    const payload = {
      type: state.type,
      question: view.querySelector('#b-question').value,
      options: state.type === 'mcq' ? state.options.map((o) => o.trim()).filter(Boolean) : undefined,
      answerIndex: state.type !== 'short' ? remappedAnswerIndex() : undefined,
      answer: state.type === 'short' ? state.answer : undefined,
      explanation: view.querySelector('#b-explanation').value || undefined,
      subject: view.querySelector('#b-subject').value,
      topic: view.querySelector('#b-topic').value,
      difficulty: view.querySelector('#b-difficulty').value,
    };
    const btn = view.querySelector('#b-save');
    btn.disabled = true;
    try {
      if (editing) {
        await api.updateQuestion(editing.id, payload);
        toast('Question updated', 'success');
        location.hash = '#/bank';
      } else {
        const result = await api.addQuestions([payload]);
        if (result.errors && result.errors.length) {
          throw new Error(result.errors[0].error);
        }
        toast('Question added to the bank', 'success');
        // Reset for the next one, keeping subject/topic/difficulty.
        state.question = '';
        state.options = ['', '', '', ''];
        state.answerIndex = null;
        state.answer = '';
        view.querySelector('#b-question').value = '';
        view.querySelector('#b-explanation').value = '';
        renderAnswers();
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  function remappedAnswerIndex() {
    if (state.type === 'truefalse') return state.answerIndex;
    if (state.answerIndex == null) return undefined;
    let idx = 0;
    for (let i = 0; i < state.options.length; i++) {
      const isEmpty = state.options[i].trim() === '';
      if (i === state.answerIndex) return isEmpty ? undefined : idx;
      if (!isEmpty) idx += 1;
    }
    return undefined;
  }

  renderAnswers();
}
