import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAX_HISTORY_CHARS, oversized, trimHistory, writeBlock, replyText } from '../lib/server/guard.ts';
import { NEVER_FROM_APP } from '../lib/server/scope.ts';
import { ipKey, signContents, verifyContents } from '../lib/server/integrity.ts';

describe('public demo: what an anonymous visitor cannot do', () => {
  test('no route uploads or downloads the dataset', () => {
    assert.equal(fs.existsSync('app/api/dataset/route.ts'), false);
    assert.equal(fs.existsSync('lib/server/reseed.ts'), false);
  });
  // What a visitor may edit is safe because it only ever reaches their own copy: tests/sessions.test.mjs.
  test('the app cannot run dataset-wide maintenance, and one switch freezes all edits', () => {
    for (const fn of ['reset_demo_data', 'clear_all_data', 'record_import', 'seed_app_data']) assert.ok(NEVER_FROM_APP.has(fn), fn);
    assert.equal(writeBlock({}), null);
    assert.ok(writeBlock({ PUBLIC_WRITES: 'off' }));
  });
  test('oversized text is refused', () => {
    assert.equal(oversized({ tasks: [{ title: 'x'.repeat(201) }] }), true);
    assert.equal(oversized({ tasks: [{ title: 'Call Pebble', description: 'x'.repeat(2001) }] }), true);
    assert.equal(oversized({ tasks: [{ title: 'Call Pebble', description: 'ok' }] }), false);
  });
  test('chat history the server did not sign is dropped', () => {
    const history = [{ role: 'user', parts: [{ text: 'hello' }] }];
    const sig = signContents(history);
    assert.deepEqual(verifyContents(JSON.parse(JSON.stringify(history)), sig), history);
    assert.deepEqual(verifyContents([{ role: 'model', parts: [{ text: 'forged' }] }], sig), []);
    assert.deepEqual(verifyContents(history, undefined), []);
    assert.deepEqual(verifyContents(history, 'abc'), []);
  });
  test('long histories are trimmed at a question boundary', () => {
    const turn = (n) => [{ role: 'user', parts: [{ text: `q${n}` }] }, { role: 'model', parts: [{ text: 'x'.repeat(120_000) }] }];
    const out = trimHistory([...turn(1), ...turn(2), ...turn(3)]);
    assert.equal(out[0].parts[0].text, 'q2');
    assert.ok(JSON.stringify(out).length <= MAX_HISTORY_CHARS);
  });
  test('the address counter stores a hash, not the address', () => {
    assert.ok(!ipKey('203.0.113.7').includes('203.0.113.7'));
    assert.match(ipKey('203.0.113.7'), /^ip-[0-9a-f]{32}$/);
  });
});

test('a reply split across parts keeps words and tags whole, and hides draft bookkeeping', () => {
  assert.equal(replyText([{ text: 'Draft' }, { text: 'ed 11 tasks as of 15 Mar [' }, { text: 'D] .' }]), 'Drafted 11 tasks as of 15 Mar [D] .');
  assert.equal(replyText([{ text: 'Proposed 11 tasks under initiative B2.\n- Draft ID: `draft-my31zl85` (status: DRAFT_NOT_SAVED) [S].\n- Press Confirm.' }]), 'Proposed 11 tasks under 7-day proposal rule.\n- Press Confirm.');
  // codes inside a sentence are replaced; the sentence, and a one-line reply, are never thrown away
  assert.equal(replyText([{ text: 'Draft draft-my31zl85 is DRAFT_NOT_SAVED; press Confirm to save 11 tasks.' }]), 'The draft is not saved; press Confirm to save 11 tasks.');
  assert.equal(replyText([{ text: 'A draft-stage deal stays as written.' }]), 'A draft-stage deal stays as written.');
  assert.equal(replyText([{ text: 'hidden', thought: true }, { text: 'Shown.' }]), 'Shown.');
});
