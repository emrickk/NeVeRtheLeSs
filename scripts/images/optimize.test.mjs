import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { encodeVariant, optimizeToWebp } from './optimize.mjs'

function isWebp(buf) {
  return buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
}

test('optimizeToWebp caps width at 2000 and outputs webp', async () => {
  const big = await sharp({
    create: { width: 4000, height: 3000, channels: 3, background: { r: 120, g: 80, b: 200 } },
  }).png().toBuffer()
  const out = await optimizeToWebp(big)
  assert.equal(out.width, 2000)
  assert.ok(isWebp(out.buffer), 'output should be WebP')
  assert.ok(out.bytes < big.length, 'output should be smaller than a 4000px PNG')
})

test('optimizeToWebp does not enlarge small images', async () => {
  const small = await sharp({
    create: { width: 300, height: 200, channels: 3, background: { r: 10, g: 10, b: 10 } },
  }).png().toBuffer()
  const out = await optimizeToWebp(small)
  assert.equal(out.width, 300)
})

test('optimizeToWebp embeds copyright EXIF', async () => {
  const img = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 60, g: 60, b: 60 } },
  }).png().toBuffer()
  const out = await optimizeToWebp(img)
  const meta = await sharp(out.buffer).metadata()
  assert.ok(meta.exif, 'webp should carry an EXIF chunk')
  assert.ok(meta.exif.toString('binary').includes('Emrick'), 'EXIF should name the author')
})

test('optimizeToWebp watermark marks the bottom-right corner', async () => {
  const img = await sharp({
    create: { width: 1200, height: 900, channels: 3, background: { r: 20, g: 20, b: 20 } },
  }).png().toBuffer()
  const plain = await optimizeToWebp(img)
  const marked = await optimizeToWebp(img, { watermark: true })
  assert.equal(marked.width, plain.width, 'watermark must not change dimensions')
  const corner = { left: 700, top: 800, width: 480, height: 80 }
  const [a, b] = await Promise.all([
    sharp(plain.buffer).extract(corner).raw().toBuffer(),
    sharp(marked.buffer).extract(corner).raw().toBuffer(),
  ])
  assert.notDeepEqual(a, b, 'bottom-right pixels should differ once marked')
})

// A photo-like frame: smooth gradients plus mild grain, so the encoder sees
// texture the way it does in a real photo (flat fills compress to nothing).
function photoLike(width, height) {
  const data = Buffer.alloc(width * height * 3)
  let seed = 11
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      const grain = (seed >> 27) - 8
      const i = (y * width + x) * 3
      data[i] = Math.max(0, Math.min(255, Math.round((x / width) * 200) + grain))
      data[i + 1] = Math.max(0, Math.min(255, Math.round((y / height) * 180) + grain))
      data[i + 2] = Math.max(0, Math.min(255, 90 + Math.round(60 * Math.sin(x / 37 + y / 53)) + grain))
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } })
}

test('encodeVariant keeps the frame: exact width, same aspect, smaller file', async () => {
  const master = await optimizeToWebp(await photoLike(2400, 1600).png().toBuffer(), { watermark: true })
  assert.equal(master.width, 2000)
  for (const width of [800, 1200]) {
    const v = await encodeVariant(master.buffer, width)
    const meta = await sharp(v.buffer).metadata()
    assert.equal(meta.format, 'webp')
    assert.equal(v.width, width)
    assert.equal(meta.width, width)
    assert.equal(meta.height, v.height)
    assert.ok(Math.abs(v.height - (master.height * width) / master.width) <= 1, `aspect kept at ${width}`)
    assert.equal(v.bytes, v.buffer.length)
    assert.ok(v.bytes < master.bytes, `${width}w (${v.bytes} B) should be smaller than ${master.bytes} B`)
  }
})

test('encodeVariant carries the copyright EXIF and keeps an ICC profile', async () => {
  const p3 = await photoLike(1600, 1000).withIccProfile('p3').webp().toBuffer()
  assert.ok((await sharp(p3).metadata()).icc, 'fixture should carry an ICC profile')
  const v = await encodeVariant(p3, 800)
  const meta = await sharp(v.buffer).metadata()
  assert.ok(meta.icc, 'variant should keep the ICC profile')
  assert.deepEqual(meta.icc, (await sharp(p3).metadata()).icc)
  assert.ok(meta.exif.toString('binary').includes('NeVeRtheLeSs'), 'EXIF should carry the copyright')
  assert.ok(meta.exif.toString('binary').includes('Emrick'), 'EXIF should name the author')

  const plain = await encodeVariant(await photoLike(1600, 1000).webp().toBuffer(), 800)
  assert.equal((await sharp(plain.buffer).metadata()).icc, undefined, 'no profile is invented')
})

test('encodeVariant never enlarges and carries a non-swapping orientation tag', async () => {
  const small = await photoLike(600, 400).webp().toBuffer()
  assert.equal((await encodeVariant(small, 800)).width, 600)
  const flipped = await photoLike(1600, 1000).webp().withMetadata({ orientation: 3 }).toBuffer()
  const v = await encodeVariant(flipped, 800)
  assert.equal((await sharp(v.buffer).metadata()).orientation, 3)
  const swapped = await photoLike(1600, 1000).webp().withMetadata({ orientation: 6 }).toBuffer()
  await assert.rejects(encodeVariant(swapped, 800), /orientation 6/)
})

test('encodeVariant refuses animated input', async () => {
  const frame = (r) => sharp({ create: { width: 40, height: 30, channels: 3, background: { r, g: 0, b: 0 } } }).png().toBuffer()
  const animated = await sharp([await frame(10), await frame(200)], { join: { animated: true } }).webp().toBuffer()
  assert.equal((await sharp(animated).metadata()).pages, 2)
  await assert.rejects(encodeVariant(animated, 800), /animated/)
})
