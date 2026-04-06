import { useState } from 'react'

interface AskUserWidgetProps {
  question: string
  options?: string[]
  allowFreeform?: boolean
  engineId: string
  toolUseId: string
  onSubmit: (response: string) => void
}

export function AskUserWidget({
  question,
  options,
  allowFreeform,
  engineId,
  toolUseId,
  onSubmit,
}: AskUserWidgetProps) {
  const [selected, setSelected] = useState<string | null>(null)
  const [freeform, setFreeform] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [submittedValue, setSubmittedValue] = useState('')

  const handleSubmit = () => {
    const response = selected || freeform
    if (!response.trim()) return
    setSubmitted(true)
    setSubmittedValue(response)
    onSubmit(response)
    window.api.sdkRespondQuestion(engineId, toolUseId, response)
  }

  // Collapsed state after submission
  if (submitted) {
    return (
      <div className="rounded border border-border-subtle bg-surface-elevated/50 px-[0.75em] py-[0.5em] text-[0.75em] text-theme-muted">
        <span className="text-theme-secondary">Q:</span> {question}{' '}
        <span className="text-accent">&rarr; {submittedValue}</span>
      </div>
    )
  }

  // Yes/No shortcut: if options are exactly ['Yes', 'No'] or similar
  const isYesNo =
    options &&
    options.length === 2 &&
    options[0].toLowerCase() === 'yes' &&
    options[1].toLowerCase() === 'no'

  return (
    <div className="rounded-lg border border-accent/30 bg-accent-subtle/30 p-[0.75em] space-y-[0.5em]">
      <p className="text-[0.75em] text-theme-primary font-medium">{question}</p>

      {isYesNo ? (
        <div className="flex gap-[0.5em]">
          <button
            onClick={() => {
              setSubmittedValue('Yes')
              setSubmitted(true)
              onSubmit('Yes')
              window.api.sdkRespondQuestion(engineId, toolUseId, 'Yes')
            }}
            className="rounded bg-accent px-[1em] py-[0.375em] text-[0.75em] text-white hover:bg-accent/80 transition"
          >
            Yes
          </button>
          <button
            onClick={() => {
              setSubmittedValue('No')
              setSubmitted(true)
              onSubmit('No')
              window.api.sdkRespondQuestion(engineId, toolUseId, 'No')
            }}
            className="rounded bg-surface-elevated border border-border px-[1em] py-[0.375em] text-[0.75em] text-theme-primary hover:bg-border transition"
          >
            No
          </button>
        </div>
      ) : options && options.length > 0 ? (
        <div className="space-y-[0.25em]">
          {options.map((opt) => (
            <label
              key={opt}
              className={`flex items-center gap-[0.5em] rounded px-[0.5em] py-[0.25em] cursor-pointer transition ${
                selected === opt
                  ? 'bg-accent-subtle text-theme-primary'
                  : 'hover:bg-surface-elevated text-theme-secondary'
              }`}
            >
              <input
                type="radio"
                name={`ask-${toolUseId}`}
                value={opt}
                checked={selected === opt}
                onChange={() => setSelected(opt)}
                className="accent-accent"
              />
              <span className="text-[0.75em]">{opt}</span>
            </label>
          ))}
          {(allowFreeform ?? true) && (
            <input
              type="text"
              value={freeform}
              onChange={(e) => {
                setFreeform(e.target.value)
                setSelected(null)
              }}
              placeholder="Or type your answer..."
              className="w-full rounded border border-border bg-surface-elevated px-[0.5em] py-[0.25em] text-[0.75em] text-theme-primary placeholder-theme-muted outline-none focus:border-accent mt-[0.25em]"
            />
          )}
          <button
            onClick={handleSubmit}
            disabled={!selected && !freeform.trim()}
            className="rounded bg-accent px-[0.75em] py-[0.25em] text-[0.75em] text-white hover:bg-accent/80 disabled:opacity-50 transition mt-[0.25em]"
          >
            Submit
          </button>
        </div>
      ) : (
        /* Freeform only */
        <div className="space-y-[0.5em]">
          <textarea
            value={freeform}
            onChange={(e) => setFreeform(e.target.value)}
            placeholder="Type your response..."
            rows={3}
            className="w-full rounded border border-border bg-surface-elevated px-[0.5em] py-[0.375em] text-[0.75em] text-theme-primary placeholder-theme-muted outline-none focus:border-accent resize-y"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                handleSubmit()
              }
            }}
          />
          <button
            onClick={handleSubmit}
            disabled={!freeform.trim()}
            className="rounded bg-accent px-[0.75em] py-[0.25em] text-[0.75em] text-white hover:bg-accent/80 disabled:opacity-50 transition"
          >
            Submit
          </button>
        </div>
      )}
    </div>
  )
}
