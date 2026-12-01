/**
 * Regression test for the shared client/Worker account-name contract.
 *
 * The client used to allow 2–24 ASCII characters while the Worker rejected
 * anything over 20 (and accepted 1-character / non-ASCII names). This pins
 * one rule, normalization order, and the resulting HTTP response on both
 * sides, including boundaries, whitespace and Unicode cases.
 *
 * Worker route coverage below is an IN-PROCESS route test: it calls
 * createApp() with a Request and createMemoryStore() in this Node process.
 * It is not a live network HTTP test against a deployed Worker or D1.
 *
 * Run with: node scripts/test_account_name_contract.js
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const workerValidationSrc = fs.readFileSync(path.join(ROOT, 'worker/src/validation.js'), 'utf8');

function pass(name) {
  console.log(`PASS: ${name}`);
}

function extractRule(source, label) {
  const match = source.match(/ACCOUNT_NAME_RULE\s*=\s*'([^']+)'/);
  assert(match, `${label}: ACCOUNT_NAME_RULE string literal not found`);
  return match[1];
}

function extractFunction(source, fnName) {
  const startPattern = `function ${fnName}(`;
  const startIdx = source.indexOf(startPattern);
  assert(startIdx !== -1, `Could not find "${startPattern}" in index.html`);
  const openBraceIdx = source.indexOf('{', startIdx);
  assert(openBraceIdx !== -1, `Could not find opening brace for "${fnName}"`);
  let depth = 0;
  let endIdx = -1;
  let inString = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = openBraceIdx; i < source.length; i++) {
    const c = source[i];
    const next = source[i + 1];
    if (inLineComment) { if (c === '\n') inLineComment = false; continue; }
    if (inBlockComment) { if (c === '*' && next === '/') { inBlockComment = false; i++; } continue; }
    if (inString) { if (c === '\\') i++; else if (c === inString) inString = null; continue; }
    if (c === '/' && next === '/') { inLineComment = true; i++; continue; }
    if (c === '/' && next === '*') { inBlockComment = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inString = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { endIdx = i + 1; break; } }
  }
  assert(endIdx !== -1, `Could not find matching closing brace for "${fnName}"`);
  return source.slice(startIdx, endIdx);
}

(async () => {
  const clientRule = extractRule(html, 'index.html');
  const workerRule = extractRule(workerValidationSrc, 'worker/src/validation.js');
  assert.strictEqual(clientRule, workerRule,
    'client and Worker must use the exact same ACCOUNT_NAME_RULE string');
  assert.strictEqual(clientRule, '^[A-Za-z0-9 _-]{2,24}$',
    'account-name contract must stay 2–24 ASCII letters/digits/spaces/_/-');

  const clientSrc = [
    extractFunction(html, 'normalizeAccountName'),
    extractFunction(html, 'isValidAccountName')
  ].join('\n');
  const client = new Function(
    `const ACCOUNT_NAME_RE = new RegExp(${JSON.stringify(clientRule)});\n` +
    `${clientSrc}\nreturn { normalizeAccountName, isValidAccountName };`
  )();

  const worker = await import('../worker/src/validation.js');
  const { createApp } = await import('../worker/src/index.js');
  const { createMemoryStore } = await import('../worker/src/memory-store.js');

  assert.strictEqual(worker.ACCOUNT_NAME_RULE, clientRule);
  pass('client and Worker share one explicit rule string');

  const maxName = 'A'.repeat(24);
  const cases = [
    { label: 'empty string', raw: '', valid: false },
    { label: 'ASCII whitespace only', raw: '   ', valid: false },
    { label: 'Unicode whitespace only', raw: '\u00A0\u2003', valid: false },
    { label: 'one below minimum (1)', raw: 'A', valid: false },
    { label: 'exactly minimum (2)', raw: 'AB', valid: true },
    { label: 'exactly maximum (24)', raw: maxName, valid: true },
    { label: 'one above maximum (25)', raw: 'A'.repeat(25), valid: false },
    { label: 'well above maximum (29)', raw: 'ThisNameIsWayTooLongForAChild', valid: false },
    { label: 'internal space', raw: 'A B', valid: true },
    { label: 'underscore and hyphen', raw: 'A_B-C', valid: true },
    { label: 'digits only', raw: '123', valid: true },
    { label: 'leading/trailing ASCII whitespace', raw: '  Alice  ', valid: true, normalized: 'Alice' },
    { label: 'leading/trailing Unicode whitespace', raw: '\u00A0Bob\u2003', valid: true, normalized: 'Bob' },
    { label: 'non-ASCII CJK (2 code points)', raw: '小明', valid: false },
    { label: 'accented Latin', raw: 'José', valid: false },
    { label: 'astral emoji', raw: '😀😀', valid: false },
    { label: '24 UTF-16 units via surrogate pairs', raw: '😀'.repeat(12), valid: false },
    { label: 'disallowed symbol', raw: 'Bob!', valid: false },
    { label: 'internal newline', raw: 'A\nB', valid: false }
  ];

  for (const c of cases) {
    const clientValid = client.isValidAccountName(c.raw);
    const workerValid = worker.isValidAccountName(c.raw);
    assert.strictEqual(clientValid, c.valid, `client: ${c.label}`);
    assert.strictEqual(workerValid, c.valid, `worker helper: ${c.label}`);
    assert.strictEqual(clientValid, workerValid, `client/Worker agreement: ${c.label}`);

    if (c.normalized !== undefined) {
      assert.strictEqual(client.normalizeAccountName(c.raw), c.normalized, `client normalize: ${c.label}`);
      assert.strictEqual(worker.normalizeAccountName(c.raw), c.normalized, `worker normalize: ${c.label}`);
    }

    // Drive the in-process /create route so the contract test also pins the
    // authoritative HTTP response, not just the helper function. This is not
    // a live network call against a deployed Worker or D1.
    const store = createMemoryStore();
    const app = createApp({
      store,
      now: () => 1700000000000,
      secret: 'test-token-secret-blockquest-2026',
      allowedOrigins: '*'
    });
    const res = await app(new Request('http://localhost/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: c.raw,
        pinVerifier: 'verifier_for_contract_test',
        salt: 'salt_for_contract_test'
      })
    }));
    const body = await res.json();
    assert.strictEqual(res.status, c.valid ? 200 : 400, `HTTP status: ${c.label}`);
    if (c.valid) {
      assert.strictEqual(body.ok, true, `create body ok: ${c.label}`);
      const expectedName = c.normalized !== undefined ? c.normalized : c.raw;
      assert.strictEqual(body.name, expectedName, `stored name after normalization: ${c.label}`);
      const stored = await store.findByName(expectedName.toLowerCase());
      assert(stored, `player retrievable by normalized key: ${c.label}`);
    } else {
      assert.deepStrictEqual(body, { ok: false, error: 'bad_request' },
        `stable error response: ${c.label}`);
    }
  }
  pass(`${cases.length} boundary / Unicode / whitespace cases agree on client and Worker`);

  // A 24-character name that the client accepts must no longer produce 400,
  // and a 25-character name must be rejected the same way on both sides.
  {
    const store = createMemoryStore();
    const app = createApp({
      store,
      now: () => 1700000000000,
      secret: 'test-token-secret-blockquest-2026',
      allowedOrigins: '*'
    });
    const create = (name) => app(new Request('http://localhost/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, pinVerifier: 'verifier', salt: 'salt' })
    }));
    const atMax = await create(maxName);
    assert.strictEqual(atMax.status, 200, '24-character name must be accepted');
    const aboveMax = await create('A'.repeat(25));
    assert.strictEqual(aboveMax.status, 400, '25-character name must be rejected');
    pass('reported 24-vs-20 mismatch is fixed end to end');
  }

  // Client submit path: the strict rule applies to creation only. Login keeps
  // the non-empty check so legacy one-character / non-ASCII Worker accounts
  // can still reach cloudLogin, matching the Worker /login contract.
  {
    const submitSrc = extractFunction(html, 'submitAccount');

    const makeSubmit = (rawName, calls) => {
      const elements = {
        accountName: { value: rawName },
        accountPin: { value: '1234' },
        accountStatus: { textContent: '' },
        accountSubmit: { disabled: false }
      };
      const run = new Function(
        'document', 'cloudApi', 'progress', 'blipola', 'window', 'localStorage', 'console',
        'getCurrentAccount', 'flushCloudProgressSync', 'setCloudSyncStatus', 'mergeProgress',
        'cloudCreate', 'cloudLogin', 'cacheAccount', 'ensureNormalizedAuth',
        'accountProgressKey', 'canAttemptLogin', 'recordLoginFailure',
        'clearLoginFailures', 'mergeLoginProgress', 'cloudSaveProgress',
        'closeAccountModal', 'renderAccountBar', 'loadProgress', 'render',
        `const ACCOUNT_NAME_RE = new RegExp(${JSON.stringify(clientRule)});\n` +
        `${clientSrc}\n${submitSrc}\nreturn submitAccount;`
      )(
        { getElementById: (id) => elements[id] },
        { ready: true },
        {},
        null,
        { BlipolaClassroom: { create: () => ({}) } },
        { getItem: () => null, setItem: () => {} },
        console,
        () => null,
        async () => ({ ok: true }),
        () => {},
        (a, b) => a || b || {},
        async (name) => { calls.push({ mode: 'create', name }); return { ok: true, data: { name, progress: {} } }; },
        async (name) => { calls.push({ mode: 'login', name }); return { ok: true, acct: { name, progress: {} } }; },
        () => {},
        async () => ({ ok: true }),
        (key) => key,
        () => true,
        () => {},
        () => {},
        (a, b, c) => b || a || c || {},
        async () => ({ ok: true }),
        () => {},
        () => {},
        () => ({}),
        () => {}
      );
      return { elements, run };
    };

    const runCase = async (mode, rawName) => {
      const calls = [];
      const ctx = makeSubmit(rawName, calls);
      ctx.run(mode);
      await new Promise((resolve) => setImmediate(resolve));
      return { calls, status: ctx.elements.accountStatus.textContent };
    };

    const strictMessage = 'Use 2–24 letters, numbers, spaces, _ or -.';
    const legacyName = '小明';

    const legacyCreate = await runCase('create', legacyName);
    assert.strictEqual(legacyCreate.calls.length, 0, 'legacy name must not reach cloudCreate');
    assert.strictEqual(legacyCreate.status, strictMessage);

    const legacyLogin = await runCase('login', legacyName);
    assert.deepStrictEqual(legacyLogin.calls, [{ mode: 'login', name: legacyName }],
      'legacy name must reach cloudLogin');
    assert.notStrictEqual(legacyLogin.status, strictMessage);

    const oneCharLogin = await runCase('login', 'A');
    assert.deepStrictEqual(oneCharLogin.calls, [{ mode: 'login', name: 'A' }]);

    const validCreate = await runCase('create', 'Alice');
    assert.deepStrictEqual(validCreate.calls, [{ mode: 'create', name: 'Alice' }]);

    const emptyLogin = await runCase('login', '   ');
    assert.strictEqual(emptyLogin.calls.length, 0, 'empty name must not reach cloudLogin');
    assert.strictEqual(emptyLogin.status, 'Enter your player name.');

    pass('client submit: strict on create, non-empty on login (legacy names reach cloudLogin)');
  }
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
