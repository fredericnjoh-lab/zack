import assert from 'node:assert/strict'
import { after, test } from 'node:test'

const previous = process.env.APIFY_TOKEN
process.env.APIFY_TOKEN = 'test-token'

const { fetchReelsForHandles } = await import('./apify.ts')

after(() => {
  if (previous === undefined) delete process.env.APIFY_TOKEN
  else process.env.APIFY_TOKEN = previous
})

test('does not start an Apify run when every handle is invalid', async () => {
  const originalFetch = globalThis.fetch
  let called = 0
  globalThis.fetch = (async () => {
    called += 1
    throw new Error('Apify must not be called')
  }) as typeof fetch

  try {
    await assert.rejects(
      () => fetchReelsForHandles(['@', 'https://www.instagram.com/', 'studio nord']),
      /aucun compte Instagram valide/,
    )
    assert.equal(called, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('scrapes only valid handles when the list is mixed with URL leftovers', async () => {
  const originalFetch = globalThis.fetch
  const bodies: unknown[] = []
  globalThis.fetch = (async (_input, init) => {
    bodies.push(JSON.parse(String(init?.body || 'null')))
    return new Response('skip', { status: 502 })
  }) as typeof fetch

  try {
    await assert.rejects(
      () =>
        fetchReelsForHandles([
          '@',
          'https://www.instagram.com/p/ABC/',
          'atelierlumiere',
          'https://www.instagram.com/studio.nord/',
        ]),
      /Apify run failed: 502/,
    )
    assert.equal(bodies.length, 1)
    const input = bodies[0] as { directUrls: string[] }
    assert.deepEqual(input.directUrls, [
      'https://www.instagram.com/atelierlumiere/',
      'https://www.instagram.com/studio.nord/',
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})
