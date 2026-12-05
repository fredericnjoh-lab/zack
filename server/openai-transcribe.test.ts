import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { ScoredReel } from './types.ts'

const previous = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  CLAUDE_API_KEY: process.env.CLAUDE_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
}

process.env.ANTHROPIC_API_KEY = 'test-key'
delete process.env.CLAUDE_API_KEY
delete process.env.OPENAI_API_KEY

const openai = await import('./openai.ts')

const reel: ScoredReel = {
  id: 'seed-1',
  handle: 'atelierlumiere',
  caption: 'Nouveau drop vendredi',
  views: 842_000,
  source: 'seed',
  baseline: 38_000,
  score: 22.1,
  why: 'outlier',
  metric: 'vues',
}

const claudePayload = {
  content: [
    {
      type: 'text',
      text: JSON.stringify({
        ocrText: 'NEW DROP',
        spokenGuess: 'VO: drop live',
        fullTranscript: '[0:00] Hook\n[0:05] Preuve',
        captions: { punchy: 'légende A', soft: 'légende B' },
      }),
    },
  ],
}

before(() => {
  openai.resetTranscribeInflight()
})

after(() => {
  openai.resetTranscribeInflight()
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

test('parallel transcribeReel calls share one Claude run', async () => {
  let claudeCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    claudeCalls += 1
    await new Promise((resolve) => setTimeout(resolve, 40))
    return new Response(JSON.stringify(claudePayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const [first, second] = await Promise.all([
      openai.transcribeReel(reel, 'fr'),
      openai.transcribeReel(reel, 'fr'),
    ])
    assert.equal(claudeCalls, 1)
    assert.equal(first.id, second.id)
    assert.equal(first.fullTranscript, '[0:00] Hook\n[0:05] Preuve')
    assert.equal(second.captions.punchy, 'légende A')
  } finally {
    globalThis.fetch = originalFetch
    openai.resetTranscribeInflight()
  }
})

test('a later transcribe of the same reel starts a new run after the first finishes', async () => {
  let claudeCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    claudeCalls += 1
    return new Response(JSON.stringify(claudePayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch

  try {
    await openai.transcribeReel(reel, 'fr')
    await openai.transcribeReel(reel, 'fr')
    assert.equal(claudeCalls, 2)
  } finally {
    globalThis.fetch = originalFetch
    openai.resetTranscribeInflight()
  }
})

test('different reels are not coalesced', async () => {
  let claudeCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    claudeCalls += 1
    await new Promise((resolve) => setTimeout(resolve, 20))
    return new Response(JSON.stringify(claudePayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const other = { ...reel, id: 'seed-2', handle: 'studio.nord' }
    await Promise.all([openai.transcribeReel(reel, 'fr'), openai.transcribeReel(other, 'fr')])
    assert.equal(claudeCalls, 2)
  } finally {
    globalThis.fetch = originalFetch
    openai.resetTranscribeInflight()
  }
})
