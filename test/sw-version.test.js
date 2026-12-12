// The service worker served to phones names its cache after a hash of the app shell, so updates always land.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from '../server.js';

test('sw.js is served with a content-hash cache name, stable between requests', async () => {
  const srv = createServer({ quiet: true, key: '', sarvamKey: '', geminiKey: '' });
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const a = await fetch(`${base}/sw.js`), b = await fetch(`${base}/sw.js`);
    const ta = await a.text(), tb = await b.text();
    const ca = ta.match(/const C = '([^']+)';/)?.[1], cb = tb.match(/const C = '([^']+)';/)?.[1];
    assert.match(ca, /^bolkhata-[A-Za-z0-9_-]{12}$/);
    assert.equal(ca, cb, 'same files, same name');
    const onDisk = readFileSync(new URL('../sw.js', import.meta.url), 'utf8').match(/const C = '([^']+)';/)[1];
    assert.notEqual(ca, onDisk, 'the hand-written name is replaced');
    assert.equal(a.headers.get('cache-control'), 'no-cache');
    const etag = a.headers.get('etag');
    assert.equal((await fetch(`${base}/sw.js`, { headers: { 'if-none-match': etag } })).status, 304);
  } finally { srv.close(); }
});
