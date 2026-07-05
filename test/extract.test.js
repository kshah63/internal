const { extractQuestions } = require('../lib/extract.js');
let pass = 0, fail = 0;
function check(name, text, assertFn) {
  const out = extractQuestions(text);
  try { assertFn(out); console.log('PASS', name); pass++; }
  catch (e) { console.log('FAIL', name, '-', e.message); console.log('   got:', JSON.stringify(out)); fail++; }
}
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };

// [6] TF options listed False-first must remap answer
check('tf-false-first-letter', `1. The Great Wall is visible from space.\nA) False\nB) True\nAnswer: B`, (o) => {
  eq(o.length, 1, 'count'); eq(o[0].type, 'truefalse', 'type'); eq(o[0].answerIndex, 0, 'True should be correct');
});
check('tf-false-first-word', `1. The Great Wall is visible from space.\nA) False\nB) True\nAnswer: True`, (o) => {
  eq(o[0].answerIndex, 0, 'True should be correct');
});
check('tf-false-first-keymap', `1. The Great Wall is visible from space.\nA) False\nB) True\n\nAnswer Key\n1. B`, (o) => {
  eq(o[0].answerIndex, 0, 'key B=True should remap to 0');
});

// [7] stem + inline options on one line
check('inline-stem-options', `1. What is 2+2? A) 3 B) 4 C) 5\nAnswer: B`, (o) => {
  eq(o.length, 1, 'count'); eq(o[0].type, 'mcq', 'type');
  eq(o[0].question, 'What is 2+2?', 'stem'); eq(o[0].options, ['3','4','5'], 'options'); eq(o[0].answerIndex, 1, 'answer');
});

// [8] numbered sub-list inside a question
check('sublist', `1. Put the steps of the water cycle in order:\n1. Evaporation\n2. Condensation\n3. Precipitation\n\n2. What is H2O?\nA) Water\nB) Salt\nAnswer: A`, (o) => {
  eq(o.length, 2, 'count');
  if (!o[0].question.includes('Evaporation')) throw new Error('sub-list should stay in stem: ' + o[0].question);
  eq(o[1].question, 'What is H2O?', 'q2'); eq(o[1].answerIndex, 0, 'q2 answer');
});

// [9] gap in numbering
check('gap-numbering', `1. What is 2+2?\nA) 3\nB) 4\nAnswer: B\n2. What is 3+3?\nA) 6\nB) 9\nAnswer: A\n4. Which planet is largest?\nA) Jupiter\nB) Mars\nAnswer: A`, (o) => {
  eq(o.length, 3, 'count'); eq(o[2].question, 'Which planet is largest?', 'q4'); eq(o[2].answerIndex, 0, 'q4 answer');
  eq(o[1].options, ['6','9'], 'q2 options');
});

// [10] "answer key" mentioned inside a question must not truncate
check('answer-key-mention', `1. What is 2+2?\nA) 3\nB) 4\nAnswer: B\n2. Why should you check the answer key only after finishing the quiz?\nA) To learn\nB) To cheat\n3. What is 3+3?\nA) 6\nB) 5\n\nAnswer Key\n1. B\n2. A\n3. A`, (o) => {
  eq(o.length, 3, 'count');
  if (!o[1].question.includes('answer key')) throw new Error('q2 truncated: ' + o[1].question);
  eq(o[1].answerIndex, 0, 'q2 from key'); eq(o[2].answerIndex, 0, 'q3 from key');
});

// [11] "E. coli" at start of stem line must not become option E
check('e-coli', `1. True or false:\nE. coli is a helpful bacterium found in the human gut.\nAnswer: True`, (o) => {
  eq(o.length, 1, 'count');
  if (!o[0].question.includes('E. coli')) throw new Error('statement lost: ' + o[0].question);
  eq(o[0].type, 'truefalse', 'type'); eq(o[0].answerIndex, 0, 'answer');
});

// [12] continuation header must not split the question
check('continued-header', `3. Photosynthesis occurs in which organelle?\nA) Nucleus\nQuestion 3 (continued)\nB) Chloroplast\nC) Ribosome\nAnswer: B`, (o) => {
  eq(o.length, 1, 'count'); eq(o[0].options, ['Nucleus','Chloroplast','Ribosome'], 'options');
  eq(o[0].answerIndex, 1, 'Chloroplast correct');
});

// [13] "Answers: 1. B 2. A" trailing key
check('answers-label-key', `1. What is 2+2?\nA) 3\nB) 4\n2. What is salt?\nA) NaCl\nB) H2O\n\nAnswers: 1. B 2. A`, (o) => {
  eq(o.length, 2, 'count'); eq(o[0].answerIndex, 1, 'q1'); eq(o[1].answerIndex, 0, 'q2');
  if (o[1].options[1].includes('Answers')) throw new Error('key glued to option: ' + o[1].options[1]);
});

// [14] PDF-mangled decimal on wrapped line
check('wrapped-decimal', `1. A recipe needs\n2. 5 cups of flour. How many cups for a double batch?\nA) 5\nB) 2.5\nC) 10\nAnswer: C`, (o) => {
  eq(o.length, 1, 'count');
  if (!o[0].question.includes('cups of flour')) throw new Error('stem split: ' + o[0].question);
  eq(o[0].answerIndex, 2, 'answer C');
});

// [15] "Answer: B) 4" letter+text form
check('answer-letter-text', `1. What is 2+2?\nA) 3\nB) 4\nAnswer: B) 4`, (o) => {
  eq(o[0].answerIndex, 1, 'answer resolved');
});

// [16] inline options with Answer trailer on same line
check('inline-answer-trailer', `1. What is 2+2?\nA) 3 B) 4 Answer: B`, (o) => {
  eq(o[0].options, ['3','4'], 'options clean'); eq(o[0].answerIndex, 1, 'answer');
});

// Regressions: original happy paths must still work
check('basic-mcq', `1. What is 2+2?\nA) 3\nB) 4\nC) 5\nAnswer: B\n\n2. True or false: The sun is a star.\nAnswer: True\n\n3. Name the capital of France.\nAnswer: Paris`, (o) => {
  eq(o.length, 3, 'count'); eq(o[0].answerIndex, 1, 'q1'); eq(o[1].type, 'truefalse', 'q2 type');
  eq(o[1].answerIndex, 0, 'q2'); eq(o[2].type, 'short', 'q3 type'); eq(o[2].answer, 'Paris', 'q3 answer');
});
check('pdf-style', `1. What is the boiling point of water at sea level?\n(A) 90 C (B) 100 C (C) 110 C (D) 120 C\n2. Which gas makes up most of Earth's atmosphere?\n(A) Oxygen (B) Carbon dioxide (C) Nitrogen (D) Hydrogen\n3. True or false: Lightning is hotter than the surface of the sun.\nAnswer: True\nAnswer Key\n1. B 2. C`, (o) => {
  eq(o.length, 3, 'count'); eq(o[0].answerIndex, 1, 'q1 key'); eq(o[1].answerIndex, 2, 'q2 key'); eq(o[2].answerIndex, 0, 'q3');
});
check('q-prefix', `Q1. First question?\nA) yes\nB) no\nAnswer: A\nQ2. Second question?\nA) 1\nB) 2\nAnswer: B`, (o) => {
  eq(o.length, 2, 'count'); eq(o[0].answerIndex, 0, 'q1'); eq(o[1].answerIndex, 1, 'q2');
});
check('wrapped-option', `1. Which sentence is correct?\nA) The quick brown fox jumps\nover the lazy dog\nB) Another option\nAnswer: A`, (o) => {
  eq(o[0].options.length, 2, 'options'); 
  if (!o[0].options[0].includes('lazy dog')) throw new Error('wrap lost');
});
check('explanation-line', `1. What is 2+2?\nA) 3\nB) 4\nAnswer: B\nExplanation: Basic addition.`, (o) => {
  eq(o[0].explanation, 'Basic addition.', 'explanation');
});
check('decimal-not-question', `1. A rope is 1.5 meters long. How long are two ropes?\nA) 2 meters\nB) 3 meters\nAnswer: B`, (o) => {
  eq(o.length, 1, 'count'); eq(o[0].answerIndex, 1, 'answer');
});
check('empty-input', ``, (o) => eq(o.length, 0, 'count'));
check('prose-only', `This is just a paragraph of notes about the water cycle with no questions at all.`, (o) => eq(o.length, 0, 'count'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
