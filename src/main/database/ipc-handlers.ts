import { ipcMain } from 'electron'
import { connectionManager } from './connection-manager'
import type {
  DatabaseConfig,
  DbConnectRequest,
} from '../../shared/database-types'

// ─── Input Validation ───

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value) throw new Error(`Invalid ${name}: expected non-empty string`)
  return value
}

function optionalString(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error(`Invalid ${name}: expected string`)
  return value
}

function optionalArray(value: unknown, name: string): unknown[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw new Error(`Invalid ${name}: expected array`)
  return value
}

export function registerDatabaseIpcHandlers(): void {
  // ─── Connection Lifecycle ───

  ipcMain.handle('db:connect', async (_event, req: DbConnectRequest) => {
    if (!req || typeof req !== 'object') throw new Error('Invalid connect request')
    requireString(req.cardId, 'cardId')
    return connectionManager.connect(req)
  })

  ipcMain.handle('db:disconnect', async (_event, connectionId: unknown) => {
    await connectionManager.disconnect(requireString(connectionId, 'connectionId'))
  })

  ipcMain.handle('db:test-connection', async (_event, config: DatabaseConfig, password?: string) => {
    if (!config || typeof config !== 'object') throw new Error('Invalid config')
    return connectionManager.testConnection(config, password)
  })

  // ─── Schema Introspection ───

  ipcMain.handle('db:get-schemas', async (_event, connectionId: unknown) => {
    return connectionManager.getSchemas(requireString(connectionId, 'connectionId'))
  })

  ipcMain.handle('db:get-tables', async (_event, connectionId: unknown, schema?: unknown) => {
    return connectionManager.getTables(requireString(connectionId, 'connectionId'), optionalString(schema, 'schema'))
  })

  ipcMain.handle('db:get-columns', async (_event, connectionId: unknown, table: unknown, schema?: unknown) => {
    return connectionManager.getColumns(requireString(connectionId, 'connectionId'), requireString(table, 'table'), optionalString(schema, 'schema'))
  })

  ipcMain.handle('db:get-indexes', async (_event, connectionId: unknown, table: unknown, schema?: unknown) => {
    return connectionManager.getIndexes(requireString(connectionId, 'connectionId'), requireString(table, 'table'), optionalString(schema, 'schema'))
  })

  ipcMain.handle('db:get-constraints', async (_event, connectionId: unknown, table: unknown, schema?: unknown) => {
    return connectionManager.getConstraints(requireString(connectionId, 'connectionId'), requireString(table, 'table'), optionalString(schema, 'schema'))
  })

  ipcMain.handle('db:get-primary-keys', async (_event, connectionId: unknown, table: unknown, schema?: unknown) => {
    return connectionManager.getPrimaryKeyColumns(requireString(connectionId, 'connectionId'), requireString(table, 'table'), optionalString(schema, 'schema'))
  })

  // ─── Query Execution ───

  ipcMain.handle('db:execute-query', async (_event, connectionId: unknown, sql: unknown, params?: unknown) => {
    return connectionManager.executeQuery(
      requireString(connectionId, 'connectionId'),
      requireString(sql, 'sql'),
      optionalArray(params, 'params')
    )
  })

  ipcMain.handle('db:cancel-query', async (_event, connectionId: unknown, queryId: unknown) => {
    await connectionManager.cancelQuery(requireString(connectionId, 'connectionId'), requireString(queryId, 'queryId'))
  })
}

export function cleanupDatabaseConnections(): Promise<void> {
  return connectionManager.disconnectAll()
}
