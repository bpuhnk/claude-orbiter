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
  // Web languages
  ts: 'typescript', tsx: 'typescriptreact',
  js: 'javascript', jsx: 'javascriptreact',
  json: 'json', html: 'html', css: 'css', scss: 'scss', less: 'less',
  md: 'markdown', mdx: 'mdx',
  // Scripting
  py: 'python', rb: 'ruby', php: 'php', pl: 'perl', lua: 'lua', r: 'r',
  sh: 'shell', bash: 'shell', zsh: 'shell',
  coffee: 'coffee',
  tcl: 'tcl',
  // Systems
  c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp', cc: 'cpp', cxx: 'cpp',
  rs: 'rust', go: 'go', swift: 'swift',
  m: 'objective-c', mm: 'objective-c',
  // JVM
  java: 'java', kt: 'kotlin', scala: 'scala',
  // .NET
  cs: 'csharp', fs: 'fsharp', fsx: 'fsharp', vb: 'vb',
  // Functional
  clj: 'clojure', cljs: 'clojure', cljc: 'clojure',
  ex: 'elixir', exs: 'elixir',
  jl: 'julia',
  scm: 'scheme', ss: 'scheme',
  // Data / config
  xml: 'xml', svg: 'xml', xsl: 'xml', xslt: 'xml',
  yml: 'yaml', yaml: 'yaml',
  ini: 'ini', conf: 'ini', cfg: 'ini', toml: 'ini',
  graphql: 'graphql', gql: 'graphql',
  proto: 'protobuf',
  // SQL variants
  sql: 'sql', pgsql: 'pgsql', mysql: 'mysql',
  // Infrastructure / DevOps
  dockerfile: 'dockerfile',
  tf: 'hcl', hcl: 'hcl', tfvars: 'hcl',
  bicep: 'bicep',
  ps1: 'powershell', psm1: 'powershell', psd1: 'powershell',
  bat: 'bat', cmd: 'bat',
  // Markup / templating
  pug: 'pug', jade: 'pug',
  hbs: 'handlebars',
  twig: 'twig',
  liquid: 'liquid',
  rst: 'restructuredtext',
  // Other
  dart: 'dart',
  sol: 'solidity',
  pas: 'pascal', pp: 'pascal',
  abap: 'abap',
  apex: 'apex', cls: 'apex',
  ecl: 'ecl',
  pq: 'powerquery', pqm: 'powerquery',
  sb: 'sb',
  st: 'st',
  sv: 'systemverilog', svh: 'systemverilog',
  wgsl: 'wgsl',
  qs: 'qsharp',
  razor: 'razor', cshtml: 'razor',
  redis: 'redis',
  sparql: 'sparql', rq: 'sparql',
  azcli: 'azcli',
}

export function getLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || ''
  const basename = filePath.split('/').pop()?.toLowerCase() || ''
  if (basename === 'dockerfile') return 'dockerfile'
  if (basename === 'makefile') return 'makefile'
  return EXT_TO_LANG[ext] || 'plaintext'
}

export { monaco }
