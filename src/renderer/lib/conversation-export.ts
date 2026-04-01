import type { ConversationMessage, MessageContent, CardState } from '../../shared/types'

interface ExportOptions {
  includeThinking?: boolean
  includeToolDetails?: boolean
  includeCost?: boolean
}

// ─── Markdown Export ───

export function conversationToMarkdown(card: CardState, projectName?: string, options: ExportOptions = {}): string {
  const { includeThinking = false, includeToolDetails = true, includeCost = true } = options

  const lines: string[] = []
  lines.push(`# Claude Conversation — ${projectName || card.label}`)
  lines.push(`**Model:** ${card.model} | **Date:** ${new Date(card.startedAt).toISOString().split('T')[0]}${includeCost && card.costUsd > 0 ? ` | **Cost:** $${card.costUsd.toFixed(4)}` : ''}`)
  lines.push('')
  lines.push('---')
  lines.push('')

  for (const msg of card.messages) {
    if (msg.role === 'user') {
      lines.push('## User')
      lines.push('')
      for (const block of msg.content) {
        if (block.type === 'text') {
          lines.push(block.text)
          lines.push('')
        }
      }
    } else if (msg.role === 'assistant') {
      lines.push('## Claude')
      lines.push('')
      for (const block of msg.content) {
        if (block.type === 'text') {
          lines.push(block.text)
          lines.push('')
        } else if (block.type === 'thinking' && includeThinking) {
          lines.push('<details><summary>Thinking</summary>')
          lines.push('')
          lines.push(block.thinking)
          lines.push('')
          lines.push('</details>')
          lines.push('')
        } else if (block.type === 'tool_use' && includeToolDetails) {
          const inputStr = JSON.stringify(block.input, null, 2)
          lines.push(`**Tool Use:** \`${block.name}\``)
          if (inputStr.length < 500) {
            lines.push('```json')
            lines.push(inputStr)
            lines.push('```')
          }
          lines.push('')
        } else if (block.type === 'tool_result' && includeToolDetails) {
          const content = typeof block.content === 'string' ? block.content : block.content
          lines.push(`**Tool Result:**${block.isError ? ' (error)' : ''}`)
          if (typeof content === 'string' && content.length < 1000) {
            lines.push('```')
            lines.push(content)
            lines.push('```')
          }
          lines.push('')
        }
      }
    }
    lines.push('---')
    lines.push('')
  }

  if (includeCost) {
    lines.push(`*Tokens: ${card.tokenUsage.input.toLocaleString()} in / ${card.tokenUsage.output.toLocaleString()} out | Cost: $${card.costUsd.toFixed(4)}*`)
  }

  return lines.join('\n')
}

// ─── JSON Export ───

export function conversationToJson(card: CardState, projectName?: string): string {
  return JSON.stringify({
    label: card.label,
    model: card.model,
    project: projectName || null,
    startedAt: new Date(card.startedAt).toISOString(),
    completedAt: card.completedAt ? new Date(card.completedAt).toISOString() : null,
    costUsd: card.costUsd,
    tokenUsage: card.tokenUsage,
    messages: card.messages,
  }, null, 2)
}

// ─── Copy to clipboard ───

export async function copyConversationToClipboard(card: CardState, projectName?: string): Promise<void> {
  const md = conversationToMarkdown(card, projectName)
  await navigator.clipboard.writeText(md)
}

// ─── Save to file ───

export async function saveConversation(card: CardState, format: 'markdown' | 'json', projectName?: string): Promise<void> {
  const content = format === 'markdown'
    ? conversationToMarkdown(card, projectName)
    : conversationToJson(card, projectName)

  const ext = format === 'markdown' ? 'md' : 'json'
  const safeName = (projectName || card.label).replace(/[^a-zA-Z0-9-_]/g, '-').toLowerCase()
  const date = new Date().toISOString().split('T')[0]
  const fileName = `${safeName}-${date}.${ext}`

  // Create a blob and trigger download
  const blob = new Blob([content], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}
