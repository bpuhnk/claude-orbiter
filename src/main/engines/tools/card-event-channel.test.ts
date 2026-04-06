import { describe, it, expect } from 'vitest'
import { CardEventChannel } from './card-event-channel'
import type { CardEvent } from '../../../shared/types'

function event(type: string): CardEvent {
  return { type: 'text_delta', text: type } as CardEvent
}

describe('CardEventChannel', () => {
  it('delivers a pushed event to a waiting consumer', async () => {
    const channel = new CardEventChannel()
    const iter = channel[Symbol.asyncIterator]()

    // Push before consuming
    channel.push(event('first'))

    const result = await iter.next()
    expect(result.done).toBe(false)
    expect((result.value as any).text).toBe('first')
  })

  it('queues events when no consumer is waiting', async () => {
    const channel = new CardEventChannel()

    channel.push(event('a'))
    channel.push(event('b'))
    channel.push(event('c'))

    const iter = channel[Symbol.asyncIterator]()
    const r1 = await iter.next()
    const r2 = await iter.next()
    const r3 = await iter.next()

    expect((r1.value as any).text).toBe('a')
    expect((r2.value as any).text).toBe('b')
    expect((r3.value as any).text).toBe('c')
  })

  it('resolves waiting consumer when event is pushed', async () => {
    const channel = new CardEventChannel()
    const iter = channel[Symbol.asyncIterator]()

    // Start consuming before anything is pushed
    const promise = iter.next()

    // Push after consumer is waiting
    channel.push(event('delayed'))

    const result = await promise
    expect(result.done).toBe(false)
    expect((result.value as any).text).toBe('delayed')
  })

  it('returns done after close', async () => {
    const channel = new CardEventChannel()
    const iter = channel[Symbol.asyncIterator]()

    channel.push(event('last'))
    channel.close()

    const r1 = await iter.next()
    expect(r1.done).toBe(false)

    const r2 = await iter.next()
    expect(r2.done).toBe(true)
  })

  it('resolves waiting consumers with done on close', async () => {
    const channel = new CardEventChannel()
    const iter = channel[Symbol.asyncIterator]()

    const promise = iter.next()
    channel.close()

    const result = await promise
    expect(result.done).toBe(true)
  })

  it('ignores pushes after close', async () => {
    const channel = new CardEventChannel()
    channel.close()
    channel.push(event('ignored'))

    const iter = channel[Symbol.asyncIterator]()
    const result = await iter.next()
    expect(result.done).toBe(true)
  })

  it('works with for-await-of', async () => {
    const channel = new CardEventChannel()
    const collected: string[] = []

    channel.push(event('x'))
    channel.push(event('y'))
    channel.push(event('z'))
    channel.close()

    for await (const evt of channel) {
      collected.push((evt as any).text)
    }

    expect(collected).toEqual(['x', 'y', 'z'])
  })

  it('preserves order with interleaved push/consume', async () => {
    const channel = new CardEventChannel()
    const iter = channel[Symbol.asyncIterator]()

    channel.push(event('1'))
    const r1 = await iter.next()
    channel.push(event('2'))
    channel.push(event('3'))
    const r2 = await iter.next()
    const r3 = await iter.next()

    expect((r1.value as any).text).toBe('1')
    expect((r2.value as any).text).toBe('2')
    expect((r3.value as any).text).toBe('3')
  })
})
