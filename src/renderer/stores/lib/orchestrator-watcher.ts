// ─── Orchestrator Card Completion Watcher ───
// Simple callback registry. card-slice calls notifyCardIdle() when a card goes idle.
// The orchestrator slice registers callbacks via watchCard() to detect when
// spawned Dev/Reviewer agents complete their work.

const idleCallbacks = new Map<string, () => void>()
const readyCallbacks = new Map<string, () => void>()

/** Register a callback for when a card's turn completes (running → idle). */
export function watchCard(cardId: string, onIdle: () => void): void {
  idleCallbacks.set(cardId, onIdle)
}

/** Register a callback for when a card's engine is ready (spawning → idle). */
export function watchCardReady(cardId: string, onReady: () => void): void {
  readyCallbacks.set(cardId, onReady)
}

/** Remove all watchers for a card. */
export function unwatchCard(cardId: string): void {
  idleCallbacks.delete(cardId)
  readyCallbacks.delete(cardId)
}

/** Called by card-slice when a card transitions to idle after a turn completes. */
export function notifyCardIdle(cardId: string): void {
  const cb = idleCallbacks.get(cardId)
  if (cb) {
    idleCallbacks.delete(cardId)
    cb()
  }
}

/** Called by card-slice when a card transitions from spawning to idle (engine ready). */
export function notifyCardReady(cardId: string): void {
  const cb = readyCallbacks.get(cardId)
  if (cb) {
    readyCallbacks.delete(cardId)
    cb()
  }
}

