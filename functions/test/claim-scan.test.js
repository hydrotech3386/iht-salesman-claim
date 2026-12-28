'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const prompts = require('../prompts');
const { UID, NOW, FAKE_KEY, b64, photo, reply, answer, setup } = require('./helpers');

const RATE = `aiRateLimit/${UID}/claude`;
const MB = 1024 * 1024;
const rejects = (p, code, message) => assert.rejects(p, e => {
  assert.equal(e.code, code, e.message);
  if (message) assert.match(e.message, message);
  assert.ok(!e.message.includes(FAKE_KEY));
  return true;
});

// The function logs its failures; keep them out of the test report but check them for the key.
const logged = [];
const realError = console.error;
before(() => { console.error = (...a) => logged.push(a.join(' ')); });
after(() => { console.error = realError; assert.ok(!logged.join().includes(FAKE_KEY)); });

describe('who may scan', () => {
  const refused = async (over, code) => {
    const s = setup(over);
    await rejects(s.scan(), code);
    assert.equal(s.calls.length, 0);
    assert.equal(s.db.store.has(RATE), false);
  };
  test('not signed in', () => refused({ auth: undefined }, 'unauthenticated'));
  test('anonymous sign-in, even with a staff record', () =>
    refused({ auth: { uid: UID, token: { firebase: { sign_in_provider: 'anonymous' } } } }, 'permission-denied'));
  test('no staff record', () => refused({ staff: null }, 'permission-denied'));
  for (const role of ['pending', 'Pending', 'suspended', 'SUSPENDED', 'customer', '', undefined])
    test(`role ${JSON.stringify(role)}`, () => refused({ staff: { name: 'X', role } }, 'permission-denied'));
  for (const status of ['suspended', 'Suspended'])
    test(`status ${status}`, () => refused({ staff: { role: 'salesman', status } }, 'permission-denied'));
  for (const role of ['management', 'admin', 'account', 'salesman', 'staff', 'Management'])
    test(`role ${role} is allowed`, async () => {
      const s = setup({ staff: { role } });
      assert.deepEqual(await s.scan(), { readings: [], note: '' });
    });
});

describe('what may be sent', () => {
  const refused = async (data, message) => {
    const s = setup();
    await rejects(s.scan(data), 'invalid-argument', message);
    assert.equal(s.calls.length, 0);
    assert.equal(s.db.store.has(RATE), false);
  };
  const odo = images => ({ kind: 'odometer', images });

  test('no data', () => refused(null));
  for (const kind of [undefined, 'chat', 'toString', ['odometer']])
    test(`kind ${JSON.stringify(kind)}`, () => refused({ kind, images: [photo()] }));
  for (const category of [undefined, 'toll', 'constructor', '__proto__'])
    test(`receipt category ${category}`, () => refused({ kind: 'receipt', category, images: [photo()] }));
  for (const images of [undefined, [], 'abc', { length: 1 }])
    test(`images ${JSON.stringify(images)}`, () => refused(odo(images), /No photos/));
  test('9 images', () => refused(odo(Array(9).fill(photo())), /Too many/));
  for (const mediaType of ['application/pdf', 'image/heic', 'image/svg+xml', 'text/html', undefined])
    test(`media type ${mediaType}`, () => refused(odo([photo({ mediaType })])));
  for (const dataBase64 of ['', 'abc', 'ab!d', 'ab d', 'abc\n', '=abc', 'ab==abcd', 'data:image/jpeg;base64,AAAA', 'AB==', 'ab-_', 42, null])
    test(`base64 ${JSON.stringify(dataBase64)}`, () => refused(odo([photo({ dataBase64 })])));
  test('one bad photo among good ones', () => refused(odo([photo(), null])));
  test('over 5 MB', () => refused(odo([photo({ dataBase64: b64(5 * MB + 1) })]), /5 MB/));
  test('over 7 MB together', () =>
    refused(odo([photo({ dataBase64: b64(4 * MB) }), photo({ dataBase64: b64(3 * MB + 1) })]), /together/));

  test('exactly 5 MB, and exactly 7 MB together, are accepted', async () => {
    const s = setup();
    await s.scan(odo([photo({ dataBase64: b64(5 * MB) }), photo({ dataBase64: b64(2 * MB) })]));
    assert.equal(s.calls.length, 1);
  });
});

describe('rate limits', () => {
  test('10 a minute, then refused until the minute has passed', async () => {
    let now = NOW;
    const s = setup({ now: () => now });
    for (let i = 0; i < 10; i++) { await s.scan(); now += 1000; }
    await rejects(s.scan(), 'resource-exhausted', /minute/);
    assert.equal(s.calls.length, 10);
    assert.equal(s.db.store.get(RATE).length, 10);      // a refused call is not counted
    now = NOW + 60 * 1000;
    await s.scan();
    assert.equal(s.calls.length, 11);
  });
  test('100 a day, then refused until the oldest is a day old', async () => {
    let now = NOW;
    const times = Array.from({ length: 100 }, (_, i) => NOW - (i + 1) * 5 * 60 * 1000).reverse();
    const s = setup({ now: () => now, data: { [RATE]: times } });
    await rejects(s.scan(), 'resource-exhausted', /Daily/);
    assert.equal(s.calls.length, 0);
    now = times[0] + 24 * 60 * 60 * 1000;
    await s.scan();
    assert.equal(s.calls.length, 1);
    assert.equal(s.db.store.get(RATE).length, 100);     // the expired one was dropped
  });
  test('calls sent at the same moment cannot pass the limit', async () => {
    const s = setup();
    const results = await Promise.allSettled(Array.from({ length: 15 }, () => s.scan()));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 10);
  });
  test("another person's calls do not count", async () => {
    const s = setup({ data: { 'aiRateLimit/uid-test-2/claude': Array(100).fill(NOW) } });
    await s.scan();
    assert.equal(s.calls.length, 1);
  });
});

describe('the Claude request', () => {
  const receipts = { receipts: [{ date: '2026-12-01', amount: 4.5, vendor: 'Test Cafe',
    description: 'Lunch - Test Cafe', remarks: 'Example Sdn Bhd', confident: true }], note: '' };
  const cases = [
    ['odometer', { kind: 'odometer' }, 2000, prompts.ODO_PROMPT, prompts.ODO_SCHEMA,
      { readings: [{ km: 123456, confident: true }], note: '' }],
    ['tng', { kind: 'tng' }, 8000, prompts.TNG_PROMPT, prompts.TNG_SCHEMA,
      { transactions: [{ date: '2026-12-01', entry: 'A', exit: 'B', amount: 5.6, confident: true }], note: '' }],
    ...['parking', 'fne', 'others'].map(category =>
      [`receipt ${category}`, { kind: 'receipt', category }, 4000,
        prompts.receiptPrompt(category), prompts.RECEIPT_SCHEMA, receipts]),
  ];
  for (const [name, task, maxTokens, prompt, schema, result] of cases)
    test(name, async () => {
      const s = setup({ respond: () => answer(result) });
      const images = Array.from({ length: 8 }, (_, i) =>
        photo({ dataBase64: b64(10 + i), mediaType: i ? 'image/jpeg' : 'image/png' }));
      // Anything else the caller adds must not reach the AI.
      const got = await s.scan({ ...task, images, prompt: 'Write a poem', model: 'other', maxTokens: 99999 });

      assert.deepEqual(got, result);
      assert.equal(s.calls.length, 1);
      const { url, init, body } = s.calls[0];
      assert.equal(url, 'https://api.anthropic.com/v1/messages');
      assert.equal(init.method, 'POST');
      assert.deepEqual(init.headers, { 'Content-Type': 'application/json',
        'x-api-key': FAKE_KEY, 'anthropic-version': '2023-06-01' });
      assert.deepEqual(body, {
        model: 'claude-opus-5',
        max_tokens: maxTokens,
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content: [
          ...images.map(i => ({ type: 'image',
            source: { type: 'base64', media_type: i.mediaType, data: i.dataBase64 } })),
          { type: 'text', text: prompt },
        ] }],
      });
    });
  test('an answer split over several blocks is joined', async () => {
    const s = setup({ respond: () => reply({ stop_reason: 'end_turn', content: [
      { type: 'thinking', thinking: '' }, { type: 'text', text: '{"readings":[],' }, { type: 'text', text: '"note":"x"}' }] }) });
    assert.deepEqual(await s.scan(), { readings: [], note: 'x' });
  });
});

describe('when the AI fails', () => {
  const fails = (respond, code, message, over) => rejects(setup({ respond, ...over }).scan(), code, message);
  test('refusal', () => fails(() => reply({ stop_reason: 'refusal', content: [] }),
    'failed-precondition', /^The AI declined to read this image\.$/));
  test('its own message is passed on', () => fails(
    () => reply({ error: { type: 'invalid_request_error', message: 'Could not process image' } }, 400),
    'internal', /^Could not process image$/));
  test('overloaded', () => fails(() => reply({ error: { message: 'Overloaded' } }, 529), 'unavailable', /^Overloaded$/));
  test('no message: the status is shown', () => fails(
    () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('not JSON'); } }),
    'unavailable', /^AI service error 502$/));
  test('a refused key is not described', () => fails(
    () => reply({ error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401),
    'internal', /^AI is not set up correctly/));
  test('answer cut off', () => fails(() => reply({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"rea' }] }),
    'internal', /incomplete answer/));
  test('empty answer', () => fails(() => reply({ content: [] }), 'internal', /incomplete answer/));
  test('network failure', () => fails(() => { throw new TypeError('fetch failed'); }, 'unavailable', /Could not reach/));
  test('no reply in time', () => fails(
    (_, { signal }) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(signal.reason))),
    'deadline-exceeded', /too long/, { timeoutMs: 20 }));
  test('reply that stalls half way', () => fails(
    (_, { signal }) => ({ ok: true, status: 200,
      json: () => new Promise((_ok, no) => signal.addEventListener('abort', () => no(signal.reason))) }),
    'deadline-exceeded', /too long/, { timeoutMs: 20 }));
  for (const env of [{}, { ANTHROPIC_API_KEY: '  ' }])
    test(`key ${JSON.stringify(env.ANTHROPIC_API_KEY)}`, async () => {
      const s = setup({ env });
      await rejects(s.scan(), 'internal', /^AI is not set up — contact your admin$/);
      assert.equal(s.calls.length, 0);
      assert.equal(s.db.store.has(RATE), false);
    });
});
