import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'http'
import { createReadStream, statSync } from 'fs'
import { join, extname } from 'path'
import { BrowserWindow } from 'electron'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
  '.txt': 'text/plain',
  '.xml': 'text/xml',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
}

let nextId = 1

interface ActiveServer {
  server: Server
  rootDir: string
  port: number
}

export class FileServerManager {
  private servers = new Map<string, ActiveServer>()
  private window: BrowserWindow | null = null

  setWindow(window: BrowserWindow): void {
    this.window = window
  }

  async startServer(rootDir: string): Promise<{ port: number; serverId: string }> {
    const serverId = `file-server-${nextId++}`

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      this.handleRequest(rootDir, req, res)
    })

    return new Promise((resolve, reject) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        if (!addr || typeof addr === 'string') {
          server.close()
          reject(new Error('Failed to get server address'))
          return
        }
        const port = addr.port
        this.servers.set(serverId, { server, rootDir, port })
        console.log(`[FileServer] Started ${serverId} serving ${rootDir} on port ${port}`)
        resolve({ port, serverId })
      })

      server.on('error', (err) => {
        console.error(`[FileServer] Failed to start ${serverId}:`, err)
        reject(err)
      })
    })
  }

  stopServer(serverId: string): void {
    const entry = this.servers.get(serverId)
    if (entry) {
      entry.server.close()
      this.servers.delete(serverId)
      console.log(`[FileServer] Stopped ${serverId}`)
    }
  }

  stopAll(): void {
    for (const [id, entry] of this.servers) {
      entry.server.close()
      console.log(`[FileServer] Stopped ${id}`)
    }
    this.servers.clear()
  }

  private handleRequest(rootDir: string, req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url || '/', `http://localhost`)
    let pathname = decodeURIComponent(url.pathname)

    // Default to index.html for directory requests
    if (pathname.endsWith('/')) {
      pathname += 'index.html'
    }

    // Resolve the file path and prevent directory traversal
    const filePath = join(rootDir, pathname)
    if (!filePath.startsWith(rootDir)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' })
      res.end('Forbidden')
      return
    }

    try {
      const stat = statSync(filePath)
      if (stat.isDirectory()) {
        // Try index.html inside directory
        const indexPath = join(filePath, 'index.html')
        try {
          statSync(indexPath)
          this.serveFile(indexPath, res)
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain' })
          res.end('Not Found')
        }
        return
      }
      this.serveFile(filePath, res)
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('Not Found')
    }
  }

  private serveFile(filePath: string, res: ServerResponse): void {
    const ext = extname(filePath).toLowerCase()
    const contentType = MIME_TYPES[ext] || 'application/octet-stream'

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    })

    const stream = createReadStream(filePath)
    stream.pipe(res)
    stream.on('error', () => {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      res.end('Internal Server Error')
    })
  }
}
