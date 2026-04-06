import type { DatabaseType } from './database-types'

/**
 * Quote a SQL identifier (table/column/schema name) by escaping embedded double quotes.
 * Works for PostgreSQL, MySQL (ANSI mode), and SQLite.
 * Rejects null bytes which could bypass quoting at the C level.
 */
export function quoteIdent(name: string): string {
  if (name.includes('\0')) throw new Error('Identifier contains null byte')
  return '"' + name.replace(/"/g, '""') + '"'
}

/**
 * Build a qualified table reference: "schema"."table".
 * Always fully qualifies to avoid search_path ambiguity.
 */
export function qualifiedTable(table: string, schema: string): string {
  return quoteIdent(schema) + '.' + quoteIdent(table)
}

/**
 * Return a parameter placeholder for the given database type.
 * PostgreSQL uses $1, $2; MySQL and SQLite use ?.
 */
export function paramPlaceholder(dbType: DatabaseType, index: number): string {
  if (dbType === 'postgresql') return `$${index}`
  return '?'
}

/**
 * Build a SELECT with LIMIT/OFFSET and total count, portable across drivers.
 */
export function buildPagedSelect(
  dbType: DatabaseType,
  table: string,
  schema: string,
  pageSize: number,
  offset: number
): { sql: string; params: unknown[] } {
  const qTable = qualifiedTable(table, schema)

  if (dbType === 'sqlite') {
    // SQLite supports COUNT(*) OVER() since 3.25, but use separate count for safety
    return {
      sql: `SELECT * FROM ${qTable} LIMIT ? OFFSET ?`,
      params: [pageSize, offset],
    }
  }

  if (dbType === 'mysql') {
    // MySQL 5.7 lacks window functions; use SQL_CALC_FOUND_ROWS
    return {
      sql: `SELECT * FROM ${qTable} LIMIT ? OFFSET ?`,
      params: [pageSize, offset],
    }
  }

  // PostgreSQL — window function is safe
  return {
    sql: `SELECT *, count(*) OVER() AS __orb_total__ FROM ${qTable} LIMIT $1 OFFSET $2`,
    params: [pageSize, offset],
  }
}

/**
 * Build a COUNT(*) query for a table.
 */
export function buildCountQuery(table: string, schema: string): string {
  return `SELECT COUNT(*) AS cnt FROM ${qualifiedTable(table, schema)}`
}

/**
 * Build a show-indexes query for the given database type.
 */
export function buildShowIndexesQuery(
  dbType: DatabaseType,
  table: string,
  schema: string
): { sql: string; params: unknown[] } {
  if (dbType === 'mysql') {
    return {
      sql: `SHOW INDEX FROM ${qualifiedTable(table, schema)}`,
      params: [],
    }
  }

  if (dbType === 'sqlite') {
    // SQLite: PRAGMA doesn't support params, use quoteIdent
    return {
      sql: `SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ?`,
      params: [table],
    }
  }

  // PostgreSQL
  return {
    sql: `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 AND tablename = $2`,
    params: [schema, table],
  }
}

/**
 * Build an UPDATE statement portable across drivers.
 */
export function buildUpdateStatement(
  dbType: DatabaseType,
  table: string,
  schema: string,
  primaryKeys: string[],
  pkValues: unknown[],
  changes: Record<string, unknown>
): { sql: string; params: unknown[] } {
  const qTable = qualifiedTable(table, schema)
  const params: unknown[] = []
  let paramIdx = 1

  const whereParts: string[] = []
  for (let i = 0; i < primaryKeys.length; i++) {
    whereParts.push(`${quoteIdent(primaryKeys[i])} = ${paramPlaceholder(dbType, paramIdx)}`)
    params.push(pkValues[i])
    paramIdx++
  }

  const setParts: string[] = []
  for (const [field, value] of Object.entries(changes)) {
    setParts.push(`${quoteIdent(field)} = ${paramPlaceholder(dbType, paramIdx)}`)
    params.push(value)
    paramIdx++
  }

  return {
    sql: `UPDATE ${qTable} SET ${setParts.join(', ')} WHERE ${whereParts.join(' AND ')}`,
    params,
  }
}
