import { useEffect, useRef, useState, useCallback, useMemo, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
// highlight.js theme is defined in styles.css using CSS variables
import type { CardState, MessageContent } from '../../../shared/types'
import { useOrbiterStore } from '../../stores/orbiter-store'

const remarkPlugins = [remarkGfm]
const rehypePlugins = [rehypeHighlight]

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

function SaveCmdButton({ text, projectPath, position }: { text: string; projectPath: string; position: 'block' | 'inline' }) {
  const [saved, setSaved] = useState(false)

  const handleSave = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const ok = await saveToQuickCommands(projectPath, text)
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
        className="absolute top-1.5 right-1.5 opacity-0 group-hover/code:opacity-100 transition-opacity rounded px-1.5 py-0.5 text-[9px] bg-border hover:bg-accent-subtle text-theme-muted hover:text-accent border border-border hover:border-accent"
      >
        {saved ? '\u2713 Saved' : '+ Cmd'}
      </button>
    )
  }

  return (
    <button
      onClick={handleSave}
      title="Save to Quick Commands"
      className="inline-flex opacity-0 group-hover/inline:opacity-100 transition-opacity ml-0.5 align-middle rounded px-1 text-[8px] bg-border-subtle hover:bg-accent-subtle text-theme-muted hover:text-accent border border-transparent hover:border-accent leading-tight"
    >
      {saved ? '\u2713' : '+'}
    </button>
  )
}

function CodeBlockWrapper({ children, projectPath }: { children: ReactNode; projectPath: string | null }) {
  const text = extractText(children)
  return (
    <div className="relative group/code">
      <pre>{children}</pre>
      {projectPath && text.trim() && (
        <SaveCmdButton text={text} projectPath={projectPath} position="block" />
      )}
    </div>
  )
}

function InlineCodeWrapper({ children, projectPath }: { children: ReactNode; projectPath: string | null; className?: string }) {
  const text = extractText(children)
  // Only show the button for text that looks like a command (has spaces or starts with common command prefixes)
  const looksLikeCommand = /\s/.test(text.trim()) || /^(npm|npx|pnpm|yarn|pip|python|node|cargo|go |make|docker|git|curl|wget|brew|apt|sudo|cd |ls |cat |mkdir|rm |cp |mv |chmod|ssh|scp)/.test(text.trim())

  if (!projectPath || !looksLikeCommand) {
    return <code>{children}</code>
  }

  return (
    <span className="group/inline inline-flex items-baseline">
      <code>{children}</code>
      <SaveCmdButton text={text} projectPath={projectPath} position="inline" />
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
    <div className="mt-2 flex items-center gap-2 text-[11px] text-theme-muted">
      <span className="flex gap-[3px]">
        <span className="inline-block w-1 h-1 rounded-full bg-accent-muted animate-bounce" style={{ animationDelay: '0ms' }} />
        <span className="inline-block w-1 h-1 rounded-full bg-accent-muted animate-bounce" style={{ animationDelay: '150ms' }} />
        <span className="inline-block w-1 h-1 rounded-full bg-accent-muted animate-bounce" style={{ animationDelay: '300ms' }} />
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
      className="flex-1 min-h-0 overflow-y-auto px-3 py-2 text-xs leading-relaxed"
    >
      {card.messages.length === 0 && !card.streamingText && !card.currentToolUse && (
        <div className="flex h-full items-center justify-center text-theme-muted">
          Ready - send a message to begin
        </div>
      )}

      {card.messages.map((msg) => (
        <div key={msg.id} className={`mb-3 ${
          msg.role === 'user' && msg.content[0]?.type === 'text'
            ? 'bg-border-subtle border-l-2 border-accent pl-2.5 pr-2 py-1.5 -mx-1 rounded-r'
            : ''
        }`}>
          {msg.role === 'user' && msg.content[0]?.type === 'text' && (
            <div className="text-[9px] text-theme-muted font-medium mb-0.5 uppercase tracking-wider">You</div>
          )}
          {msg.content.map((content, i) => (
            <ContentRenderer key={i} content={content} isUserMessage={msg.role === 'user' && msg.content[0]?.type === 'text'} cardId={card.id} projectPath={projectPath} />
          ))}
        </div>
      ))}

      {card.streamingText && (
        <div className="mb-3 markdown-body">
          <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={markdownComponents}>
            {card.streamingText}
          </ReactMarkdown>
          <span className="animate-pulse text-accent">|</span>
        </div>
      )}

      {card.currentToolUse && (
        <CurrentToolUseDisplay tool={card.currentToolUse} />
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

function CurrentToolUseDisplay({ tool }: { tool: { id: string; name: string; input: Record<string, unknown>; startedAt: number } }) {
  const elapsed = useElapsed(tool.startedAt)

  // Interactive tools are handled in the message history — show a subtle waiting label
  if (tool.name === 'AskUserQuestion' || tool.name === 'ExitPlanMode') {
    return (
      <div className="mt-2 rounded-md border border-accent bg-accent/5 px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
          <span className="text-accent text-[11px] font-semibold">Waiting for your answer...</span>
          {elapsed && <span className="text-[10px] text-theme-faint ml-auto">{elapsed}</span>}
        </div>
      </div>
    )
  }

  const summary = getToolSummary(tool.name, tool.input)

  return (
    <div className="mt-2 rounded-md border border-accent bg-accent/5 px-2.5 py-2">
      <div className="flex items-center gap-1.5">
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
        <span className="text-accent text-[11px] font-semibold">{tool.name}</span>
        {elapsed && <span className="text-[10px] text-theme-faint ml-auto">{elapsed}</span>}
      </div>
      {summary && (
        <pre className="mt-1 text-[10px] text-theme-tertiary whitespace-pre-wrap break-all font-mono leading-tight max-h-[60px] overflow-hidden">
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
      setSubmitted(true)
      const store = useOrbiterStore.getState()
      // Format as the CLI expects: "question"="answer"
      const q = questions[qi]
      const answer = `"${q.question}"="${label}"`
      store.addUserMessage(cardId, label)
      store.sendCardMessage(cardId, answer)
    }
  }

  const handleMultiSubmit = (qi: number) => {
    const selected = Array.from(multiSelections[qi] || [])
    if (selected.length === 0) return
    setSubmitted(true)
    const store = useOrbiterStore.getState()
    const q = questions[qi]
    const answer = `"${q.question}"="${selected.join(', ')}"`
    store.addUserMessage(cardId, selected.join(', '))
    store.sendCardMessage(cardId, answer)
  }

  if (questions.length === 0) {
    return <ToolUseDisplay name="AskUserQuestion" input={input} />
  }

  return (
    <div className="my-2 space-y-3">
      {questions.map((q, qi) => (
        <div key={qi} className="rounded-lg border border-accent bg-accent/5 p-2.5">
          {q.header && (
            <div className="text-[9px] text-accent-muted font-medium uppercase tracking-wider mb-1">
              {q.header}
            </div>
          )}
          <div className="text-[11px] text-theme-secondary mb-2">{q.question}</div>
          <div className="flex flex-wrap gap-1.5">
            {q.options.map((opt) => {
              const isSelected = q.multiSelect && multiSelections[qi]?.has(opt.label)
              return (
                <button
                  key={opt.label}
                  disabled={disabled}
                  onClick={() => handleSelect(qi, opt.label, q.multiSelect)}
                  className={`px-2.5 py-1 rounded-md text-[11px] border transition ${
                    disabled
                      ? 'border-border-subtle text-theme-faint cursor-default'
                      : isSelected
                        ? 'border-accent bg-accent-subtle text-accent'
                        : 'border-border text-theme-tertiary hover:border-accent hover:text-theme-secondary hover:bg-border-subtle'
                  }`}
                  title={opt.description}
                >
                  {q.multiSelect && (
                    <span className="mr-1.5 text-[9px]">{isSelected ? '\u2611' : '\u2610'}</span>
                  )}
                  {opt.label}
                </button>
              )
            })}
          </div>
          {q.multiSelect && !disabled && (
            <button
              onClick={() => handleMultiSubmit(qi)}
              className="mt-2 px-3 py-1 rounded-md text-[10px] bg-accent text-white hover:bg-accent/80 transition"
            >
              Submit
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Plan file display (Write to ~/.claude/plans/*.md) ───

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

  const markdownComponents = useMemo(() => ({
    pre: ({ children }: { children?: ReactNode }) => (
      <CodeBlockWrapper projectPath={projectPath}>{children}</CodeBlockWrapper>
    ),
    code: ({ children, className, ...props }: { children?: ReactNode; className?: string; node?: unknown }) => {
      if (className) return <code className={className} {...props}>{children}</code>
      return <InlineCodeWrapper projectPath={projectPath}>{children}</InlineCodeWrapper>
    },
  }), [projectPath])

  return (
    <div className="my-2 rounded-lg border border-accent bg-accent/5">
      <div
        className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-border-subtle transition"
        onClick={() => setCollapsed(!collapsed)}
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 text-accent flex-shrink-0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="1.5" width="12" height="13" rx="1.5" />
          <path d="M5 5h6M5 8h6M5 11h3" />
        </svg>
        <span className="text-accent text-[11px] font-semibold">Plan</span>
        <span className="text-[9px] text-theme-muted truncate">{fileName}</span>
        {projectId && (
          <button
            onClick={handleOpenInEditor}
            className="text-[9px] text-accent-muted hover:text-accent transition ml-auto flex-shrink-0"
            title="Open plan in editor"
          >
            Open in Editor
          </button>
        )}
        <span className="text-[9px] text-theme-faint">{collapsed ? '\u25BC' : '\u25B2'}</span>
      </div>
      {!collapsed && (
        <div className="px-3 pb-3 border-t border-accent pt-2 markdown-body text-[11px]">
          <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={markdownComponents}>
            {fileContent}
          </ReactMarkdown>
        </div>
      )}
    </div>
  )
}

// ─── ExitPlanMode interactive display ───

function ExitPlanModeDisplay({ cardId }: { cardId: string }) {
  const cardStatus = useOrbiterStore((s) => s.cards[cardId]?.status)
  const [submitted, setSubmitted] = useState(false)
  const disabled = submitted || cardStatus === 'running'

  const handleConfirm = (answer: string) => {
    if (disabled) return
    setSubmitted(true)
    const store = useOrbiterStore.getState()
    store.addUserMessage(cardId, answer)
    store.sendCardMessage(cardId, answer)
  }

  return (
    <div className="my-2 rounded-lg border border-accent bg-accent/5 p-2.5">
      <div className="text-[11px] text-theme-secondary mb-2">Exit plan mode and start implementing?</div>
      <div className="flex gap-1.5">
        <button
          disabled={disabled}
          onClick={() => handleConfirm('yes')}
          className={`px-3 py-1 rounded-md text-[11px] border transition ${
            disabled
              ? 'border-border-subtle text-theme-faint cursor-default'
              : 'border-accent text-accent hover:bg-accent-subtle'
          }`}
        >
          Yes, implement
        </button>
        <button
          disabled={disabled}
          onClick={() => handleConfirm('no')}
          className={`px-3 py-1 rounded-md text-[11px] border transition ${
            disabled
              ? 'border-border-subtle text-theme-faint cursor-default'
              : 'border-border text-theme-tertiary hover:bg-border-subtle'
          }`}
        >
          Stay in plan mode
        </button>
      </div>
    </div>
  )
}

function ContentRenderer({ content, isUserMessage, cardId, projectPath }: { content: MessageContent; isUserMessage?: boolean; cardId: string; projectPath: string | null }) {
  const markdownComponents = useMemo(() => ({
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
        <details className="mt-1 mb-1">
          <summary className="cursor-pointer text-[10px] text-theme-muted hover:text-theme-tertiary">
            Thinking...
          </summary>
          <p className="mt-1 text-theme-muted whitespace-pre-wrap text-[10px]">{content.thinking}</p>
        </details>
      )
    case 'tool_use':
      if (content.name === 'AskUserQuestion') {
        return <AskUserQuestionDisplay input={content.input} cardId={cardId} />
      }
      if (content.name === 'ExitPlanMode') {
        return <ExitPlanModeDisplay cardId={cardId} />
      }
      if (content.name === 'Write' && typeof content.input?.file_path === 'string' &&
          content.input.file_path.includes('/.claude/plans/')) {
        return <PlanFileDisplay input={content.input} projectPath={projectPath} cardId={cardId} />
      }
      return <ToolUseDisplay name={content.name} input={content.input} />
    case 'tool_result':
      return <ToolResultDisplay content={content.content} isError={content.isError} />
    default:
      return null
  }
}

function ToolUseDisplay({ name, input }: { name: string; input: Record<string, unknown> }) {
  const [expanded, setExpanded] = useState(false)
  const summary = getToolSummary(name, input)

  return (
    <div
      className="my-1.5 rounded border border-border bg-border-subtle cursor-pointer hover:bg-border-subtle transition"
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex items-center gap-1.5 px-2 py-1">
        <span className="text-accent text-[10px] font-semibold">{name}</span>
        {summary && !expanded && (
          <span className="text-[10px] text-theme-muted truncate flex-1">{summary}</span>
        )}
        <span className="text-[9px] text-theme-faint ml-auto">{expanded ? '\u25B2' : '\u25BC'}</span>
      </div>
      {expanded && summary && (
        <pre className="px-2 pb-1.5 text-[10px] text-theme-tertiary whitespace-pre-wrap break-all font-mono leading-tight border-t border-border-subtle pt-1.5">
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
      className={`my-1 rounded border px-2 py-1.5 text-[10px] cursor-pointer transition ${
        isError
          ? 'border-status-error/20 bg-status-error/5 text-red-300 hover:bg-status-error/10'
          : 'border-accent-success/10 bg-accent-success/5 text-theme-tertiary hover:bg-accent-success/[0.07]'
      }`}
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex items-center gap-1 mb-0.5">
        <span className={`text-[9px] font-medium ${isError ? 'text-status-error' : 'text-accent-success/70'}`}>
          {isError ? 'Error' : 'Result'}
        </span>
        {truncated && (
          <span className="text-[9px] text-theme-faint ml-auto">{expanded ? '\u25B2' : '\u25BC'}</span>
        )}
      </div>
      <pre className="whitespace-pre-wrap break-all font-mono leading-tight max-h-[120px] overflow-y-auto">
        {displayContent}{truncated && !expanded ? '...' : ''}
      </pre>
    </div>
  )
}
