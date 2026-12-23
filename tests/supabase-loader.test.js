const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const loaderSource = fs.readFileSync(path.join(__dirname, '..', 'supabase-loader.js'), 'utf8');

async function runLoader({ failingUrls }) {
  const loadedScripts = [];
  const elements = new Map();
  const window = { location: { reload() {} } };
  const document = {
    createElement() { return {}; },
    body: {
      appendChild(script) {
        loadedScripts.push(script.src);
        setImmediate(() => {
          if (failingUrls.has(script.src)) {
            script.onerror();
            return;
          }
          if (script.src.includes('@supabase/supabase-js')) {
            window.supabase = { createClient() {} };
          } else if (script.src === 'supabase-config.js') {
            window.SUPABASE_URL = 'https://example.supabase.co';
            window.SUPABASE_ANON_KEY = 'publishable-key';
          }
          script.onload();
        });
      },
    },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { textContent: '', disabled: false, hidden: true, addEventListener() {} });
      return elements.get(id);
    },
  };

  vm.runInNewContext(loaderSource, {
    document,
    window,
    console: { warn() {}, error() {} },
  });

  for (let attempt = 0; attempt < 10; attempt += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (loadedScripts.some((src) => src.includes('app.js')) || elements.get('retryStartupButton')?.hidden === false) break;
  }

  return { elements, loadedScripts };
}

test('falls back to the second SDK CDN before loading config and app', async () => {
  const primaryUrl = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';
  const { loadedScripts } = await runLoader({ failingUrls: new Set([primaryUrl]) });

  assert.deepEqual(loadedScripts, [
    primaryUrl,
    'https://unpkg.com/@supabase/supabase-js@2.121.0/dist/umd/supabase.js',
    'supabase-config.js',
    'app.js?v=20261222-02',
  ]);
});

test('reports SDK load failure and offers page reload when both CDNs fail', async () => {
  const failingUrls = new Set([
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js',
    'https://unpkg.com/@supabase/supabase-js@2.121.0/dist/umd/supabase.js',
  ]);
  const { elements, loadedScripts } = await runLoader({ failingUrls });

  assert.equal(loadedScripts.length, 2);
  assert.equal(elements.get('loginButton').disabled, true);
  assert.equal(elements.get('retryStartupButton').hidden, false);
  assert.match(elements.get('authSubtitle').textContent, /rede da empresa/);
});
