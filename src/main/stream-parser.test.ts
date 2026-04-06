import { describe, it, expect, vi } from 'vitest'
import { StreamParser } from './stream-parser'

describe('StreamParser', () => {
  it('parses a complete JSON line', () => {
    const parser = new StreamParser()
    const handler = vi.fn()
    parser.on('event', handler)

    parser.feed('{"type":"system","subtype":"init"}\n')

    expect(handler).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledWith({ type: 'system', subtype: 'init' })
  })

  it('parses multiple JSON lines in one chunk', () => {
    const parser = new StreamParser()
    const handler = vi.fn()
    parser.on('event', handler)

    parser.feed('{"type":"a"}\n{"type":"b"}\n{"type":"c"}\n')

    expect(handler).toHaveBeenCalledTimes(3)
    expect(handler).toHaveBeenNthCalledWith(1, { type: 'a' })
    expect(handler).toHaveBeenNthCalledWith(2, { type: 'b' })
    expect(handler).toHaveBeenNthCalledWith(3, { type: 'c' })
  })

  it('buffers partial lines across chunks', () => {
    const parser = new StreamParser()
    const handler = vi.fn()
    parser.on('event', handler)

    parser.feed('{"type":')
    expect(handler).not.toHaveBeenCalled()

    parser.feed('"complete"}\n')
    expect(handler).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledWith({ type: 'complete' })
  })

  it('emits raw for non-JSON lines', () => {
    const parser = new StreamParser()
    const rawHandler = vi.fn()
    const eventHandler = vi.fn()
    parser.on('raw', rawHandler)
    parser.on('event', eventHandler)

    parser.feed('not json at all\n')

    expect(rawHandler).toHaveBeenCalledWith('not json at all')
    expect(eventHandler).not.toHaveBeenCalled()
  })

  it('skips empty lines', () => {
    const parser = new StreamParser()
    const handler = vi.fn()
    const rawHandler = vi.fn()
    parser.on('event', handler)
    parser.on('raw', rawHandler)

    parser.feed('\n\n\n')

    expect(handler).not.toHaveBeenCalled()
    expect(rawHandler).not.toHaveBeenCalled()
  })

  it('flush() emits the remaining buffer', () => {
    const parser = new StreamParser()
    const handler = vi.fn()
    parser.on('event', handler)

    parser.feed('{"type":"leftover"}')
    expect(handler).not.toHaveBeenCalled()

    parser.flush()
    expect(handler).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledWith({ type: 'leftover' })
  })

  it('flush() emits raw for non-JSON remainder', () => {
    const parser = new StreamParser()
    const rawHandler = vi.fn()
    parser.on('raw', rawHandler)

    parser.feed('some leftover text')
    parser.flush()

    expect(rawHandler).toHaveBeenCalledWith('some leftover text')
  })

  it('flush() does nothing on empty buffer', () => {
    const parser = new StreamParser()
    const handler = vi.fn()
    const rawHandler = vi.fn()
    parser.on('event', handler)
    parser.on('raw', rawHandler)

    parser.flush()

    expect(handler).not.toHaveBeenCalled()
    expect(rawHandler).not.toHaveBeenCalled()
  })

  it('handles mixed valid JSON and garbage', () => {
    const parser = new StreamParser()
    const eventHandler = vi.fn()
    const rawHandler = vi.fn()
    parser.on('event', eventHandler)
    parser.on('raw', rawHandler)

    parser.feed('{"type":"valid"}\ngarbage line\n{"type":"also_valid"}\n')

    expect(eventHandler).toHaveBeenCalledTimes(2)
    expect(rawHandler).toHaveBeenCalledOnce()
    expect(rawHandler).toHaveBeenCalledWith('garbage line')
  })
})
