// Run with:  npm test
// Starts the real server against a local mock of Resend's API, so no email is ever sent.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

let mock, base, server, app;
let mailCalls = [];
let mailMode = 'ok'; // 'ok' | 'fail'

before(async () => {
  mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = Buffer.concat(chunks).toString('utf8');
      try { body = JSON.parse(body); } catch { /* leave as text */ }
      mailCalls.push({ url: req.url, body });
      res.writeHead(mailMode === 'ok' ? 200 : 403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(mailMode === 'ok' ? { id: 'mock-id' } : { statusCode: 403, name: 'validation_error', message: 'You can only send testing emails to your own email address' }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  process.env.RESEND_BASE_URL = `http://127.0.0.1:${mock.address().port}`;
  process.env.RESEND_API_KEY = 're_test_key';
  process.env.EMAIL_TO = 'owner@example.test';
  process.env.MAIL_FROM = 'Laurelshield <hello@example.test>';
  app = require('../server.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); await new Promise((r) => mock.close(r)); });
beforeEach(() => { mailCalls = []; mailMode = 'ok'; });

let ipCounter = 0;
const freshIp = () => `198.51.100.${(ipCounter += 1)}`; // each test uses its own visitor address
const post = (path, body, ip = freshIp()) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
const settle = () => new Promise((r) => setTimeout(r, 150));
const goodContact = (over = {}) => ({ name: 'Ada Test', email: 'ada@example.org', company: 'Example Co', service: 'Pilot Snapshot', urgency: 'General Inquiry', message: 'We would like to talk about a cyber insurance renewal.', hp_url: '', ...over });

test('the server trusts exactly one proxy hop (so visitors are told apart and https is seen)', () => {
  assert.equal(app.get('trust proxy'), 1);
});

test('rate limits are per visitor, not shared by everyone behind the proxy', async () => {
  const a = '203.0.113.10', b = '203.0.113.11';
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await post('/contact', { name: '', email: 'x', message: 'x' }, a)).status);
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429], 'visitor A is blocked after 5 attempts');
  const other = await post('/contact', { name: '', email: 'x', message: 'x' }, b);
  assert.equal(other.status, 400, 'visitor B is not blocked by A');
  assert.equal(other.headers.get('ratelimit-remaining'), '4');
});

test('contact: owner is notified with reply-to set to the visitor, and the visitor gets an acknowledgement', async () => {
  const res = await post('/contact', goodContact());
  assert.equal(res.status, 200); assert.equal((await res.json()).success, true);
  await settle();
  assert.equal(mailCalls.length, 2);
  const [owner, visitor] = mailCalls.map((c) => c.body);
  assert.match(JSON.stringify(owner.to), /owner@example\.test/);
  assert.equal(owner.from, 'Laurelshield <hello@example.test>');
  assert.equal(owner.reply_to, 'ada@example.org');
  assert.match(owner.subject, /New Inquiry: Ada Test/);
  assert.match(JSON.stringify(visitor.to), /ada@example\.org/);
  assert.match(visitor.subject, /We received your message/);
});

test('contact: visitor-supplied text is HTML-escaped in the owner email', async () => {
  await post('/contact', goodContact({ name: '<script>alert(1)</script>' }));
  await settle();
  assert.ok(!/<script>/.test(mailCalls[0].body.html)); assert.match(mailCalls[0].body.html, /&lt;script&gt;/);
});

test('contact: when the mail service refuses, the visitor is told the truth and the lead is logged', async () => {
  mailMode = 'fail';
  const logged = []; const orig = console.error; console.error = (...a) => logged.push(a.join(' '));
  let res;
  try { res = await post('/contact', goodContact()); } finally { console.error = orig; }
  assert.equal(res.status, 503);
  const body = await res.json(); assert.equal(body.success, false); assert.match(body.message, /966-8833/);
  assert.ok(logged.some((l) => l.includes('[LEAD-UNSENT]') && l.includes('ada@example.org')), 'the lead must be written to the log');
  assert.ok(logged.some((l) => l.includes('[mail] send failed') && l.includes('validation_error')), 'the reason must be logged');
});

test('contact: the hidden spam-trap field makes the server pretend success and send nothing', async () => {
  const res = await post('/contact', goodContact({ hp_url: 'http://spam.example' }));
  assert.equal(res.status, 200); assert.equal((await res.json()).success, true);
  await settle();
  assert.equal(mailCalls.length, 0);
});

test('contact: validation still rejects bad input', async () => {
  const res = await post('/contact', goodContact({ email: 'not-an-email' }));
  assert.equal(res.status, 400);
});

test('subscribe: owner is told first, then the visitor gets the checklist', async () => {
  const res = await post('/subscribe', { email: 'sub1@example.org' });
  assert.equal(res.status, 200); const j = await res.json(); assert.deepEqual(j, { success: true, emailed: true });
  assert.match(JSON.stringify(mailCalls[0].body.to), /owner@example\.test/); assert.match(mailCalls[0].body.subject, /New Subscriber/);
  assert.match(JSON.stringify(mailCalls[1].body.to), /sub1@example\.org/);
});

test('subscribe: an address cannot be mailed more than twice an hour', async () => {
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await (await post('/subscribe', { email: 'bombed@example.org' })).json());
  assert.deepEqual(results.map((r) => r.emailed), [true, true, false]);
  assert.ok(results.every((r) => r.success === true), 'the owner is still notified of each request');
});

test('subscribe: if nothing could be sent the visitor is not told it worked', async () => {
  mailMode = 'fail';
  const orig = console.error; console.error = () => {};
  let res; try { res = await post('/subscribe', { email: 'nofail@example.org' }); } finally { console.error = orig; }
  assert.equal(res.status, 503);
});

test('subscribe: rejects an invalid address without sending anything', async () => {
  const res = await post('/subscribe', { email: 'nope' });
  assert.equal(res.status, 400); await settle(); assert.equal(mailCalls.length, 0);
});

test('quiz report: owner is notified first and the visitor report is sent once per hour-limit', async () => {
  const res = await post('/quiz-report', { email: 'quiz@example.org', category: 'Developing', score: 14, maxScore: 28 });
  assert.equal(res.status, 200); const j = await res.json(); assert.equal(j.success, true); assert.equal(j.emailed, true);
  assert.match(mailCalls[0].body.subject, /Quiz Lead/); assert.match(mailCalls[1].body.subject, /Your Insurability Snapshot: Developing \(50%\)/);
  assert.match(mailCalls[1].body.html, /Developing/);
});

test('concierge: the transcript reaches the owner with reply-to set', async () => {
  const res = await post('/concierge', { name: 'Bo', email: 'bo@example.org', outcome: 'pilot', answers: [{ question: 'Q1', answer: 'A1' }] });
  assert.equal(res.status, 200); await settle();
  assert.match(mailCalls[0].body.subject, /Concierge Lead/); assert.equal(mailCalls[0].body.reply_to, 'bo@example.org');
});

test('billing is inert (503) until Stripe is configured', async () => {
  const res = await post('/billing/checkout', { tier: 'standard' });
  assert.equal(res.status, 503); assert.equal((await res.json()).error, 'billing_not_configured');
});

test('security.txt is served as plain text with the required fields', async () => {
  const res = await fetch(base + '/.well-known/security.txt');
  assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /text\/plain/);
  const txt = await res.text(); assert.match(txt, /^Contact: https:\/\//m); assert.match(txt, /^Expires: 20\d\d-/m);
  const expires = new Date(txt.match(/^Expires: (.+)$/m)[1]);
  assert.ok(expires > new Date(), 'security.txt must not be expired'); assert.ok(expires - new Date() < 366 * 86400000, 'RFC 9116: Expires should be within a year');
});

test('the icon script is self-hosted and the CSP no longer allows unpkg', async () => {
  const js = await fetch(base + '/js/vendor/lucide-1.92.0.min.js');
  assert.equal(js.status, 200); assert.match(js.headers.get('content-type'), /javascript/);
  const home = await fetch(base + '/'); const csp = home.headers.get('content-security-policy');
  assert.ok(!/unpkg/.test(csp)); assert.match(csp, /script-src 'self' 'unsafe-inline'/);
  assert.ok(!/unpkg/.test(home.headers.get('link') || ''));
  const html = await home.text(); assert.ok(!/unpkg\.com/.test(html)); assert.match(html, /\/js\/vendor\/lucide-1\.92\.0\.min\.js/);
});

test('every public page has the spam-trap field wired to the contact request', async () => {
  const home = await (await fetch(base + '/')).text();
  assert.match(home, /name="hp_url"/); assert.match(home, /hp_url: \(document\.getElementById\('hp-url'\)/);
  const pqc = await (await fetch(base + '/pqc-readiness.html')).text();
  assert.match(pqc, /name="hp_url"/); assert.match(pqc, /hp_url: v\('hp_url'\)/);
});

test('health check still works', async () => {
  const res = await fetch(base + '/health'); assert.equal(res.status, 200); assert.equal((await res.json()).status, 'ok');
});

test('no page uses inline event handlers (the CSP blocks them, which silently breaks the buttons)', async () => {
  for (const page of ['/', '/pqc-readiness.html', '/ai-security-assessment.html', '/hipaa-compliance.html']) {
    const html = await (await fetch(base + page)).text();
    assert.ok(!/\son(click|change|submit|input|keypress|load)\s*=/i.test(html.replace(/`[\s\S]*?`/g, '')), `${page} still has an inline handler`);
  }
  const js = await (await fetch(base + '/js/concierge.js')).text();
  assert.ok(!/\son(click|change|submit)\s*=/.test(js));
});

test('offering numbers are gone from every page', async () => {
  for (const page of ['/', '/pqc-readiness.html']) {
    const html = await (await fetch(base + page)).text();
    assert.ok(!/offering\s*0\d/i.test(html), `${page} still says Offering 0N`);
    assert.ok(!/MODEL 0\d/.test(html), `${page} still says MODEL 0N`);
  }
});

test('prices are behind a click: no amount appears outside a hidden price block', async () => {
  for (const page of ['/', '/pqc-readiness.html']) {
    const html = await (await fetch(base + page)).text();
    const visible = html
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<span class="pg-val"[^>]*hidden[^>]*>[\s\S]*?<\/span>(?=<\/span>)/g, '')   // gated values
      .replace(/<span class="pg-val" hidden>[\s\S]*?<\/span>/g, '');
    const left = (visible.match(/(?:US)?\$\s?\d[\d,]{2,}/g) || []).filter((m) => !/100,000|10M/.test(m));
    assert.deepEqual(left, [], `${page} shows a price without a click: ${left.join(', ')}`);
  }
});

test('the new program PDF is served and the old one is gone', async () => {
  const ok = await fetch(base + '/downloads/Laurelshield-PQC-Readiness-Program-Profile-v1.4.pdf');
  assert.equal(ok.status, 200); assert.match(ok.headers.get('content-type'), /pdf/);
  assert.equal((await fetch(base + '/downloads/Laurelshield-PQC-Readiness-Program-Profile-v1.3.pdf')).status, 404);
});

test('the scrolling keyword bands are gone', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.ok(!/class="ticker/.test(html));
  const css = await (await fetch(base + '/css/motion.css')).text();
  assert.ok(!/ticker/.test(css));
});
