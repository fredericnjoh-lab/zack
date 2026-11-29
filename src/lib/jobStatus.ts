/**
 * Radar / Photos / Script actions stay locked only while a scan is actually
 * running on the server. `idle` must unlock: a Render restart drops the
 * in-memory job back to idle while the client can still think it is running.
 */
export function veilleActionsLocked(status?: string): boolean {
  return status === 'running'
}
