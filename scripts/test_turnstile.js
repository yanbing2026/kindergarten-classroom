const assert = require('assert');

(async () => {
  const { verifyTurnstileToken } = await import('../worker/src/turnstile.js');
  const SECRET = 'unit-test-secret';
  const HOST = 'blockquest-classroom.pages.dev';
  let captured = null;

  const successFetch = async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      json: async () => ({ success: true, hostname: HOST, action: 'login', challenge_ts: '2026-12-03T00:00:00Z' })
    };
  };
  const request = new Request('https://api.example/login', {
    headers: { 'CF-Connecting-IP': '203.0.113.10' }
  });

  const success = await verifyTurnstileToken({
    token: 'one-time-token', action: 'login', secret: SECRET,
    request, expectedHostname: HOST, fetchImpl: successFetch
  });
  assert.deepStrictEqual(success, { success: true });
  assert.strictEqual(captured.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  const submitted = new URLSearchParams(captured.options.body);
  assert.strictEqual(submitted.get('secret'), SECRET);
  assert.strictEqual(submitted.get('response'), 'one-time-token');
  assert.strictEqual(submitted.get('remoteip'), '203.0.113.10');

  const noSecret = await verifyTurnstileToken({
    token: 'token', action: 'login', secret: '', request, expectedHostname: HOST,
    fetchImpl: async () => { throw new Error('must not call provider'); }
  });
  assert.strictEqual(noSecret.success, false);

  const noToken = await verifyTurnstileToken({
    token: '', action: 'login', secret: SECRET, request, expectedHostname: HOST,
    fetchImpl: async () => { throw new Error('must not call provider'); }
  });
  assert.strictEqual(noToken.success, false);

  const wrongAction = await verifyTurnstileToken({
    token: 'token', action: 'register', secret: SECRET, request, expectedHostname: HOST,
    fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, hostname: HOST, action: 'login' }) })
  });
  assert.strictEqual(wrongAction.success, false);

  const wrongHost = await verifyTurnstileToken({
    token: 'token', action: 'login', secret: SECRET, request, expectedHostname: HOST,
    fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, hostname: 'attacker.example', action: 'login' }) })
  });
  assert.strictEqual(wrongHost.success, false);

  const providerReject = await verifyTurnstileToken({
    token: 'token', action: 'login', secret: SECRET, request, expectedHostname: HOST,
    fetchImpl: async () => ({ ok: true, json: async () => ({ success: false, hostname: HOST, action: 'login', 'error-codes': ['invalid-input-response'] }) })
  });
  assert.strictEqual(providerReject.success, false);

  const providerError = await verifyTurnstileToken({
    token: 'token', action: 'login', secret: SECRET, request, expectedHostname: HOST,
    fetchImpl: async () => ({ ok: false, json: async () => ({}) })
  });
  assert.strictEqual(providerError.success, false);

  const networkError = await verifyTurnstileToken({
    token: 'token', action: 'login', secret: SECRET, request, expectedHostname: HOST,
    fetchImpl: async () => { throw new Error('network down'); }
  });
  assert.strictEqual(networkError.success, false);

  console.log('PASS: Turnstile Siteverify success, missing credentials/token, hostname/action binding, provider rejection/error, and network failure');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
