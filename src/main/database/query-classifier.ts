import type { QueryIntent, DatabasePermissionLevel } from '../../shared/database-types'

// ─── Statement Classification ───

export function classifyQuery(sql: string): QueryIntent {
  // Strip leading comments and whitespace
  const normalized = sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '').trim().toUpperCase()

  if (!normalized) return 'unknown'

  if (/^(SELECT|SHOW|DESCRIBE|EXPLAIN|WITH\s|PRAGMA)/.test(normalized)) return 'read'
  if (/^(INSERT|UPDATE|DELETE|MERGE|UPSERT|REPLACE)/.test(normalized)) return 'write'
  if (/^(LOAD\s+DATA)/.test(normalized)) return 'write'
  if (/^(CALL|EXECUTE)/.test(normalized)) return 'write'
  if (/^(COPY\s)/.test(normalized)) return 'write'
  if (/^(CREATE|ALTER|DROP|TRUNCATE|RENAME)/.test(normalized)) return 'ddl'
  if (/^(GRANT|REVOKE|VACUUM|REINDEX|ANALYZE|CLUSTER|OPTIMIZE|REPAIR|CHECK)/.test(normalized)) return 'admin'
  // Session/schema modification — classified as admin to prevent read-only bypass
  if (/^(SET|RESET|DISCARD|USE|DO)/.test(normalized)) return 'admin'
  if (/^(ATTACH|DETACH)/.test(normalized)) return 'admin'
  // Transaction control — safe in all modes
  if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(normalized)) return 'read'

  return 'unknown'
}

// ─── Permission Check ───

export interface PermissionCheckResult {
  allowed: boolean
  reason?: string
}

export function checkQueryPermission(
  sql: string,
  permissionLevel: DatabasePermissionLevel
): PermissionCheckResult {
  const intent = classifyQuery(sql)

  if (permissionLevel === 'admin') {
    if (intent === 'unknown') {
      return { allowed: true, reason: 'Unrecognized statement — executing in admin mode' }
    }
    return { allowed: true }
  }

  if (permissionLevel === 'read-write') {
    if (intent === 'read' || intent === 'write') return { allowed: true }
    if (intent === 'ddl') return { allowed: false, reason: 'DDL statements (CREATE, ALTER, DROP) require admin permission level' }
    if (intent === 'admin') return { allowed: false, reason: 'Administrative statements require admin permission level' }
    return { allowed: false, reason: 'Unrecognized statement — blocked in read-write mode' }
  }

  // read-only
  if (intent === 'read') return { allowed: true }
  if (intent === 'write') return { allowed: false, reason: 'Write operations (INSERT, UPDATE, DELETE) require read-write or admin permission level' }
  if (intent === 'ddl') return { allowed: false, reason: 'DDL statements require admin permission level' }
  if (intent === 'admin') return { allowed: false, reason: 'Administrative statements require admin permission level' }
  return { allowed: false, reason: 'Unrecognized statement — blocked in read-only mode' }
}
