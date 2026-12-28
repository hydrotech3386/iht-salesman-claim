'use strict';
/* The work behind claimScanReceipt. fetch, the database, the environment and the clock are
   passed in, so the tests need no network and no key. */
const { HttpsError } = require('firebase-functions/v2/https');
const {
  RECEIPT_SCHEMA, receiptPrompt, TNG_SCHEMA, TNG_PROMPT, ODO_SCHEMA, ODO_PROMPT,
} = require('./prompts');

const API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-opus-5';
const UPSTREAM_TIMEOUT_MS = 50 * 1000;

const ACTIVE_ROLES = ['management', 'admin', 'account', 'salesman', 'staff'];   // VALID_ROLES in index.html
const CATEGORIES = ['parking', 'fne', 'others'];
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 7 * 1024 * 1024;      // about 9.3 MB as base64; a callable takes 10 MB

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MAX_PER_MINUTE = 10;
const MAX_PER_DAY = 100;

/* ---------- who is asking ---------- */
async function requireActiveStaff(auth, db) {
  if (!auth || !auth.uid) throw new HttpsError('unauthenticated', 'Please sign in again');
  if (auth.token?.firebase?.sign_in_provider === 'anonymous')
    throw new HttpsError('permission-denied', 'Sign in with your staff account to scan');

  const staff = (await db.ref(`staff/${auth.uid}`).once('value')).val();
  const role = String(staff?.role || '').toLowerCase();
  const status = String(staff?.status || '').toLowerCase();
  if (!staff || status === 'suspended' || !ACTIVE_ROLES.includes(role))
    throw new HttpsError('permission-denied', 'Your account is not allowed to scan. Contact your admin');
  return auth.uid;
}

/* ---------- what they sent ---------- */
const bad = msg => new HttpsError('invalid-argument', msg);

function taskFor(data) {
  switch (data?.kind) {
    case 'odometer': return { prompt: ODO_PROMPT, schema: ODO_SCHEMA, maxTokens: 2000 };
    case 'tng':      return { prompt: TNG_PROMPT, schema: TNG_SCHEMA, maxTokens: 8000 };
    case 'receipt':
      if (!CATEGORIES.includes(data.category)) throw bad('Unknown receipt category');
      return { prompt: receiptPrompt(data.category), schema: RECEIPT_SCHEMA, maxTokens: 4000 };
  }
  throw bad('Unknown kind of scan');
}

function imageBlocks(images) {
  if (!Array.isArray(images) || !images.length) throw bad('No photos to read.');
  if (images.length > MAX_IMAGES) throw bad(`Too many photos — send ${MAX_IMAGES} at most`);

  let total = 0;
  return images.map(img => {
    const type = img?.mediaType, b64 = img?.dataBase64;
    if (!MEDIA_TYPES.includes(type)) throw bad('Only JPEG, PNG, WebP or GIF photos can be read');
    if (typeof b64 !== 'string' || !b64 || b64.length % 4) throw bad('A photo was damaged in sending');

    // Sizes come from the length, so an oversize photo is refused before it is decoded.
    const size = b64.length / 4 * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
    total += size;
    if (size > MAX_IMAGE_BYTES) throw bad('A photo is too large — 5 MB at most');
    if (total > MAX_TOTAL_BYTES) throw bad('The photos are too large together — send fewer at a time');

    // Buffer skips bad characters silently; only clean base64 survives the round trip.
    if (Buffer.from(b64, 'base64').toString('base64') !== b64) throw bad('A photo was damaged in sending');
    return { type: 'image', source: { type: 'base64', media_type: type, data: b64 } };
  });
}

/* ---------- how often ----------
   /aiRateLimit/{uid}/claude is a list of the times of this person's calls in the last 24 hours
   (100 at most). It is shared with the Invoice Tracker, so both apps draw on one budget. */
async function takeRateSlot(db, uid, now) {
  let reason = null;
  // Always returns a value: aborting would decide on this instance's cached copy without asking
  // the server. The last run of this callback is the one the server accepted.
  const { committed } = await db.ref(`aiRateLimit/${uid}/claude`).transaction(current => {
    const day = Object.values(current || {}).filter(t => typeof t === 'number' && t > now - DAY_MS);
    const minute = day.filter(t => t > now - MINUTE_MS);
    reason = day.length >= MAX_PER_DAY ? 'Daily scan limit reached — try again tomorrow'
      : minute.length >= MAX_PER_MINUTE ? 'Too many scans — wait a minute and try again'
      : null;
    return reason ? day : [...day, now];
  });
  if (reason) throw new HttpsError('resource-exhausted', reason);
  if (!committed) throw new HttpsError('unavailable', 'The scanner is busy — try again');
}

/* ---------- the Claude call ---------- */
async function callClaude({ prompt, schema, maxTokens }, blocks, { fetchFn, key, timeoutMs }) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let res, body;
  try {
    res = await fetchFn(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: maxTokens,
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content: [...blocks, { type: 'text', text: prompt }] }],
      }),
      signal: abort.signal,
    });
    body = await res.json().catch(e => { if (abort.signal.aborted) throw e; return null; });
  } catch (e) {
    if (abort.signal.aborted)
      throw new HttpsError('deadline-exceeded', 'The AI took too long to answer — try again');
    console.error('claimScanReceipt: could not reach the AI service:', e?.cause?.code || e?.name);
    throw new HttpsError('unavailable', 'Could not reach the AI service — try again');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    console.error('claimScanReceipt: AI service error', res.status, body?.error?.type || '');
    // The key was refused: nothing the person scanning can act on.
    if (res.status === 401 || res.status === 403)
      throw new HttpsError('internal', 'AI is not set up correctly — contact your admin');
    throw new HttpsError(res.status === 429 || res.status >= 500 ? 'unavailable' : 'internal',
      body?.error?.message || `AI service error ${res.status}`);
  }
  if (body?.stop_reason === 'refusal')
    throw new HttpsError('failed-precondition', 'The AI declined to read this image.');

  const text = (body?.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* reported below */ }
  if (!parsed || typeof parsed !== 'object') {
    console.error('claimScanReceipt: unreadable answer, stop_reason', body?.stop_reason);
    throw new HttpsError('internal', 'The AI gave an incomplete answer — try again');
  }
  return parsed;
}

async function handleClaimScan(request, deps) {
  const { db, env, fetchFn, now = Date.now, timeoutMs = UPSTREAM_TIMEOUT_MS } = deps;
  const uid = await requireActiveStaff(request.auth, db);
  const task = taskFor(request.data);
  const blocks = imageBlocks(request.data.images);

  const key = (env.ANTHROPIC_API_KEY || '').trim();
  if (!key) {
    console.error('claimScanReceipt: ANTHROPIC_API_KEY is not set');
    throw new HttpsError('internal', 'AI is not set up — contact your admin');
  }
  await takeRateSlot(db, uid, now());
  return callClaude(task, blocks, { fetchFn, key, timeoutMs });
}

module.exports = { handleClaimScan };
