#!/usr/bin/env node
/**
 * variants.mjs: smaller copies ("variants") of post images for phones.
 *
 * Every full-size post image on the CDN (WebP, at most 2000 px wide) can
 * have copies at the widths in variant-urls.mjs (800 and 1200 px), stored
 * under a width prefix in front of the unchanged key (w1200/2026/12/a.webp).
 * Which copies exist is recorded in src/data/image-dimensions.json as the
 * optional third element of an entry: "url": [2000, 1333, [800, 1200]].
 * A width is recorded only after its object answers on the CDN with the
 * right type and size, so the build can trust the record.
 *
 * Usage:
 *   npm run images:variants                          # dry run: encode missing variants, report sizes
 *   npm run images:variants -- --out-dir <dir>       # dry run, also save the encodes there
 *   npm run images:variants -- --upload              # upload missing variants, verify, record
 *   npm run images:variants -- --verify              # HEAD every recorded variant on the CDN
 *   ... --only <substring>   limit to URLs containing it (repeatable or comma separated)
 *   ... --limit <n>          process at most n images
 *
 * The dry run needs no credentials and writes nothing. --upload reads the R2
 * credentials from .env.local, never replaces an object (conditional put),
 * records each image as soon as its variants are verified, and skips images
 * already complete, so an interrupted run can simply be started again.
 * `npm run images` makes the variants of new uploads with the same functions.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { HeadObjectCommand } from '@aws-sdk/client-s3'
import sharp from 'sharp'
import { loadConfig, loadEnvFile } from './config.mjs'
import { DIMENSIONS_JSON, displaySize, loadDimensions, recordVariants } from './dimensions.mjs'
import { encodeVariant } from './optimize.mjs'
import { makeClient, putObjectIfAbsent } from './r2.mjs'
import { keyFromUrl, variantKey, variantUrl, variantWidthsFor } from './variant-urls.mjs'

const CONTENT_TYPE = 'image/webp'
const WORKERS = 4
const VERIFY_WORKERS = 8
// A freshly written object can take a moment to answer on the CDN.
const CDN_ATTEMPTS = 5
const CDN_RETRY_MS = 1000

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const kb = (bytes) => `${Math.round(bytes / 1024)} KB`

// ---------------------------------------------------------------- arguments

export function parseArgs(argv) {
  const opts = { mode: 'dry', only: [], outDir: null, limit: null }
  const value = (i, flag) => {
    const v = argv[i + 1]
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`)
    return v
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--dry-run') continue
    if (arg === '--upload' || arg === '--verify') {
      const mode = arg.slice(2)
      if (opts.mode !== 'dry' && opts.mode !== mode) throw new Error('--upload and --verify are separate runs')
      opts.mode = mode
    } else if (arg === '--only') {
      opts.only.push(...value(i, arg).split(',').map((s) => s.trim()).filter(Boolean))
      i += 1
    } else if (arg === '--out-dir') {
      opts.outDir = value(i, arg)
      i += 1
    } else if (arg === '--limit') {
      const n = Number(value(i, arg))
      if (!Number.isInteger(n) || n <= 0) throw new Error('--limit needs a positive whole number')
      opts.limit = n
      i += 1
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return opts
}

export function matchesOnly(url, only = []) {
  return only.length === 0 || only.some((part) => url.includes(part))
}

/** Images in the map that lack some variant they should have, sorted by URL. */
export function planImages(map, { only = [] } = {}) {
  const plan = []
  for (const url of Object.keys(map).sort()) {
    const key = keyFromUrl(url)
    if (key === null || !matchesOnly(url, only)) continue
    const [width, height, recorded = []] = map[url]
    const missing = variantWidthsFor(width).filter((w) => !recorded.includes(w))
    if (missing.length) plan.push({ url, key, width, height, recorded, missing })
  }
  return plan
}

// ---------------------------------------------------------------- network

/** The bytes of one CDN WebP. */
export async function fetchImage(url, fetchImpl = fetch) {
  const res = await fetchImpl(url)
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`)
  const type = res.headers.get('content-type')
  if (type !== CONTENT_TYPE) throw new Error(`GET ${url}: content-type ${type}, expected ${CONTENT_TYPE}`)
  return Buffer.from(await res.arrayBuffer())
}

/** Status, type and byte length of a CDN URL (a GET when HEAD gives no length). */
export async function headCdn(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { method: 'HEAD' })
  const head = {
    status: res.status,
    type: res.headers.get('content-type'),
    length: res.headers.has('content-length') ? Number(res.headers.get('content-length')) : null,
  }
  if (head.status === 200 && head.length === null) {
    const full = await fetchImpl(url)
    head.length = full.ok ? (await full.arrayBuffer()).byteLength : null
  }
  return head
}

/** Resolves once `url` answers 200, image/webp and exactly `bytes` long. */
export async function verifyOnCdn(url, bytes, { fetchImpl = fetch, sleep = defaultSleep, attempts = CDN_ATTEMPTS } = {}) {
  let last = ''
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const head = await headCdn(url, fetchImpl)
      if (head.status === 200 && head.type === CONTENT_TYPE && head.length === bytes) return
      last = `status ${head.status}, type ${head.type}, length ${head.length}`
    } catch (err) {
      last = err.message
    }
    if (attempt < attempts) await sleep(CDN_RETRY_MS * attempt)
  }
  throw new Error(`CDN ${url}: ${last} (expected 200, ${CONTENT_TYPE}, ${bytes} bytes)`)
}

async function headR2(client, bucket, key) {
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
  return { type: head.ContentType, length: head.ContentLength }
}

// ---------------------------------------------------------------- one image

/**
 * Encode the variants of one full-size WebP and, with `upload`, put each one
 * on R2 (never replacing an object), verify it on the CDN, then record the
 * verified widths in the dimensions map. `master` must be the exact bytes of
 * the CDN object at `url`. Errors of one width are collected in `errors` and
 * do not stop the other widths. Without `upload` nothing is written except
 * the encodes under `outDir`, when given.
 */
export async function makeVariants({
  master,
  url,
  widths,
  recorded = [],
  upload = null,
  fetchImpl = fetch,
  sleep = defaultSleep,
  dimensionsPath = DIMENSIONS_JSON,
  outDir = null,
}) {
  const key = keyFromUrl(url)
  if (key === null) throw new Error(`not a CDN WebP URL: ${url}`)
  const variants = []
  const verified = []
  const errors = []
  for (const width of widths) {
    const vkey = variantKey(key, width)
    let v
    try {
      v = await encodeVariant(master, width)
      if (v.width !== width) throw new Error(`encoded ${v.width} px, expected ${width}`)
    } catch (err) {
      errors.push(`${width}w: ${err.message}`)
      continue
    }
    const result = { width, height: v.height, bytes: v.bytes, key: vkey, action: 'planned' }
    variants.push(result)
    if (outDir) {
      const file = join(outDir, vkey)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, v.buffer)
    }
    if (!upload) continue
    try {
      result.action = await putObjectIfAbsent(upload.client, upload.bucket, vkey, v.buffer, CONTENT_TYPE)
      if (result.action === 'exists') {
        // Encoding is deterministic, so an earlier run's object has the same size.
        const head = await headR2(upload.client, upload.bucket, vkey)
        if (head.length !== v.bytes || head.type !== CONTENT_TYPE) {
          result.action = 'conflict'
          throw new Error(
            `conflict: R2 already has ${vkey} as ${head.type}, ${head.length} bytes, the fresh encode is ${v.bytes} bytes; not recorded`,
          )
        }
      }
      await verifyOnCdn(variantUrl(url, width), v.bytes, { fetchImpl, sleep })
      verified.push(width)
    } catch (err) {
      errors.push(`${width}w: ${err.message}`)
    }
  }
  if (upload && verified.length) {
    recordVariants(url, [...recorded, ...verified], dimensionsPath)
  }
  return { variants, verified, errors }
}

/** Fetch one planned image from the CDN, check its size, make its variants. */
export async function processImage(entry, ctx) {
  const master = await fetchImage(entry.url, ctx.fetchImpl)
  const meta = await sharp(master).metadata()
  const [width, height] = displaySize(meta)
  if (width !== entry.width || height !== entry.height) {
    return {
      ...entry,
      skipped: `the map says ${entry.width}x${entry.height}, the CDN object is ${width}x${height}`,
    }
  }
  const made = await makeVariants({
    master,
    url: entry.url,
    widths: entry.missing,
    recorded: entry.recorded,
    upload: ctx.upload,
    fetchImpl: ctx.fetchImpl,
    sleep: ctx.sleep,
    dimensionsPath: ctx.dimensionsPath,
    outDir: ctx.outDir,
  })
  return { ...entry, originalBytes: master.length, ...made }
}

async function pool(items, size, fn) {
  const queue = [...items]
  async function worker() {
    for (let item = queue.shift(); item; item = queue.shift()) await fn(item)
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) || 1 }, worker))
}

// ---------------------------------------------------------------- runs

/** Dry run or upload over the planned images. Returns the exit code. */
export async function runVariants({
  mode = 'dry',
  only = [],
  outDir = null,
  limit = null,
  upload = null,
  dimensionsPath = DIMENSIONS_JSON,
  fetchImpl = fetch,
  sleep = defaultSleep,
  log = console.log,
  concurrency = WORKERS,
} = {}) {
  if (mode === 'upload' && !upload) throw new Error('--upload needs an R2 client')
  const map = loadDimensions(dimensionsPath)
  const all = planImages(map, { only })
  const plan = limit ? all.slice(0, limit) : all
  const dry = mode !== 'upload'
  log(
    `${all.length} image(s) need variants${only.length ? ` (matching ${only.join(', ')})` : ''}` +
      `${plan.length < all.length ? `, processing ${plan.length}` : ''}${dry ? ' (dry run, nothing uploaded or recorded)' : ''}`,
  )
  const ctx = { upload: dry ? null : upload, fetchImpl, sleep, dimensionsPath, outDir }
  const done = []
  const failed = []
  const skipped = []
  await pool(plan, concurrency, async (entry) => {
    let res
    try {
      res = await processImage(entry, ctx)
    } catch (err) {
      failed.push(entry.url)
      log(`  ✗ ${entry.key}: ${err.message}`)
      return
    }
    if (res.skipped) {
      skipped.push(entry.url)
      log(`  - skip ${entry.key}: ${res.skipped}`)
      return
    }
    const parts = res.variants.map((v) => `${v.width}w ${kb(v.bytes)}${dry ? '' : ` ${v.action}`}`)
    const mark = res.errors.length ? '✗' : dry ? '·' : '✓'
    log(`  ${mark} ${entry.key}  original ${kb(res.originalBytes)}  ${parts.join('  ')}`)
    for (const error of res.errors) log(`      ${error}`)
    if (res.errors.length) failed.push(entry.url)
    done.push(res)
  })

  const totals = { original: 0, variants: 0 }
  const sets = new Map()
  for (const res of done) {
    totals.original += res.originalBytes
    for (const v of res.variants) {
      totals.variants += 1
      const set = sets.get(v.width) ?? { count: 0, bytes: 0 }
      set.count += 1
      set.bytes += v.bytes
      sets.set(v.width, set)
    }
  }
  const setText = [...sets.keys()]
    .sort((a, b) => a - b)
    .map((w) => `${w}w set ${kb(sets.get(w).bytes)} (${sets.get(w).count})`)
  log(
    `images: ${done.length} encoded, ${skipped.length} skipped, ${failed.length} failed; ` +
      `variants ${dry ? 'to make' : 'made'}: ${totals.variants}`,
  )
  log(`bytes: originals ${kb(totals.original)}${setText.length ? `; ${setText.join('; ')}` : ''}`)
  if (outDir && done.length) log(`encodes saved under ${outDir}`)
  return failed.length || skipped.length ? 1 : 0
}

/** HEAD every recorded variant on the CDN. Returns the exit code. */
export async function runVerify({
  only = [],
  dimensionsPath = DIMENSIONS_JSON,
  fetchImpl = fetch,
  log = console.log,
  concurrency = VERIFY_WORKERS,
} = {}) {
  const map = loadDimensions(dimensionsPath)
  const urls = []
  for (const url of Object.keys(map).sort()) {
    if (map[url].length !== 3 || !matchesOnly(url, only)) continue
    for (const width of map[url][2]) urls.push(variantUrl(url, width))
  }
  const problems = []
  await pool(urls, concurrency, async (url) => {
    try {
      const res = await fetchImpl(url, { method: 'HEAD' })
      const type = res.headers.get('content-type')
      if (res.status !== 200 || type !== CONTENT_TYPE) problems.push(`${url}: status ${res.status}, type ${type}`)
    } catch (err) {
      problems.push(`${url}: ${err.message}`)
    }
  })
  for (const problem of problems.sort()) log(`  ✗ ${problem}`)
  log(
    problems.length
      ? `verify: ${problems.length} of ${urls.length} recorded variants are not ${CONTENT_TYPE} on the CDN`
      : `verify: all ${urls.length} recorded variants OK on the CDN`,
  )
  return problems.length ? 1 : 0
}

export async function main(argv = process.argv.slice(2), { log = console.log, fetchImpl = fetch } = {}) {
  const opts = parseArgs(argv)
  if (opts.mode === 'verify') return runVerify({ only: opts.only, fetchImpl, log })
  let upload = null
  if (opts.mode === 'upload') {
    loadEnvFile()
    const config = loadConfig()
    upload = { client: makeClient(config), bucket: config.bucket }
  }
  return runVariants({ ...opts, upload, fetchImpl, log })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(err.message || err)
      process.exit(1)
    },
  )
}
