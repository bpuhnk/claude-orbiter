import type { CardEvent } from '../../../shared/types'

type Waiter = (result: IteratorResult<CardEvent>) => void

/**
 * Push-based async iterable that bridges tool run() callbacks
 * with the engine's AsyncGenerator<CardEvent>.
 *
 * Tools and stream listeners push events in; sendMessage() yields them out.
 */
export class CardEventChannel {
  private queue: CardEvent[] = []
  private waiters: Waiter[] = []
  private closed = false

  /** Push an event into the channel. Resolves a waiting consumer immediately if one exists. */
  push(event: CardEvent): void {
    if (this.closed) return
    const waiter = this.waiters.shift()
    if (waiter) {
      waiter({ value: event, done: false })
    } else {
      this.queue.push(event)
    }
  }

  /** Close the channel. Any waiting consumers receive done. */
  close(): void {
    this.closed = true
    for (const waiter of this.waiters) {
      waiter({ value: undefined as unknown as CardEvent, done: true })
    }
    this.waiters.length = 0
  }

  [Symbol.asyncIterator](): AsyncIterator<CardEvent> {
    return {
      next: (): Promise<IteratorResult<CardEvent>> => {
        const item = this.queue.shift()
        if (item) return Promise.resolve({ value: item, done: false })
        if (this.closed) return Promise.resolve({ value: undefined as unknown as CardEvent, done: true })
        return new Promise<IteratorResult<CardEvent>>((resolve) => {
          this.waiters.push(resolve)
        })
      },
    }
  }
}
