import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import type { ScoredReel } from './types.ts'

const previous = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  CLAUDE_API_KEY: process.env.CLAUDE_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
}

process.env.ANTHROPIC_API_KEY = 'test-key'
delete process.env.CLAUDE_API_KEY
delete process.env.OPENAI_API_KEY

const { transcribeReel } = await import('./openai.ts')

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

after(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

test('LLM failure throws instead of returning a local fallback transcription', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response('overloaded', {
      status: 529,
      headers: { 'content-type': 'text/plain' },
    })) as typeof fetch

  try {
    await assert.rejects(() => transcribeReel(reel, 'fr'), /Claude API failed: 529/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('local provider still returns a caption-based transcription', async () => {
  delete process.env.ANTHROPIC_API_KEY
  delete process.env.CLAUDE_API_KEY
  delete process.env.OPENAI_API_KEY

  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  globalThis.fetch = (async () => {
    fetchCalls += 1
    throw new Error('network should not be used')
  }) as typeof fetch

  try {
    const transcription = await transcribeReel(reel, 'fr')
    assert.equal(transcription.source, 'local')
    assert.equal(transcription.reelId, reel.id)
    assert.match(transcription.fullTranscript, /Nouveau drop vendredi/)
    assert.equal(fetchCalls, 0)
  } finally {
    globalThis.fetch = originalFetch
    process.env.ANTHROPIC_API_KEY = 'test-key'
  }
})
