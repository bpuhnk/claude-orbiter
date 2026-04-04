import { useState } from 'react'
import { useSettingsStore } from '../../../stores/settings-store'
import { SettingItem } from '../SettingControls'
import type { AuthProvider } from '../../../../shared/settings-types'

const PROVIDERS: { value: AuthProvider; label: string; description: string }[] = [
  { value: 'cli', label: 'Claude CLI Login', description: 'Pro/Max subscription — usage included in your plan' },
  { value: 'api-key', label: 'Anthropic API Key', description: 'Pay-per-token via console.anthropic.com' },
  { value: 'bedrock', label: 'AWS Bedrock', description: 'Enterprise AWS credentials' },
  { value: 'vertex', label: 'Google Vertex AI', description: 'Enterprise GCP project' },
  { value: 'foundry', label: 'Azure Foundry', description: 'Enterprise Azure credentials' },
]

function matchesSearch(search: string, ...terms: string[]): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return terms.some((t) => t.toLowerCase().includes(q))
}

export function AuthSection({ search = '' }: { search?: string }) {
  const provider = useSettingsStore((s) => s.auth?.provider || 'none')
  const auth = useSettingsStore((s) => s.auth)
  const update = useSettingsStore((s) => s.update)

  const [apiKey, setApiKey] = useState('')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; error?: string; model?: string } | null>(null)

  // Bedrock
  const [bedrockRegion, setBedrockRegion] = useState(auth?.bedrock?.region || 'us-east-1')
  const [bedrockAccessKey, setBedrockAccessKey] = useState('')
  const [bedrockSecretKey, setBedrockSecretKey] = useState('')

  // Vertex
  const [vertexProjectId, setVertexProjectId] = useState(auth?.vertex?.projectId || '')
  const [vertexRegion, setVertexRegion] = useState(auth?.vertex?.region || 'us-central1')

  // Foundry
  const [foundryKey, setFoundryKey] = useState('')

  const handleProviderChange = async (newProvider: AuthProvider) => {
    setTestResult(null)
    await update({ auth: { provider: newProvider } })
  }

  const handleTestConnection = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const result = await window.api.sdkTestConnection()
      setTestResult(result)
    } catch (err: unknown) {
      setTestResult({ success: false, error: (err as Error).message })
    } finally {
      setTesting(false)
    }
  }

  const handleSaveApiKey = async () => {
    if (!apiKey.trim()) return
    await update({ auth: { provider: 'api-key', encryptedApiKey: apiKey.trim() } })
    setApiKey('')
  }

  const handleSaveBedrock = async () => {
    await update({
      auth: {
        provider: 'bedrock',
        bedrock: {
          region: bedrockRegion,
          encryptedAccessKey: bedrockAccessKey || auth?.bedrock?.encryptedAccessKey,
          encryptedSecretKey: bedrockSecretKey || auth?.bedrock?.encryptedSecretKey,
        },
      },
    })
  }

  const handleSaveVertex = async () => {
    await update({
      auth: {
        provider: 'vertex',
        vertex: { projectId: vertexProjectId, region: vertexRegion },
      },
    })
  }

  const handleSaveFoundry = async () => {
    if (!foundryKey.trim()) return
    await update({
      auth: {
        provider: 'foundry',
        foundry: { encryptedApiKey: foundryKey.trim() },
      },
    })
    setFoundryKey('')
  }

  if (!matchesSearch(search, 'auth', 'authentication', 'api key', 'login', 'bedrock', 'vertex', 'foundry', 'provider')) {
    return null
  }

  return (
    <div>
      <SettingItem
        category="Authentication"
        label="Connection Method"
        description="How Orbiter connects to Claude for SDK-powered cards. CLI cards use their own auth."
      >
        <div className="space-y-2 mt-2">
          {PROVIDERS.map((p) => (
            <label
              key={p.value}
              className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition ${
                provider === p.value
                  ? 'border-accent bg-accent-subtle'
                  : 'border-border hover:border-border-subtle hover:bg-surface-elevated'
              }`}
            >
              <input
                type="radio"
                name="auth-provider"
                value={p.value}
                checked={provider === p.value}
                onChange={() => handleProviderChange(p.value)}
                className="mt-0.5 accent-accent"
              />
              <div>
                <div className="text-xs font-medium text-theme-primary">{p.label}</div>
                <div className="text-[11px] text-theme-muted">{p.description}</div>
              </div>
            </label>
          ))}
        </div>
      </SettingItem>

      {/* Provider-specific credential inputs */}
      {provider === 'cli' && (
        <SettingItem category="Authentication" label="CLI Status" description="Reads credentials from ~/.claude/.credentials.json">
          <p className="text-xs text-theme-secondary mt-1">
            {auth?.provider === 'cli' ? 'Configured' : 'Not configured'} — run <code className="text-accent">claude login</code> in a terminal if needed.
          </p>
        </SettingItem>
      )}

      {provider === 'api-key' && (
        <SettingItem category="Authentication" label="API Key" description="Encrypted at rest via your OS keychain.">
          <div className="flex gap-2 mt-1">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={auth?.encryptedApiKey ? '(key saved)' : 'sk-ant-api03-...'}
              className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
            <button
              onClick={handleSaveApiKey}
              disabled={!apiKey.trim()}
              className="rounded bg-accent px-3 py-1 text-xs text-white hover:bg-accent/80 disabled:opacity-50 transition"
            >
              Save
            </button>
          </div>
        </SettingItem>
      )}

      {provider === 'bedrock' && (
        <SettingItem category="Authentication" label="AWS Bedrock Credentials" description="Access key and secret for Bedrock API access.">
          <div className="space-y-2 mt-2">
            <FieldRow label="Region" value={bedrockRegion} onChange={setBedrockRegion} placeholder="us-east-1" />
            <FieldRow label="Access Key" value={bedrockAccessKey} onChange={setBedrockAccessKey} placeholder="AKIA..." type="password" />
            <FieldRow label="Secret Key" value={bedrockSecretKey} onChange={setBedrockSecretKey} placeholder="..." type="password" />
            <button onClick={handleSaveBedrock} className="rounded bg-accent px-3 py-1 text-xs text-white hover:bg-accent/80 transition">
              Save Credentials
            </button>
          </div>
        </SettingItem>
      )}

      {provider === 'vertex' && (
        <SettingItem category="Authentication" label="Google Vertex AI" description="GCP project and region for Vertex API access.">
          <div className="space-y-2 mt-2">
            <FieldRow label="Project ID" value={vertexProjectId} onChange={setVertexProjectId} placeholder="my-gcp-project" />
            <FieldRow label="Region" value={vertexRegion} onChange={setVertexRegion} placeholder="us-central1" />
            <button onClick={handleSaveVertex} className="rounded bg-accent px-3 py-1 text-xs text-white hover:bg-accent/80 transition">
              Save
            </button>
          </div>
        </SettingItem>
      )}

      {provider === 'foundry' && (
        <SettingItem category="Authentication" label="Azure Foundry API Key" description="Encrypted at rest via your OS keychain.">
          <div className="flex gap-2 mt-1">
            <input
              type="password"
              value={foundryKey}
              onChange={(e) => setFoundryKey(e.target.value)}
              placeholder={auth?.foundry?.encryptedApiKey ? '(key saved)' : 'Enter API key...'}
              className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
            <button
              onClick={handleSaveFoundry}
              disabled={!foundryKey.trim()}
              className="rounded bg-accent px-3 py-1 text-xs text-white hover:bg-accent/80 disabled:opacity-50 transition"
            >
              Save
            </button>
          </div>
        </SettingItem>
      )}

      {/* Test Connection */}
      {provider !== 'none' && (
        <SettingItem category="Authentication" label="Test Connection" description="Verify your credentials work.">
          <div className="flex items-center gap-3 mt-1">
            <button
              onClick={handleTestConnection}
              disabled={testing}
              className="rounded bg-surface-elevated border border-border px-3 py-1 text-xs text-theme-primary hover:bg-border transition disabled:opacity-50"
            >
              {testing ? 'Testing...' : 'Test Connection'}
            </button>
            {testResult && (
              <span className={`text-xs ${testResult.success ? 'text-status-success' : 'text-status-error'}`}>
                {testResult.success ? `Connected${testResult.model ? ` (${testResult.model})` : ''}` : testResult.error}
              </span>
            )}
          </div>
        </SettingItem>
      )}
    </div>
  )
}

function FieldRow({ label, value, onChange, placeholder, type = 'text' }: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="text-xs text-theme-secondary w-20 flex-shrink-0">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
      />
    </div>
  )
}
