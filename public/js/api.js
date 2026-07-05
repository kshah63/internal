// Thin wrapper around the portal API. All functions throw Error with a
// human-readable message on failure.

async function request(url, options = {}) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('Cannot reach the server. Is it still running?');
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (res.status === 401) {
    // Session expired (e.g. hosted server restarted) — back to the login page.
    location.href = '/login';
    throw new Error('Signed out — redirecting to login');
  }
  if (!res.ok) {
    throw new Error((body && body.error) || `Request failed (${res.status})`);
  }
  return body;
}

const json = (method, data) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

export const api = {
  config: () => request('/api/config'),
  meta: () => request('/api/meta'),
  questions: (filters = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      // Arrays become repeated params (?topic=a&topic=b) so values containing
      // any character — including '|' — filter correctly.
      if (Array.isArray(v)) v.forEach((x) => x && params.append(k, x));
      else if (v) params.set(k, v);
    }
    const qs = params.toString();
    return request(`/api/questions${qs ? `?${qs}` : ''}`);
  },
  addQuestions: (questions) => request('/api/questions', json('POST', { questions })),
  updateQuestion: (id, q) =>
    request(`/api/questions/${encodeURIComponent(id)}`, json('PUT', q)),
  deleteQuestion: (id) =>
    request(`/api/questions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importPdf: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('/api/import/pdf', { method: 'POST', body: form });
  },
  importText: (text) => request('/api/import/text', json('POST', { text })),
  generate: (opts) => request('/api/generate', json('POST', opts)),
  roster: () => request('/api/roster'),
  saveRoster: (students) => request('/api/roster', json('PUT', { students })),
  sessions: () => request('/api/sessions'),
  saveSession: (session) => request('/api/sessions', json('POST', session)),
};
