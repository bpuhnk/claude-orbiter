import { safeStorage } from 'electron'
import { createDriver, type DriverAdapter } from './driver-adapter'
import { checkQueryPermission } from './query-classifier'
import type {
  DatabaseConfig,
  QueryResult,
  SchemaInfo,
  TableInfo,
  ColumnInfo,
  IndexInfo,
  ConstraintInfo,
  DbConnectRequest,
  DbConnectResponse,
} from '../../shared/database-types'

// ─── Connection Entry ───

interface ManagedConnection {
  id: string
  cardId: string
  config: DatabaseConfig
  driver: DriverAdapter
}

// ─── Connection Manager ───

class ConnectionManager {
  private connections = new Map<string, ManagedConnection>()
  private inMemoryPasswords = new Map<string, string>()
  private encryptedPasswords = new Map<string, Buffer>()
  private connectionCounter = 0

  async connect(req: DbConnectRequest): Promise<DbConnectResponse> {
    const { config, password, cardId } = req
    const id = `conn-${++this.connectionCounter}-${Date.now()}`

    const driver = await createDriver(config.type)

    // Resolve password: from request, from memory, or from encrypted store
    const resolvedPassword = password
      ?? this.inMemoryPasswords.get(cardId)
      ?? this.decryptPassword(cardId)

    const { serverVersion, latencyMs } = await driver.connect(config, resolvedPassword)

    // Store password per persistence setting
    if (resolvedPassword) {
      if (config.persistCredentials && config.persistSession) {
        this.encryptPassword(cardId, resolvedPassword)
        this.inMemoryPasswords.delete(cardId)
      } else {
        // In-memory only — cleared on disconnect
        this.inMemoryPasswords.set(cardId, resolvedPassword)
      }
    }

    // Apply permission level
    if (config.permissionLevel === 'read-only') {
      await driver.setReadOnly(true)
    }

    this.connections.set(id, { id, cardId, config, driver })

    return { connectionId: id, serverVersion, latencyMs }
  }

  async disconnect(connectionId: string): Promise<void> {
    const conn = this.connections.get(connectionId)
    if (!conn) return

    await conn.driver.disconnect()

    // Clear in-memory password if not persisting
    if (!conn.config.persistCredentials) {
      this.inMemoryPasswords.delete(conn.cardId)
    }

    this.connections.delete(connectionId)
  }

  async testConnection(config: DatabaseConfig, password?: string): Promise<{ success: boolean; error?: string; latencyMs?: number }> {
    try {
      const driver = await createDriver(config.type)
      const { latencyMs } = await driver.connect(config, password)
      await driver.disconnect()
      return { success: true, latencyMs }
    } catch (err) {
      return { success: false, error: formatConnectionError(err) }
    }
  }

  // ─── Query Execution ───

  async executeQuery(connectionId: string, sql: string, params?: unknown[]): Promise<QueryResult> {
    const conn = this.getConnection(connectionId)

    // Permission check
    const check = checkQueryPermission(sql, conn.config.permissionLevel)
    if (!check.allowed) {
      throw new Error(check.reason || 'Query blocked by permission level')
    }

    return conn.driver.query(sql, params)
  }

  async cancelQuery(connectionId: string, queryId: string): Promise<void> {
    const conn = this.getConnection(connectionId)
    await conn.driver.cancelQuery(queryId)
  }

  // ─── Schema Introspection ───

  async getSchemas(connectionId: string): Promise<SchemaInfo[]> {
    return this.getConnection(connectionId).driver.getSchemas()
  }

  async getTables(connectionId: string, schema?: string): Promise<TableInfo[]> {
    return this.getConnection(connectionId).driver.getTables(schema)
  }

  async getColumns(connectionId: string, table: string, schema?: string): Promise<ColumnInfo[]> {
    return this.getConnection(connectionId).driver.getColumns(table, schema)
  }

  async getIndexes(connectionId: string, table: string, schema?: string): Promise<IndexInfo[]> {
    return this.getConnection(connectionId).driver.getIndexes(table, schema)
  }

  async getConstraints(connectionId: string, table: string, schema?: string): Promise<ConstraintInfo[]> {
    return this.getConnection(connectionId).driver.getConstraints(table, schema)
  }

  async getPrimaryKeyColumns(connectionId: string, table: string, schema?: string): Promise<string[]> {
    return this.getConnection(connectionId).driver.getPrimaryKeyColumns(table, schema)
  }

  // ─── Credential Management ───

  hasStoredCredentials(cardId: string): boolean {
    return this.encryptedPasswords.has(cardId) || this.inMemoryPasswords.has(cardId)
  }

  clearCredentials(cardId: string): void {
    this.inMemoryPasswords.delete(cardId)
    this.encryptedPasswords.delete(cardId)
  }

  // ─── Cleanup ───

  async disconnectAll(): Promise<void> {
    const disconnects = [...this.connections.keys()].map((id) => this.disconnect(id))
    await Promise.allSettled(disconnects)
    // Force-clear all state regardless of individual disconnect results
    this.connections.clear()
    this.inMemoryPasswords.clear()
  }

  getConnectionForCard(cardId: string): string | null {
    for (const [id, conn] of this.connections) {
      if (conn.cardId === cardId) return id
    }
    return null
  }

  // ��── Private ───

  private getConnection(connectionId: string): ManagedConnection {
    const conn = this.connections.get(connectionId)
    if (!conn) throw new Error(`Connection not found: ${connectionId}`)
    return conn
  }

  private encryptPassword(cardId: string, password: string): void {
    if (safeStorage.isEncryptionAvailable()) {
      this.encryptedPasswords.set(cardId, safeStorage.encryptString(password))
    } else {
      // Fallback: in-memory only (no encryption available)
      this.inMemoryPasswords.set(cardId, password)
    }
  }

  private decryptPassword(cardId: string): string | undefined {
    // Check encrypted store first
    const encrypted = this.encryptedPasswords.get(cardId)
    if (encrypted && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(encrypted)
    }
    // Fallback to in-memory (used when safeStorage unavailable, e.g. headless Linux)
    return this.inMemoryPasswords.get(cardId)
  }
}

// ─── Error Formatting ───

function formatConnectionError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)

  if (msg.includes('ENETUNREACH')) return 'Network unreachable — the host may only have IPv6 addresses. Try using a connection pooler or a different hostname.'
  if (msg.includes('ECONNREFUSED')) return 'Connection refused — is the database server running?'
  if (msg.includes('ETIMEDOUT')) return 'Connection timed out — check host and port'
  if (msg.includes('ENOTFOUND')) return 'Host not found — check the hostname'
  if (msg.includes('password authentication failed')) return 'Authentication failed — check username and password'
  if (msg.includes('does not exist')) return `Database not found — ${msg}`
  if (msg.includes('SSL') || msg.includes('ssl')) return `SSL error — ${msg}`
  if (msg.includes('too many clients')) return 'Too many connections — try closing other database clients'

  return msg
}

// ─── Singleton ───

export const connectionManager = new ConnectionManager()
