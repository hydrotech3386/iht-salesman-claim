'use strict';
const { handleClaimScan } = require('../claim-scan');

const UID = 'uid-test-1';
const NOW = Date.UTC(2026, 11, 28, 4, 0, 0);
const FAKE_KEY = 'fake-key-for-tests';
const b64 = bytes => Buffer.alloc(bytes, 7).toString('base64');
const photo = (over = {}) => ({ mediaType: 'image/jpeg', dataBase64: b64(12), ...over });

/* The parts of the Realtime Database the function uses. Like the real one, a transaction
   first runs on an empty local cache and then again on the stored value. */
function fakeDb(data = {}) {
  const store = new Map(Object.entries(data));
  const copy = v => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  return {
    store,
    ref: path => ({
      once: async () => ({ val: () => copy(store.get(path)) }),
      transaction: async update => {
        update(null);
        store.set(path, copy(update(copy(store.get(path)))));
        return { committed: true };
      },
    }),
  };
}

const reply = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const answer = (obj, over = {}) =>
  reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], ...over });

/* Runs one scan with everything valid unless overridden. */
function setup(over = {}) {
  const calls = [];
  const staff = 'staff' in over ? over.staff : { name: 'Test Person', role: 'salesman' };
  const db = over.db || fakeDb({ [`staff/${UID}`]: staff, ...over.data });
  const respond = over.respond || (() => answer({ readings: [], note: '' }));
  const deps = {
    db,
    env: over.env || { ANTHROPIC_API_KEY: FAKE_KEY },
    now: over.now || (() => NOW),
    timeoutMs: over.timeoutMs,
    fetchFn: async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return respond(url, init); },
  };
  const auth = 'auth' in over ? over.auth
    : { uid: UID, token: { firebase: { sign_in_provider: 'password' } } };
  const scan = (data = { kind: 'odometer', images: [photo()] }) => handleClaimScan({ auth, data }, deps);
  return { scan, calls, db };
}

module.exports = { UID, NOW, FAKE_KEY, b64, photo, fakeDb, reply, answer, setup };
