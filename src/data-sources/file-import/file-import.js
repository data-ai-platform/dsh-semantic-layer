import { randomUUID } from 'node:crypto'
import { mkdir, open, unlink } from 'node:fs/promises'
import { basename, extname, join, posix } from 'node:path'
import { Worker } from 'node:worker_threads'
import { LIMITS, SemanticError } from '../../semantic/store.js'

export const MAX_FILE_BYTES = 10 * 1024 * 1024
const IMPORT_DIR = 'file-imports'
const MANAGED_PATH = /^file-imports\/[a-f0-9-]{36}\.sqlite$/

export function importError(reason) {
  const error = new SemanticError('IMPORT_INVALID', '无法导入此文件')
  error.reason = reason
  return error
}

export async function removeSnapshot(baseDir, path) {
  if (!MANAGED_PATH.test(path)) throw new Error('Invalid managed snapshot path')
  await unlink(join(baseDir, path)).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
}

async function buildSnapshot(path, data, options) {
  const worker = new Worker(new URL('./file-import-worker.js', import.meta.url), {
    workerData: { path, data, ...options },
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 192 },
  })
  let timer
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(importError('IMPORT_TIMEOUT')), 30000)
      worker.once('message', result => {
        if (result.reason) reject(importError(result.reason))
        else if (result.failure) reject(new Error('Could not write imported SQLite snapshot'))
        else resolve(result.tables)
      })
      worker.once('error', error => reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? importError('IMPORT_LIMIT') : error))
      worker.once('exit', () => reject(new Error('Import worker exited before returning a result')))
    })
  } finally {
    clearTimeout(timer)
    await worker.terminate()
  }
}

export async function importFileSnapshot({ store, baseDir, libraryId, fileName, connectionName, data }) {
  if (!Buffer.isBuffer(data) || data.length === 0) throw importError('EMPTY_FILE')
  if (data.length > MAX_FILE_BYTES) throw new SemanticError('PAYLOAD_TOO_LARGE', '文件不能超过 10 MiB')
  if (typeof fileName !== 'string' || fileName !== basename(fileName) || fileName.length > 255 || /[\\/\x00-\x1f\x7f]/.test(fileName)) {
    throw importError('UNSUPPORTED_FORMAT')
  }
  const extension = extname(fileName).toLowerCase()
  if (!['.csv', '.xlsx'].includes(extension)) throw importError('UNSUPPORTED_FORMAT')
  const stem = fileName.slice(0, -extension.length)
  const name = connectionName?.trim() || stem.trim().slice(0, LIMITS.connectionName) || 'Imported file'
  if (name.length > LIMITS.connectionName || /[\x00-\x1f\x7f]/.test(name)) throw new SemanticError('INVALID_INPUT', '数据源名称无效')
  const library = await store.getLibrary(libraryId)
  const filePath = posix.join(IMPORT_DIR, `${randomUUID()}.sqlite`)
  await mkdir(join(baseDir, IMPORT_DIR), { recursive: true, mode: 0o700 })
  const handle = await open(join(baseDir, filePath), 'wx', 0o600)
  try {
    await handle.close()
    const tables = await buildSnapshot(join(baseDir, filePath), data, {
      extension, stem, namespace: name, usedNames: library.tables.map(table => table.tableName),
    })
    return await store.registerFileImport(library.id, { name, filePath, sourceFile: fileName, tables })
  } catch (error) {
    await removeSnapshot(baseDir, filePath).catch(() => {})
    throw error
  }
}
