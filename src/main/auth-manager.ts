import { safeStorage } from 'electron'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { homedir } from 'os'
import * as settingsManager from './settings-manager'
import type { AuthProvider } from '../shared/settings-types'

// ─── Types ───

export interface AuthConfig {
  type: AuthProvider
  accessToken?: string
  apiKey?: string
  awsRegion?: string
  awsAccessKeyId?: string
  awsSecretAccessKey?: string
  gcpProjectId?: string
  gcpRegion?: string
  foundryApiKey?: string
}

interface CliCredentials {
  claudeAiOauth: {
    accessToken: string
    refreshToken: string
    expiresAt: number
    scopes: string[]
    subscriptionType: string
    rateLimitTier: string
  }
  organizationUuid: string
}

export class AuthRequiredError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthRequiredError'
  }
}

export class AuthExpiredError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthExpiredError'
  }
}

// ─── Secret Storage (via Electron safeStorage) ───

export function storeSecret(key: string, value: string): void {
  if (!safeStorage.isEncryptionAvailable()) {
    console.warn('[Auth] safeStorage encryption not available, storing in plaintext')
    settingsManager.updateSettings({ auth: { [key]: value } })
    return
  }
  const encrypted = safeStorage.encryptString(value)
  settingsManager.updateSettings({ auth: { [key]: encrypted.toString('base64') } })
}

export function readSecret(key: string): string | null {
  const settings = settingsManager.getSettings()
  // Navigate nested keys like 'bedrock.encryptedAccessKey'
  const parts = key.split('.')
  let value: unknown = settings.auth
  for (const part of parts) {
    if (value == null || typeof value !== 'object') return null
    value = (value as Record<string, unknown>)[part]
  }
  if (typeof value !== 'string' || !value) return null

  if (!safeStorage.isEncryptionAvailable()) {
    return value
  }
  try {
    return safeStorage.decryptString(Buffer.from(value, 'base64'))
  } catch {
    return null
  }
}

// ─── CLI OAuth Token Reader ───

const CLI_CREDENTIALS_PATH = join(homedir(), '.claude', '.credentials.json')

async function readCliOAuthTokens(): Promise<CliCredentials | null> {
  try {
    const raw = await readFile(CLI_CREDENTIALS_PATH, 'utf-8')
    const parsed = JSON.parse(raw) as CliCredentials
    if (!parsed.claudeAiOauth?.accessToken) return null
    return parsed
  } catch {
    return null
  }
}

function isExpired(creds: CliCredentials): boolean {
  return Date.now() >= creds.claudeAiOauth.expiresAt
}

// ─── Auth Resolution ───

export async function resolveAuth(): Promise<AuthConfig> {
  const settings = settingsManager.getSettings()
  const provider = settings.auth.provider

  switch (provider) {
    case 'cli': {
      const creds = await readCliOAuthTokens()
      if (!creds) {
        throw new AuthRequiredError(
          'CLI login not detected. Run `claude login` in a terminal, then try again.'
        )
      }
      if (isExpired(creds)) {
        throw new AuthExpiredError(
          'CLI login expired. Run `claude login` to refresh your session.'
        )
      }
      return { type: 'cli', accessToken: creds.claudeAiOauth.accessToken }
    }

    case 'api-key': {
      const key = readSecret('encryptedApiKey')
      if (!key) {
        throw new AuthRequiredError('API key not configured. Add it in Settings → Authentication.')
      }
      return { type: 'api-key', apiKey: key }
    }

    case 'bedrock': {
      const config = settings.auth.bedrock
      const accessKey = readSecret('bedrock.encryptedAccessKey')
      const secretKey = readSecret('bedrock.encryptedSecretKey')
      if (!config?.region || !accessKey || !secretKey) {
        throw new AuthRequiredError('Bedrock credentials incomplete. Check Settings → Authentication.')
      }
      return {
        type: 'bedrock',
        awsRegion: config.region,
        awsAccessKeyId: accessKey,
        awsSecretAccessKey: secretKey,
      }
    }

    case 'vertex': {
      const config = settings.auth.vertex
      if (!config?.projectId || !config?.region) {
        throw new AuthRequiredError(
          'Vertex AI configuration incomplete. Check Settings → Authentication.'
        )
      }
      return { type: 'vertex', gcpProjectId: config.projectId, gcpRegion: config.region }
    }

    case 'foundry': {
      const key = readSecret('foundry.encryptedApiKey')
      if (!key) {
        throw new AuthRequiredError(
          'Foundry API key not configured. Check Settings → Authentication.'
        )
      }
      return { type: 'foundry', foundryApiKey: key }
    }

    case 'none':
    default:
      throw new AuthRequiredError(
        'No authentication configured. Open Settings (Ctrl+,) → Authentication to connect.'
      )
  }
}

// ─── CLI Login Status ───

export async function getCliLoginStatus(): Promise<{
  available: boolean
  subscriptionType?: string
  expired?: boolean
}> {
  const creds = await readCliOAuthTokens()
  if (!creds) return { available: false }
  return {
    available: true,
    subscriptionType: creds.claudeAiOauth.subscriptionType,
    expired: isExpired(creds),
  }
}
