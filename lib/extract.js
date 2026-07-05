'use strict';

// Heuristic extraction of quiz questions from raw text (PDF text or pasted text).
// Recognizes numbered questions ("1.", "Q3)", "Question 4:"), lettered options
// ("A) ...", "(b) ...", inline "A) x B) y"), answer lines ("Answer: B"),
// explanation lines, and a trailing answer-key section ("Answer key: 1. B 2. C").

const OPTION_LINE = /^\s*\(?([A-Ha-h])[.)]\s+(.+)$/;
const ANSWER_LINE = /^\s*(?:correct\s+answer|answer|ans|key)\s*[:\-–]\s*(.+)$/i;
const EXPLANATION_LINE = /^\s*(?:explanation|solution|rationale|why)\s*[:\-–]\s*(.+)$/i;
const Q_PREFIXED = /^\s*Q(?:uestion)?\s*[.:#]?\s*(\d{1,3})\s*[.):]?\s+(.+)$/i;
const Q_NUMBERED = /^\s*(\d{1,3})\s*[.):]\s+(.+)$/;

function cleanText(raw) {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n');
}

// Detect a question-start line. Bare numbers must be sequential relative to the
// previous question number to avoid treating numbered lists inside a question
// as new questions. "Q"/"Question"-prefixed numbers are always accepted.
function matchQuestionStart(line, lastNum) {
  let m = line.match(Q_PREFIXED);
  if (m) return { num: parseInt(m[1], 10), rest: m[2] };
  m = line.match(Q_NUMBERED);
  if (m) {
    const num = parseInt(m[1], 10);
    if (lastNum === null || num === lastNum + 1 || num === 1) {
      return { num, rest: m[2] };
    }
  }
  return null;
}

// Split "A) foo  B) bar  C) baz" packed on one line into separate option lines.
function splitInlineOptions(line) {
  const parts = line.split(/\s+(?=\(?[A-Ha-h][.)]\s)/);
  if (parts.length >= 2 && parts.every((p) => OPTION_LINE.test(p))) return parts;
  return null;
}

function letterToIndex(letter) {
  return letter.toUpperCase().charCodeAt(0) - 65;
}

// Parse a trailing answer-key section, returns Map(questionNum -> optionIndex).
function parseAnswerKey(text) {
  const map = new Map();
  const keyIdx = text.search(/answer\s*key/i);
  if (keyIdx === -1) return map;
  const section = text.slice(keyIdx);
  const re = /(\d{1,3})\s*[.):\-–]?\s*\(?([A-Ha-h])\)?(?![\w'])/g;
  let m;
  while ((m = re.exec(section)) !== null) {
    const num = parseInt(m[1], 10);
    if (!map.has(num)) map.set(num, letterToIndex(m[2]));
  }
  return map;
}

function parseBlock(block) {
  const q = {
    question: '',
    options: [],
    answerIndex: null,
    answer: null,
    explanation: null,
  };
  const questionLines = [];
  let sawOption = false;

  const lines = [];
  for (const rawLine of block.lines) {
    const inline = splitInlineOptions(rawLine.trim());
    if (inline) lines.push(...inline);
    else lines.push(rawLine);
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const ans = trimmed.match(ANSWER_LINE);
    if (ans) {
      q.answer = ans[1].trim();
      continue;
    }
    const expl = trimmed.match(EXPLANATION_LINE);
    if (expl) {
      q.explanation = expl[1].trim();
      continue;
    }
    const opt = trimmed.match(OPTION_LINE);
    if (opt) {
      sawOption = true;
      q.options.push(opt[2].trim());
      continue;
    }
    if (sawOption && q.options.length > 0) {
      // Continuation of the previous option (wrapped line).
      q.options[q.options.length - 1] += ` ${trimmed}`;
    } else {
      questionLines.push(trimmed);
    }
  }

  q.question = questionLines.join(' ').replace(/\s+/g, ' ').trim();

  // Resolve the answer against the options.
  if (q.answer && q.options.length >= 2) {
    const letter = q.answer.match(/^\(?([A-Ha-h])\)?[.)]?\s*$/);
    if (letter) {
      const idx = letterToIndex(letter[1]);
      if (idx < q.options.length) q.answerIndex = idx;
    } else {
      const idx = q.options.findIndex(
        (o) => o.toLowerCase() === q.answer.toLowerCase()
      );
      if (idx !== -1) q.answerIndex = idx;
    }
  }

  // Classify.
  const optsLower = q.options.map((o) => o.toLowerCase());
  if (
    q.options.length === 2 &&
    optsLower.includes('true') &&
    optsLower.includes('false')
  ) {
    q.type = 'truefalse';
    q.options = ['True', 'False'];
    if (q.answerIndex === null && q.answer) {
      const a = q.answer.toLowerCase();
      if (a.startsWith('t')) q.answerIndex = 0;
      else if (a.startsWith('f')) q.answerIndex = 1;
    }
  } else if (q.options.length >= 2) {
    q.type = 'mcq';
  } else if (/\btrue\s+or\s+false\b/i.test(q.question)) {
    q.type = 'truefalse';
    q.options = ['True', 'False'];
    if (q.answer) {
      const a = q.answer.toLowerCase();
      if (a.startsWith('t')) q.answerIndex = 0;
      else if (a.startsWith('f')) q.answerIndex = 1;
    }
  } else {
    q.type = 'short';
    q.options = [];
  }

  return q;
}

function extractQuestions(rawText) {
  const text = cleanText(rawText);
  const keyMap = parseAnswerKey(text);

  // Cut off the answer-key section so its entries aren't parsed as questions.
  const keyIdx = text.search(/answer\s*key/i);
  const body = keyIdx === -1 ? text : text.slice(0, keyIdx);

  const blocks = [];
  let current = null;
  let lastNum = null;

  for (const line of body.split('\n')) {
    const start = matchQuestionStart(line, lastNum);
    if (start) {
      if (current) blocks.push(current);
      current = { num: start.num, lines: [start.rest] };
      lastNum = start.num;
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  const candidates = [];
  for (const block of blocks) {
    const q = parseBlock(block);
    if (!q.question || q.question.length < 3) continue;
    if (q.answerIndex === null && keyMap.has(block.num)) {
      const idx = keyMap.get(block.num);
      if (q.options.length >= 2 && idx < q.options.length) q.answerIndex = idx;
    }
    q.sourceNumber = block.num;
    candidates.push(q);
  }
  return candidates;
}

module.exports = { extractQuestions };
