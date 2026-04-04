import type { ToolDefinition } from '../tool-definition'

export const WebFetchTool: ToolDefinition = {
  name: 'WebFetch',
  description: 'Fetch a URL and return its content. HTML is converted to readable text.',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL to fetch' },
    },
    required: ['url'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 50_000,

  async execute(input, context) {
    const url = input.url as string

    try {
      const response = await fetch(url, {
        signal: context.signal,
        headers: { 'User-Agent': 'Claude-Orbiter/1.0' },
      })

      if (!response.ok) {
        return { content: `HTTP ${response.status}: ${response.statusText}`, isError: true }
      }

      const contentType = response.headers.get('content-type') || ''
      const body = await response.text()

      if (contentType.includes('text/html')) {
        return { content: htmlToReadableText(body) }
      }

      return { content: body }
    } catch (err: unknown) {
      const error = err as Error
      return { content: `Fetch error: ${error.message}`, isError: true }
    }
  },
}

function htmlToReadableText(html: string): string {
  // Strip script/style tags and their contents
  let text = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
  text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
  // Convert common block elements to newlines
  text = text.replace(/<\/?(p|div|br|h[1-6]|li|tr)[^>]*>/gi, '\n')
  // Strip remaining tags
  text = text.replace(/<[^>]+>/g, '')
  // Decode entities
  text = text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  text = text.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
  // Collapse whitespace
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  return text
}
