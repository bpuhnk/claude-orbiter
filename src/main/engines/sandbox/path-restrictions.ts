import { resolve, relative } from 'path'
import { homedir, tmpdir } from 'os'

export type SandboxMode = 'disabled' | 'permissive' | 'strict'

export interface PathRestrictionConfig {
  mode: SandboxMode
  projectRoot: string
  additionalAllowRead?: string[]
  additionalAllowWrite?: string[]
}

interface PathCheckResult {
  allowed: boolean
  reason?: string
}

/**
 * Cross-platform path restrictions for tool execution.
 * Checks whether a file path is allowed for read or write operations.
 */
export class PathRestrictions {
  private config: PathRestrictionConfig

  private readAllowList: string[]
  private writeAllowList: string[]

  constructor(config: PathRestrictionConfig) {
    this.config = config

    const home = homedir()
    const temp = tmpdir()
    const projectRoot = resolve(config.projectRoot)

    if (config.mode === 'strict') {
      this.readAllowList = [
        projectRoot,
        temp,
        ...(config.additionalAllowRead || []),
      ]
      this.writeAllowList = [
        projectRoot,
        temp,
        ...(config.additionalAllowWrite || []),
      ]
    } else {
      // permissive
      this.readAllowList = [
        projectRoot,
        home,
        temp,
        '/usr',
        '/etc',
        '/opt',
        ...(config.additionalAllowRead || []),
      ]
      this.writeAllowList = [
        projectRoot,
        temp,
        ...(config.additionalAllowWrite || []),
      ]
    }
  }

  /** Check if a path is allowed for reading */
  checkRead(filePath: string): PathCheckResult {
    if (this.config.mode === 'disabled') {
      return { allowed: true }
    }

    const resolved = resolve(filePath)

    for (const allowed of this.readAllowList) {
      if (resolved.startsWith(resolve(allowed))) {
        return { allowed: true }
      }
    }

    return {
      allowed: false,
      reason: `Read access denied: ${filePath} is outside allowed paths (mode: ${this.config.mode})`,
    }
  }

  /** Check if a path is allowed for writing */
  checkWrite(filePath: string): PathCheckResult {
    if (this.config.mode === 'disabled') {
      return { allowed: true }
    }

    const resolved = resolve(filePath)

    for (const allowed of this.writeAllowList) {
      if (resolved.startsWith(resolve(allowed))) {
        return { allowed: true }
      }
    }

    return {
      allowed: false,
      reason: `Write access denied: ${filePath} is outside allowed paths (mode: ${this.config.mode})`,
    }
  }

  /** Check if a command's working directory is allowed */
  checkCwd(cwd: string): PathCheckResult {
    return this.checkRead(cwd)
  }

  getMode(): SandboxMode {
    return this.config.mode
  }
}
