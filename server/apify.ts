import type { MediaType, Reel } from './types.ts'
import { normalizeHandle } from './db.ts'

type ApifyItem = {
  id?: string
  shortCode?: string
  url?: string
  displayUrl?: string
  caption?: string
  ownerUsername?: string
  videoViewCount?: number
  videoPlayCount?: number
  likesCount?: number
  commentsCount?: number
  timestamp?: string
  productType?: string
  type?: string
  images?: string[]
  childPosts?: unknown[]
}

function classify(item: ApifyItem): MediaType {
  const type = `${item.type || ''}`.toLowerCase()
  const product = `${item.productType || ''}`.toLowerCase()
  if (product.includes('clips') || type.includes('video')) return 'reel'
  if (type.includes('sidecar') || (Array.isArray(item.childPosts) && item.childPosts.length > 1)) {
    return 'carousel'
  }
  return 'photo'
}

export function hasApify(): boolean {
  return Boolean(process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN)
}

function token(): string {
  return process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN || ''
}

function apifyApiBase(): string {
  return (process.env.APIFY_API_BASE || 'https://api.apify.com').replace(/\/$/, '')
}

function pollBudgetMs(): number {
  const n = Number(process.env.APIFY_POLL_MS)
  return Number.isFinite(n) && n > 0 ? n : 5 * 60_000
}

function pollIntervalMs(): number {
  const n = Number(process.env.APIFY_POLL_INTERVAL_MS)
  return Number.isFinite(n) && n >= 0 ? n : 5_000
}

const APIFY_TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'])

/** Only a finished SUCCEEDED run is safe to persist — anything else is a partial snapshot. */
export function assertApifyRunSucceeded(status: string | undefined): asserts status is 'SUCCEEDED' {
  if (status === 'SUCCEEDED') return
  const label = status ? status.toLowerCase() : 'incomplet'
  throw new Error(`Apify run ${label} — snapshot incomplet ignoré`)
}

/** Pull recent posts/reels for handles via Apify Instagram Scraper. */
export async function fetchReelsForHandles(handles: string[], limitPerAccount = 12): Promise<Reel[]> {
  if (!hasApify()) {
    throw new Error('APIFY_TOKEN manquant')
  }

  const directUrls = handles.map((h) => `https://www.instagram.com/${normalizeHandle(h)}/`)
  // Apify addresses actors as owner~name in REST paths, not owner/name.
  const actor = process.env.APIFY_ACTOR || 'apify~instagram-scraper'
  const base = apifyApiBase()
  const runRes = await fetch(`${base}/v2/acts/${actor}/runs?token=${encodeURIComponent(token())}&waitForFinish=180`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      directUrls,
      resultsType: 'posts',
      resultsLimit: limitPerAccount,
      addParentData: false,
    }),
  })

  if (!runRes.ok) {
    const body = await runRes.text()
    throw new Error(`Apify run failed: ${runRes.status} ${body}`)
  }

  const run = (await runRes.json()) as {
    data?: { id?: string; defaultDatasetId?: string; status?: string }
  }
  const datasetId = run.data?.defaultDatasetId
  const runId = run.data?.id
  if (!datasetId) throw new Error('Apify: dataset introuvable')

  // waitForFinish caps out well before a long scrape ends, so keep polling.
  let status = run.data?.status
  const deadline = Date.now() + pollBudgetMs()
  const interval = pollIntervalMs()
  while (runId && status && !APIFY_TERMINAL.has(status)) {
    if (Date.now() > deadline) {
      throw new Error('Apify run encore en cours — snapshot incomplet ignoré')
    }
    if (interval > 0) await new Promise((r) => setTimeout(r, interval))
    const statusRes = await fetch(
      `${base}/v2/actor-runs/${runId}?token=${encodeURIComponent(token())}`,
    )
    if (!statusRes.ok) {
      throw new Error(`Apify status poll failed: ${statusRes.status}`)
    }
    const statusBody = (await statusRes.json()) as { data?: { status?: string } }
    status = statusBody.data?.status
  }

  assertApifyRunSucceeded(status)

  const itemsRes = await fetch(
    `${base}/v2/datasets/${datasetId}/items?token=${encodeURIComponent(token())}&clean=true&format=json`,
  )
  if (!itemsRes.ok) throw new Error(`Apify dataset failed: ${itemsRes.status}`)
  const items = (await itemsRes.json()) as ApifyItem[]

  const reels: Reel[] = []
  for (const item of items) {
    const handle = normalizeHandle(item.ownerUsername || '')
    if (!handle) continue

    const mediaType = classify(item)
    // Reels are scored on views; photos/carousels have none, so likes are the
    // reach proxy. Keeping the metric per media type keeps scoring honest.
    const views =
      mediaType === 'reel'
        ? Number(item.videoViewCount ?? item.videoPlayCount ?? item.likesCount ?? 0)
        : Number(item.likesCount ?? 0)
    if (views <= 0) continue

    reels.push({
      id: String(item.id || item.shortCode || `${handle}-${views}`),
      handle,
      shortCode: item.shortCode,
      url:
        item.url ||
        (item.shortCode
          ? `https://www.instagram.com/${mediaType === 'reel' ? 'reel' : 'p'}/${item.shortCode}/`
          : undefined),
      caption: (item.caption || '').slice(0, 280),
      views,
      likes: item.likesCount,
      comments: item.commentsCount,
      takenAt: item.timestamp,
      source: 'apify',
      mediaType,
      imageUrl: item.displayUrl || item.images?.[0],
    })
  }

  return reels
}
