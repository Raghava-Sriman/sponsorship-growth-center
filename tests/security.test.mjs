import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ADMIN_ACTIONS, MAX_HISTORY_CHARS, oversized, trimHistory, writeBlock } from '../lib/server/guard.ts';
import { ipKey, signContents, verifyContents } from '../lib/server/integrity.ts';

const deployed = { VERCEL: '1' };

describe('public demo: what an anonymous visitor cannot do', () => {
  test('no route uploads or downloads the dataset', () => {
    assert.equal(fs.existsSync('app/api/dataset/route.ts'), false);
    assert.equal(fs.existsSync('lib/server/reseed.ts'), false);
  });
  test('reset and shared settings are refused on a deployment', () => {
    for (const a of ADMIN_ACTIONS) assert.ok(writeBlock(a, deployed), a);
    assert.ok(writeBlock('reset_demo', deployed));
  });
  test('demo actions still work; local runs keep every action; one switch freezes all writes', () => {
    assert.equal(writeBlock('create_tasks', deployed), null);
    assert.equal(writeBlock('change_stage', deployed), null);
    assert.equal(writeBlock('reset_demo', {}), null);
    assert.ok(writeBlock('create_tasks', { PUBLIC_WRITES: 'off' }));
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
