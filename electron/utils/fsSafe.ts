import fs from 'node:fs'
import path from 'node:path'

export function isExistingFile(filePath: unknown): filePath is string {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return false
  try {
    return fs.statSync(filePath).isFile()
  } catch {
    return false
  }
}

/** Keep the completed video intact if thumbnail replacement fails or spans volumes. */
export function replaceFileFromTempSync(sourcePath: string, destinationPath: string): void {
  try {
    fs.renameSync(sourcePath, destinationPath)
    return
  } catch (error) {
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'EXDEV') throw error
  }

  const stagingDir = fs.mkdtempSync(path.join(path.dirname(destinationPath), '.loopmate-thumbnail-'))
  try {
    const stagedPath = path.join(stagingDir, path.basename(destinationPath))
    fs.copyFileSync(sourcePath, stagedPath)
    // Both paths are on the destination volume. Do not delete the original first.
    fs.renameSync(stagedPath, destinationPath)
  } finally {
    safeRmSync(stagingDir, { recursive: true })
  }
}

export type SafeRmOptions = {
  recursive?: boolean
  maxRetries?: number
  retryDelayMs?: number
}

const DEFAULT_MAX_RETRIES = 6
const DEFAULT_RETRY_DELAY_MS = 150

/**
 * Windows frequently throws EBUSY/EPERM when antivirus/indexers still hold a handle.
 * Node's fs.rm{Sync} supports built-in retry options; we standardize on those.
 */
export function safeRmSync(targetPath: string, options: SafeRmOptions = {}): void {
  const { recursive = false, maxRetries = DEFAULT_MAX_RETRIES, retryDelayMs = DEFAULT_RETRY_DELAY_MS } = options
  try {
    fs.rmSync(targetPath, {
      force: true,
      recursive,
      maxRetries,
      retryDelay: retryDelayMs
    })
  } catch {
    // Best-effort cleanup. Ignore all errors (including ENOENT).
  }
}

export async function safeRm(targetPath: string, options: SafeRmOptions = {}): Promise<void> {
  const { recursive = false, maxRetries = DEFAULT_MAX_RETRIES, retryDelayMs = DEFAULT_RETRY_DELAY_MS } = options
  try {
    await fs.promises.rm(targetPath, {
      force: true,
      recursive,
      maxRetries,
      retryDelay: retryDelayMs
    })
  } catch {
    // Best-effort cleanup. Ignore all errors (including ENOENT).
  }
}




/** Publish a finished staged file without overwriting an existing destination. */
export async function publishNewFile(source: string, destination: string): Promise<void> {
  try {
    await fs.promises.link(source, destination)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    // Some filesystems (e.g. exFAT) do not support hard links.
    if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(code || '')) throw error
    await fs.promises.copyFile(source, destination, fs.constants.COPYFILE_EXCL)
  }
}
