// A local, per-device queue for Richieste actions (claim/complete/reject/
// unreject) taken while offline or during a network blip -- apps/staff
// explicitly targets low-end devices on weak hotel wifi, so a tap that
// can't reach the server right now must still feel like it worked, and
// must actually reach the server once it can.
//
// Scope is deliberately narrow: only the four guest_requests mutations
// requests-screen.tsx exposes today. A future chat/messaging feature's own
// offline queue would reuse this same shape, not a separate mechanism.

import type { SupabaseClient } from '@supabase/supabase-js'
import { claimGuestRequest, completeGuestRequest, rejectGuestRequest, unrejectGuestRequest } from '@/lib/staff-api'

export type QueuedActionKind = 'claim' | 'complete' | 'reject' | 'unreject'

export interface QueuedAction {
  id: string
  kind: QueuedActionKind
  requestId: string
  staffId: string | null
  createdAt: string
}

const STORAGE_KEY = 'staff.offlineQueue'

function readQueue(): QueuedAction[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeQueue(queue: QueuedAction[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue))
  } catch {
    // Best-effort -- a device with no localStorage (private browsing, full
    // quota) just can't queue; the action surfaces as a normal error instead.
  }
}

export function getQueuedRequestIds(): Set<string> {
  return new Set(readQueue().map((a) => a.requestId))
}

export function enqueueAction(kind: QueuedActionKind, requestId: string, staffId: string | null): void {
  writeQueue([...readQueue(), { id: crypto.randomUUID(), kind, requestId, staffId, createdAt: new Date().toISOString() }])
}

// True for the network-level failures a flaky hotel wifi actually produces
// (the request couldn't even reach the server) -- never for a real
// rejection the server sent back (wrong status, RLS denial, a race lost to
// a colleague), which must still surface as the error it is instead of
// silently queuing forever.
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return error instanceof TypeError && /fetch|network/i.test(error.message)
}

// Replays queued actions in order, oldest first. Stops at the first one
// that still fails on a real network error, keeping it and everything
// after it queued (in their original order) for next time. A queued
// action that now comes back as a genuine server rejection is dropped
// rather than retried forever. Returns the ids of requests whose queue
// changed, so the caller knows which rows to reload.
export async function flushQueue(client: SupabaseClient): Promise<string[]> {
  const queue = readQueue()
  const touched: string[] = []
  for (let i = 0; i < queue.length; i++) {
    const action = queue[i]
    if (!action) continue
    try {
      switch (action.kind) {
        case 'claim':
          if (action.staffId) await claimGuestRequest(client, action.requestId, action.staffId)
          break
        case 'complete':
          await completeGuestRequest(client, action.requestId)
          break
        case 'reject':
          if (action.staffId) await rejectGuestRequest(client, action.requestId, action.staffId)
          break
        case 'unreject':
          await unrejectGuestRequest(client, action.requestId)
          break
      }
      touched.push(action.requestId)
    } catch (error) {
      if (isNetworkError(error)) {
        writeQueue(queue.slice(i))
        return touched
      }
      touched.push(action.requestId)
    }
  }
  writeQueue([])
  return touched
}
