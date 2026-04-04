import { useState, useEffect } from 'react'
import { useSettingsStore } from '../stores/settings-store'
import type { AuthProvider } from '../../shared/settings-types'

type WizardStep = 'choose' | 'cli-check' | 'api-key' | 'cloud-select' | 'bedrock' | 'vertex' | 'foundry'

export function SetupWizard({ onComplete }: { onComplete: () => void }) {
  const [step, setStep] = useState<WizardStep>('choose')
  const [apiKey, setApiKey] = useState('')
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cliStatus, setCliStatus] = useState<{ available: boolean; subscriptionType?: string; expired?: boolean } | null>(null)

  // Bedrock fields
  const [bedrockRegion, setBedrockRegion] = useState('us-east-1')
  const [bedrockAccessKey, setBedrockAccessKey] = useState('')
  const [bedrockSecretKey, setBedrockSecretKey] = useState('')

  // Vertex fields
  const [vertexProjectId, setVertexProjectId] = useState('')
  const [vertexRegion, setVertexRegion] = useState('us-central1')

  // Foundry fields
  const [foundryApiKey, setFoundryApiKey] = useState('')

  const update = useSettingsStore((s) => s.update)

  const handleChoose = (provider: AuthProvider | 'cloud') => {
    setError(null)
    if (provider === 'cli') {
      setStep('cli-check')
    } else if (provider === 'api-key') {
      setStep('api-key')
    } else if (provider === 'cloud') {
      setStep('cloud-select')
    }
  }

  const handleSkip = async () => {
    await update({ auth: { provider: 'none' } })
    onComplete()
  }

  // Check CLI login status when entering that step
  useEffect(() => {
    if (step === 'cli-check') {
      window.api.sdkTestConnection().catch(() => null)
      // Check CLI credentials directly
      fetch('') // placeholder — we use IPC
      import('electron').catch(() => null) // won't work in renderer
      // Use the test connection approach
      setCliStatus(null)
      // We'll check via a quick IPC call
      ;(async () => {
        try {
          // Try to read CLI status from main process
          const result = await (window as any).api.sdkTestConnection?.()
          if (result) {
            setCliStatus({ available: true })
          }
        } catch {
          setCliStatus({ available: false })
        }
      })()
    }
  }, [step])

  const saveAndComplete = async (provider: AuthProvider) => {
    setTesting(true)
    setError(null)
    try {
      await update({ auth: { provider } })
      const result = await window.api.sdkTestConnection()
      if (result.success) {
        onComplete()
      } else {
        setError(result.error || 'Connection failed')
      }
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  const handleApiKeySubmit = async () => {
    if (!apiKey.trim()) return
    setTesting(true)
    setError(null)
    try {
      await update({ auth: { provider: 'api-key', encryptedApiKey: apiKey.trim() } })
      const result = await window.api.sdkTestConnection()
      if (result.success) {
        onComplete()
      } else {
        setError(result.error || 'Invalid API key')
      }
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  const handleBedrockSubmit = async () => {
    if (!bedrockRegion || !bedrockAccessKey || !bedrockSecretKey) return
    setTesting(true)
    setError(null)
    try {
      await update({
        auth: {
          provider: 'bedrock',
          bedrock: {
            region: bedrockRegion,
            encryptedAccessKey: bedrockAccessKey,
            encryptedSecretKey: bedrockSecretKey,
          },
        },
      })
      onComplete()
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  const handleVertexSubmit = async () => {
    if (!vertexProjectId || !vertexRegion) return
    setTesting(true)
    setError(null)
    try {
      await update({
        auth: {
          provider: 'vertex',
          vertex: { projectId: vertexProjectId, region: vertexRegion },
        },
      })
      onComplete()
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  const handleFoundrySubmit = async () => {
    if (!foundryApiKey) return
    setTesting(true)
    setError(null)
    try {
      await update({
        auth: {
          provider: 'foundry',
          foundry: { encryptedApiKey: foundryApiKey },
        },
      })
      onComplete()
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-surface">
      <div className="w-full max-w-lg px-6">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-2xl font-light text-theme-primary mb-2">Welcome to Claude Orbiter</h1>
          <p className="text-sm text-theme-secondary">How would you like to connect?</p>
        </div>

        {/* Step: Choose provider */}
        {step === 'choose' && (
          <div className="space-y-3">
            <ProviderCard
              icon={<KeyIcon />}
              title="Claude CLI Login"
              description="I have a Pro or Max subscription. Usage is included in my plan."
              onClick={() => handleChoose('cli')}
            />
            <ProviderCard
              icon={<CodeIcon />}
              title="Anthropic API Key"
              description="I have an API key from console.anthropic.com. Pay-per-token billing."
              onClick={() => handleChoose('api-key')}
            />
            <ProviderCard
              icon={<CloudIcon />}
              title="Cloud Provider"
              description="I use AWS Bedrock, Google Vertex AI, or Azure Foundry."
              onClick={() => handleChoose('cloud')}
            />

            <button
              onClick={handleSkip}
              className="w-full mt-4 py-2 text-xs text-theme-muted hover:text-theme-secondary transition text-center"
            >
              Skip — I'll set up later
            </button>
            <p className="text-[11px] text-theme-muted text-center mt-2">
              You can change this anytime in Settings (Ctrl+,)
            </p>
          </div>
        )}

        {/* Step: CLI Check */}
        {step === 'cli-check' && (
          <div className="space-y-4">
            <BackButton onClick={() => setStep('choose')} />
            <div className="rounded-lg border border-border bg-surface-card p-5">
              <h3 className="text-sm font-medium text-theme-primary mb-3">Claude CLI Login</h3>
              <p className="text-xs text-theme-secondary mb-4">
                Orbiter will read your CLI credentials from <code className="text-accent">~/.claude/.credentials.json</code>.
                Your Pro/Max subscription covers API usage.
              </p>
              {error && <ErrorBanner message={error} />}
              <button
                onClick={() => saveAndComplete('cli')}
                disabled={testing}
                className="w-full rounded bg-accent px-4 py-2 text-sm text-white hover:bg-accent/80 disabled:opacity-50 transition"
              >
                {testing ? 'Connecting...' : 'Connect with CLI Login'}
              </button>
              <p className="text-[11px] text-theme-muted mt-3">
                Don't have the CLI? Run <code className="text-accent">claude login</code> in a terminal first.
              </p>
            </div>
          </div>
        )}

        {/* Step: API Key */}
        {step === 'api-key' && (
          <div className="space-y-4">
            <BackButton onClick={() => setStep('choose')} />
            <div className="rounded-lg border border-border bg-surface-card p-5">
              <h3 className="text-sm font-medium text-theme-primary mb-3">Anthropic API Key</h3>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-ant-api03-..."
                className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-sm text-theme-primary placeholder-theme-muted outline-none focus:border-accent mb-3"
                onKeyDown={(e) => e.key === 'Enter' && handleApiKeySubmit()}
                autoFocus
              />
              {error && <ErrorBanner message={error} />}
              <button
                onClick={handleApiKeySubmit}
                disabled={testing || !apiKey.trim()}
                className="w-full rounded bg-accent px-4 py-2 text-sm text-white hover:bg-accent/80 disabled:opacity-50 transition"
              >
                {testing ? 'Validating...' : 'Connect'}
              </button>
              <p className="text-[11px] text-theme-muted mt-3">
                Your key is encrypted at rest via your OS keychain. Pay-per-token billing via console.anthropic.com.
              </p>
            </div>
          </div>
        )}

        {/* Step: Cloud Provider Selection */}
        {step === 'cloud-select' && (
          <div className="space-y-3">
            <BackButton onClick={() => setStep('choose')} />
            <ProviderCard
              icon={<AwsIcon />}
              title="AWS Bedrock"
              description="Connect via AWS credentials and region."
              onClick={() => setStep('bedrock')}
            />
            <ProviderCard
              icon={<GcpIcon />}
              title="Google Vertex AI"
              description="Connect via GCP project ID and region."
              onClick={() => setStep('vertex')}
            />
            <ProviderCard
              icon={<AzureIcon />}
              title="Azure Foundry"
              description="Connect via Azure API key."
              onClick={() => setStep('foundry')}
            />
          </div>
        )}

        {/* Step: Bedrock */}
        {step === 'bedrock' && (
          <div className="space-y-4">
            <BackButton onClick={() => setStep('cloud-select')} />
            <div className="rounded-lg border border-border bg-surface-card p-5">
              <h3 className="text-sm font-medium text-theme-primary mb-3">AWS Bedrock</h3>
              <div className="space-y-3">
                <InputField label="Region" value={bedrockRegion} onChange={setBedrockRegion} placeholder="us-east-1" />
                <InputField label="Access Key ID" value={bedrockAccessKey} onChange={setBedrockAccessKey} placeholder="AKIA..." type="password" />
                <InputField label="Secret Access Key" value={bedrockSecretKey} onChange={setBedrockSecretKey} placeholder="..." type="password" />
              </div>
              {error && <ErrorBanner message={error} />}
              <button
                onClick={handleBedrockSubmit}
                disabled={testing || !bedrockRegion || !bedrockAccessKey || !bedrockSecretKey}
                className="w-full mt-4 rounded bg-accent px-4 py-2 text-sm text-white hover:bg-accent/80 disabled:opacity-50 transition"
              >
                {testing ? 'Connecting...' : 'Connect'}
              </button>
            </div>
          </div>
        )}

        {/* Step: Vertex */}
        {step === 'vertex' && (
          <div className="space-y-4">
            <BackButton onClick={() => setStep('cloud-select')} />
            <div className="rounded-lg border border-border bg-surface-card p-5">
              <h3 className="text-sm font-medium text-theme-primary mb-3">Google Vertex AI</h3>
              <div className="space-y-3">
                <InputField label="Project ID" value={vertexProjectId} onChange={setVertexProjectId} placeholder="my-gcp-project" />
                <InputField label="Region" value={vertexRegion} onChange={setVertexRegion} placeholder="us-central1" />
              </div>
              {error && <ErrorBanner message={error} />}
              <button
                onClick={handleVertexSubmit}
                disabled={testing || !vertexProjectId || !vertexRegion}
                className="w-full mt-4 rounded bg-accent px-4 py-2 text-sm text-white hover:bg-accent/80 disabled:opacity-50 transition"
              >
                {testing ? 'Connecting...' : 'Connect'}
              </button>
            </div>
          </div>
        )}

        {/* Step: Foundry */}
        {step === 'foundry' && (
          <div className="space-y-4">
            <BackButton onClick={() => setStep('cloud-select')} />
            <div className="rounded-lg border border-border bg-surface-card p-5">
              <h3 className="text-sm font-medium text-theme-primary mb-3">Azure Foundry</h3>
              <InputField label="API Key" value={foundryApiKey} onChange={setFoundryApiKey} placeholder="..." type="password" />
              {error && <ErrorBanner message={error} />}
              <button
                onClick={handleFoundrySubmit}
                disabled={testing || !foundryApiKey}
                className="w-full mt-4 rounded bg-accent px-4 py-2 text-sm text-white hover:bg-accent/80 disabled:opacity-50 transition"
              >
                {testing ? 'Connecting...' : 'Connect'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Shared Components ───

function ProviderCard({ icon, title, description, onClick }: {
  icon: React.ReactNode
  title: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="w-full rounded-lg border border-border bg-surface-card p-4 text-left hover:border-accent hover:bg-surface-elevated transition group"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 w-5 h-5 text-theme-muted group-hover:text-accent transition flex-shrink-0">
          {icon}
        </div>
        <div>
          <div className="text-sm font-medium text-theme-primary">{title}</div>
          <div className="text-xs text-theme-secondary mt-0.5">{description}</div>
        </div>
      </div>
    </button>
  )
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 text-xs text-theme-muted hover:text-theme-secondary transition mb-2"
    >
      <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M10 4L6 8l4 4" />
      </svg>
      Back
    </button>
  )
}

function InputField({ label, value, onChange, placeholder, type = 'text' }: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
}) {
  return (
    <div>
      <label className="block text-xs text-theme-secondary mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded border border-border bg-surface-elevated px-3 py-1.5 text-sm text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
      />
    </div>
  )
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="rounded border border-status-error/30 bg-status-error/10 px-3 py-2 text-xs text-status-error mb-3">
      {message}
    </div>
  )
}

// ─── Icons (inline SVG) ───

function KeyIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="10.5" cy="5.5" r="3" />
      <path d="M8 8l-5 5M5 11l2 2" />
    </svg>
  )
}

function CodeIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M5 4L1 8l4 4M11 4l4 4-4 4" />
    </svg>
  )
}

function CloudIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 13h7a3.5 3.5 0 100-7 3.5 3.5 0 00-7 0 2.5 2.5 0 000 5v2z" />
    </svg>
  )
}

function AwsIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M2 10l3-6 3 6M3 8.5h4M10 4v6l3-3" />
    </svg>
  )
}

function GcpIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2l5.5 3v6L8 14l-5.5-3V5z" />
    </svg>
  )
}

function AzureIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 13L7 3l2 5h4L7 13" />
    </svg>
  )
}
