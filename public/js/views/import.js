import { api } from '../api.js';
import { esc, toast } from '../util.js';
import { mountReview } from '../review.js';
import { appConfig } from '../main.js';

let lastImportedText = '';

export async function renderImport(view) {
  view.innerHTML = `
    <h1>Import questions from a PDF</h1>
    <p class="subtitle">Upload a worksheet or question paper. The portal pulls out numbered questions,
    options, and answer keys automatically — you review and fix anything before saving.</p>

    <div class="row" style="margin-bottom:1rem">
      <button class="btn chip on" id="tab-pdf">📄 PDF file</button>
      <button class="btn chip" id="tab-paste">📋 Paste text</button>
    </div>

    <div id="pane-pdf">
      <div class="dropzone" id="dropzone" tabindex="0">
        <div class="big-icon">📄</div>
        <div style="font-size:1.15rem;font-weight:700;margin:0.5rem 0">Drop a PDF here or click to choose</div>
        <div class="muted">Works best with typed question papers (not scanned images). Max 30 MB.</div>
        <input type="file" id="file-input" accept="application/pdf,.pdf" style="display:none" />
      </div>
    </div>

    <div id="pane-paste" style="display:none">
      <div class="card">
        <label class="field"><span>Paste questions</span>
          <textarea id="paste-text" rows="10" placeholder="1. What is 2 + 2?
A) 3
B) 4
C) 5
Answer: B

2. True or false: The sun is a star.
Answer: True"></textarea>
        </label>
        <button class="btn btn-primary" id="extract-btn">Extract questions</button>
      </div>
    </div>

    <div id="import-status"></div>
    <div id="review-holder"></div>
    <datalist id="subject-list"></datalist>
  `;

  populateSubjects(view);

  const panePdf = view.querySelector('#pane-pdf');
  const panePaste = view.querySelector('#pane-paste');
  const tabPdf = view.querySelector('#tab-pdf');
  const tabPaste = view.querySelector('#tab-paste');

  function switchTab(pdf) {
    panePdf.style.display = pdf ? '' : 'none';
    panePaste.style.display = pdf ? 'none' : '';
    tabPdf.classList.toggle('on', pdf);
    tabPaste.classList.toggle('on', !pdf);
  }
  tabPdf.addEventListener('click', () => switchTab(true));
  tabPaste.addEventListener('click', () => switchTab(false));

  const dropzone = view.querySelector('#dropzone');
  const fileInput = view.querySelector('#file-input');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') fileInput.click();
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag');
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) handleFile(fileInput.files[0]);
  });

  // Captured once so the async handlers can detect that the teacher navigated
  // away while a parse was in flight (the router detaches this view's DOM).
  const statusEl = view.querySelector('#import-status');

  view.querySelector('#extract-btn').addEventListener('click', async () => {
    const text = view.querySelector('#paste-text').value;
    if (!text.trim()) {
      toast('Paste some text first', 'error');
      return;
    }
    setStatus('<span class="spinner"></span> Extracting…');
    try {
      const result = await api.importText(text);
      if (!statusEl.isConnected) return; // view was torn down mid-request
      showResult(result, view);
    } catch (err) {
      if (!statusEl.isConnected) return;
      setStatus('');
      toast(err.message, 'error');
    }
  });

  async function handleFile(file) {
    if (!/pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      toast('Please choose a PDF file', 'error');
      return;
    }
    setStatus(`<span class="spinner"></span> Reading <b>${esc(file.name)}</b>…`);
    try {
      const result = await api.importPdf(file);
      if (!statusEl.isConnected) {
        toast('PDF finished importing, but you left the page — open Import again to redo it.', 'error');
        return;
      }
      showResult(result, view, file.name);
    } catch (err) {
      if (!statusEl.isConnected) return;
      setStatus('');
      toast(err.message, 'error');
    }
  }

  function setStatus(html) {
    statusEl.innerHTML = html ? `<div class="card">${html}</div>` : '';
  }

  function showResult(result, viewEl, fileName) {
    lastImportedText = result.text || '';
    const candidates = result.candidates || [];
    const holder = viewEl.querySelector('#review-holder');
    holder.innerHTML = '';

    const aiButton = appConfig.aiEnabled
      ? `<button class="btn" id="to-ai">✨ Generate questions from this text with AI instead</button>`
      : '';

    if (!candidates.length) {
      setStatus(`
        <b>No ready-made questions found${fileName ? ` in ${esc(fileName)}` : ''}.</b>
        <div class="muted" style="margin:0.5rem 0 1rem">The text didn't contain numbered questions the
        portal could recognize. ${appConfig.aiEnabled ? 'You can still turn this material into fresh questions with AI.' : 'Enable AI generation (set ANTHROPIC_API_KEY) to turn raw material into questions automatically.'}</div>
        <div class="row">${aiButton}</div>
      `);
    } else {
      setStatus(`
        <b>Found ${candidates.length} candidate question${candidates.length === 1 ? '' : 's'}${fileName ? ` in ${esc(fileName)}` : ''}${result.pages ? ` (${result.pages} pages)` : ''}.</b>
        <div class="muted" style="margin:0.5rem 0 1rem">Check each one below — fix wording, set missing answers, untick anything you don't want.</div>
        <div class="row">${aiButton}</div>
      `);
      mountReview(holder, candidates, {
        source: fileName ? 'pdf' : 'text',
        defaults: {},
        onSaved: () => {
          location.hash = '#/bank';
        },
      });
    }

    const toAi = viewEl.querySelector('#to-ai');
    if (toAi) {
      toAi.addEventListener('click', () => {
        try {
          sessionStorage.setItem('gen-source', lastImportedText.slice(0, 200000));
        } catch {}
        location.hash = '#/generate';
      });
    }
  }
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
