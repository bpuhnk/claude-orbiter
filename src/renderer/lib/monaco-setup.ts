import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'
import { buildMonacoTheme, DARK_THEME } from './theme-engine'

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
    return new editorWorker()
  }
}

// Apply initial theme (dark by default)
let currentMonacoThemeName = ''

export function applyMonacoTheme(theme: Parameters<typeof buildMonacoTheme>[0]): void {
  const { name, data } = buildMonacoTheme(theme)
  monaco.editor.defineTheme(name, data as monaco.editor.IStandaloneThemeData)
  monaco.editor.setTheme(name)
  currentMonacoThemeName = name
}

// Initialize with dark theme
applyMonacoTheme(DARK_THEME)

export function getCurrentMonacoThemeName(): string {
  return currentMonacoThemeName
}

export const EXT_TO_LANG: Record<string, string> = {
  ts: 'typescript', tsx: 'typescriptreact',
  js: 'javascript', jsx: 'javascriptreact',
  json: 'json', html: 'html', css: 'css', scss: 'scss', less: 'less',
  md: 'markdown', py: 'python', rs: 'rust', go: 'go',
  sh: 'shell', bash: 'shell', zsh: 'shell',
  yml: 'yaml', yaml: 'yaml',
  toml: 'ini', xml: 'xml', sql: 'sql', graphql: 'graphql',
  dockerfile: 'dockerfile', c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp',
  java: 'java', kt: 'kotlin', swift: 'swift', rb: 'ruby',
  php: 'php', r: 'r', lua: 'lua', pl: 'perl',
  ini: 'ini', conf: 'ini', cfg: 'ini',
  svg: 'xml',
}

export function getLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || ''
  const basename = filePath.split('/').pop()?.toLowerCase() || ''
  if (basename === 'dockerfile') return 'dockerfile'
  if (basename === 'makefile') return 'makefile'
  return EXT_TO_LANG[ext] || 'plaintext'
}

export { monaco }
