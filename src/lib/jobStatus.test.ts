import assert from 'node:assert/strict'
import { test } from 'node:test'
import { veilleActionsLocked } from './jobStatus.ts'

test('locks actions only while the server job is running', () => {
  assert.equal(veilleActionsLocked('running'), true)
  assert.equal(veilleActionsLocked('ok'), false)
  assert.equal(veilleActionsLocked('error'), false)
  assert.equal(veilleActionsLocked('idle'), false)
  assert.equal(veilleActionsLocked(undefined), false)
})
