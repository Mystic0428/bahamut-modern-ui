#!/usr/bin/env node
/**
 * Unit tests for Better Baha Image Uploader core logic.
 * Runs cleanly in Node.js with zero external dependencies.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../src/image-uploader-core.js');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('=== Image Uploader Core Unit Tests ===');

await test('isSafeImageUrl accepts only https Bahamut/Gamer URLs without syntax-breaking chars', () => {
  for (const url of [
    'https://truth.bahamut.com.tw/s01/202610/abc.PNG',
    'https://im.bahamut.com.tw/a.jpg',
    'https://p2.bahamut.com.tw/B/2KU/a.webp',
    'https://picc.gamer.com.tw/test.gif'
  ]) {
    assert.equal(core.isSafeImageUrl(url), true, url);
  }
  for (const url of [
    'javascript:alert(1)',
    'http://truth.bahamut.com.tw/a.png',
    'https://evil.com/a.png',
    'https://truth.bahamut.com.tw.evil.com/a.png',
    'https://evilbahamut.com.tw/a.png',
    'https://truth.bahamut.com.tw/a.png]x[/img]',
    'https://truth.bahamut.com.tw/a b.png',
    'https://truth.bahamut.com.tw/a".png',
    'https://u:p@truth.bahamut.com.tw/a.png',
    'data:image/png;base64,AAAA',
    '',
    null,
    { toString: () => 'https://truth.bahamut.com.tw/a.png' }
  ]) {
    assert.equal(core.isSafeImageUrl(url), false, String(url));
  }
});

await test('extractImageSources accepts pure images, rejects Excel/Word text+preview and plain URLs', () => {
  const png = new Blob(['img'], { type: 'image/png' });
  const txt = new Blob(['hi'], { type: 'text/plain' });

  // Pure image file -> accepted
  assert.equal(
    core.extractImageSources({ files: [png], getData: () => '' }).length,
    1
  );

  // Image file + image URL in text/plain -> accepted
  assert.equal(
    core.extractImageSources({
      files: [png],
      getData: () => 'https://truth.bahamut.com.tw/s01/test.png'
    }).length,
    1
  );

  // Excel / Word copy: image preview + real plain text -> rejected (leave to native text paste)
  assert.equal(
    core.extractImageSources({
      files: [png],
      getData: () => 'Cell A1\tCell B1'
    }).length,
    0
  );

  // Plain image URL without file -> rejected (leave to native paste)
  assert.equal(
    core.extractImageSources({
      files: [],
      getData: () => 'https://example.com/photo.png'
    }).length,
    0
  );

  // Non-image file -> rejected
  assert.equal(
    core.extractImageSources({ files: [txt], getData: () => '' }).length,
    0
  );

  // Fallback to DataTransferItemList when dt.files is empty
  const fromItems = core.extractImageSources({
    files: [],
    items: [{ kind: 'file', type: 'image/webp', getAsFile: () => png }],
    getData: () => ''
  });
  assert.equal(fromItems.length, 1);
  assert.equal(fromItems[0].file, png);
});

await test('sanitizeHistoryList filters unsafe URLs, deduplicates, and enforces HISTORY_LIMIT', () => {
  const dirty = [
    { url: 'https://truth.bahamut.com.tw/ok.png', time: 100, size: 2048, width: 800, height: 600, via: 'drop' },
    { url: 'https://truth.bahamut.com.tw/ok.png', time: 50, size: 1000 },
    { url: 'javascript:alert(1)', time: 1, size: 1 },
    { url: 'https://evil.com/a.png', time: 1, size: 1 },
    null,
    'https://truth.bahamut.com.tw/not-an-object.png'
  ];
  const clean = core.sanitizeHistoryList(dirty);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].url, 'https://truth.bahamut.com.tw/ok.png');
  assert.equal(clean[0].via, 'drop');
  assert.equal(clean[0].width, 800);

  const overLimit = Array.from({ length: core.HISTORY_LIMIT + 15 }, (_, i) => ({
    url: `https://truth.bahamut.com.tw/img-${i}.png`,
    time: i + 1,
    size: 100
  }));
  assert.equal(core.sanitizeHistoryList(overLimit).length, core.HISTORY_LIMIT);
});

await test('createHistoryStore serializes concurrent writes without losing entries', async () => {
  const backing = {};
  const fakeStorage = {
    get(defaults, cb) {
      setTimeout(() => {
        const out = { ...defaults };
        for (const k of Object.keys(defaults)) {
          if (Object.prototype.hasOwnProperty.call(backing, k)) {
            out[k] = structuredClone(backing[k]);
          }
        }
        cb(out);
      }, 5);
    },
    set(payload, cb) {
      setTimeout(() => {
        for (const [k, v] of Object.entries(payload)) {
          backing[k] = structuredClone(v);
        }
        cb();
      }, 8);
    }
  };

  const store = core.createHistoryStore(fakeStorage);
  await Promise.all([
    store.add({ url: 'https://truth.bahamut.com.tw/1.png', time: 1, size: 10 }),
    store.add({ url: 'https://truth.bahamut.com.tw/2.png', time: 2, size: 20 }),
    store.add({ url: 'https://truth.bahamut.com.tw/3.png', time: 3, size: 30 })
  ]);

  const loaded = await store.load();
  assert.deepEqual(
    loaded.map((x) => x.url),
    [
      'https://truth.bahamut.com.tw/3.png',
      'https://truth.bahamut.com.tw/2.png',
      'https://truth.bahamut.com.tw/1.png'
    ]
  );

  await store.remove('https://truth.bahamut.com.tw/2.png');
  assert.equal((await store.load()).length, 2);

  await assert.rejects(
    store.add({ url: 'https://evil.com/x.png', time: 4, size: 10 }),
    /無效/
  );

  await store.clear();
  assert.deepEqual(await store.load(), []);
});

await test('uploadToBaha validates returned URL, uses bsn endpoints, and reports login errors', async () => {
  const seenUrls = [];
  const makeFetch = (queue) => async (url) => {
    seenUrls.push(url);
    return { ok: true, json: async () => queue.shift() };
  };

  const goodUrl = 'https://truth.bahamut.com.tw/s01/202612/good.png';
  const res = await core.uploadToBaha(
    new Blob(['x'], { type: 'image/png' }),
    '60030',
    { fetchImpl: makeFetch([{ token: 't1' }, { token: 't2' }, { data: { list: [goodUrl] } }]) }
  );
  assert.equal(res, goodUrl);
  assert.ok(seenUrls[0].includes('image_token.php?bsn=60030'));
  assert.equal(seenUrls[1], core.API.upload);
  assert.ok(seenUrls[2].includes('image_upload.php?token=t2&bsn=60030'));

  // Non-Bahamut returned URL rejected
  await assert.rejects(
    core.uploadToBaha(
      new Blob(['x'], { type: 'image/png' }),
      '60030',
      { fetchImpl: makeFetch([{ token: 't1' }, { token: 't2' }, { data: { list: ['javascript:alert(1)'] } }]) }
    ),
    /網址不正確/
  );

  // ERR_NOLOGIN maps to friendly login prompt
  await assert.rejects(
    core.uploadToBaha(
      new Blob(['x'], { type: 'image/png' }),
      '',
      { fetchImpl: makeFetch([{ error: { message: 'ERR_NOLOGIN' } }]) }
    ),
    /請先登入巴哈姆特/
  );
});

await test('normalizeSettings and parseBsn enforce safe defaults', () => {
  assert.deepEqual(core.normalizeSettings(undefined), { enabled: true });
  assert.deepEqual(core.normalizeSettings({ enabled: false }), { enabled: false });
  assert.equal(core.parseBsn('60030'), '60030');
  assert.equal(core.parseBsn('abc', '?bsn=60076&snA=1'), '60076');
  assert.equal(core.parseBsn('../bad', '?bsn=evil'), '');
});

if (process.exitCode) {
  console.error('\nIMAGE UPLOADER UNIT TESTS FAILED');
  process.exit(1);
} else {
  console.log(`\nALL ${passed} IMAGE UPLOADER UNIT TESTS PASSED`);
}
