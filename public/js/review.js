import { api } from './api.js';
import { esc, toast } from './util.js';

// Review UI for candidate questions (from PDF extraction or AI generation).
// The teacher fixes anything wrong, unticks unwanted items, then saves the
// batch to the bank.

function blank(v) {
  return v == null ? '' : v;
}

export function mountReview(container, candidates, opts = {}) {
  const defaults = opts.defaults || {};
  const items = candidates.map((c) => ({
    include: true,
    type: ['mcq', 'truefalse', 'short'].includes(c.type) ? c.type : 'mcq',
    question: blank(c.question),
    options: Array.isArray(c.options) ? c.options.map(blank) : [],
    answerIndex: Number.isInteger(c.answerIndex) ? c.answerIndex : null,
    answer: blank(c.answer),
    explanation: blank(c.explanation),
    difficulty: ['easy', 'medium', 'hard'].includes(c.difficulty) ? c.difficulty : '',
    topic: blank(c.topic),
  }));

  function itemValid(item) {
    if (!item.question.trim()) return false;
    if (item.type === 'mcq') {
      const opts2 = item.options.map((o) => o.trim()).filter(Boolean);
      return (
        opts2.length >= 2 &&
        opts2.length <= 8 &&
        item.answerIndex != null &&
        item.answerIndex < item.options.length &&
        item.options[item.answerIndex] &&
        item.options[item.answerIndex].trim() !== ''
      );
    }
    if (item.type === 'truefalse') return item.answerIndex === 0 || item.answerIndex === 1;
    return item.answer.trim() !== '';
  }

  // Recompute the save gate and counters in place (without a full re-render,
  // which would steal focus from the field being typed in).
  function refreshValidity() {
    const included = items.filter((i) => i.include);
    const invalid = included.filter((i) => !itemValid(i)).length;
    const save = container.querySelector('#rv-save');
    if (save) save.disabled = !included.length || invalid > 0;
    const counter = container.querySelector('#rv-count');
    if (counter) {
      counter.innerHTML = `${included.length} of ${items.length} selected${
        invalid ? ` — <span class="needs-answer">${invalid} still need a correct answer</span>` : ''
      }`;
    }
  }

  function render() {
    const included = items.filter((i) => i.include);
    const invalidCount = included.filter((i) => !itemValid(i)).length;

    container.innerHTML = `
      <div class="card">
        <h2 style="margin-top:0">Review before saving</h2>
        <div class="grid-2">
          <label class="field"><span>Subject for this batch</span>
            <input type="text" id="rv-subject" value="${esc(defaults.subject || '')}" placeholder="e.g. Math" list="subject-list" />
          </label>
          <label class="field"><span>Default topic (items without one)</span>
            <input type="text" id="rv-topic" value="${esc(defaults.topic || '')}" placeholder="e.g. Fractions" />
          </label>
        </div>
        <div class="grid-2">
          <label class="field"><span>Difficulty</span>
            <select id="rv-difficulty">
              <option value="">Keep per-question</option>
              <option value="easy">Set all to Easy</option>
              <option value="medium">Set all to Medium</option>
              <option value="hard">Set all to Hard</option>
            </select>
          </label>
          <div class="field" style="display:flex;align-items:flex-end">
            <div class="muted" id="rv-count">${included.length} of ${items.length} selected${
              invalidCount ? ` — <span class="needs-answer">${invalidCount} still need a correct answer</span>` : ''
            }</div>
          </div>
        </div>
      </div>
      <div id="rv-items"></div>
      <div class="row" style="margin: 1.2rem 0 2rem">
        <button class="btn btn-primary btn-big" id="rv-save" ${!included.length || invalidCount ? 'disabled' : ''}>
          💾 Save ${included.length} question${included.length === 1 ? '' : 's'} to bank
        </button>
      </div>
    `;

    const holder = container.querySelector('#rv-items');
    items.forEach((item, idx) => holder.appendChild(renderItem(item, idx)));

    container.querySelector('#rv-save').addEventListener('click', save);
    container.querySelector('#rv-subject').addEventListener('change', (e) => {
      defaults.subject = e.target.value;
    });
    container.querySelector('#rv-topic').addEventListener('change', (e) => {
      defaults.topic = e.target.value;
    });
    container.querySelector('#rv-difficulty').addEventListener('change', (e) => {
      defaults.difficultyOverride = e.target.value;
    });
    if (defaults.difficultyOverride) {
      container.querySelector('#rv-difficulty').value = defaults.difficultyOverride;
    }
  }

  function renderItem(item, idx) {
    const node = document.createElement('div');
    node.className = `rev-item ${item.include ? '' : 'excluded'} ${item.include && !itemValid(item) ? 'invalid' : ''}`;

    let body = '';
    if (item.type === 'mcq') {
      body = `
        ${item.options
          .map(
            (opt, oi) => `
          <div class="opt-row">
            <input type="radio" name="ans-${idx}" data-oi="${oi}" ${item.answerIndex === oi ? 'checked' : ''} title="Mark correct" />
            <span class="opt-letter">${String.fromCharCode(65 + oi)}</span>
            <input type="text" data-opt="${oi}" value="${esc(opt)}" />
            <button class="btn btn-ghost" data-del-opt="${oi}" title="Remove option">✕</button>
          </div>`
          )
          .join('')}
        <div class="row" style="margin-top:0.6rem">
          ${item.options.length < 8 ? '<button class="btn btn-ghost small" data-add-opt>+ Add option</button>' : ''}
          ${item.answerIndex == null ? '<span class="needs-answer">Select the correct option</span>' : ''}
          ${item.options.filter((o) => o.trim()).length > 8 ? '<span class="needs-answer">Too many options — remove some (max 8)</span>' : ''}
        </div>`;
    } else if (item.type === 'truefalse') {
      body = `
        <div class="row" style="margin-top:0.5rem">
          <label class="chip ${item.answerIndex === 0 ? 'on' : ''}"><input type="radio" name="ans-${idx}" data-tf="0" ${item.answerIndex === 0 ? 'checked' : ''} style="display:none" />True</label>
          <label class="chip ${item.answerIndex === 1 ? 'on' : ''}"><input type="radio" name="ans-${idx}" data-tf="1" ${item.answerIndex === 1 ? 'checked' : ''} style="display:none" />False</label>
          ${item.answerIndex == null ? '<span class="needs-answer">Select the answer</span>' : ''}
        </div>`;
    } else {
      body = `
        <label class="field" style="margin-top:0.5rem"><span>Answer</span>
          <input type="text" data-answer value="${esc(item.answer)}" placeholder="Expected answer" />
        </label>
        ${!item.answer.trim() ? '<span class="needs-answer">Enter the answer</span>' : ''}`;
    }

    node.innerHTML = `
      <div class="row spread">
        <label class="row" style="gap:0.5rem;cursor:pointer">
          <input type="checkbox" data-include ${item.include ? 'checked' : ''} style="width:1.3rem;height:1.3rem" />
          <b>#${idx + 1}</b>
        </label>
        <div class="row">
          <select data-type style="width:auto">
            <option value="mcq" ${item.type === 'mcq' ? 'selected' : ''}>Multiple choice</option>
            <option value="truefalse" ${item.type === 'truefalse' ? 'selected' : ''}>True / False</option>
            <option value="short" ${item.type === 'short' ? 'selected' : ''}>Short answer</option>
          </select>
          <select data-diff style="width:auto">
            <option value="">Difficulty…</option>
            <option value="easy" ${item.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
            <option value="medium" ${item.difficulty === 'medium' ? 'selected' : ''}>Medium</option>
            <option value="hard" ${item.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
          </select>
          <input type="text" data-topic value="${esc(item.topic)}" placeholder="Topic" style="width:9rem" />
        </div>
      </div>
      <textarea class="q-edit" data-question>${esc(item.question)}</textarea>
      ${body}
      <label class="field" style="margin-top:0.6rem"><span>Explanation (optional)</span>
        <input type="text" data-explanation value="${esc(item.explanation)}" placeholder="Shown after the answer is revealed" />
      </label>
    `;

    // Wire events. Full re-render on structural changes keeps state simple.
    node.querySelector('[data-include]').addEventListener('change', (e) => {
      item.include = e.target.checked;
      render();
    });
    node.querySelector('[data-type]').addEventListener('change', (e) => {
      item.type = e.target.value;
      if (item.type === 'truefalse') item.answerIndex = null;
      if (item.type === 'mcq' && item.options.length < 2) {
        item.options = ['', '', '', ''];
        item.answerIndex = null;
      }
      render();
    });
    node.querySelector('[data-diff]').addEventListener('change', (e) => {
      item.difficulty = e.target.value;
    });
    node.querySelector('[data-topic]').addEventListener('change', (e) => {
      item.topic = e.target.value;
    });
    // Text edits refresh validity in place; a full render() here would steal
    // focus mid-typing (and, on blur-triggered events, eat the next click).
    const liveRefresh = () => {
      node.classList.toggle('invalid', item.include && !itemValid(item));
      refreshValidity();
    };
    node.querySelector('[data-question]').addEventListener('input', (e) => {
      item.question = e.target.value;
      liveRefresh();
    });
    const explanationInput = node.querySelector('[data-explanation]');
    explanationInput.addEventListener('change', (e) => {
      item.explanation = e.target.value;
    });
    const answerInput = node.querySelector('[data-answer]');
    if (answerInput) {
      answerInput.addEventListener('input', (e) => {
        item.answer = e.target.value;
        liveRefresh();
      });
    }
    node.querySelectorAll('[data-opt]').forEach((input) => {
      input.addEventListener('input', (e) => {
        item.options[Number(input.dataset.opt)] = e.target.value;
        liveRefresh();
      });
    });
    node.querySelectorAll(`input[name="ans-${idx}"]`).forEach((radio) => {
      radio.addEventListener('change', () => {
        item.answerIndex = Number(radio.dataset.oi ?? radio.dataset.tf);
        render();
      });
    });
    node.querySelectorAll('[data-del-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const oi = Number(btn.dataset.delOpt);
        item.options.splice(oi, 1);
        if (item.answerIndex === oi) item.answerIndex = null;
        else if (item.answerIndex != null && item.answerIndex > oi) item.answerIndex -= 1;
        render();
      });
    });
    const addOpt = node.querySelector('[data-add-opt]');
    if (addOpt) {
      addOpt.addEventListener('click', () => {
        item.options.push('');
        render();
      });
    }

    return node;
  }

  async function save() {
    // Re-check validity at save time: live edits may have invalidated items
    // without a full re-render.
    if (items.some((i) => i.include && !itemValid(i))) {
      toast('Some selected questions still need fixing', 'error');
      render();
      return;
    }
    const btn = container.querySelector('#rv-save');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving…';

    const subject = (container.querySelector('#rv-subject').value || '').trim() || 'General';
    const defaultTopic = (container.querySelector('#rv-topic').value || '').trim();
    const diffOverride = container.querySelector('#rv-difficulty').value;

    const payload = items
      .filter((i) => i.include)
      .map((i) => ({
        type: i.type,
        question: i.question,
        options: i.type === 'mcq' ? i.options.map((o) => o.trim()).filter(Boolean) : undefined,
        answerIndex:
          i.type === 'mcq'
            ? recomputeAnswerIndex(i)
            : i.type === 'truefalse'
              ? i.answerIndex
              : undefined,
        answer: i.type === 'short' ? i.answer : undefined,
        explanation: i.explanation || undefined,
        subject,
        topic: i.topic.trim() || defaultTopic || 'General',
        difficulty: diffOverride || i.difficulty || 'medium',
        source: opts.source || 'manual',
      }));

    try {
      const result = await api.addQuestions(payload);
      if (result.errors && result.errors.length) {
        toast(
          `Saved ${result.saved.length}, but ${result.errors.length} failed: ${result.errors[0].error}`,
          'error'
        );
        // Keep the failed items on screen for fixing (error indexes refer to
        // the included-items payload order); drop the ones that saved.
        const included = items.filter((i) => i.include);
        const failed = new Set(result.errors.map((e) => included[e.index]).filter(Boolean));
        for (let i = items.length - 1; i >= 0; i--) {
          if (items[i].include && !failed.has(items[i])) items.splice(i, 1);
        }
        render();
      } else {
        toast(`Saved ${result.saved.length} question${result.saved.length === 1 ? '' : 's'} to the bank`, 'success');
        if (opts.onSaved) opts.onSaved(result);
      }
    } catch (err) {
      toast(err.message, 'error');
      render();
    }
  }

  // Empty options were filtered from the payload, so the answer index must be
  // remapped to the filtered array.
  function recomputeAnswerIndex(item) {
    if (item.answerIndex == null) return undefined;
    let idx = 0;
    for (let i = 0; i < item.options.length; i++) {
      const isEmpty = item.options[i].trim() === '';
      if (i === item.answerIndex) return isEmpty ? undefined : idx;
      if (!isEmpty) idx += 1;
    }
    return undefined;
  }

  render();
}
