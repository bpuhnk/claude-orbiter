export type TemplateId = 'empty' | 'nodejs' | 'typescript' | 'python' | 'react'
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'

export interface TemplateFile {
  path: string
  content: string
}

export interface QuickCommandDef {
  name: string
  command: (pm: PackageManager) => string
}

export interface ProjectTemplate {
  id: TemplateId
  label: string
  showPackageManager: boolean
  files: (pm: PackageManager) => TemplateFile[]
  commands: QuickCommandDef[]
}

// ─── Package manager helpers ───

function runCmd(pm: PackageManager, script: string): string {
  if (pm === 'npm') return `npm run ${script}`
  if (pm === 'pnpm') return `pnpm ${script}`
  if (pm === 'yarn') return `yarn ${script}`
  return `bun run ${script}`
}

function installCmd(pm: PackageManager): string {
  return `${pm} install`
}

function testCmd(pm: PackageManager): string {
  if (pm === 'npm') return 'npm test'
  if (pm === 'pnpm') return 'pnpm test'
  if (pm === 'yarn') return 'yarn test'
  return 'bun test'
}

// ─── Shared .gitignore content ───

const NODE_GITIGNORE = `node_modules/
dist/
.env
.DS_Store
*.log
`

const PYTHON_GITIGNORE = `__pycache__/
*.pyc
.env
.venv/
dist/
*.egg-info/
.DS_Store
`

// ─── Templates ───

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'empty',
    label: 'Empty',
    showPackageManager: false,
    files: () => [],
    commands: [],
  },

  {
    id: 'nodejs',
    label: 'Node.js',
    showPackageManager: true,
    files: () => [
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'my-app',
          version: '1.0.0',
          type: 'module',
          scripts: {
            dev: 'node --watch index.js',
            build: 'echo "No build step configured"',
            test: 'node --test',
          },
        }, null, 2) + '\n',
      },
      {
        path: 'index.js',
        content: `console.log('Hello from Node.js!')\n`,
      },
      {
        path: '.gitignore',
        content: NODE_GITIGNORE,
      },
    ],
    commands: [
      { name: 'install', command: installCmd },
      { name: 'dev', command: (pm) => runCmd(pm, 'dev') },
      { name: 'build', command: (pm) => runCmd(pm, 'build') },
      { name: 'test', command: testCmd },
    ],
  },

  {
    id: 'typescript',
    label: 'TypeScript',
    showPackageManager: true,
    files: () => [
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'my-app',
          version: '1.0.0',
          type: 'module',
          scripts: {
            dev: 'tsx --watch src/index.ts',
            build: 'tsc',
            test: 'node --test',
          },
          devDependencies: {
            typescript: '^5.8',
            tsx: '^4',
          },
        }, null, 2) + '\n',
      },
      {
        path: 'tsconfig.json',
        content: JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            module: 'Node16',
            moduleResolution: 'Node16',
            strict: true,
            esModuleInterop: true,
            outDir: './dist',
            rootDir: './src',
            skipLibCheck: true,
          },
          include: ['src'],
        }, null, 2) + '\n',
      },
      {
        path: 'src/index.ts',
        content: `console.log('Hello from TypeScript!')\n`,
      },
      {
        path: '.gitignore',
        content: NODE_GITIGNORE,
      },
    ],
    commands: [
      { name: 'install', command: installCmd },
      { name: 'dev', command: (pm) => runCmd(pm, 'dev') },
      { name: 'build', command: (pm) => runCmd(pm, 'build') },
      { name: 'test', command: testCmd },
    ],
  },

  {
    id: 'python',
    label: 'Python',
    showPackageManager: false,
    files: () => [
      {
        path: 'pyproject.toml',
        content: `[project]
name = "my-app"
version = "0.1.0"
requires-python = ">=3.10"
dependencies = []

[build-system]
requires = ["setuptools>=61.0"]
build-backend = "setuptools.backends._legacy:_Backend"
`,
      },
      {
        path: 'main.py',
        content: `def main():\n    print("Hello from Python!")\n\nif __name__ == "__main__":\n    main()\n`,
      },
      {
        path: 'requirements.txt',
        content: '',
      },
      {
        path: '.gitignore',
        content: PYTHON_GITIGNORE,
      },
    ],
    commands: [
      { name: 'install', command: () => 'pip install -r requirements.txt' },
      { name: 'run', command: () => 'python main.py' },
      { name: 'test', command: () => 'pytest' },
    ],
  },

  {
    id: 'react',
    label: 'React',
    showPackageManager: true,
    files: () => [
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'my-app',
          version: '1.0.0',
          type: 'module',
          scripts: {
            dev: 'vite',
            build: 'tsc && vite build',
            preview: 'vite preview',
            test: 'echo "No test framework configured"',
          },
          dependencies: {
            react: '^19',
            'react-dom': '^19',
          },
          devDependencies: {
            '@types/react': '^19',
            '@types/react-dom': '^19',
            '@vitejs/plugin-react': '^4',
            typescript: '^5.8',
            vite: '^6',
          },
        }, null, 2) + '\n',
      },
      {
        path: 'tsconfig.json',
        content: JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'bundler',
            jsx: 'react-jsx',
            strict: true,
            esModuleInterop: true,
            skipLibCheck: true,
          },
          include: ['src'],
        }, null, 2) + '\n',
      },
      {
        path: 'vite.config.ts',
        content: `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})
`,
      },
      {
        path: 'index.html',
        content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
      },
      {
        path: 'src/main.tsx',
        content: `import { createRoot } from 'react-dom/client'
import { App } from './App'

createRoot(document.getElementById('root')!).render(<App />)
`,
      },
      {
        path: 'src/App.tsx',
        content: `export function App() {
  return (
    <div>
      <h1>Hello from React!</h1>
    </div>
  )
}
`,
      },
      {
        path: '.gitignore',
        content: NODE_GITIGNORE,
      },
    ],
    commands: [
      { name: 'install', command: installCmd },
      { name: 'dev', command: (pm) => runCmd(pm, 'dev') },
      { name: 'build', command: (pm) => runCmd(pm, 'build') },
      { name: 'test', command: testCmd },
    ],
  },
]

export const PACKAGE_MANAGERS: { value: PackageManager; label: string }[] = [
  { value: 'npm', label: 'npm' },
  { value: 'pnpm', label: 'pnpm' },
  { value: 'yarn', label: 'yarn' },
  { value: 'bun', label: 'bun' },
]
