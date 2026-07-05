import { api } from '../api.js';
import { esc, toast } from '../util.js';
import { mountReview } from '../review.js';
import { appConfig } from '../main.js';

export async function renderGenerate(view) {
  if (!appConfig.aiEnabled) {
    view.innerHTML = `
      <h1>Generate questions with AI</h1>
      <div class="card">
        <h2 style="margin-top:0">⚡ Not configured yet</h2>
        <p class="muted">AI generation uses the Anthropic API. To enable it, restart the server with
        your API key in the environment:</p>
        <pre style="background:var(--panel-2);padding:1rem;border-radius:12px;overflow-x:auto">ANTHROPIC_API_KEY=sk-ant-... npm start</pre>
        <p class="muted">Get a key from <b>console.anthropic.com</b>. Once set, this page lets you turn
        any pasted material or PDF text into ready-made drill questions.</p>
        <a class="btn" href="#/import">📄 Import from PDF instead</a>
      </div>
    `;
    return;
  }

  let pendingSource = '';
  try {
    pendingSource = sessionStorage.getItem('gen-source') || '';
    sessionStorage.removeItem('gen-source');
  } catch {}

  view.innerHTML = `
    <h1>Generate questions with AI</h1>
    <p class="subtitle">Describe what you want — or paste source material (notes, a chapter, imported PDF
    text) — and get ready-to-review drill questions.</p>

    <div class="card">
      <div class="grid-2">
        <label class="field"><span>Subject</span>
          <input type="text" id="gen-subject" placeholder="e.g. Math" list="subject-list" />
        </label>
        <label class="field"><span>Topic</span>
          <input type="text" id="gen-topic" placeholder="e.g. Fractions, Grade 5" />
        </label>
      </div>
      <div class="grid-2">
        <label class="field"><span>How many questions</span>
          <select id="gen-count">
            <option value="5">5</option>
            <option value="10" selected>10</option>
            <option value="15">15</option>
            <option value="20">20</option>
          </select>
        </label>
        <label class="field"><span>Difficulty</span>
          <select id="gen-difficulty">
            <option value="mixed" selected>Mixed</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </label>
      </div>
      <div class="field">
        <span class="muted small" style="font-weight:600">Question types</span>
        <div class="row" style="margin-top:0.4rem">
          <label class="chip on"><input type="checkbox" id="type-mcq" checked style="display:none" />Multiple choice</label>
          <label class="chip"><input type="checkbox" id="type-truefalse" style="display:none" />True / False</label>
          <label class="chip"><input type="checkbox" id="type-short" style="display:none" />Short answer</label>
        </div>
      </div>
      <label class="field"><span>Extra instructions (optional)</span>
        <input type="text" id="gen-instructions" placeholder="e.g. focus on word problems, use Indian rupees in money questions" />
      </label>
      <label class="field"><span>Source material (optional — questions will be based only on this)</span>
        <textarea id="gen-source" rows="8" placeholder="Paste notes, a textbook chapter, or imported PDF text here…">${esc(pendingSource)}</textarea>
      </label>
      <div class="row spread">
        <span class="muted small" id="src-count"></span>
        <button class="btn btn-primary btn-big" id="gen-btn">✨ Generate</button>
      </div>
    </div>

    <div id="gen-status"></div>
    <div id="review-holder"></div>
    <datalist id="subject-list"></datalist>
  `;

  populateSubjects(view);

  // Chip toggle behavior for type checkboxes.
  view.querySelectorAll('.chip input[type="checkbox"]').forEach((cb) => {
    cb.parentElement.addEventListener('click', (e) => {
      e.preventDefault();
      cb.checked = !cb.checked;
      cb.parentElement.classList.toggle('on', cb.checked);
    });
  });

  const srcArea = view.querySelector('#gen-source');
  const srcCount = view.querySelector('#src-count');
  const updateCount = () => {
    const len = srcArea.value.length;
    srcCount.textContent = len ? `${len.toLocaleString()} characters of source material` : '';
  };
  srcArea.addEventListener('input', updateCount);
  updateCount();

  if (pendingSource) {
    toast('Imported text loaded as source material', 'success');
  }

  view.querySelector('#gen-btn').addEventListener('click', async () => {
    const types = [];
    if (view.querySelector('#type-mcq').checked) types.push('mcq');
    if (view.querySelector('#type-truefalse').checked) types.push('truefalse');
    if (view.querySelector('#type-short').checked) types.push('short');
    if (!types.length) {
      toast('Pick at least one question type', 'error');
      return;
    }
    const subject = view.querySelector('#gen-subject').value.trim();
    const topic = view.querySelector('#gen-topic').value.trim();
    // Cap well under the server's JSON body limit; the server truncates to its
    // own max and reports it, so oversized pastes degrade gracefully.
    const source = srcArea.value.trim().slice(0, 200000);
    if (!subject && !topic && !source) {
      toast('Give the AI something to work with — a subject, topic, or source material', 'error');
      return;
    }

    const btn = view.querySelector('#gen-btn');
    const status = view.querySelector('#gen-status');
    btn.disabled = true;
    status.innerHTML = `<div class="card"><span class="spinner"></span> Generating questions…
      <span class="muted">this usually takes 30–90 seconds</span></div>`;
    view.querySelector('#review-holder').innerHTML = '';

    try {
      const result = await api.generate({
        subject,
        topic,
        count: parseInt(view.querySelector('#gen-count').value, 10),
        difficulty: view.querySelector('#gen-difficulty').value,
        types,
        source,
        instructions: view.querySelector('#gen-instructions').value.trim(),
      });
      if (!status.isConnected) {
        // Teacher navigated away during the long generation.
        toast(
          `AI generated ${result.candidates.length} questions, but you left the Generate page — go back and generate again.`,
          'error'
        );
        return;
      }
      status.innerHTML = `<div class="card"><b>Generated ${result.candidates.length} questions.</b>
        ${result.truncated ? '<div class="muted">Note: the source material was very long and was truncated.</div>' : ''}
        <div class="muted">Review below, then save the ones you like.</div></div>`;
      mountReview(view.querySelector('#review-holder'), result.candidates, {
        source: 'ai',
        defaults: { subject, topic },
        onSaved: () => {
          location.hash = '#/bank';
        },
      });
    } catch (err) {
      if (status.isConnected) status.innerHTML = '';
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

async function populateSubjects(view) {
  try {
    const meta = await api.meta();
    const list = view.querySelector('#subject-list');
    if (list) {
      list.innerHTML = Object.keys(meta.subjects)
        .sort()
        .map((s) => `<option value="${esc(s)}"></option>`)
        .join('');
    }
  } catch {}
}
