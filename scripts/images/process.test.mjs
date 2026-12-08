import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, writeFileSync, rmSync, readFileSync, mkdirSync } from 'node:fs'
import sharp from 'sharp'
import { run } from './process.mjs'

test('run() dry-run yields cdn webp snippets without creds', async () => {
  const work = mkdtempSync(join(tmpdir(), 'proc-'))
  try {
    const staging = join(work, 'image-staging')
    const png = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 1, g: 2, b: 3 } },
    }).png().toBuffer()
    // mkdir + write fixture
    const { mkdirSync } = await import('node:fs')
    mkdirSync(staging, { recursive: true })
    writeFileSync(join(staging, 'My Photo.png'), png)

    const res = await run({
      stagingDir: staging,
      manifestPath: join(work, '.manifest.json'),
      dryRun: true,
      now: new Date('2026-07-12T00:00:00Z'),
      log: () => {},
    })
    assert.equal(res.count, 1)
    assert.equal(res.snippets[0], '![](https://cdn.theneverless.com/2026/07/My-Photo.webp)')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('run() with a prefix and custom staging dir yields notes/ snippets', async () => {
  const work = mkdtempSync(join(tmpdir(), 'proc-notes-'))
  try {
    const staging = join(work, 'staged-notes')
    const jpg = await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 9, g: 9, b: 9 } },
    }).jpeg().toBuffer()
    const { mkdirSync } = await import('node:fs')
    mkdirSync(staging, { recursive: true })
    writeFileSync(join(staging, '9006-1.jpg'), jpg)

    const res = await run({
      stagingDir: staging,
      manifestPath: join(work, '.manifest.json'),
      dryRun: true,
      prefix: 'notes',
      now: new Date('2026-07-15T00:00:00Z'),
      log: () => {},
    })
    assert.equal(res.count, 1)
    assert.equal(res.snippets[0], '![](https://cdn.theneverless.com/notes/9006-1.webp)')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('run() records the uploaded image size in the dimensions map', async () => {
  const work = mkdtempSync(join(tmpdir(), 'proc-dims-'))
  try {
    const staging = join(work, 'image-staging')
    mkdirSync(staging, { recursive: true })
    const png = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 4, g: 5, b: 6 } },
    }).png().toBuffer()
    writeFileSync(join(staging, 'Wide.png'), png)
    const dimensionsPath = join(work, 'image-dimensions.json')
    writeFileSync(dimensionsPath, '{\n  "https://cdn.theneverless.com/old.webp": [10, 20]\n}\n')
    const sent = []
    // Stand-in R2 client: every key is absent, every put succeeds.
    const client = {
      async send(command) {
        sent.push(command.constructor.name)
        if (command.constructor.name === 'HeadObjectCommand') {
          throw Object.assign(new Error('not found'), { name: 'NotFound' })
        }
        return {}
      },
    }
    const res = await run({
      stagingDir: staging,
      manifestPath: join(work, '.manifest.json'),
      dimensionsPath,
      config: { bucket: 'test-bucket', publicBase: 'https://cdn.theneverless.com' },
      client,
      archive: false,
      now: new Date('2026-11-02T00:00:00Z'),
      log: () => {},
    })
    assert.equal(res.snippets[0], '![](https://cdn.theneverless.com/2026/11/Wide.webp)')
    assert.deepEqual(sent, ['HeadObjectCommand', 'PutObjectCommand'])
    assert.deepEqual(JSON.parse(readFileSync(dimensionsPath, 'utf8')), {
      'https://cdn.theneverless.com/2026/11/Wide.webp': [800, 600],
      'https://cdn.theneverless.com/old.webp': [10, 20],
    })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

// Stand-in R2 bucket and CDN sharing one object store: puts are conditional,
// the CDN serves whatever was put (or nothing, when `cdnDown`).
function fakeStore({ cdnDown = false } = {}) {
  const objects = new Map()
  const sent = []
  const client = {
    async send(command) {
      const name = command.constructor.name
      const { Key, Body, ContentType } = command.input
      sent.push(`${name} ${Key}`)
      if (name === 'HeadObjectCommand') {
        if (!objects.has(Key)) throw Object.assign(new Error('not found'), { name: 'NotFound' })
        return { ContentLength: objects.get(Key).body.length, ContentType: objects.get(Key).type }
      }
      if (command.input.IfNoneMatch === '*' && objects.has(Key)) {
        throw Object.assign(new Error('precondition'), { $metadata: { httpStatusCode: 412 } })
      }
      objects.set(Key, { body: Body, type: ContentType })
      return {}
    },
  }
  const fetchImpl = async (url) => {
    const obj = objects.get(url.replace('https://cdn.theneverless.com/', ''))
    if (cdnDown || !obj) return new Response(null, { status: 404 })
    return new Response(null, {
      status: 200,
      headers: { 'content-type': obj.type, 'content-length': String(obj.body.length) },
    })
  }
  return { objects, sent, client, fetchImpl }
}

async function runWide(work, store, width, name) {
  const staging = join(work, 'image-staging')
  mkdirSync(staging, { recursive: true })
  const png = await sharp({
    create: { width, height: Math.round(width * 0.75), channels: 3, background: { r: 90, g: 120, b: 150 } },
  }).png().toBuffer()
  writeFileSync(join(staging, name), png)
  const dimensionsPath = join(work, 'image-dimensions.json')
  const lines = []
  const res = await run({
    stagingDir: staging,
    manifestPath: join(work, '.manifest.json'),
    dimensionsPath,
    config: { bucket: 'test-bucket', publicBase: 'https://cdn.theneverless.com' },
    client: store.client,
    fetchImpl: store.fetchImpl,
    sleep: async () => {},
    archive: false,
    now: new Date('2026-12-08T00:00:00Z'),
    log: (line) => lines.push(line),
  })
  return { res, lines, map: JSON.parse(readFileSync(dimensionsPath, 'utf8')) }
}

test('run() uploads, verifies and records variants for a wide image', async () => {
  const work = mkdtempSync(join(tmpdir(), 'proc-variants-'))
  try {
    const store = fakeStore()
    const { res, map } = await runWide(work, store, 2400, 'Wide Car.png')
    assert.equal(res.snippets[0], '![](https://cdn.theneverless.com/2026/12/Wide-Car.webp)')
    assert.deepEqual(map, { 'https://cdn.theneverless.com/2026/12/Wide-Car.webp': [2000, 1500, [800, 1200]] })
    assert.deepEqual(store.sent, [
      'HeadObjectCommand 2026/12/Wide-Car.webp',
      'PutObjectCommand 2026/12/Wide-Car.webp',
      'PutObjectCommand w800/2026/12/Wide-Car.webp',
      'PutObjectCommand w1200/2026/12/Wide-Car.webp',
    ])
    const v1200 = await sharp(store.objects.get('w1200/2026/12/Wide-Car.webp').body).metadata()
    assert.deepEqual([v1200.width, v1200.height], [1200, 900])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('run() makes no variants for a narrow image', async () => {
  const work = mkdtempSync(join(tmpdir(), 'proc-narrow-'))
  try {
    const store = fakeStore()
    const { map } = await runWide(work, store, 900, 'Narrow.png')
    assert.deepEqual(map, { 'https://cdn.theneverless.com/2026/12/Narrow.webp': [900, 675] })
    assert.equal(store.sent.filter((s) => s.includes(' w')).length, 0)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('run() keeps the original recorded when its variants fail', async () => {
  const work = mkdtempSync(join(tmpdir(), 'proc-vfail-'))
  try {
    const store = fakeStore({ cdnDown: true })
    const { res, lines, map } = await runWide(work, store, 2400, 'Flaky.png')
    assert.equal(res.count, 1)
    assert.deepEqual(map, { 'https://cdn.theneverless.com/2026/12/Flaky.webp': [2000, 1500] })
    assert.ok(store.objects.has('2026/12/Flaky.webp'))
    assert.ok(
      lines.some((l) => l.startsWith('  ! variants not finished for 2026/12/Flaky.webp') &&
        l.includes('npm run images:variants -- --upload --only 2026/12/Flaky.webp')),
      lines.join('\n'),
    )
    assert.ok(JSON.parse(readFileSync(join(work, '.manifest.json'), 'utf8')), 'manifest saved')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})
