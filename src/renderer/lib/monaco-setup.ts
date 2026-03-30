import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
    return new editorWorker()
  }
}

monaco.editor.defineTheme('orbiter-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '666680' },
    { token: 'keyword', foreground: 'c678dd' },
    { token: 'string', foreground: '4ecca3' },
    { token: 'number', foreground: 'f0c040' },
    { token: 'type', foreground: '4a9eff' },
  ],
  colors: {
    'editor.background': '#1a1a2e',
    'editor.foreground': '#e0e0e0',
    'editor.lineHighlightBackground': '#16213e',
    'editor.selectionBackground': '#e9456030',
    'editorCursor.foreground': '#e94560',
    'editorLineNumber.foreground': '#666680',
    'editorLineNumber.activeForeground': '#e0e0e0',
    'editorGutter.background': '#1a1a2e',
    'editorWidget.background': '#16213e',
    'editorWidget.border': '#ffffff1a',
    'input.background': '#0f3460',
    'input.border': '#ffffff1a',
    'input.foreground': '#e0e0e0',
    'list.activeSelectionBackground': '#e9456030',
    'list.hoverBackground': '#ffffff0d',
  }
})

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
