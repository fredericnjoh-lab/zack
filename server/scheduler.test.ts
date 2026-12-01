import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const dataDir = mkdtempSync(join(tmpdir(), 'zack-cron-'))
process.env.ZACK_DATA_DIR = dataDir
delete process.env.UPSTASH_REDIS_REST_URL
delete process.env.UPSTASH_REDIS_REST_TOKEN
delete process.env.APIFY_TOKEN
delete process.env.APIFY_API_TOKEN

const db = await import('./db.ts')
const jobs = await import('./jobs.ts')
const { startCronVeille } = await import('./scheduler.ts')

after(() => {
  rmSync(dataDir, { recursive: true, force: true })
})

test('cron does not start a scrape or re-enable auto-veille when the toggle is off', async () => {
  await db.initializeStore()
  const store = db.loadStore()
  store.autoVeille = { enabled: false, hour: 7, lastRunAt: '2026-01-01T00:00:00.000Z' }
  db.saveStore(store)

  const result = startCronVeille()
  assert.equal(result.started, false)
  assert.equal(result.skipped, 'auto-veille désactivée')
  assert.equal(result.job.status, 'idle')
  assert.equal(jobs.getVeilleJob().status, 'idle')

  const afterCron = db.loadStore()
  assert.equal(afterCron.autoVeille?.enabled, false)
  assert.equal(afterCron.autoVeille?.hour, 7)
  assert.equal(afterCron.autoVeille?.lastRunAt, '2026-01-01T00:00:00.000Z')
})

test('cron starts a job when auto-veille is on and leaves the toggle unchanged', async () => {
  await db.initializeStore()
  const store = db.loadStore()
  store.autoVeille = { enabled: true, hour: 9, lastRunAt: '2026-01-01T00:00:00.000Z' }
  db.saveStore(store)

  const result = startCronVeille()
  assert.equal(result.started, true)
  assert.ok(result.job.status === 'running' || result.job.status === 'ok')
  assert.equal(result.skipped, undefined)

  const deadline = Date.now() + 5_000
  while (jobs.getVeilleJob().status === 'running' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }

  const afterCron = db.loadStore()
  assert.equal(afterCron.autoVeille?.enabled, true)
  assert.equal(afterCron.autoVeille?.hour, 9)
})
