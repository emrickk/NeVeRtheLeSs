import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { loadDimensions } from './dimensions.mjs'
import { encodeVariant } from './optimize.mjs'
import { CDN_ORIGIN } from './variant-urls.mjs'
import { parseArgs, planImages, runVariants, runVerify } from './variants.mjs'

const WIDE = `${CDN_ORIGIN}/2026/12/wide.webp` // 1500 px: 800 and 1200
const MID = `${CDN_ORIGIN}/2026/12/mid.webp` // 1000 px: 800 only
const NARROW = `${CDN_ORIGIN}/2026/12/narrow.webp` // 900 px: none

async function photo(width, height, seed) {
  const data = Buffer.alloc(width * height * 3)
  for (let i = 0; i < data.length; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    data[i] = ((i % (width * 3)) / 12 + (seed >> 28)) & 0xff
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).webp({ quality: 80 }).toBuffer()
}

const fixtures = {
  [WIDE]: await photo(1500, 1000, 1),
  [MID]: await photo(1000, 750, 2),
  [NARROW]: await photo(900, 600, 3),
}

/** R2 bucket and CDN stand-ins sharing one object store. */
function fakeWorld({ cdnMisses = 0, cdnBroken = false } = {}) {
  const objects = new Map() // key -> { body, type }
  for (const [url, body] of Object.entries(fixtures)) {
    objects.set(url.slice(CDN_ORIGIN.length + 1), { body, type: 'image/webp' })
  }
  const sent = []
  const client = {
    async send(command) {
      const name = command.constructor.name
      const { Key, Body, ContentType, IfNoneMatch } = command.input
      sent.push({ name, key: Key })
      if (name === 'PutObjectCommand') {
        assert.equal(IfNoneMatch, '*')
        if (objects.has(Key)) {
          throw Object.assign(new Error('precondition'), { $metadata: { httpStatusCode: 412 } })
        }
        objects.set(Key, { body: Body, type: ContentType })
        return {}
      }
      if (name === 'HeadObjectCommand') {
        const obj = objects.get(Key)
        if (!obj) throw Object.assign(new Error('not found'), { name: 'NotFound' })
        return { ContentLength: obj.body.length, ContentType: obj.type }
      }
      throw new Error(`unexpected ${name}`)
    },
  }
  const fetched = []
  let misses = cdnMisses
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET'
    fetched.push(`${method} ${url}`)
    const key = url.slice(CDN_ORIGIN.length + 1)
    const isVariant = /^w\d+\//.test(key)
    if (isVariant && (cdnBroken || (method === 'HEAD' && misses-- > 0))) {
      return new Response(null, { status: 404 })
    }
    const obj = objects.get(key)
    if (!obj) return new Response(null, { status: 404 })
    const headers = { 'content-type': obj.type, 'content-length': String(obj.body.length) }
    return new Response(method === 'HEAD' ? null : obj.body, { status: 200, headers })
  }
  return { objects, client, sent, fetchImpl, fetched }
}

function withMap(t, entries) {
  const work = mkdtempSync(join(tmpdir(), 'variants-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const path = join(work, 'image-dimensions.json')
  const lines = Object.keys(entries)
    .sort()
    .map((url) => `  ${JSON.stringify(url)}: ${JSON.stringify(entries[url]).replace(/,/g, ', ')}`)
  writeFileSync(path, `{\n${lines.join(',\n')}\n}\n`)
  return { work, path }
}

const BASE_MAP = { [WIDE]: [1500, 1000], [MID]: [1000, 750], [NARROW]: [900, 600] }
const quiet = { log: () => {}, sleep: async () => {} }

test('parseArgs: modes, repeatable and comma separated --only, --limit', () => {
  assert.deepEqual(parseArgs([]), { mode: 'dry', only: [], outDir: null, limit: null })
  assert.deepEqual(parseArgs(['--upload', '--only', 'a,b', '--only', 'c', '--limit', '3']), {
    mode: 'upload',
    only: ['a', 'b', 'c'],
    outDir: null,
    limit: 3,
  })
  assert.equal(parseArgs(['--verify']).mode, 'verify')
  assert.equal(parseArgs(['--out-dir', '/x']).outDir, '/x')
  assert.throws(() => parseArgs(['--upload', '--verify']), /separate/)
  assert.throws(() => parseArgs(['--limit', '0']), /positive/)
  assert.throws(() => parseArgs(['--only']), /needs a value/)
  assert.throws(() => parseArgs(['--bogus']), /Unknown/)
})

test('planImages: missing widths only, --only matches URL substrings', () => {
  const map = {
    ...BASE_MAP,
    [`${CDN_ORIGIN}/2026/12/done.webp`]: [2000, 1333, [800, 1200]],
    [`${CDN_ORIGIN}/2026/12/half.webp`]: [2000, 1333, [800]],
    [`${CDN_ORIGIN}/2026/12/old.jpg`]: [2000, 1333],
  }
  const plan = planImages(map)
  assert.deepEqual(
    plan.map((p) => [p.key, p.missing]),
    [
      ['2026/12/half.webp', [1200]],
      ['2026/12/mid.webp', [800]],
      ['2026/12/wide.webp', [800, 1200]],
    ],
  )
  assert.deepEqual(planImages(map, { only: ['wide', 'half'] }).map((p) => p.key), [
    '2026/12/half.webp',
    '2026/12/wide.webp',
  ])
})

test('dry run encodes, writes nothing but --out-dir, needs no client', async (t) => {
  const { work, path } = withMap(t, BASE_MAP)
  const before = readFileSync(path, 'utf8')
  const world = fakeWorld()
  const lines = []
  const outDir = join(work, 'out')
  const code = await runVariants({ dimensionsPath: path, fetchImpl: world.fetchImpl, outDir, log: (l) => lines.push(l) })
  assert.equal(code, 0)
  assert.equal(readFileSync(path, 'utf8'), before)
  assert.equal(world.sent.length, 0)
  assert.ok(world.fetched.every((f) => f.startsWith('GET ') && !/\/w\d+\//.test(f)), 'only originals are read')
  assert.ok(existsSync(join(outDir, 'w800/2026/12/wide.webp')))
  assert.ok(existsSync(join(outDir, 'w1200/2026/12/wide.webp')))
  assert.ok(existsSync(join(outDir, 'w800/2026/12/mid.webp')))
  assert.ok(!existsSync(join(outDir, 'w1200/2026/12/mid.webp')))
  assert.ok(lines.some((l) => /wide\.webp\s+original \d+ KB\s+800w \d+ KB\s+1200w \d+ KB/.test(l)))
  assert.ok(lines.some((l) => /variants to make: 3/.test(l)))
})

test('upload: puts conditionally, verifies on the CDN, then records; a rerun skips', async (t) => {
  const { path } = withMap(t, BASE_MAP)
  const world = fakeWorld({ cdnMisses: 2 })
  const upload = { client: world.client, bucket: 'b' }
  const code = await runVariants({ mode: 'upload', upload, dimensionsPath: path, fetchImpl: world.fetchImpl, ...quiet })
  assert.equal(code, 0)
  assert.deepEqual(loadDimensions(path), {
    [WIDE]: [1500, 1000, [800, 1200]],
    [MID]: [1000, 750, [800]],
    [NARROW]: [900, 600],
  })
  assert.ok(readFileSync(path, 'utf8').includes(`"${WIDE}": [1500, 1000, [800, 1200]]`))
  const fresh = await encodeVariant(fixtures[WIDE], 1200)
  assert.deepEqual(world.objects.get('w1200/2026/12/wide.webp').body, fresh.buffer)
  assert.equal(world.objects.get('w1200/2026/12/wide.webp').type, 'image/webp')

  const again = fakeWorld()
  const lines = []
  assert.equal(
    await runVariants({ mode: 'upload', upload: { client: again.client, bucket: 'b' }, dimensionsPath: path, fetchImpl: again.fetchImpl, ...quiet, log: (l) => lines.push(l) }),
    0,
  )
  assert.equal(again.sent.length, 0)
  assert.equal(again.fetched.length, 0)
  assert.match(lines[0], /^0 image\(s\) need variants/)
})

test('upload: nothing is recorded when the CDN never serves the variant', async (t) => {
  const { path } = withMap(t, BASE_MAP)
  const before = readFileSync(path, 'utf8')
  const world = fakeWorld({ cdnBroken: true })
  const code = await runVariants({
    mode: 'upload',
    upload: { client: world.client, bucket: 'b' },
    dimensionsPath: path,
    fetchImpl: world.fetchImpl,
    ...quiet,
  })
  assert.equal(code, 1)
  assert.ok(world.objects.has('w800/2026/12/wide.webp'), 'the put happened')
  assert.equal(readFileSync(path, 'utf8'), before)
})

test('upload: an existing object of the same size is accepted, a different one is a conflict', async (t) => {
  const { path } = withMap(t, { [WIDE]: [1500, 1000] })
  const world = fakeWorld()
  const same = await encodeVariant(fixtures[WIDE], 800)
  world.objects.set('w800/2026/12/wide.webp', { body: same.buffer, type: 'image/webp' })
  world.objects.set('w1200/2026/12/wide.webp', { body: Buffer.from('someone else'), type: 'image/webp' })
  const lines = []
  const code = await runVariants({
    mode: 'upload',
    upload: { client: world.client, bucket: 'b' },
    dimensionsPath: path,
    fetchImpl: world.fetchImpl,
    ...quiet,
    log: (l) => lines.push(l),
  })
  assert.equal(code, 1)
  assert.deepEqual(loadDimensions(path)[WIDE], [1500, 1000, [800]])
  assert.deepEqual(world.objects.get('w1200/2026/12/wide.webp').body, Buffer.from('someone else'), 'never replaced')
  assert.ok(lines.some((l) => /800w \d+ KB exists/.test(l)))
  assert.ok(lines.some((l) => /1200w: conflict/.test(l)))
})

test('a map size that differs from the CDN object skips the image; others continue', async (t) => {
  const missing = `${CDN_ORIGIN}/2026/12/gone.webp`
  const { path } = withMap(t, { [WIDE]: [1500, 999], [MID]: [1000, 750], [missing]: [2000, 1000] })
  const world = fakeWorld()
  const lines = []
  const code = await runVariants({
    mode: 'upload',
    upload: { client: world.client, bucket: 'b' },
    dimensionsPath: path,
    fetchImpl: world.fetchImpl,
    ...quiet,
    log: (l) => lines.push(l),
  })
  assert.equal(code, 1)
  assert.ok(lines.some((l) => /skip 2026\/12\/wide\.webp: the map says 1500x999, the CDN object is 1500x1000/.test(l)))
  assert.ok(lines.some((l) => /✗ 2026\/12\/gone\.webp: GET .* HTTP 404/.test(l)))
  assert.ok(!world.sent.some((s) => s.key?.endsWith('wide.webp')))
  const map = loadDimensions(path)
  assert.deepEqual(map[WIDE], [1500, 999])
  assert.deepEqual(map[MID], [1000, 750, [800]])
})

test('--only and --limit narrow the run', async (t) => {
  const { path } = withMap(t, BASE_MAP)
  const world = fakeWorld()
  const upload = { client: world.client, bucket: 'b' }
  await runVariants({ mode: 'upload', upload, only: ['mid'], dimensionsPath: path, fetchImpl: world.fetchImpl, ...quiet })
  assert.deepEqual(loadDimensions(path)[WIDE], [1500, 1000])
  assert.deepEqual(loadDimensions(path)[MID], [1000, 750, [800]])
  const lines = []
  await runVariants({ limit: 1, dimensionsPath: path, fetchImpl: world.fetchImpl, ...quiet, log: (l) => lines.push(l) })
  assert.match(lines[0], /1 image\(s\) need variants/)
})

test('verify: HEADs every recorded variant and fails on any that is not image/webp', async (t) => {
  const { path } = withMap(t, { [WIDE]: [1500, 1000, [800, 1200]], [MID]: [1000, 750, [800]], [NARROW]: [900, 600] })
  const world = fakeWorld()
  const lines = []
  const verify = (extra = {}) =>
    runVerify({ dimensionsPath: path, fetchImpl: world.fetchImpl, log: (l) => lines.push(l), ...extra })
  world.objects.set('w800/2026/12/wide.webp', { body: Buffer.from('a'), type: 'image/webp' })
  world.objects.set('w1200/2026/12/wide.webp', { body: Buffer.from('b'), type: 'image/webp' })
  world.objects.set('w800/2026/12/mid.webp', { body: Buffer.from('c'), type: 'text/html' })
  assert.equal(await verify(), 1)
  assert.ok(lines.some((l) => l.includes('w800/2026/12/mid.webp: status 200, type text/html')))
  assert.ok(lines.some((l) => /1 of 3 recorded variants/.test(l)))
  assert.ok(world.fetched.every((f) => f.startsWith('HEAD ')))
  lines.length = 0
  assert.equal(await verify({ only: ['wide'] }), 0)
  assert.ok(lines.some((l) => /all 2 recorded variants OK/.test(l)))
})
