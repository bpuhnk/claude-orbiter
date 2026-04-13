import { useEffect, useRef, useState, useCallback, useMemo, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
// highlight.js theme is defined in styles.css using CSS variables
import type { CardState, MessageContent } from '../../../shared/types'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useTemplateStore } from '../../stores/template-store'
import { getEngineType } from '../../../shared/agent-template-types'
import { PermissionDialog } from './PermissionDialog'

const remarkPlugins = [remarkGfm]
const rehypePlugins = [rehypeHighlight]

// ─── External link handler — opens in system browser instead of navigating Electron ───

function ExternalLink({ href, children, ...props }: { href?: string; children?: ReactNode; [key: string]: unknown }) {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault()
    if (href) window.open(href, '_blank')
  }
  return <a href={href} onClick={handleClick} {...props}>{children}</a>
}

// ─── "Add to Quick Commands" button on code blocks ───

function extractText(node: ReactNode): string {
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return extractText((node as { props: { children?: ReactNode } }).props.children)
  }
  return ''
}

async function saveToQuickCommands(projectPath: string, text: string): Promise<boolean> {
  const trimmed = text.trim()
  if (!trimmed) return false

  const firstWord = trimmed.split(/\s+/)[0].replace(/[^a-zA-Z0-9_.-]/g, '_') || 'cmd'
  const dir = `${projectPath}/.orbiter/commands`
  let finalName = firstWord
  try {
    const existing = await window.api.listDirectory(dir, 1)
    const names = new Set(existing.map((e) => e.name.replace(/\.sh$/, '')))
    if (names.has(finalName)) {
      let i = 2
      while (names.has(`${firstWord}_${i}`)) i++
      finalName = `${firstWord}_${i}`
    }
  } catch { /* dir doesn't exist yet */ }

  const result = await window.api.writeFile(`${dir}/${finalName}.sh`, trimmed + '\n')
  if (result.success) {
    window.dispatchEvent(new CustomEvent('orbiter:quick-command-saved', { detail: { projectPath } }))
  }
  return result.success
}

function SaveCmdButton({ text, getText, projectPath, position }: { text?: string; getText?: () => string; projectPath: string; position: 'block' | 'inline' }) {
  const [saved, setSaved] = useState(false)

  const handleSave = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const value = getText ? getText() : text || ''
    const ok = await saveToQuickCommands(projectPath, value)
    if (ok) {
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    }
  }

  if (position === 'block') {
    return (
      <button
        onClick={handleSave}
        title="Save to Quick Commands"
        className="opacity-0 group-hover/code:opacity-100 transition-opacity rounded px-[0.375em] py-[0.125em] text-[0.5625em] bg-border hover:bg-accent-subtle text-theme-muted hover:text-accent border border-border hover:border-accent"
      >
        {saved ? '\u2713 Saved' : '+ Cmd'}
      </button>
    )
  }

  return (
    <button
      onClick={handleSave}
      title="Save to Quick Commands"
      className="inline-flex opacity-0 group-hover/inline:opacity-100 transition-opacity ml-[0.125em] align-middle rounded px-[0.25em] text-[0.5em] bg-border-subtle hover:bg-accent-subtle text-theme-muted hover:text-accent border border-transparent hover:border-accent leading-tight"
    >
      {saved ? '\u2713' : '+'}
    </button>
  )
}

function CopyButton({ text, getText, position }: { text?: string; getText?: () => string; position: 'block' | 'inline' }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    const value = getText ? getText() : text || ''
    navigator.clipboard.writeText(value.trim())
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  if (position === 'block') {
    return (
      <button
        onClick={handleCopy}
        title="Copy to clipboard"
        className="opacity-0 group-hover/code:opacity-100 transition-opacity rounded px-[0.375em] py-[0.125em] text-[0.5625em] bg-border hover:bg-accent-subtle text-theme-muted hover:text-accent border border-border hover:border-accent"
      >
        {copied ? '\u2713 Copied' : 'Copy'}
      </button>
    )
  }

  return (
    <button
      onClick={handleCopy}
      title="Copy to clipboard"
      className="inline-flex opacity-0 group-hover/inline:opacity-100 transition-opacity ml-[0.125em] align-middle rounded px-[0.25em] text-[0.5em] bg-border-subtle hover:bg-accent-subtle text-theme-muted hover:text-accent border border-transparent hover:border-accent leading-tight"
    >
      {copied ? '\u2713' : '\u2398'}
    </button>
  )
}

function CodeBlockWrapper({ children, projectPath }: { children: ReactNode; projectPath: string | null }) {
  const preRef = useRef<HTMLPreElement>(null)
  const getText = () => preRef.current?.textContent || ''
  return (
    <div className="relative group/code">
      <pre ref={preRef}>{children}</pre>
      <div className="absolute top-[0.375em] right-[0.375em] flex gap-[0.25em]">
        <CopyButton getText={getText} position="block" />
        {projectPath && <SaveCmdButton getText={getText} projectPath={projectPath} position="block" />}
      </div>
    </div>
  )
}

function InlineCodeWrapper({ children, projectPath }: { children: ReactNode; projectPath: string | null; className?: string }) {
  const codeRef = useRef<HTMLElement>(null)
  const text = extractText(children)
  // Only show the button for text that looks like a command (has spaces or starts with common command prefixes)
  const looksLikeCommand = /\s/.test(text.trim()) || /^(npm|npx|pnpm|yarn|pip|python|node|cargo|go |make|docker|git|curl|wget|brew|apt|sudo|cd |ls |cat |mkdir|rm |cp |mv |chmod|ssh|scp)/.test(text.trim())

  if (!projectPath || !looksLikeCommand) {
    return <code>{children}</code>
  }

  const getText = () => codeRef.current?.textContent || ''

  return (
    <span className="group/inline inline-flex items-baseline">
      <code ref={codeRef}>{children}</code>
      <CopyButton getText={getText} position="inline" />
      <SaveCmdButton getText={getText} projectPath={projectPath} position="inline" />
    </span>
  )
}

function useProjectPath(cardId: string): string | null {
  return useOrbiterStore(useCallback((s) => {
    const conn = s.connections.find((c) => c.target === cardId)
    if (!conn) return null
    return s.projects[conn.source]?.path || null
  }, [cardId]))
}

function ThinkingIndicator() {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])

  const fmt = elapsed < 60
    ? `${elapsed}s`
    : `${Math.floor(elapsed / 60)}m ${elapsed % 60}s`

  return (
    <div className="mt-[0.5em] flex items-center gap-[0.5em] text-[0.6875em] text-theme-muted">
      <span className="flex gap-[0.1875em]">
        <span className="inline-block w-[0.25em] h-[0.25em] rounded-full bg-accent-muted animate-bounce" style={{ animationDelay: '0ms' }} />
        <span className="inline-block w-[0.25em] h-[0.25em] rounded-full bg-accent-muted animate-bounce" style={{ animationDelay: '150ms' }} />
        <span className="inline-block w-[0.25em] h-[0.25em] rounded-full bg-accent-muted animate-bounce" style={{ animationDelay: '300ms' }} />
      </span>
      <span>Thinking... {fmt}</span>
    </div>
  )
}

export function CardBody({ card }: { card: CardState }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const projectPath = useProjectPath(card.id)

  const isThinking = card.status === 'running' && !card.streamingText && !card.currentToolUse

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [card.messages, card.streamingText, card.currentToolUse, isThinking])

  const markdownComponents = useMemo(() => ({
    a: ExternalLink,
    pre: ({ children }: { children?: ReactNode }) => (
      <CodeBlockWrapper projectPath={projectPath}>{children}</CodeBlockWrapper>
    ),
    code: ({ children, className, ...props }: { children?: ReactNode; className?: string; node?: unknown }) => {
      // Block code inside <pre> — leave as-is (pre wrapper handles it)
      if (className) return <code className={className} {...props}>{children}</code>
      // Inline code — wrap with save button
      return <InlineCodeWrapper projectPath={projectPath}>{children}</InlineCodeWrapper>
    },
  }), [projectPath])

  return (
    <div
      ref={scrollRef}
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-[0.75em] py-[0.5em] text-[0.75em] leading-relaxed"
    >
      {card.messages.length === 0 && !card.streamingText && !card.currentToolUse && (
        <div className="flex h-full items-center justify-center text-theme-muted">
          Ready - send a message to begin
        </div>
      )}

      {card.messages.map((msg) => (
        <div key={msg.id} className={`mb-[0.75em] group/msg ${
          msg.role === 'user' && msg.content[0]?.type === 'text'
            ? 'bg-border-subtle border-l-2 border-accent pl-[0.625em] pr-[0.5em] py-[0.375em] -mx-[0.25em] rounded-r'
            : ''
        }`}>
          {msg.role === 'user' && msg.content[0]?.type === 'text' && (
            <div className="flex items-center justify-between">
              <div className="text-[0.5625em] text-theme-muted font-medium mb-[0.125em] uppercase tracking-wider">You</div>
              <button
                onClick={() => {
                  const text = msg.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n')
                  window.dispatchEvent(new CustomEvent('orbiter:save-as-prompt', { detail: { prompt: text } }))
                }}
                className="rounded border border-border px-[0.5em] py-[0.125em] text-[0.5625em] text-theme-muted hover:text-accent hover:border-accent transition opacity-0 group-hover:opacity-100"
              >
                Save as prompt
              </button>
            </div>
          )}
          {msg.content.map((content, i) => (
            <ContentRenderer key={i} content={content} isUserMessage={msg.role === 'user' && msg.content[0]?.type === 'text'} cardId={card.id} projectPath={projectPath} />
          ))}
          {msg.role === 'assistant' && msg.content.some((c) => c.type === 'text') && (
            <div className="mt-[0.5em] flex gap-[0.375em] opacity-0 group-hover/msg:opacity-100 transition">
              <button
                onClick={() => {
                  const text = msg.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n\n')
                  navigator.clipboard.writeText(text)
                }}
                className="rounded border border-border px-[0.5em] py-[0.125em] text-[0.5625em] text-theme-muted hover:text-accent hover:border-accent transition"
              >
                Copy
              </button>
              <button
                onClick={(e) => {
                  const text = msg.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n\n')
                  window.dispatchEvent(new CustomEvent('orbiter:handoff-context-menu', {
                    detail: { sourceCardId: card.id, message: text, x: e.clientX, y: e.clientY },
                  }))
                }}
                className="rounded border border-border px-[0.5em] py-[0.125em] text-[0.5625em] text-theme-muted hover:text-accent hover:border-accent transition"
              >
                Send to card
              </button>
              <button
                onClick={async () => {
                  const text = msg.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n\n')
                  const state = useOrbiterStore.getState()
                  const conn = state.connections.find((c) => c.target === card.id)
                  const projectPath = conn ? state.projects[conn.source]?.path : null
                  const defaultDir = projectPath ? `${projectPath}/plans` : null
                  const filename = prompt('Save to file:', defaultDir ? `${defaultDir}/plan.md` : 'plan.md')
                  if (!filename) return
                  const result = await window.api.writeFile(filename, text)
                  if (result.success && projectPath) {
                    useOrbiterStore.getState().openFileInEditor(conn!.source, filename)
                  }
                }}
                className="rounded border border-border px-[0.5em] py-[0.125em] text-[0.5625em] text-theme-muted hover:text-accent hover:border-accent transition"
              >
                Save to file
              </button>
              <button
                onClick={() => {
                  const text = msg.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n')
                  window.dispatchEvent(new CustomEvent('orbiter:save-as-prompt', { detail: { prompt: text } }))
                }}
                className="rounded border border-border px-[0.5em] py-[0.125em] text-[0.5625em] text-theme-muted hover:text-accent hover:border-accent transition"
              >
                Save as prompt
              </button>
            </div>
          )}
        </div>
      ))}

      {card.streamingText && (
        <div className="mb-[0.75em]">
          <pre className="whitespace-pre-wrap break-words font-mono text-[0.75em] text-theme-secondary leading-relaxed">
            {card.streamingText}
            <span className="animate-pulse text-accent">|</span>
          </pre>
        </div>
      )}

      {card.currentToolUse && (
        <CurrentToolUseDisplay tool={card.currentToolUse} cardId={card.id} />
      )}

      {isThinking && <ThinkingIndicator />}
    </div>
  )
}

function getToolSummary(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case 'Bash':
      return (input.command as string) || ''
    case 'Read':
      return (input.file_path as string) || ''
    case 'Write':
      return (input.file_path as string) || ''
    case 'Edit':
      return (input.file_path as string) || ''
    case 'Glob':
      return `${input.pattern || ''}${input.path ? ` in ${input.path}` : ''}`
    case 'Grep':
      return `/${input.pattern || ''}/`
    case 'Agent':
      return (input.description as string) || (input.prompt as string)?.substring(0, 80) || ''
    case 'WebSearch':
      return (input.query as string) || ''
    case 'WebFetch':
      return (input.url as string) || ''
    case 'RateLimit':
      return (input.message as string) || 'Rate limited — waiting...'
    default:
      return ''
  }
}

function useElapsed(startedAt: number) {
  const [elapsed, setElapsed] = useState(Math.floor((Date.now() - startedAt) / 1000))

  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [startedAt])

  if (elapsed < 5) return null
  return elapsed < 60
    ? `${elapsed}s`
    : `${Math.floor(elapsed / 60)}m ${elapsed % 60}s`
}

/** Parse inline A) B) C) options from question text if no options array provided */
function parseInlineOptions(questionText: string): { question: string; options: string[] } | null {
  // Match patterns like "A) ...", "A. ...", "1) ...", "1. ..." on their own lines or inline
  const optionRegex = /(?:^|\s)([A-Z])\)\s*\*{0,2}(.+?)(?=(?:\s[A-Z]\)\s)|\s*$)/gs
  const matches: string[] = []
  let match: RegExpExecArray | null
  const text = questionText

  while ((match = optionRegex.exec(text)) !== null) {
    const label = match[1]
    const content = match[2].replace(/\*{1,2}/g, '').trim()
    matches.push(`${label}) ${content}`)
  }

  if (matches.length >= 2) {
    // Extract the question part (everything before the first option)
    const firstOptionIdx = text.search(/\s[A-Z]\)\s/)
    const questionPart = firstOptionIdx > 0 ? text.substring(0, firstOptionIdx).trim() : text
    return { question: questionPart, options: matches }
  }
  return null
}

function SdkAskUserDisplay({ tool, cardId }: { tool: { id: string; input: Record<string, unknown>; startedAt: number }; cardId: string }) {
  const elapsed = useElapsed(tool.startedAt)
  const [response, setResponse] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const rawQuestion = tool.input.question as string || 'Claude is asking a question...'
  const rawOptions = tool.input.options as string[] | undefined

  // Parse inline options if none provided explicitly
  const parsed = !rawOptions?.length ? parseInlineOptions(rawQuestion) : null
  const question = parsed?.question || rawQuestion
  const options = rawOptions?.length ? rawOptions : parsed?.options

  const card = useOrbiterStore((s) => s.cards[cardId])

  const handleSubmit = (answer: string) => {
    if (!answer.trim() || submitted) return
    setSubmitted(true)
    setResponse(answer)
    // Resolve the pending question in the engine via IPC — NOT sendCardMessage
    const engineId = card?.engineId
    if (engineId) {
      window.api.sdkRespondQuestion(engineId, tool.id, answer)
    }
  }

  if (submitted) {
    return (
      <div className="mt-[0.5em] rounded-md border border-border-subtle bg-surface-elevated/50 px-[0.625em] py-[0.5em] text-[0.625em] text-theme-muted">
        Q: {question} <span className="text-accent">&rarr; {response || 'answered'}</span>
      </div>
    )
  }

  return (
    <div className="mt-[0.5em] rounded-lg border border-accent bg-accent/5 p-[0.75em] space-y-[0.5em]">
      <div className="flex items-center gap-[0.375em]">
        <span className="inline-block h-[0.375em] w-[0.375em] rounded-full bg-accent animate-pulse" />
        <span className="text-accent text-[0.6875em] font-semibold">Question</span>
        {elapsed && <span className="text-[0.625em] text-theme-faint ml-auto">{elapsed}</span>}
      </div>
      <p className="text-[0.75em] text-theme-primary">{question}</p>
      {options && options.length > 0 ? (
        <div className="space-y-[0.375em]">
          {options.map((opt) => (
            <button
              key={opt}
              onClick={() => handleSubmit(opt)}
              className="w-full text-left rounded border border-border hover:border-accent text-theme-secondary hover:text-accent px-[0.625em] py-[0.375em] text-[0.6875em] hover:bg-accent-subtle transition"
            >
              {opt}
            </button>
          ))}
          {/* Freeform input for custom answer */}
          <div className="flex gap-[0.375em] pt-[0.25em]">
            <input
              type="text"
              value={response}
              onChange={(e) => setResponse(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && response.trim() && handleSubmit(response)}
              placeholder="Or type your own answer..."
              className="flex-1 rounded border border-border bg-surface-elevated px-[0.5em] py-[0.25em] text-[0.6875em] text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
            <button
              onClick={() => handleSubmit(response)}
              disabled={!response.trim()}
              className="rounded bg-accent px-[0.625em] py-[0.25em] text-[0.6875em] text-white hover:bg-accent/80 disabled:opacity-50 transition"
            >
              Submit
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-[0.375em]">
          <input
            type="text"
            value={response}
            onChange={(e) => setResponse(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && response.trim() && handleSubmit(response)}
            placeholder="Type your answer..."
            className="flex-1 rounded border border-border bg-surface-elevated px-[0.5em] py-[0.25em] text-[0.75em] text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            autoFocus
          />
          <button
            onClick={() => handleSubmit(response)}
            disabled={!response.trim()}
            className="rounded bg-accent px-[0.75em] py-[0.25em] text-[0.75em] text-white hover:bg-accent/80 disabled:opacity-50 transition"
          >
            Submit
          </button>
        </div>
      )}
    </div>
  )
}

function CurrentToolUseDisplay({ tool, cardId }: { tool: { id: string; name: string; input: Record<string, unknown>; startedAt: number }; cardId: string }) {
  const elapsed = useElapsed(tool.startedAt)

  // SDK AskUserQuestion — show the question with response UI
  if (tool.name === 'AskUserQuestion' && tool.input.question) {
    return <SdkAskUserDisplay tool={tool} cardId={cardId} />
  }

  // CLI AskUserQuestion / ExitPlanMode — show waiting label
  if (tool.name === 'AskUserQuestion' || tool.name === 'ExitPlanMode') {
    return (
      <div className="mt-[0.5em] rounded-md border border-accent bg-accent/5 px-[0.625em] py-[0.5em]">
        <div className="flex items-center gap-[0.375em]">
          <span className="inline-block h-[0.375em] w-[0.375em] rounded-full bg-accent animate-pulse" />
          <span className="text-accent text-[0.6875em] font-semibold">Waiting for your answer...</span>
          {elapsed && <span className="text-[0.625em] text-theme-faint ml-auto">{elapsed}</span>}
        </div>
      </div>
    )
  }

  const summary = getToolSummary(tool.name, tool.input)

  return (
    <div className="mt-[0.5em] rounded-md border border-accent bg-accent/5 px-[0.625em] py-[0.5em]">
      <div className="flex items-center gap-[0.375em]">
        <span className="inline-block h-[0.375em] w-[0.375em] rounded-full bg-accent animate-pulse" />
        <span className="text-accent text-[0.6875em] font-semibold">{tool.name}</span>
        {elapsed && <span className="text-[0.625em] text-theme-faint ml-auto">{elapsed}</span>}
      </div>
      {summary && (
        <pre className="mt-[0.25em] text-[0.625em] text-theme-tertiary whitespace-pre-wrap break-all font-mono leading-tight max-h-[3.75em] overflow-hidden">
          {summary}
        </pre>
      )}
    </div>
  )
}

// ─── Interactive AskUserQuestion display ───

interface AskQuestion {
  question: string
  header?: string
  options: Array<{ label: string; description?: string }>
  multiSelect?: boolean
}

function AskUserQuestionDisplay({ input, cardId }: { input: Record<string, unknown>; cardId: string }) {
  const cardStatus = useOrbiterStore((s) => s.cards[cardId]?.status)
  // Single-select answers keyed by question index
  const [selections, setSelections] = useState<Record<number, string>>({})
  // Multi-select answers keyed by question index
  const [multiSelections, setMultiSelections] = useState<Record<number, Set<string>>>({})
  const [submitted, setSubmitted] = useState(false)

  const questions = (input.questions as AskQuestion[] | undefined) || []
  const disabled = submitted || cardStatus === 'running'

  const handleSelect = (qi: number, label: string, multiSelect?: boolean) => {
    if (disabled) return

    if (multiSelect) {
      setMultiSelections((prev) => {
        const current = new Set(prev[qi] || [])
        if (current.has(label)) current.delete(label)
        else current.add(label)
        return { ...prev, [qi]: current }
      })
    } else {
      setSelections((prev) => ({ ...prev, [qi]: label }))
    }
  }

  // Check if all questions have been answered
  const allAnswered = questions.every((q, qi) => {
    if (q.multiSelect) return (multiSelections[qi]?.size || 0) > 0
    return !!selections[qi]
  })

  const handleSubmitAll = () => {
    if (!allAnswered || disabled) return
    setSubmitted(true)
    const store = useOrbiterStore.getState()

    // Build combined answer — one "question"="answer" per line
    const parts: string[] = []
    const displayParts: string[] = []
    for (let qi = 0; qi < questions.length; qi++) {
      const q = questions[qi]
      const answer = q.multiSelect
        ? Array.from(multiSelections[qi] || []).join(', ')
        : selections[qi] || ''
      parts.push(`"${q.question}"="${answer}"`)
      displayParts.push(answer)
    }
    store.addUserMessage(cardId, displayParts.join('; '))
    store.sendCardMessage(cardId, parts.join('\n'))
  }

  if (questions.length === 0) {
    return <ToolUseDisplay name="AskUserQuestion" input={input} />
  }

  return (
    <div className="my-[0.5em] space-y-[0.75em]">
      {questions.map((q, qi) => (
        <div key={qi} className="rounded-lg border border-accent bg-accent/5 p-[0.625em]">
          {q.header && (
            <div className="text-[0.5625em] text-accent-muted font-medium uppercase tracking-wider mb-[0.25em]">
              {q.header}
            </div>
          )}
          <div className="text-[0.6875em] text-theme-secondary mb-[0.5em]">{q.question}</div>
          <div className="flex flex-wrap gap-[0.375em]">
            {q.options.map((opt) => {
              const isMultiSelected = q.multiSelect && multiSelections[qi]?.has(opt.label)
              const isSingleSelected = !q.multiSelect && selections[qi] === opt.label
              return (
                <button
                  key={opt.label}
                  disabled={disabled}
                  onClick={() => handleSelect(qi, opt.label, q.multiSelect)}
                  className={`px-[0.625em] py-[0.25em] rounded-md text-[0.6875em] border transition ${
                    disabled
                      ? 'border-border-subtle text-theme-faint cursor-default'
                      : isMultiSelected || isSingleSelected
                        ? 'border-accent bg-accent-subtle text-accent'
                        : 'border-border text-theme-tertiary hover:border-accent hover:text-theme-secondary hover:bg-border-subtle'
                  }`}
                  title={opt.description}
                >
                  {q.multiSelect && (
                    <span className="mr-[0.375em] text-[0.5625em]">{isMultiSelected ? '\u2611' : '\u2610'}</span>
                  )}
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {!disabled && (
        <button
          onClick={handleSubmitAll}
          disabled={!allAnswered}
          className="w-full px-[0.75em] py-[0.375em] rounded-md text-[0.6875em] font-medium bg-accent text-white hover:bg-accent/80 disabled:opacity-40 transition"
        >
          {allAnswered ? 'Submit Answers' : `Answer all ${questions.length} questions to continue`}
        </button>
      )}
    </div>
  )
}

// ─── Plan file display (Write to plans/*.md or *.plan.md) ───

// ─── CLI Permission Prompt ───

function CliPermissionPrompt({ content, cardId }: { content: Extract<MessageContent, { type: 'cli_permission' }>; cardId: string }) {
  const [submitted, setSubmitted] = useState(false)
  const resolved = content.resolved || submitted

  const handle = (allow: boolean) => {
    if (resolved) return
    setSubmitted(true)
    useOrbiterStore.getState().respondToCliPermission(cardId, content.requestId, allow)
  }

  const displayPath = content.filePath
    ? content.filePath.replace(/^.*\//, '').slice(0, 60) || content.filePath
    : null

  return (
    <div className="my-[0.5em] rounded-lg border border-border bg-border-subtle/50 px-[0.75em] py-[0.625em]">
      <div className="flex items-center gap-[0.5em] mb-[0.5em]">
        <span className="text-[0.625em] font-semibold text-theme-secondary">Permission Required</span>
        <span className="text-[0.5625em] text-accent bg-accent/10 rounded px-[0.375em] py-[0.125em] font-mono">{content.toolName}</span>
        {resolved && (
          <span className={`text-[0.5625em] ml-auto font-medium ${content.decision === 'allow' ? 'text-accent-success' : 'text-status-error'}`}>
            {content.decision === 'allow' ? 'Allowed — retrying' : 'Denied'}
          </span>
        )}
      </div>
      {displayPath && (
        <div className="text-[0.625em] text-theme-muted font-mono truncate mb-[0.5em]">{displayPath}</div>
      )}
      {!resolved && (
        <>
          <div className="text-[0.625em] text-theme-muted mb-[0.5em]">
            Grant <span className="font-mono text-accent">{content.toolName}</span> permission and retry?
          </div>
          <div className="flex gap-[0.5em]">
            <button
              onClick={() => handle(true)}
              className="flex-1 text-[0.625em] py-[0.25em] rounded border border-accent-success/30 text-accent-success hover:bg-accent-success/10 transition"
            >
              Allow &amp; Retry
            </button>
            <button
              onClick={() => handle(false)}
              className="flex-1 text-[0.625em] py-[0.25em] rounded border border-status-error/30 text-status-error hover:bg-status-error/10 transition"
            >
              Deny
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function PlanFileDisplay({ input, projectPath, cardId }: { input: Record<string, unknown>; projectPath: string | null; cardId: string }) {
  const [collapsed, setCollapsed] = useState(false)
  const fileContent = (input.content as string) || ''
  const filePath = (input.file_path as string) || ''
  const fileName = filePath.split('/').pop() || 'plan.md'

  const projectId = useOrbiterStore(useCallback((s) => {
    const conn = s.connections.find((c) => c.target === cardId)
    return conn?.source || null
  }, [cardId]))

  const handleOpenInEditor = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (projectId) {
      useOrbiterStore.getState().openFileInEditor(projectId, filePath)
    }
  }

  const handleImplementPlan = (e: React.MouseEvent) => {
    e.stopPropagation()
    const card = useOrbiterStore.getState().cards[cardId]
    if (!card) return
    const devTemplate = useTemplateStore.getState().templates.find(
      (t) => t.name === 'CLI Developer' && getEngineType(t) === 'cli'
    )
    const prompt = `Review and implement the plan at ${filePath}. Read the file first to understand the full plan, then implement it step by step.`
    // Push to pending templates so the card gets the right label/icon
    if (devTemplate) {
      useOrbiterStore.setState((s) => ({
        _pendingCliTemplates: [...s._pendingCliTemplates, { template: devTemplate, projectId: projectId ?? undefined }]
      }))
    }
    window.api.spawnClaude({
      cwd: card.cwd,
      model: devTemplate?.model || (card.model !== 'default' ? card.model : undefined),
      systemPrompt: devTemplate?.systemPrompt || undefined,
      permissionMode: devTemplate?.permissionMode || 'default',
      allowedTools: devTemplate?.tools.length ? devTemplate.tools : undefined,
      prompt,
      parentCardId: projectId ?? cardId,
    })
  }

  const markdownComponents = useMemo(() => ({
    a: ExternalLink,
    pre: ({ children }: { children?: ReactNode }) => (
      <CodeBlockWrapper projectPath={projectPath}>{children}</CodeBlockWrapper>
    ),
    code: ({ children, className, ...props }: { children?: ReactNode; className?: string; node?: unknown }) => {
      if (className) return <code className={className} {...props}>{children}</code>
      return <InlineCodeWrapper projectPath={projectPath}>{children}</InlineCodeWrapper>
    },
  }), [projectPath])

  return (
    <div className="my-[0.5em] rounded-lg border border-accent bg-accent/5">
      <div
        className="flex items-center gap-[0.5em] px-[0.75em] py-[0.5em] cursor-pointer hover:bg-border-subtle transition"
        onClick={() => setCollapsed(!collapsed)}
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em] text-accent flex-shrink-0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="1.5" width="12" height="13" rx="1.5" />
          <path d="M5 5h6M5 8h6M5 11h3" />
        </svg>
        <span className="text-accent text-[0.6875em] font-semibold">Plan</span>
        <span className="text-[0.5625em] text-theme-muted truncate">{fileName}</span>
        <div className="flex items-center gap-[0.5em] ml-auto flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          {projectId && (
            <button
              onClick={handleOpenInEditor}
              className="text-[0.5625em] text-accent-muted hover:text-accent transition"
              title="Open plan in editor"
            >
              Read Plan
            </button>
          )}
          <button
            onClick={handleImplementPlan}
            className="text-[0.5625em] font-medium text-accent bg-accent/10 hover:bg-accent/20 rounded px-[0.375em] py-[0.125em] transition"
            title="Spawn a Developer card to implement this plan"
          >
            Implement Plan
          </button>
        </div>
        <span className="text-[0.5625em] text-theme-faint">{collapsed ? '\u25BC' : '\u25B2'}</span>
      </div>
      {!collapsed && (
        <div className="px-[0.75em] pb-[0.75em] border-t border-accent pt-[0.5em] markdown-body text-[0.6875em]">
          <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={markdownComponents}>
            {fileContent}
          </ReactMarkdown>
          <div className="flex items-center gap-[0.5em] mt-[0.75em] pt-[0.5em] border-t border-accent/30">
            {projectId && (
              <button
                onClick={handleOpenInEditor}
                className="text-[0.625em] text-accent-muted hover:text-accent transition"
                title="Open plan in editor"
              >
                Read Plan
              </button>
            )}
            <button
              onClick={handleImplementPlan}
              className="text-[0.625em] font-medium text-accent bg-accent/10 hover:bg-accent/20 rounded px-[0.5em] py-[0.25em] transition"
              title="Spawn a Developer card to implement this plan"
            >
              Implement Plan
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── ExitPlanMode interactive display ───

function ExitPlanModeDisplay({ cardId }: { cardId: string }) {
  const cardStatus = useOrbiterStore((s) => s.cards[cardId]?.status)
  const hasOrchestrator = useOrbiterStore((s) => !!s.cards[cardId]?.orchestratorId)
  const [submitted, setSubmitted] = useState(false)
  const disabled = submitted || cardStatus === 'running'

  // Check for pipeline connections from this card
  const pipelineTargets = useMemo(() => {
    try {
      // Dynamic import to avoid circular dependency — use require pattern
      const { usePipelineStore } = require('../../stores/pipeline-store')
      const connections = usePipelineStore.getState().getConnectionsFrom(cardId) as Array<{ targetId: string; mode: string }>
      if (!connections || connections.length === 0) return []
      const cards = useOrbiterStore.getState().cards
      return connections
        .map((c) => ({ id: c.targetId, label: cards[c.targetId]?.label || 'Card', mode: c.mode }))
        .filter((t) => t.label)
    } catch { return [] }
  }, [cardId])

  const handleConfirm = (answer: string) => {
    if (disabled) return
    setSubmitted(true)
    const store = useOrbiterStore.getState()
    store.addUserMessage(cardId, answer)
    store.sendCardMessage(cardId, answer)
  }

  const handleSendToPipeline = () => {
    if (disabled) return
    setSubmitted(true)
    const store = useOrbiterStore.getState()
    store.addUserMessage(cardId, 'yes')
    store.sendCardMessage(cardId, 'yes')
  }

  const handleOrchestrator = () => {
    if (disabled) return
    const store = useOrbiterStore.getState()
    const card = store.cards[cardId]
    if (!card) return

    // Extract plan text from last assistant message (skip tool_use-only messages like ExitPlanMode)
    let planText = ''
    for (let i = card.messages.length - 1; i >= 0; i--) {
      if (card.messages[i].role === 'assistant') {
        const text = card.messages[i].content
          .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
          .map((c) => c.text)
          .join('\n')
        if (text) {
          planText = text
          break
        }
      }
    }
    if (!planText) return

    // Find project connected to this planner card
    const parentProjectId = store.connections.find((c) => c.target === cardId && store.projects[c.source])?.source
    const orchId = store.createOrchestrator(cardId, parentProjectId)
    store.receivePlan(orchId, planText)
    setSubmitted(true)
  }

  const hasAutoTargets = pipelineTargets.some((t) => t.mode === 'auto')
  const targetNames = pipelineTargets.map((t) => t.label).join(', ')

  // Don't show orchestrator option if one is already attached
  const showOrchOption = !hasOrchestrator && pipelineTargets.length === 0

  return (
    <div className="my-[0.5em] rounded-lg border border-accent bg-accent/5 p-[0.625em]">
      <div className="text-[0.6875em] text-theme-secondary mb-[0.5em]">
        {pipelineTargets.length > 0
          ? `Plan complete. ${hasAutoTargets ? `Sending to ${targetNames}` : `Send to ${targetNames}?`}`
          : 'Plan complete. How would you like to proceed?'
        }
      </div>
      <div className="flex gap-[0.375em] flex-wrap">
        {pipelineTargets.length > 0 ? (
          <>
            <button
              disabled={disabled}
              onClick={handleSendToPipeline}
              className={`px-[0.75em] py-[0.25em] rounded-md text-[0.6875em] border transition ${
                disabled
                  ? 'border-border-subtle text-theme-faint cursor-default'
                  : 'border-accent text-accent hover:bg-accent-subtle'
              }`}
            >
              {hasAutoTargets ? `Send to ${targetNames}` : `Yes, send to ${targetNames}`}
            </button>
            <button
              disabled={disabled}
              onClick={() => handleConfirm('no')}
              className={`px-[0.75em] py-[0.25em] rounded-md text-[0.6875em] border transition ${
                disabled
                  ? 'border-border-subtle text-theme-faint cursor-default'
                  : 'border-border text-theme-tertiary hover:bg-border-subtle'
              }`}
            >
              Stay in plan mode
            </button>
          </>
        ) : (
          <>
            {showOrchOption && (
              <button
                disabled={disabled}
                onClick={handleOrchestrator}
                className={`px-[0.75em] py-[0.25em] rounded-md text-[0.6875em] border transition ${
                  disabled
                    ? 'border-border-subtle text-theme-faint cursor-default'
                    : 'border-purple-500/60 text-purple-400 hover:bg-purple-500/10'
                }`}
              >
                Orchestrator
              </button>
            )}
            <button
              disabled={disabled}
              onClick={() => handleConfirm('yes')}
              className={`px-[0.75em] py-[0.25em] rounded-md text-[0.6875em] border transition ${
                disabled
                  ? 'border-border-subtle text-theme-faint cursor-default'
                  : 'border-accent text-accent hover:bg-accent-subtle'
              }`}
            >
              Implement
            </button>
            <button
              disabled={disabled}
              onClick={() => handleConfirm('no')}
              className={`px-[0.75em] py-[0.25em] rounded-md text-[0.6875em] border transition ${
                disabled
                  ? 'border-border-subtle text-theme-faint cursor-default'
                  : 'border-border text-theme-tertiary hover:bg-border-subtle'
              }`}
            >
              Stay in plan mode
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function ContentRenderer({ content, isUserMessage, cardId, projectPath }: { content: MessageContent; isUserMessage?: boolean; cardId: string; projectPath: string | null }) {
  const markdownComponents = useMemo(() => ({
    a: ExternalLink,
    pre: ({ children }: { children?: ReactNode }) => (
      <CodeBlockWrapper projectPath={projectPath}>{children}</CodeBlockWrapper>
    ),
    code: ({ children, className, ...props }: { children?: ReactNode; className?: string; node?: unknown }) => {
      // Block code inside <pre> — leave as-is (pre wrapper handles it)
      if (className) return <code className={className} {...props}>{children}</code>
      // Inline code — wrap with save button
      return <InlineCodeWrapper projectPath={projectPath}>{children}</InlineCodeWrapper>
    },
  }), [projectPath])

  switch (content.type) {
    case 'text':
      return (
        <div className={`markdown-body ${isUserMessage ? 'text-theme-tertiary' : ''}`}>
          <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={markdownComponents}>
            {content.text}
          </ReactMarkdown>
        </div>
      )
    case 'thinking':
      return (
        <details className="mt-[0.25em] mb-[0.25em]">
          <summary className="cursor-pointer text-[0.625em] text-theme-muted hover:text-theme-tertiary">
            Thinking...
          </summary>
          <p className="mt-[0.25em] text-theme-muted whitespace-pre-wrap text-[0.625em]">{content.thinking}</p>
        </details>
      )
    case 'tool_use':
      if (content.name.startsWith('__permission_')) {
        const permContent = content.input?.__permissionContent as {
          title: string; toolName: string; risk?: string; riskReason?: string;
          filePath?: string; details: string; allowAlwaysAvailable: boolean; suggestedScope?: string;
        } | undefined
        if (permContent) {
          return (
            <PermissionDialog
              title={permContent.title}
              toolName={permContent.toolName}
              risk={permContent.risk}
              riskReason={permContent.riskReason}
              filePath={permContent.filePath}
              details={permContent.details}
              allowAlwaysAvailable={permContent.allowAlwaysAvailable}
              suggestedScope={permContent.suggestedScope}
              engineId={(content.input?.__engineId as string) || ''}
              toolUseId={(content.input?.__toolUseId as string) || ''}
              onRespond={() => {}}
            />
          )
        }
      }
      if (content.name === 'AskUserQuestion') {
        return <AskUserQuestionDisplay input={content.input} cardId={cardId} />
      }
      if (content.name === 'ExitPlanMode') {
        return <ExitPlanModeDisplay cardId={cardId} />
      }
      if (content.name === 'Write' && typeof content.input?.file_path === 'string' &&
          (content.input.file_path.includes('/plans/') || content.input.file_path.endsWith('-plan.md') || content.input.file_path.endsWith('.plan.md'))) {
        return <PlanFileDisplay input={content.input} projectPath={projectPath} cardId={cardId} />
      }
      return <ToolUseDisplay name={content.name} input={content.input} />
    case 'tool_result':
      return <ToolResultDisplay content={content.content} isError={content.isError} />
    case 'cli_permission':
      return <CliPermissionPrompt content={content} cardId={cardId} />
    default:
      return null
  }
}

function ToolUseDisplay({ name, input }: { name: string; input: Record<string, unknown> }) {
  const [expanded, setExpanded] = useState(false)
  const summary = getToolSummary(name, input)

  return (
    <div
      className="my-[0.375em] rounded border border-border bg-border-subtle cursor-pointer hover:bg-border-subtle transition"
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex items-center gap-[0.375em] px-[0.5em] py-[0.25em]">
        <span className="text-accent text-[0.625em] font-semibold">{name}</span>
        {summary && !expanded && (
          <span className="text-[0.625em] text-theme-muted truncate flex-1">{summary}</span>
        )}
        <span className="text-[0.5625em] text-theme-faint ml-auto">{expanded ? '\u25B2' : '\u25BC'}</span>
      </div>
      {expanded && summary && (
        <pre className="px-[0.5em] pb-[0.375em] text-[0.625em] text-theme-tertiary whitespace-pre-wrap break-all font-mono leading-tight border-t border-border-subtle pt-[0.375em]">
          {name === 'Bash' ? `$ ${summary}` : summary}
        </pre>
      )}
    </div>
  )
}

function ToolResultDisplay({ content, isError }: { content: string; isError?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const truncated = content.length > 200
  const displayContent = expanded ? content : content.substring(0, 200)

  if (!content) return null

  return (
    <div
      className={`my-[0.25em] rounded border px-[0.5em] py-[0.375em] text-[0.625em] cursor-pointer transition ${
        isError
          ? 'border-status-error/20 bg-status-error/5 text-red-300 hover:bg-status-error/10'
          : 'border-accent-success/10 bg-accent-success/5 text-theme-tertiary hover:bg-accent-success/[0.07]'
      }`}
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex items-center gap-[0.25em] mb-[0.125em]">
        <span className={`text-[0.5625em] font-medium ${isError ? 'text-status-error' : 'text-accent-success/70'}`}>
          {isError ? 'Error' : 'Result'}
        </span>
        {truncated && (
          <span className="text-[0.5625em] text-theme-faint ml-auto">{expanded ? '\u25B2' : '\u25BC'}</span>
        )}
      </div>
      <pre className="whitespace-pre-wrap break-all font-mono leading-tight max-h-[7.5em] overflow-y-auto">
        {displayContent}{truncated && !expanded ? '...' : ''}
      </pre>
    </div>
  )
}
