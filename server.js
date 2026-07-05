'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const multer = require('multer');

const store = require('./lib/store');
const { extractQuestions } = require('./lib/extract');
const { normalizeQuestion } = require('./lib/questions');
const { aiEnabled, generateQuestions } = require('./lib/generate');

const PORT = process.env.PORT || 4600;
const app = express();

app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
});

// ---------------------------------------------------------------- seed data
function loadBank() {
  return store.read('questions', []);
}

function saveBank(bank) {
  store.write('questions', bank);
}

function seedIfEmpty() {
  if (store.exists('questions')) return;
  try {
    const seed = JSON.parse(
      fs.readFileSync(path.join(__dirname, 'seed', 'sample-questions.json'), 'utf8')
    );
    const bank = [];
    for (const raw of seed) {
      const result = normalizeQuestion(raw, 'seed');
      if (result.ok) bank.push(result.question);
    }
    saveBank(bank);
    console.log(`Seeded question bank with ${bank.length} sample questions`);
  } catch (err) {
    console.warn('Could not seed sample questions:', err.message);
  }
}

// ------------------------------------------------------------------- config
app.get('/api/config', (req, res) => {
  res.json({ aiEnabled: aiEnabled() });
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// ---------------------------------------------------------------- questions
app.get('/api/questions', (req, res) => {
  let bank = loadBank();
  const { subject, topic, difficulty, q } = req.query;
  if (subject) bank = bank.filter((x) => x.subject === subject);
  if (topic) {
    // Repeated ?topic= params arrive as an array; a single one as a string.
    const topics = (Array.isArray(topic) ? topic : [topic]).map(String).filter(Boolean);
    if (topics.length) bank = bank.filter((x) => topics.includes(x.topic));
  }
  if (difficulty) bank = bank.filter((x) => x.difficulty === difficulty);
  if (q) {
    const needle = String(q).toLowerCase();
    bank = bank.filter(
      (x) =>
        x.question.toLowerCase().includes(needle) ||
        (x.options || []).some((o) => o.toLowerCase().includes(needle)) ||
        (x.answer || '').toLowerCase().includes(needle)
    );
  }
  res.json({ questions: bank });
});

// Bulk add. Body: { questions: [...] }. Saves the valid ones, reports errors
// per item so the review UI can highlight what still needs fixing.
app.post('/api/questions', (req, res) => {
  const incoming = req.body && req.body.questions;
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return res.status(400).json({ error: 'Body must be { questions: [...] }' });
  }
  if (incoming.length > 200) {
    return res.status(400).json({ error: 'Too many questions in one request (max 200)' });
  }
  const bank = loadBank();
  const saved = [];
  const errors = [];
  incoming.forEach((raw, index) => {
    const item = raw && typeof raw === 'object' ? { ...raw } : raw;
    if (item && typeof item === 'object') delete item.id; // new IDs on create
    const result = normalizeQuestion(item, 'manual');
    if (result.ok) {
      bank.push(result.question);
      saved.push(result.question);
    } else {
      errors.push({ index, error: result.error });
    }
  });
  if (saved.length) saveBank(bank);
  const allFailed = errors.length > 0 && saved.length === 0;
  // Include a top-level `error` when everything failed so the client's
  // generic error handler surfaces the first concrete message.
  res
    .status(allFailed ? 400 : 200)
    .json(allFailed ? { saved, errors, error: errors[0].error } : { saved, errors });
});

app.put('/api/questions/:id', (req, res) => {
  const bank = loadBank();
  const idx = bank.findIndex((x) => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Question not found' });
  const existing = bank[idx];
  const result = normalizeQuestion(
    { ...req.body, id: existing.id, createdAt: existing.createdAt, source: existing.source },
    existing.source
  );
  if (!result.ok) return res.status(400).json({ error: result.error });
  bank[idx] = result.question;
  saveBank(bank);
  res.json({ question: result.question });
});

app.delete('/api/questions/:id', (req, res) => {
  const bank = loadBank();
  const next = bank.filter((x) => x.id !== req.params.id);
  if (next.length === bank.length) {
    return res.status(404).json({ error: 'Question not found' });
  }
  saveBank(next);
  res.json({ ok: true });
});

// Subjects/topics summary for filters and dropdowns.
app.get('/api/meta', (req, res) => {
  const bank = loadBank();
  // Null-prototype objects so subject/topic names like "constructor" or
  // "__proto__" can't collide with inherited Object.prototype members.
  const subjects = Object.create(null);
  for (const item of bank) {
    if (!subjects[item.subject]) subjects[item.subject] = Object.create(null);
    subjects[item.subject][item.topic] = (subjects[item.subject][item.topic] || 0) + 1;
  }
  res.json({ subjects, total: bank.length });
});

// ------------------------------------------------------------------- import
app.post('/api/import/pdf', (req, res) => {
  upload.single('file')(req, res, async (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE' ? 'PDF is too large (max 30 MB)' : err.message;
      return res.status(400).json({ error: msg });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    let parser = null;
    try {
      const { PDFParse } = require('pdf-parse');
      parser = new PDFParse({ data: new Uint8Array(req.file.buffer) });
      const parsed = await parser.getText();
      const text = parsed.text || '';
      if (!text.trim()) {
        return res.status(422).json({
          error:
            'No text found in this PDF. It may be a scanned image - try the AI generator with typed notes instead.',
        });
      }
      const candidates = extractQuestions(text);
      res.json({ text, candidates, pages: parsed.total });
    } catch (e) {
      console.error('PDF parse failed:', e);
      res.status(422).json({ error: 'Could not read that PDF file' });
    } finally {
      if (parser) parser.destroy().catch(() => {});
    }
  });
});

app.post('/api/import/text', (req, res) => {
  const text = req.body && typeof req.body.text === 'string' ? req.body.text : '';
  if (!text.trim()) return res.status(400).json({ error: 'No text provided' });
  const candidates = extractQuestions(text);
  res.json({ text, candidates });
});

// ----------------------------------------------------------------- generate
app.post('/api/generate', async (req, res) => {
  if (!aiEnabled()) {
    return res.status(503).json({
      error:
        'AI generation is not configured. Start the server with an ANTHROPIC_API_KEY environment variable to enable it.',
    });
  }
  try {
    const { questions, truncated } = await generateQuestions(req.body || {});
    res.json({ candidates: questions, truncated });
  } catch (err) {
    console.error('Generation failed:', err);
    if (err.expose) return res.status(422).json({ error: err.message });
    const status = err.status === 401 ? 502 : err.status === 429 ? 429 : 502;
    const msg =
      err.status === 401
        ? 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.'
        : err.status === 429
          ? 'Rate limited by the Anthropic API. Wait a moment and try again.'
          : 'Question generation failed. Please try again.';
    res.status(status).json({ error: msg });
  }
});

// ------------------------------------------------------------------- roster
app.get('/api/roster', (req, res) => {
  res.json(store.read('roster', { students: [] }));
});

app.put('/api/roster', (req, res) => {
  const incoming = req.body && req.body.students;
  if (!Array.isArray(incoming)) {
    return res.status(400).json({ error: 'Body must be { students: [...] }' });
  }
  const crypto = require('crypto');
  const students = [];
  const seen = new Set();
  for (const s of incoming.slice(0, 60)) {
    if (!s || typeof s !== 'object') continue;
    const name = typeof s.name === 'string' ? s.name.trim().slice(0, 60) : '';
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    students.push({ id: typeof s.id === 'string' && s.id ? s.id : crypto.randomUUID(), name });
  }
  const roster = { students };
  store.write('roster', roster);
  res.json(roster);
});

// ----------------------------------------------------------------- sessions
app.get('/api/sessions', (req, res) => {
  const sessions = store.read('sessions', []);
  res.json({ sessions: sessions.slice(-50).reverse() });
});

app.post('/api/sessions', (req, res) => {
  const b = req.body || {};
  const crypto = require('crypto');
  const session = {
    id: crypto.randomUUID(),
    date: new Date().toISOString(),
    label: typeof b.label === 'string' ? b.label.slice(0, 120) : '',
    questionCount: Number.isInteger(b.questionCount) ? b.questionCount : 0,
    scores: Array.isArray(b.scores)
      ? b.scores.slice(0, 60).map((s) => ({
          name: typeof s.name === 'string' ? s.name.slice(0, 60) : '?',
          correct: Number(s.correct) || 0,
          wrong: Number(s.wrong) || 0,
          points: Number(s.points) || 0,
        }))
      : [],
  };
  const sessions = store.read('sessions', []);
  sessions.push(session);
  store.write('sessions', sessions.slice(-200));
  res.json({ session });
});

// ----------------------------------------------------------------- fallback
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
  next();
});

// JSON error responses for body-parser failures and storage errors, so the
// frontend can always show a useful message instead of "Request failed (NNN)".
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.too.large') {
    return res
      .status(413)
      .json({ error: 'That request is too large. Shorten the pasted material and try again.' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid request body' });
  }
  console.error(err);
  res.status(500).json({ error: err.message || 'Server error' });
});

seedIfEmpty();
app.listen(PORT, () => {
  console.log(`Drill portal running at http://localhost:${PORT}`);
  console.log(`AI generation: ${aiEnabled() ? 'enabled' : 'disabled (set ANTHROPIC_API_KEY to enable)'}`);
});
