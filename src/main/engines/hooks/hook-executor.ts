import { spawn } from 'child_process'
import type { HookEventType, HookEventPayload, HookResult } from './hook-events'
import type { HookMap } from './hook-loader'

const DEFAULT_TIMEOUT = 600_000 // 10 minutes for tool hooks
const SESSION_END_TIMEOUT = 1_500 // 1.5 seconds for session-end hooks

/**
 * Execute all hooks registered for an event type.
 * Hooks run sequentially. If any hook blocks (exit code 2), subsequent hooks are skipped.
 */
export async function executeHooks(
  event: HookEventType,
  payload: HookEventPayload,
  hookMap: HookMap
): Promise<HookResult[]> {
  const hooks = hookMap.get(event)
  if (!hooks || hooks.length === 0) return []

  const results: HookResult[] = []

  for (const hook of hooks) {
    const timeout = hook.timeout || (event === 'SessionEnd' ? SESSION_END_TIMEOUT : DEFAULT_TIMEOUT)
    const result = await executeHook(hook.command, payload, timeout)
    results.push(result)

    // If hook blocked, stop executing further hooks for this event
    if (result.blocked) break
  }

  return results
}

async function executeHook(
  command: string,
  payload: HookEventPayload,
  timeout: number
): Promise<HookResult> {
  return new Promise((resolve) => {
    const proc = spawn('bash', ['-c', command], {
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout,
    })

    let stdout = ''
    let stderr = ''

    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })

    // Send payload as JSON on stdin
    proc.stdin.write(JSON.stringify(payload))
    proc.stdin.end()

    proc.on('close', (code) => {
      let output: unknown = stdout.trim()
      let blockReason: string | undefined

      // Try to parse stdout as JSON
      try {
        const parsed = JSON.parse(stdout)
        output = parsed
        if (parsed.reason) blockReason = parsed.reason
        if (parsed.message) blockReason = blockReason || parsed.message
      } catch {
        // Not JSON — use raw text
      }

      resolve({
        success: code === 0,
        blocked: code === 2,
        output,
        blockReason,
        stderr: stderr.trim() || undefined,
      })
    })

    proc.on('error', (err) => {
      resolve({
        success: false,
        blocked: false,
        output: null,
        stderr: err.message,
      })
    })
  })
}
