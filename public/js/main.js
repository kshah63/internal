import { api } from './api.js';
import { esc } from './util.js';
import { renderHome } from './views/home.js';
import { renderBank } from './views/bank.js';
import { renderImport } from './views/import.js';
import { renderGenerate } from './views/generate.js';
import { renderBuilder } from './views/builder.js';
import { renderClass } from './views/roster.js';
import { renderPlayer, hasActiveDrill } from './views/player.js';

const routes = {
  home: renderHome,
  bank: renderBank,
  import: renderImport,
  generate: renderGenerate,
  build: renderBuilder,
  class: renderClass,
  play: renderPlayer,
};

export const appConfig = { aiEnabled: false };

function parseHash() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [name, query] = hash.split('?');
  return { name: name || 'home', params: new URLSearchParams(query || '') };
}

let cleanup = null;
let navSeq = 0; // guards against a slow stale render overwriting a newer view

async function route() {
  const { name, params } = parseHash();
  const view = document.getElementById('view');
  const seq = ++navSeq;

  if (typeof cleanup === 'function') {
    try {
      cleanup();
    } catch {}
    cleanup = null;
  }

  document.body.classList.toggle('playing', name === 'play' && hasActiveDrill());

  const render = routes[name] || renderHome;
  document.querySelectorAll('.nav-links a').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === name);
  });

  // Each navigation renders into its own wrapper: a later navigation clears
  // #view, detaching this wrapper, so a stale in-flight render writes into a
  // detached node instead of clobbering the current view.
  view.innerHTML = '';
  const mount = document.createElement('div');
  view.appendChild(mount);

  try {
    const c = await render(mount, params);
    if (seq !== navSeq) {
      // A newer navigation won; run the stale view's cleanup immediately.
      if (typeof c === 'function') {
        try {
          c();
        } catch {}
      }
      return;
    }
    cleanup = c;
  } catch (err) {
    if (seq !== navSeq) return;
    console.error(err);
    mount.innerHTML = `<div class="empty-state">Something went wrong: ${esc(err.message)}
      <div style="margin-top:1rem"><button class="btn" id="retry-btn">↻ Retry</button></div></div>`;
    const retry = mount.querySelector('#retry-btn');
    if (retry) retry.addEventListener('click', route);
  }
}

window.addEventListener('hashchange', route);

// Re-clicking the tab you are already on re-runs the route (useful to retry
// after a transient error, or to refresh a view).
document.querySelector('.nav-links').addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a && a.getAttribute('href') === location.hash) route();
});

(async function init() {
  try {
    const cfg = await api.config();
    appConfig.aiEnabled = Boolean(cfg.aiEnabled);
  } catch {}
  // Route exactly once on startup: setting the hash fires hashchange itself.
  if (location.hash) route();
  else location.hash = '#/home';
})();
