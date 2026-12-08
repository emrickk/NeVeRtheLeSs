import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyFromUrl, variantKey, variantUrl, variantWidthsFor } from './variant-urls.mjs'

test('variantWidthsFor: only widths clearly narrower than the original', () => {
  assert.deepEqual(variantWidthsFor(2000), [800, 1200])
  assert.deepEqual(variantWidthsFor(1440), [800, 1200])
  assert.deepEqual(variantWidthsFor(1439), [800])
  assert.deepEqual(variantWidthsFor(960), [800])
  assert.deepEqual(variantWidthsFor(959), [])
  assert.deepEqual(variantWidthsFor(0), [])
  assert.deepEqual(variantWidthsFor(undefined), [])
})

test('variantKey: width prefix in front of the unchanged key', () => {
  assert.equal(variantKey('2026/12/a-b.webp', 1200), 'w1200/2026/12/a-b.webp')
  assert.equal(variantKey('notes/x.webp', 800), 'w800/notes/x.webp')
})

test('variantKey: refuses non-WebP, unknown widths and variant keys', () => {
  assert.throws(() => variantKey('2026/12/a.jpg', 800), /WebP only/)
  assert.throws(() => variantKey('2026/12/a.webp', 640), /not a variant width/)
  assert.throws(() => variantKey('w800/2026/12/a.webp', 800), /already a variant/)
})

test('variantUrl and keyFromUrl: CDN WebP URLs only', () => {
  const url = 'https://cdn.theneverless.com/2026/12/a.webp'
  assert.equal(keyFromUrl(url), '2026/12/a.webp')
  assert.equal(variantUrl(url, 800), 'https://cdn.theneverless.com/w800/2026/12/a.webp')
  assert.equal(keyFromUrl('https://example.com/a.webp'), null)
  assert.equal(keyFromUrl('https://cdn.theneverless.com/a.gif'), null)
  assert.equal(keyFromUrl('https://cdn.theneverless.com/w800/2026/12/a.webp'), null)
  assert.equal(keyFromUrl('https://cdn.theneverless.com/a.webp?x=1'), null)
  assert.throws(() => variantUrl('https://example.com/a.webp', 800), /not a CDN WebP URL/)
})
