import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { after, before, test } from 'node:test'
import { assertApifyRunSucceeded, fetchReelsForHandles } from './apify.ts'

const SAMPLE_ITEM = {
  id: 'viral-1',
  ownerUsername: 'atelierlumiere',
  type: 'Video',
  productType: 'clips',
  shortCode: 'AbC123',
  videoViewCount: 842_000,
  caption: 'Hook avant / après en 2s',
}

let runStatus = 'SUCCEEDED'
let pollStatusCode = 200
let datasetFetched = 0
const datasetItems: unknown[] = [SAMPLE_ITEM]

const apify = createServer((req: IncomingMessage, res: ServerResponse) => {
  const url = req.url || ''
  res.setHeader('content-type', 'application/json')

  if (req.method === 'POST' && url.includes('/v2/acts/') && url.includes('/runs')) {
    res.end(
      JSON.stringify({
        data: { id: 'run-1', defaultDatasetId: 'ds-1', status: runStatus },
      }),
    )
    return
  }

  if (req.method === 'GET' && url.includes('/v2/actor-runs/')) {
    res.statusCode = pollStatusCode
    if (pollStatusCode !== 200) {
      res.end(JSON.stringify({ error: 'unavailable' }))
      return
    }
    res.end(JSON.stringify({ data: { status: runStatus } }))
    return
  }

  if (req.method === 'GET' && url.includes('/v2/datasets/')) {
    datasetFetched += 1
    res.end(JSON.stringify(datasetItems))
    return
  }

  res.statusCode = 404
  res.end(JSON.stringify({ error: 'not found' }))
})

const previousEnv = {
  APIFY_TOKEN: process.env.APIFY_TOKEN,
  APIFY_API_TOKEN: process.env.APIFY_API_TOKEN,
  APIFY_API_BASE: process.env.APIFY_API_BASE,
  APIFY_POLL_MS: process.env.APIFY_POLL_MS,
  APIFY_POLL_INTERVAL_MS: process.env.APIFY_POLL_INTERVAL_MS,
}

await new Promise<void>((resolve) => apify.listen(0, '127.0.0.1', resolve))
const address = apify.address()
assert(address && typeof address === 'object')

process.env.APIFY_TOKEN = 'test-token'
delete process.env.APIFY_API_TOKEN
process.env.APIFY_API_BASE = `http://127.0.0.1:${address.port}`
process.env.APIFY_POLL_MS = '40'
process.env.APIFY_POLL_INTERVAL_MS = '5'

after(() => {
  apify.close()
  restoreEnv('APIFY_TOKEN', previousEnv.APIFY_TOKEN)
  restoreEnv('APIFY_API_TOKEN', previousEnv.APIFY_API_TOKEN)
  restoreEnv('APIFY_API_BASE', previousEnv.APIFY_API_BASE)
  restoreEnv('APIFY_POLL_MS', previousEnv.APIFY_POLL_MS)
  restoreEnv('APIFY_POLL_INTERVAL_MS', previousEnv.APIFY_POLL_INTERVAL_MS)
})

before(() => {
  runStatus = 'SUCCEEDED'
  pollStatusCode = 200
  datasetFetched = 0
})

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

test('assertApifyRunSucceeded rejects timed-out, failed, and missing statuses', () => {
  assert.doesNotThrow(() => assertApifyRunSucceeded('SUCCEEDED'))
  assert.throws(() => assertApifyRunSucceeded('TIMED-OUT'), /timed-out/)
  assert.throws(() => assertApifyRunSucceeded('FAILED'), /failed/)
  assert.throws(() => assertApifyRunSucceeded('ABORTED'), /aborted/)
  assert.throws(() => assertApifyRunSucceeded('RUNNING'), /running/)
  assert.throws(() => assertApifyRunSucceeded(undefined), /incomplet/)
})

test('a SUCCEEDED run still imports the dataset', async () => {
  runStatus = 'SUCCEEDED'
  datasetFetched = 0
  const reels = await fetchReelsForHandles(['atelierlumiere'])
  assert.equal(datasetFetched, 1)
  assert.equal(reels.length, 1)
  assert.equal(reels[0]?.id, 'viral-1')
  assert.equal(reels[0]?.views, 842_000)
})

test('a TIMED-OUT run does not read or return the partial dataset', async () => {
  runStatus = 'TIMED-OUT'
  datasetFetched = 0
  await assert.rejects(() => fetchReelsForHandles(['atelierlumiere']), /timed-out/)
  assert.equal(datasetFetched, 0)
})

test('a FAILED run does not read or return the dataset', async () => {
  runStatus = 'FAILED'
  datasetFetched = 0
  await assert.rejects(() => fetchReelsForHandles(['atelierlumiere']), /failed/)
  assert.equal(datasetFetched, 0)
})

test('a poll that never leaves RUNNING does not commit a partial snapshot', async () => {
  runStatus = 'RUNNING'
  pollStatusCode = 200
  datasetFetched = 0
  await assert.rejects(() => fetchReelsForHandles(['atelierlumiere']), /encore en cours/)
  assert.equal(datasetFetched, 0)
})

test('a failed status poll does not fall through to the dataset', async () => {
  runStatus = 'RUNNING'
  pollStatusCode = 503
  datasetFetched = 0
  await assert.rejects(() => fetchReelsForHandles(['atelierlumiere']), /status poll failed: 503/)
  assert.equal(datasetFetched, 0)
})
