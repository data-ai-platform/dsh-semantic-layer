/**
 * Per-Session semantic library binding.
 *
 * A user picks a library from the composer toolbar; the choice is stored by
 * Session id in `bindings.json` beside the knowledge file. The Host reads it
 * on every prompt assembly, so changing the picker changes the very next model
 * step without editing the Session log. The binding is a user preference, not
 * model memory: clearing it never touches semantic knowledge.
 */
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { SemanticError } from './store.js'

const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/

export function assertSessionId(sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID_PATTERN.test(sessionId)) {
    throw new SemanticError('INVALID_INPUT', '会话标识格式无效')
  }
  return sessionId
}

export function createBindingStore(filePath) {
  let cache = null
  let loading = null
  let queue = Promise.resolve()

  async function load() {
    if (cache) return cache
    if (!loading) {
      loading = (async () => {
        let raw
        try {
          raw = await readFile(filePath, 'utf8')
        } catch (error) {
          if (error && error.code === 'ENOENT') { cache = { version: 1, bindings: {} }; return cache }
          throw error
        }
        let data
        try { data = JSON.parse(raw) } catch { throw new SemanticError('CORRUPT', '会话语义库绑定文件不是有效的 JSON') }
        if (data === null || typeof data !== 'object' || data.version !== 1 || data.bindings === null || typeof data.bindings !== 'object' || Array.isArray(data.bindings)) {
          throw new SemanticError('CORRUPT', '会话语义库绑定文件结构不符合 version 1')
        }
        for (const [sessionId, libraryId] of Object.entries(data.bindings)) {
          if (!SESSION_ID_PATTERN.test(sessionId) || typeof libraryId !== 'string' || libraryId === '') {
            throw new SemanticError('CORRUPT', '会话语义库绑定文件包含无法识别的记录')
          }
        }
        cache = data
        return cache
      })().catch((error) => { loading = null; throw error })
    }
    return loading
  }

  const locked = (task) => {
    const run = queue.then(task, task)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  async function persist(data) {
    await mkdir(dirname(filePath), { recursive: true })
    const temp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    const handle = await open(temp, 'w', 0o600)
    try {
      await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8')
      await handle.sync()
      await handle.close()
      await rename(temp, filePath)
    } catch (error) {
      try { await handle.close() } catch { /* already closed */ }
      await unlink(temp).catch(() => {})
      throw error
    }
  }

  return {
    async get(sessionId) {
      assertSessionId(sessionId)
      const data = await load()
      return typeof data.bindings[sessionId] === 'string' ? data.bindings[sessionId] : null
    },

    async set(sessionId, libraryId) {
      assertSessionId(sessionId)
      if (libraryId !== null && libraryId !== undefined && (typeof libraryId !== 'string' || libraryId.length > 120)) {
        throw new SemanticError('INVALID_INPUT', '语义库标识格式无效')
      }
      return locked(async () => {
        const data = await load()
        const next = structuredClone(data)
        if (libraryId) next.bindings[sessionId] = libraryId
        else delete next.bindings[sessionId]
        await persist(next)
        cache = next
        return libraryId || null
      })
    },

    /** Drop every Session binding that points at a deleted library. */
    async clearLibrary(libraryId) {
      return locked(async () => {
        const data = await load()
        const next = structuredClone(data)
        let changed = false
        for (const [sessionId, bound] of Object.entries(next.bindings)) {
          if (bound === libraryId) { delete next.bindings[sessionId]; changed = true }
        }
        if (changed) { await persist(next); cache = next }
        return changed
      })
    },
  }
}

export { SESSION_ID_PATTERN }
