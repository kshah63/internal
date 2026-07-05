import { api } from './api.js';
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

async function route() {
  const { name, params } = parseHash();
  const view = document.getElementById('view');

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

  view.innerHTML = '';
  try {
    cleanup = await render(view, params);
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="empty-state">Something went wrong: ${err.message}</div>`;
  }
}

window.addEventListener('hashchange', route);

(async function init() {
  try {
    const cfg = await api.config();
    appConfig.aiEnabled = Boolean(cfg.aiEnabled);
  } catch {}
  if (!appConfig.aiEnabled) {
    // Keep the tab visible but let the view explain how to enable AI.
  }
  if (!location.hash) location.hash = '#/home';
  route();
})();
