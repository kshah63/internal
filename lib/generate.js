'use strict';

// AI question generation via the Anthropic API. Optional: only active when
// ANTHROPIC_API_KEY is set; the frontend hides the feature otherwise.

const MODEL = 'claude-opus-4-8';
const MAX_SOURCE_CHARS = 150_000;

let client = null;

function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function getClient() {
  if (!client) {
    const Anthropic = require('@anthropic-ai/sdk');
    client = new Anthropic();
  }
  return client;
}

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['mcq', 'truefalse', 'short'] },
          question: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
          },
          answerIndex: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
          answer: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          explanation: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
          topic: { type: 'string' },
        },
        required: [
          'type',
          'question',
          'options',
          'answerIndex',
          'answer',
          'explanation',
          'difficulty',
          'topic',
        ],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
};

const SYSTEM_PROMPT = `You are an expert teacher writing drill questions for a classroom quiz displayed on a big screen. The teacher reads each question aloud and students answer verbally or on paper.

Rules:
- Questions must be self-contained and unambiguous when read aloud.
- Keep question text concise enough to fit on a TV screen (under ~250 characters when possible).
- For "mcq": exactly 4 plausible options, one clearly correct, set answerIndex (0-based), set answer to null.
- For "truefalse": options must be exactly ["True", "False"], answerIndex 0 for True or 1 for False, answer null.
- For "short": options must be [], answerIndex null, and answer holds the expected short answer.
- Always include a one-sentence explanation of the correct answer.
- Distribute difficulty as requested. Vary what each question tests - avoid near-duplicates.
- When source material is provided, every question must be answerable from that material.`;

function buildPrompt({ count, subject, topic, difficulty, types, source, instructions }) {
  const parts = [];
  parts.push(`Generate exactly ${count} quiz questions.`);
  if (subject) parts.push(`Subject: ${subject}`);
  if (topic) parts.push(`Topic: ${topic}`);
  parts.push(
    difficulty === 'mixed'
      ? 'Difficulty: a mix of easy, medium, and hard.'
      : `Difficulty: all ${difficulty}.`
  );
  parts.push(`Allowed question types: ${types.join(', ')}.`);
  if (instructions) parts.push(`Additional instructions from the teacher: ${instructions}`);
  if (source) {
    parts.push(
      `Base every question strictly on the following source material:\n\n<source_material>\n${source}\n</source_material>`
    );
  }
  return parts.join('\n\n');
}

async function generateQuestions(opts) {
  const count = Math.min(Math.max(parseInt(opts.count, 10) || 10, 1), 30);
  const allTypes = ['mcq', 'truefalse', 'short'];
  const types = allTypes.filter((t) => (opts.types || ['mcq']).includes(t));
  const difficulty = ['easy', 'medium', 'hard', 'mixed'].includes(opts.difficulty)
    ? opts.difficulty
    : 'mixed';

  let source = typeof opts.source === 'string' ? opts.source.trim() : '';
  let truncated = false;
  if (source.length > MAX_SOURCE_CHARS) {
    source = source.slice(0, MAX_SOURCE_CHARS);
    truncated = true;
  }

  // Stream so the large max_tokens (thinking + a 30-question JSON payload)
  // doesn't hit the SDK's non-streaming HTTP timeout guard.
  const stream = getClient().messages.stream({
    model: MODEL,
    max_tokens: 32000,
    thinking: { type: 'adaptive' },
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: buildPrompt({
          count,
          subject: opts.subject,
          topic: opts.topic,
          difficulty,
          types: types.length ? types : ['mcq'],
          source,
          instructions: opts.instructions,
        }),
      },
    ],
    output_config: { format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
  });
  const response = await stream.finalMessage();

  if (response.stop_reason === 'refusal') {
    const err = new Error(
      'The model declined to generate questions from this material. Try different source text.'
    );
    err.expose = true;
    throw err;
  }
  if (response.stop_reason === 'max_tokens') {
    const err = new Error(
      'The response was cut off before all questions were generated. Ask for fewer questions or use shorter source material.'
    );
    err.expose = true;
    throw err;
  }

  const textBlock = response.content.find((b) => b.type === 'text');
  if (!textBlock) {
    throw new Error('Model returned no content');
  }
  const data = JSON.parse(textBlock.text);
  return { questions: data.questions || [], truncated };
}

module.exports = { aiEnabled, generateQuestions };
