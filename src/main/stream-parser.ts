import { EventEmitter } from 'events'
import type { CLIEvent } from '../shared/types'

export class StreamParser extends EventEmitter {
  private buffer = ''

  feed(chunk: string): void {
    this.buffer += chunk
    const lines = this.buffer.split('\n')
    // Keep the last partial line in the buffer
    this.buffer = lines.pop() || ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue

      try {
        const event = JSON.parse(trimmed) as CLIEvent
        this.emit('event', event)
      } catch {
        // Non-JSON output (e.g. stderr leaking to stdout) - skip
        this.emit('raw', trimmed)
      }
    }
  }

  flush(): void {
    if (this.buffer.trim()) {
      try {
        const event = JSON.parse(this.buffer.trim()) as CLIEvent
        this.emit('event', event)
      } catch {
        this.emit('raw', this.buffer.trim())
      }
      this.buffer = ''
    }
  }
}
