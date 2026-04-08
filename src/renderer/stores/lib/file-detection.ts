// ─── File Detection Utilities ───

export const langMap: Record<string, string> = {
  ts: 'typescript', tsx: 'typescriptreact', js: 'javascript', jsx: 'javascriptreact',
  json: 'json', html: 'html', css: 'css', scss: 'scss', less: 'less',
  md: 'markdown', py: 'python', rs: 'rust', go: 'go',
  sh: 'shell', bash: 'shell', zsh: 'shell',
  yml: 'yaml', yaml: 'yaml', toml: 'ini', xml: 'xml', sql: 'sql',
  c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp', java: 'java', kt: 'kotlin',
  swift: 'swift', rb: 'ruby', php: 'php', r: 'r', lua: 'lua',
  svg: 'xml', graphql: 'graphql',
}

export const imageExts = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif'])

export function detectFileInfo(filePath: string): { fileName: string; language: string; isImage: boolean } {
  const fileName = filePath.split('/').pop() || filePath
  const ext = fileName.split('.').pop()?.toLowerCase() || ''
  const isImage = imageExts.has(ext)
  const basename = filePath.split('/').pop()?.toLowerCase() || ''
  let language = langMap[ext] || 'plaintext'
  if (basename === 'dockerfile') language = 'dockerfile'
  if (basename === 'makefile') language = 'makefile'
  return { fileName, language, isImage }
}
