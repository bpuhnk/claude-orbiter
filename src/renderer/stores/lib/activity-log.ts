// ─── Activity Log ───
// Generic activity log helper shared by orchestrator and auditor.

export interface BaseActivityLogEntry<T extends string = string> {
  id: string
  timestamp: number
  type: T
  phaseId: string | null
  message: string
  details?: string
}

export function logEntry<T extends string>(
  type: T,
  message: string,
  phaseId: string | null = null,
  details?: string,
): BaseActivityLogEntry<T> {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    type,
    phaseId,
    message,
    details,
  }
}
