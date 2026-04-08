// ─── Streaming Text Buffer (interaction-aware) ───
// Accumulates delta text per card. Flushes are paused while the user is
// interacting (dragging canvas, resizing nodes, pointer down) to keep
// canvas interactions silky smooth. Buffer is flushed in one batch when
// the interaction ends.

// Note: This creates a circular import (orbiter-store → slices → this file → orbiter-store).
// This is safe because `useOrbiterStore` is only accessed inside `flushStreamingBuffers()`,
// which runs long after all modules are initialized. Vite resolves the circular reference
// by the time any function is called.
import type { OrbiterStore } from '../orbiter-store-types'

// Deferred store reference — set by orbiter-store.ts after creation
let _storeRef: { setState: (fn: (state: any) => any) => void } | null = null

export function setStoreRef(store: { setState: (fn: (state: any) => any) => void }): void {
  _storeRef = store
}

const streamingBuffers = new Map<string, string>()
let streamingFlushTimer: ReturnType<typeof setTimeout> | null = null
let interactionActive = false
const STREAMING_FLUSH_INTERVAL = 150 // ms — only used when idle

// Track pointer state globally — any pointer down = interaction active
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => {
    interactionActive = true
    // Pause any pending flush
    if (streamingFlushTimer) {
      clearTimeout(streamingFlushTimer)
      streamingFlushTimer = null
    }
  }, true)

  window.addEventListener('pointerup', () => {
    interactionActive = false
    // Flush anything that accumulated during the interaction
    if (streamingBuffers.size > 0) {
      scheduleFlush()
    }
  }, true)
}

function scheduleFlush(): void {
  if (streamingFlushTimer) return
  // Use requestAnimationFrame for the next paint, then flush
  streamingFlushTimer = setTimeout(() => {
    streamingFlushTimer = null
    requestAnimationFrame(flushStreamingBuffers)
  }, 16) // ~1 frame
}

export function bufferStreamingText(cardId: string, text: string): void {
  const existing = streamingBuffers.get(cardId) || ''
  streamingBuffers.set(cardId, existing + text)

  if (!interactionActive) {
    // No interaction — schedule a normal throttled flush
    if (!streamingFlushTimer) {
      streamingFlushTimer = setTimeout(() => {
        streamingFlushTimer = null
        flushStreamingBuffers()
      }, STREAMING_FLUSH_INTERVAL)
    }
  }
  // If interaction is active, buffer just accumulates — flushed on pointerup
}

export function flushStreamingBuffers(): void {
  if (streamingBuffers.size === 0) return
  if (!_storeRef) return

  const buffered = new Map(streamingBuffers)
  streamingBuffers.clear()

  _storeRef.setState((state: OrbiterStore) => {
    const updatedCards = { ...state.cards }
    let changed = false

    for (const [cardId, text] of buffered) {
      const card = updatedCards[cardId]
      if (card) {
        updatedCards[cardId] = { ...card, streamingText: card.streamingText + text }
        changed = true
      }
    }

    return changed ? { cards: updatedCards } : state
  })
}
