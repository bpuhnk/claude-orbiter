import { PathRestrictions, type SandboxMode, type PathRestrictionConfig } from './path-restrictions'

/**
 * Sandbox manager for an SDK engine instance.
 * Currently implements path restrictions only.
 * OS-level sandboxing (Linux namespaces, macOS sandbox-exec) is a future enhancement.
 */
export class SandboxManager {
  private pathRestrictions: PathRestrictions

  constructor(config: PathRestrictionConfig) {
    this.pathRestrictions = new PathRestrictions(config)
  }

  /** Check if a file read is allowed */
  checkRead(filePath: string): { allowed: boolean; reason?: string } {
    return this.pathRestrictions.checkRead(filePath)
  }

  /** Check if a file write is allowed */
  checkWrite(filePath: string): { allowed: boolean; reason?: string } {
    return this.pathRestrictions.checkWrite(filePath)
  }

  /** Check if a working directory is allowed */
  checkCwd(cwd: string): { allowed: boolean; reason?: string } {
    return this.pathRestrictions.checkCwd(cwd)
  }

  getMode(): SandboxMode {
    return this.pathRestrictions.getMode()
  }
}

export type { SandboxMode, PathRestrictionConfig }
