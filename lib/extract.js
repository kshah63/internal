'use strict';

// Heuristic extraction of quiz questions from raw text (PDF text or pasted text).
// Recognizes numbered questions ("1.", "Q3)", "Question 4:"), lettered options
// ("A) ...", "(b) ...", inline "stem A) x B) y"), answer lines ("Answer: B"),
// explanation lines, and trailing answer-key sections ("Answer Key 1. B 2. C").

const OPTION_LINE = /^\s*\(?([A-Ha-h])[.)]\s+(.+)$/;
const ANSWER_LINE = /^\s*(?:correct\s+answer|answer|ans|key)\s*[:\-–]\s*(.+)$/i;
const EXPLANATION_LINE = /^\s*(?:explanation|solution|rationale|why)\s*[:\-–]\s*(.+)$/i;
const Q_PREFIXED = /^\s*Q(?:uestion)?\s*[.:#]?\s*(\d{1,3})\s*[.):]?\s+(.+)$/i;
const Q_NUMBERED = /^\s*(\d{1,3})\s*[.):]\s+(.+)$/;
// Page-break headers like "Question 3 (continued)" / "Q3 - cont'd".
const CONTINUATION_LINE =
  /^\s*Q(?:uestion)?\s*[.:#]?\s*\d{1,3}\s*[.):]?\s*[-–(]?\s*cont(?:inued|'d)?\s*\.?\)?\s*$/i;

function cleanText(raw) {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n');
}

function letterToIndex(letter) {
  return letter.toUpperCase().charCodeAt(0) - 65;
}

// Find the trailing answer-key section. Only a line that *starts* with a key
// label counts (so a question mentioning "the answer key" doesn't truncate the
// quiz), and the label must be a heading on its own line or be followed by
// numbered entries (so per-question "Answer: B" lines don't match). The last
// occurrence wins, since keys trail the document.
function findAnswerKeyIndex(text) {
  const re =
    /(?:^|\n)[ \t]*(?:answer\s*keys?|answers|solutions?|key)\b[ \t]*[:\-–]?[ \t]*(?=\n|\(?\d)/gi;
  let idx = -1;
  let m;
  while ((m = re.exec(text)) !== null) {
    idx = m.index + (m[0].startsWith('\n') ? 1 : 0);
  }
  return idx;
}

// Parse "1. B  2. C" pairs from the key section into Map(questionNum -> index).
function parseAnswerKey(text, keyIdx) {
  const map = new Map();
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

// Split a line that packs options (and possibly the question stem and an
// "Answer: X" trailer) together: "What is 2+2? A) 3 B) 4 Answer: B".
// Returns the parts, or null if the line isn't shaped like inline options.
const INLINE_SPLIT =
  /\s+(?=\(?[A-Ha-h][.)]\s)|\s+(?=(?:correct\s+answer|answer|ans|key|explanation|solution|rationale|why)\s*[:\-–]\s*\S)/i;

function splitInlineOptions(line) {
  const parts = line.split(INLINE_SPLIT);
  if (parts.length < 2) return null;
  const isMeta = (p) => ANSWER_LINE.test(p) || EXPLANATION_LINE.test(p);
  // Everything after the first part must be an option or an answer/explanation
  // trailer; the first part may additionally be the question stem.
  if (!parts.slice(1).every((p) => OPTION_LINE.test(p) || isMeta(p))) return null;
  const optCount = parts.filter((p) => OPTION_LINE.test(p)).length;
  return optCount >= 2 ? parts : null;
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
    // Only accept an option whose letter is the next expected one, so a stem
    // line beginning with "E. coli" or "B. Franklin" isn't eaten as an option.
    const opt = trimmed.match(OPTION_LINE);
    if (opt && letterToIndex(opt[1]) === q.options.length) {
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

  // Resolve the answer against the options. Accept a bare letter ("B"), a
  // letter with punctuation ("B)", "(b)"), or a letter echoing the option
  // text ("B) 4"), or the exact option text itself.
  if (q.answer && q.options.length >= 2) {
    const letter =
      q.answer.match(/^\(?([A-Ha-h])\)?[.)]?\s*$/) ||
      q.answer.match(/^\(?([A-Ha-h])[.)]\s+/);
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
    // Canonicalize option order to [True, False], remapping the answer index
    // (the source may have listed False first). Keep the remap so a trailing
    // answer-key entry can be translated too.
    const remap = q.options.map((o) => (o.toLowerCase() === 'true' ? 0 : 1));
    if (q.answerIndex !== null) q.answerIndex = remap[q.answerIndex];
    q.tfRemap = remap;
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
  const keyIdx = findAnswerKeyIndex(text);
  const keyMap = parseAnswerKey(text, keyIdx);

  // Cut off the answer-key section so its entries aren't parsed as questions.
  const body = keyIdx === -1 ? text : text.slice(0, keyIdx);

  const blocks = [];
  let current = null;
  let lastNum = null;
  let subList = null; // { expect: n } while consuming a numbered list inside a question

  const lastLine = () => {
    if (!current) return '';
    for (let i = current.lines.length - 1; i >= 0; i--) {
      const t = current.lines[i].trim();
      if (t) return t;
    }
    return '';
  };

  // True when the current block's last line reads like an unfinished sentence
  // (not an option/answer line, no terminal punctuation) — the signature of a
  // wrapped stem whose next line got a PDF-mangled decimal like "2. 5 cups".
  const lastLineEndsMidSentence = () => {
    const t = lastLine();
    if (!t) return false;
    if (/[.?!:]$/.test(t)) return false;
    if (OPTION_LINE.test(t) || ANSWER_LINE.test(t)) return false;
    if (splitInlineOptions(t)) return false;
    return true;
  };

  for (const line of body.split('\n')) {
    if (CONTINUATION_LINE.test(line)) continue; // page-break headers

    const prefixed = line.match(Q_PREFIXED);
    const bare = prefixed ? null : line.match(Q_NUMBERED);
    let start = null;

    if (prefixed) {
      // Explicit "Q3"/"Question 3" prefixes are always question starts.
      start = { num: parseInt(prefixed[1], 10), rest: prefixed[2] };
    } else if (bare) {
      const num = parseInt(bare[1], 10);
      const rest = bare[2];
      if (current && subList && num === subList.expect) {
        subList.expect += 1; // next item of a numbered list inside the question
      } else if (current && num === 1 && lastNum !== null && lastNum >= 1) {
        subList = { expect: 2 }; // a numbered list restarting at 1 inside the question
      } else if (current && /^\d/.test(rest) && lastLineEndsMidSentence()) {
        // Wrapped-decimal artifact ("2. 5 cups of flour...") — continuation.
      } else if (lastNum === null || num > lastNum) {
        // New question. Tolerates gaps in numbering (1, 2, 4) but rejects
        // numbers that go backwards (a list inside a question).
        start = { num, rest };
      }
    }

    if (start) {
      if (current) blocks.push(current);
      current = { num: start.num, lines: [start.rest] };
      lastNum = start.num;
      subList = null;
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  const candidates = [];
  for (const block of blocks) {
    const q = parseBlock(block);
    if (!q.question || q.question.length < 3) {
      delete q.tfRemap;
      continue;
    }
    if (q.answerIndex === null && keyMap.has(block.num)) {
      let idx = keyMap.get(block.num);
      // Translate through the True/False canonicalization remap if needed.
      if (q.tfRemap && idx < q.tfRemap.length) idx = q.tfRemap[idx];
      if (q.options.length >= 2 && idx < q.options.length) q.answerIndex = idx;
    }
    delete q.tfRemap;
    q.sourceNumber = block.num;
    candidates.push(q);
  }
  return candidates;
}

module.exports = { extractQuestions };
