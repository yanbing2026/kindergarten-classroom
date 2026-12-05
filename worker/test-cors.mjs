import assert from 'node:assert/strict';
import { createApp } from './src/index.js';

const app = createApp({
  store: {},
  secret: 'synthetic-test-secret',
  allowedOrigins: 'http://localhost:3000,https://example.org'
});

const cases = [
  ['http://localhost:3000', true],
  ['http://localhost:8080', true],
  ['http://localhost', true],
  ['http://localhost.example.com', false],
  ['http://localhostevil', false],
  ['http://localhost@evil.com', false],
  ['https://localhost:3000', false],
  ['https://example.org', true],
  ['https://example.org.evil.com', false],
  ['https://blockquest-classroom.pages.dev', true],
  ['https://preview.blockquest-classroom.pages.dev', true],
  ['null', true]
];

for (const [origin, allowed] of cases) {
  const response = await app(new Request('https://worker.example/progress', {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' }
  }));
  assert.equal(response.status, 204, origin);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), allowed ? origin : null, origin);
  assert.equal(response.headers.get('Vary'), 'Origin', origin);
}
console.log('CORS preflight: ' + cases.length + '/' + cases.length + ' PASS');
