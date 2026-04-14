// ─── Orchestrator Card Completion Watcher ───
// Simple callback registry. card-slice calls notifyCardIdle() when a card goes idle.
// The orchestrator slice registers callbacks via watchCard() to detect when
// spawned Dev/Reviewer agents complete their work.

const idleCallbacks = new Map<string, () => void>()
const errorCallbacks = new Map<string, () => void>()
const readyCallbacks = new Map<string, () => void>()
const orchCompleteCallbacks = new Map<string, () => void>()

/** Register a callback for when a card's turn completes (running → idle). */
export function watchCard(cardId: string, onIdle: () => void, onError?: () => void): void {
  idleCallbacks.set(cardId, onIdle)
  if (onError) errorCallbacks.set(cardId, onError)
}

/** Register a callback for when a card's engine is ready (spawning → idle). */
export function watchCardReady(cardId: string, onReady: () => void): void {
  readyCallbacks.set(cardId, onReady)
}

/** Remove all watchers for a card. */
export function unwatchCard(cardId: string): void {
  idleCallbacks.delete(cardId)
  errorCallbacks.delete(cardId)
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

/** Called by card-slice when a card's turn completes with an error (non-zero exit). */
export function notifyCardError(cardId: string): void {
  const cb = errorCallbacks.get(cardId)
  if (cb) {
    errorCallbacks.delete(cardId)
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

// ─── Orchestrator Completion Watcher (for Monolith/Hierarchical mode) ───

/** Register a callback for when a child orchestrator completes its workflow. */
export function watchOrchestrator(orchId: string, onComplete: () => void): void {
  orchCompleteCallbacks.set(orchId, onComplete)
}

/** Remove the completion watcher for an orchestrator. */
export function unwatchOrchestrator(orchId: string): void {
  orchCompleteCallbacks.delete(orchId)
}

/** Called by orchestrator-slice when a workflow reaches completed/error status. */
export function notifyOrchestratorComplete(orchId: string): void {
  const cb = orchCompleteCallbacks.get(orchId)
  if (cb) {
    orchCompleteCallbacks.delete(orchId)
    cb()
  }
}

