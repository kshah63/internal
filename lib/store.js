'use strict';

const fs = require('fs');
const path = require('path');

// DATA_DIR env var lets hosted deployments point storage at a mounted
// persistent disk (e.g. /var/data on Render) instead of the app folder.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function fileFor(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

// Only a missing file falls back to the default. A corrupt or unreadable file
// throws instead: silently returning the fallback would let the next write
// permanently overwrite recoverable data with an empty collection.
function read(name, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(fileFor(name), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `${fileFor(name)} is corrupt (${err.message}). Fix or delete the file, then restart the server.`
    );
  }
}

function write(name, data) {
  ensureDir();
  const target = fileFor(name);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, target);
}

function exists(name) {
  return fs.existsSync(fileFor(name));
}

module.exports = { read, write, exists, DATA_DIR };
