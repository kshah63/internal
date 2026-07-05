'use strict';

const crypto = require('crypto');

const TYPES = new Set(['mcq', 'truefalse', 'short']);
const DIFFICULTIES = new Set(['easy', 'medium', 'hard']);

function asTrimmedString(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  return max ? s.slice(0, max) : s;
}

// Validate and normalize a question object coming from the client.
// Returns { ok: true, question } or { ok: false, error }.
function normalizeQuestion(input, source) {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Not an object' };
  }

  const question = asTrimmedString(input.question, 2000);
  if (!question) return { ok: false, error: 'Question text is required' };

  let type = asTrimmedString(input.type).toLowerCase();
  if (!TYPES.has(type)) {
    type = Array.isArray(input.options) && input.options.length >= 2 ? 'mcq' : 'short';
  }

  let difficulty = asTrimmedString(input.difficulty).toLowerCase();
  if (!DIFFICULTIES.has(difficulty)) difficulty = 'medium';

  const q = {
    id: asTrimmedString(input.id) || crypto.randomUUID(),
    type,
    question,
    options: [],
    answerIndex: null,
    answer: null,
    explanation: asTrimmedString(input.explanation, 2000) || null,
    subject: asTrimmedString(input.subject, 80) || 'General',
    topic: asTrimmedString(input.topic, 80) || 'General',
    difficulty,
    source: asTrimmedString(input.source, 20) || source || 'manual',
    createdAt: input.createdAt || new Date().toISOString(),
  };

  if (type === 'mcq') {
    // Drop blank options while remapping answerIndex to the filtered array,
    // so an index that pointed past a blank entry still marks the same option.
    const rawOptions = Array.isArray(input.options) ? input.options : [];
    const idxIn = input.answerIndex;
    const options = [];
    let answerIndex = -1;
    rawOptions.forEach((o, i) => {
      const s = asTrimmedString(o, 500);
      if (!s) return;
      if (i === idxIn) answerIndex = options.length;
      options.push(s);
    });
    if (options.length < 2 || options.length > 8) {
      return { ok: false, error: 'Multiple choice needs 2-8 options' };
    }
    // No Number() coercion: null/''/false must not slip through as index 0.
    if (!Number.isInteger(idxIn) || answerIndex === -1) {
      return { ok: false, error: 'A correct option must be selected' };
    }
    q.options = options;
    q.answerIndex = answerIndex;
  } else if (type === 'truefalse') {
    q.options = ['True', 'False'];
    const idx = input.answerIndex;
    if (idx !== 0 && idx !== 1) {
      return { ok: false, error: 'Select True or False as the answer' };
    }
    q.answerIndex = idx;
  } else {
    const answer = asTrimmedString(input.answer, 1000);
    if (!answer) return { ok: false, error: 'An answer is required' };
    q.answer = answer;
  }

  return { ok: true, question: q };
}

module.exports = { normalizeQuestion, TYPES, DIFFICULTIES };
