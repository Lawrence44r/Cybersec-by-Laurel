// With no RESEND_API_KEY the site must say so, not pretend a message was delivered.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

let server, base;
before(async () => {
  delete process.env.RESEND_API_KEY;
  process.env.EMAIL_TO = 'owner@example.test';
  const app = require('../server.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); });

test('contact returns 503 with a phone number and logs the lead when mail is not configured', async () => {
  const logged = []; const orig = console.error; console.error = (...a) => logged.push(a.join(' '));
  let res;
  try {
    res = await fetch(base + '/contact', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.50' }, body: JSON.stringify({ name: 'Cy', email: 'cy@example.org', message: 'Hello there, this is a test message.' }) });
  } finally { console.error = orig; }
  assert.equal(res.status, 503); assert.match((await res.json()).message, /966-8833/);
  assert.ok(logged.some((l) => l.includes('[LEAD-UNSENT]')));
});

test('the rest of the site keeps working', async () => {
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base + '/')).status, 200);
});
