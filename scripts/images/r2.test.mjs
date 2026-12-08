import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadEnvFile, loadConfig } from './config.mjs'
import { makeClient, putObject, putObjectIfAbsent, objectExists, deleteObject } from './r2.mjs'

// The live test PUTs and DELETEs an object under _smoketest/ in the
// production bucket, so credentials alone never enable it: it runs only when
// the shell that started the tests sets R2_LIVE=1 (read before .env.local is
// loaded, so that file cannot switch it on). release-check strips R2_LIVE.
// Run it deliberately with: R2_LIVE=1 npm run test:images
export function liveSkipReason(env = process.env, loadCreds = () => loadConfig()) {
  if (env.R2_LIVE !== '1') {
    return 'R2 live test skipped: set R2_LIVE=1 to PUT/DELETE a _smoketest/ object in the production bucket'
  }
  try {
    loadCreds()
  } catch {
    return 'R2 live test skipped: R2_LIVE=1 but no R2 credentials in env or .env.local'
  }
  return false
}

const liveRequested = process.env.R2_LIVE === '1'
let config = null
if (liveRequested) {
  loadEnvFile()
  try { config = loadConfig() } catch { /* no creds -> skip below */ }
}
const skip = liveSkipReason(process.env, () => {
  if (!config) throw new Error('no creds')
  return config
})

test('R2 live test is gated on R2_LIVE=1, not on credentials', () => {
  const creds = () => ({})
  assert.match(liveSkipReason({}, creds), /set R2_LIVE=1/)
  assert.match(liveSkipReason({ R2_LIVE: 'true' }, creds), /set R2_LIVE=1/)
  assert.match(liveSkipReason({ R2_LIVE: '1' }, () => { throw new Error('none') }), /no R2 credentials/)
  assert.equal(liveSkipReason({ R2_LIVE: '1' }, creds), false)
})

test('putObjectIfAbsent sends IfNoneMatch and reports a taken key without throwing', async () => {
  const sent = []
  const taken = new Set(['w800/2026/12/old.webp'])
  const client = {
    async send(command) {
      sent.push({ name: command.constructor.name, input: command.input })
      if (taken.has(command.input.Key)) {
        throw Object.assign(new Error('At least one of the pre-conditions you specified did not hold'), {
          name: 'PreconditionFailed',
          $metadata: { httpStatusCode: 412 },
        })
      }
      if (command.input.Key === 'boom.webp') {
        throw Object.assign(new Error('access denied'), { $metadata: { httpStatusCode: 403 } })
      }
      return {}
    },
  }
  const body = Buffer.from('x')
  assert.equal(await putObjectIfAbsent(client, 'b', 'w800/2026/12/new.webp', body, 'image/webp'), 'written')
  assert.equal(await putObjectIfAbsent(client, 'b', 'w800/2026/12/old.webp', body, 'image/webp'), 'exists')
  await assert.rejects(putObjectIfAbsent(client, 'b', 'boom.webp', body, 'image/webp'), /access denied/)
  assert.equal(sent[0].name, 'PutObjectCommand')
  assert.deepEqual(sent[0].input, {
    Bucket: 'b',
    Key: 'w800/2026/12/new.webp',
    Body: body,
    ContentType: 'image/webp',
    CacheControl: 'public, max-age=31536000, immutable',
    IfNoneMatch: '*',
  })
})

test('put then head round-trips against R2 (live)', { skip }, async () => {
  const client = makeClient(config)
  const key = `_smoketest/hello-${process.pid}.txt`
  try {
    await putObject(client, config.bucket, key, Buffer.from('hi'), 'text/plain')
    assert.equal(await objectExists(client, config.bucket, key), true)
    assert.equal(await objectExists(client, config.bucket, `_smoketest/missing-${process.pid}`), false)
  } finally {
    await deleteObject(client, config.bucket, key)
  }
  assert.equal(await objectExists(client, config.bucket, key), false)
})
