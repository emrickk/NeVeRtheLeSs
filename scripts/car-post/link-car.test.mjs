import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setOwnershipPost } from './link-car.mjs';

const SAMPLE = `[
  {
    "id": "A-1",
    "title": "Car A · #1",
    "scale": "1:18",
    "verifiedOn": "2026-10-19",
    "displayImageVariants": {
      "images": [{ "width": 480, "url": "https://cdn.example/a.webp" }]
    },
    "ownershipPost": null,
    "imageCredit": "x"
  },
  {
    "id": "B-2",
    "title": "Car B",
    "scale": "1:64",
    "verifiedOn": "2026-10-20",
    "ownershipPost": "/posts/old-post/",
    "notes": { "ownershipPost": "nested, not a direct key" }
  },
  {
    "id": "C-3",
    "title": "Car C, no link yet",
    "scale": "1:43",
    "verifiedOn": "2026-10-21",
    "imageCredit": "y"
  },
  {
    "id": "D-4",
    "scale": "1:18",
    "imageCredit": "z"
  }
]
`;

/** Lines of `before` and `after` that differ, as [lineNumber, before, after]. */
function changedLines(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) out.push([i, a[i], b[i]]);
  }
  return out;
}

test('replaces an existing null ownershipPost in place', () => {
  const r = setOwnershipPost(SAMPLE, 'A-1', '/posts/car-a/');
  assert.equal(r.action, 'replaced');
  assert.equal(r.oldValue, null);
  assert.deepEqual(changedLines(SAMPLE, r.text), [
    [9, '    "ownershipPost": null,', '    "ownershipPost": "/posts/car-a/",'],
  ]);
  assert.equal(JSON.parse(r.text)[0].ownershipPost, '/posts/car-a/');
});

test('replaces an existing string value and leaves nested keys alone', () => {
  const r = setOwnershipPost(SAMPLE, 'B-2', '/posts/new-post/');
  assert.equal(r.oldValue, '/posts/old-post/');
  const car = JSON.parse(r.text)[1];
  assert.equal(car.ownershipPost, '/posts/new-post/');
  assert.equal(car.notes.ownershipPost, 'nested, not a direct key');
  assert.equal(changedLines(SAMPLE, r.text).length, 1);
});

test('inserts after verifiedOn with matching indentation when absent', () => {
  const r = setOwnershipPost(SAMPLE, 'C-3', '/posts/car-c/');
  assert.equal(r.action, 'inserted');
  const lines = r.text.split('\n');
  const at = lines.indexOf('    "verifiedOn": "2026-10-21",');
  assert.equal(lines[at + 1], '    "ownershipPost": "/posts/car-c/",');
  // Removing the inserted line gives back the original bytes exactly.
  lines.splice(at + 1, 1);
  assert.equal(lines.join('\n'), SAMPLE);
});

test('inserts after scale when there is no verifiedOn', () => {
  const r = setOwnershipPost(SAMPLE, 'D-4', '/posts/car-d/');
  const lines = r.text.split('\n');
  const at = lines.findIndex(
    (l, i) => l === '    "scale": "1:18",' && lines[i - 1] === '    "id": "D-4",'
  );
  assert.equal(lines[at + 1], '    "ownershipPost": "/posts/car-d/",');
  assert.equal(JSON.parse(r.text)[3].ownershipPost, '/posts/car-d/');
});

test('every byte outside the changed line is identical', () => {
  const r = setOwnershipPost(SAMPLE, 'A-1', '/posts/car-a/');
  const start = SAMPLE.indexOf('    "ownershipPost": null,');
  const oldLine = '    "ownershipPost": null,';
  const newLine = '    "ownershipPost": "/posts/car-a/",';
  assert.equal(r.text.slice(0, start), SAMPLE.slice(0, start));
  assert.equal(r.text.slice(start, start + newLine.length), newLine);
  assert.equal(r.text.slice(start + newLine.length), SAMPLE.slice(start + oldLine.length));
});

test('keeps CRLF line endings when inserting', () => {
  const crlf = SAMPLE.replace(/\n/g, '\r\n');
  const r = setOwnershipPost(crlf, 'C-3', '/posts/car-c/');
  assert.ok(
    r.text.includes('"verifiedOn": "2026-10-21",\r\n    "ownershipPost": "/posts/car-c/",\r\n')
  );
  assert.ok(!/[^\r]\n/.test(r.text));
});

test('fails on an unknown id', () => {
  assert.throws(() => setOwnershipPost(SAMPLE, 'Z-9', '/posts/x/'), /no car with id "Z-9"/);
});

test('fails on a duplicate id', () => {
  const dup = SAMPLE.replace('"id": "B-2"', '"id": "A-1"');
  assert.throws(() => setOwnershipPost(dup, 'A-1', '/posts/x/'), /appears 2 times/);
});

test('fails on a malformed post path', () => {
  for (const bad of [
    'posts/x/',
    '/posts/x',
    '/posts/X/',
    '/posts/a b/',
    '/blog/x/',
    '/posts/x/y/',
  ]) {
    assert.throws(() => setOwnershipPost(SAMPLE, 'A-1', bad), /post path must look like/, bad);
  }
});

test('fails when the car already holds two ownershipPost keys', () => {
  const twice = SAMPLE.replace(
    '    "imageCredit": "x"',
    '    "ownershipPost": "/posts/other/",\n    "imageCredit": "x"'
  );
  assert.throws(() => setOwnershipPost(twice, 'A-1', '/posts/x/'), /2 ownershipPost keys/);
});
