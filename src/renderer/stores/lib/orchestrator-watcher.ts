// ─── Orchestrator Card Completion Watcher ───
// Simple callback registry. card-slice calls notifyCardIdle() when a card goes idle.
// The orchestrator slice registers callbacks via watchCard() to detect when
// spawned Dev/Reviewer agents complete their work.
//
// Callbacks are stored per-cardId as arrays to support multiple concurrent waiters
// on the same card (e.g. a shared brain card being invoked by two parallel phases
// whose reviews failed near-simultaneously). With a single-slot Map, the second
// watchCard() call would silently overwrite the first and one promise would hang
// forever.

const idleCallbacks = new Map<string, Array<() => void>>()
const errorCallbacks = new Map<string, Array<() => void>>()
const readyCallbacks = new Map<string, Array<() => void>>()
const orchCompleteCallbacks = new Map<string, Array<() => void>>()

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const arr = map.get(key)
  if (arr) arr.push(value)
  else map.set(key, [value])
}

function drain(map: Map<string, Array<() => void>>, key: string): Array<() => void> {
  const arr = map.get(key)
  if (!arr) return []
  map.delete(key)
  return arr
}

/** Register a callback for when a card's turn completes (running → idle). */
export function watchCard(cardId: string, onIdle: () => void, onError?: () => void): void {
  push(idleCallbacks, cardId, onIdle)
  if (onError) push(errorCallbacks, cardId, onError)
}

/** Register a callback for when a card's engine is ready (spawning → idle). */
export function watchCardReady(cardId: string, onReady: () => void): void {
  push(readyCallbacks, cardId, onReady)
}

/** Remove all watchers for a card. */
export function unwatchCard(cardId: string): void {
  idleCallbacks.delete(cardId)
  errorCallbacks.delete(cardId)
  readyCallbacks.delete(cardId)
}

/** Called by card-slice when a card transitions to idle after a turn completes. */
export function notifyCardIdle(cardId: string): void {
  const cbs = drain(idleCallbacks, cardId)
  errorCallbacks.delete(cardId)
  for (const cb of cbs) cb()
}

/** Called by card-slice when a card's turn completes with an error (non-zero exit). */
export function notifyCardError(cardId: string): void {
  const cbs = drain(errorCallbacks, cardId)
  idleCallbacks.delete(cardId)
  for (const cb of cbs) cb()
}

/** Called by card-slice when a card transitions from spawning to idle (engine ready). */
export function notifyCardReady(cardId: string): void {
  const cbs = drain(readyCallbacks, cardId)
  for (const cb of cbs) cb()
}

// ─── Orchestrator Completion Watcher (for Monolith/Hierarchical mode) ───

/** Register a callback for when a child orchestrator completes its workflow. */
export function watchOrchestrator(orchId: string, onComplete: () => void): void {
  push(orchCompleteCallbacks, orchId, onComplete)
}

/** Remove the completion watcher for an orchestrator. */
export function unwatchOrchestrator(orchId: string): void {
  orchCompleteCallbacks.delete(orchId)
}

/** Called by orchestrator-slice when a workflow reaches completed/error status. */
export function notifyOrchestratorComplete(orchId: string): void {
  const cbs = drain(orchCompleteCallbacks, orchId)
  for (const cb of cbs) cb()
}
