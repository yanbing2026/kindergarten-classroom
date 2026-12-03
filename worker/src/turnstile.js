/**
 * Server-side Cloudflare Turnstile verification.
 * Secrets and response tokens are never logged or returned to callers.
 */
export async function verifyTurnstileToken({
  token, action, secret, request, expectedHostname, fetchImpl = fetch
}) {
  if (typeof secret !== 'string' || !secret.trim() ||
      typeof token !== 'string' || !token.trim() || token.length > 2048 ||
      !['login', 'register'].includes(action) ||
      typeof expectedHostname !== 'string' || !expectedHostname) {
    return { success: false, reason: 'invalid_input' };
  }
  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', token);
  const remoteIp = request && request.headers ? request.headers.get('CF-Connecting-IP') : null;
  if (remoteIp) form.set('remoteip', remoteIp);
  try {
    const response = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    if (!response || !response.ok) return { success: false, reason: 'provider_error' };
    const result = await response.json();
    return { success: result.success === true &&
      result.hostname === expectedHostname && result.action === action };
  } catch (_) {
    return { success: false, reason: 'provider_error' };
  }
}
