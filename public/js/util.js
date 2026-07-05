// Shared helpers: HTML escaping, toasts, misc formatting.

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function toast(message, type = 'info') {
  const holder = document.getElementById('toast-holder');
  const node = document.createElement('div');
  node.className = `toast toast-${type}`;
  node.textContent = message;
  holder.appendChild(node);
  setTimeout(() => node.classList.add('show'), 10);
  setTimeout(() => {
    node.classList.remove('show');
    setTimeout(() => node.remove(), 400);
  }, 3600);
}

export function shuffle(array) {
  const a = array.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const DIFF_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const DIFF_POINTS = { easy: 1, medium: 2, hard: 3 };
export const TYPE_LABEL = { mcq: 'Multiple choice', truefalse: 'True / False', short: 'Short answer' };

export function answerSummary(q) {
  if (q.type === 'short') return q.answer || '';
  if (q.answerIndex == null) return '';
  const letter = String.fromCharCode(65 + q.answerIndex);
  return `${letter}. ${q.options[q.answerIndex] ?? ''}`;
}

export function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
