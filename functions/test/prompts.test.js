'use strict';
/* index.html and prompts.js each hold the prompts and schemas. They must stay the same. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const server = require('../prompts');

const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
const cut = (from, to) => {
  const i = html.indexOf(from), j = html.indexOf(to, i);
  assert.ok(i >= 0 && j > i, `${from} not found in index.html`);
  return html.slice(i, j);
};
const client = vm.runInNewContext(
  cut('const RECEIPT_SCHEMA', 'async function scanReceipts') +
  cut('const TNG_SCHEMA', 'async function scanTng') +
  cut('const ODO_SCHEMA', '/* One photo, one box.') +
  '({ RECEIPT_SCHEMA, receiptPrompt, TNG_SCHEMA, TNG_PROMPT, ODO_SCHEMA, ODO_PROMPT })');

test('prompts match', () => {
  for (const c of ['parking', 'fne', 'others'])
    assert.equal(server.receiptPrompt(c), client.receiptPrompt(c));
  assert.equal(server.TNG_PROMPT, client.TNG_PROMPT);
  assert.equal(server.ODO_PROMPT, client.ODO_PROMPT);
});
test('schemas match', () => {
  for (const s of ['RECEIPT_SCHEMA', 'TNG_SCHEMA', 'ODO_SCHEMA'])
    assert.equal(JSON.stringify(server[s]), JSON.stringify(client[s]));
});
test('no API key handling in the page', () => {
  assert.doesNotMatch(html, /api\.anthropic\.com|x-api-key|appSettings|claudeApiKey|sk-ant/);
});
test('the inline script has no syntax errors', () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length);
  scripts.forEach(m => new vm.Script(m[1]));
});
