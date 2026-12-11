import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'

process.env.NODE_ENV = 'test'
process.env.APIFY_TOKEN = 'test-token'

const originalFetch = globalThis.fetch
const { fetchReelsForHandles } = await import('./apify.ts')

before(() => {
  process.env.NODE_ENV = 'test'
  process.env.APIFY_TOKEN = 'test-token'
})

after(() => {
  globalThis.fetch = originalFetch
})

function hangingFetch(): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal
      if (!signal) return
      if (signal.aborted) {
        reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))
        return
      }
      signal.addEventListener('abort', () => {
        reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))
      })
    })) as typeof fetch
}

test('a hung Apify run aborts instead of waiting for waitForFinish', async () => {
  globalThis.fetch = hangingFetch()
  const started = Date.now()
  await assert.rejects(() => fetchReelsForHandles(['atelierlumiere']), /délai dépassé/i)
  assert.ok(Date.now() - started < 2_000, 'must abort well before waitForFinish=180')
})

test('a hung Apify status poll aborts instead of stalling past the 5-minute deadline', async () => {
  let calls = 0
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1
    if (calls === 1) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: { id: 'run-1', defaultDatasetId: 'ds-1', status: 'RUNNING' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
    }
    return hangingFetch()(input, init)
  }) as typeof fetch

  const started = Date.now()
  await assert.rejects(() => fetchReelsForHandles(['atelierlumiere']), /délai dépassé/i)
  assert.ok(Date.now() - started < 2_000, 'poll hang must not ignore the 5-minute loop deadline')
})
