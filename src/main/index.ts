import { app, BrowserWindow, shell, nativeTheme } from 'electron'
import { join } from 'path'
import { readFileSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc-handlers'
import { loadSettingsSync } from './settings-manager'

// Theme background colors for BrowserWindow — must match theme-engine.ts
const THEME_BACKGROUNDS: Record<string, { bg: string; type: 'dark' | 'light' }> = {
  'Orbiter Dark': { bg: '#1a1a2e', type: 'dark' },
  'Orbiter Light': { bg: '#f5f5f7', type: 'light' },
  'Orbiter High Contrast': { bg: '#000000', type: 'dark' },
  'Orbiter Dark (Colorblind)': { bg: '#1a1a2e', type: 'dark' },
  'Orbiter Light (Colorblind)': { bg: '#f5f5f7', type: 'light' },
}

function getStartupTheme(): { bg: string; type: 'dark' | 'light' } {
  const settings = loadSettingsSync()
  let themeName = settings.appearance.theme

  // Handle 'system' preference
  if (themeName === 'system') {
    // nativeTheme.shouldUseDarkColors is available before app.whenReady()
    themeName = nativeTheme.shouldUseDarkColors ? 'Orbiter Dark' : 'Orbiter Light'
  }

  if (THEME_BACKGROUNDS[themeName]) {
    return THEME_BACKGROUNDS[themeName]
  }
  return THEME_BACKGROUNDS['Orbiter Dark']
}

function createWindow(): BrowserWindow {
  const startupTheme = getStartupTheme()
  nativeTheme.themeSource = startupTheme.type

  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: 'Claude Orbiter',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      webviewTag: true,
    },
    backgroundColor: startupTheme.bg,
    show: false
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const currentUrl = mainWindow.webContents.getURL()
    if (url !== currentUrl) {
      event.preventDefault()
      shell.openExternal(url)
    }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.claude-orbiter')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const mainWindow = createWindow()
  registerIpcHandlers(mainWindow)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const w = createWindow()
      registerIpcHandlers(w)
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
