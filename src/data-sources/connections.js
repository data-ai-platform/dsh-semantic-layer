/**
 * Database connection lifecycle: metadata lives in the semantic store, while
 * passwords are kept in DSH's own credential store under
 * `semantic-layer/<connectionId>`. HTTP routes, agent tools and the SQL
 * console all call this one service.
 */
import { SemanticError, CLOUD_IDENTITY_KINDS, WAREHOUSE_KINDS, isImportableColumnName } from '../semantic/store.js'
import { guardReadOnlySql, QueryRejectedError } from './sql-guard.js'
import { DatabaseError, executeSql, listDatabaseColumns, listDatabaseTables, sampleDatabaseColumnExamples, testDatabaseConnection } from './db-connections.js'
import { importError, importFileSnapshot, removeSnapshot } from './file-import/file-import.js'

export const CREDENTIAL_SCOPE = 'semantic-layer'
export const SECRET_KIND = 'api-key'

function publicConnection(connection, hasPassword) {
  return { ...connection, hasPassword }
}

function attach(error, key, value) {
  error[key] = value
  return error
}

function fromDatabaseError(error) {
  if (error instanceof DatabaseError) {
    const mapped = new SemanticError(error.code || 'DB_UNAVAILABLE', error.message)
    return attach(mapped, 'detail', error.detail || error.message)
  }
  return error
}

/**
 * @param {{ store: ReturnType<import('../semantic/store.js').createStore>, credentials?: any, baseDir?: string, timeouts?: {connectTimeoutMs?: number, queryTimeoutMs?: number} }} options
 */
export function createConnectionService({ store, credentials, baseDir, timeouts = {} }) {
  const credentialKey = id => `${CREDENTIAL_SCOPE}/${id}`
  const hasCredentials = Boolean(credentials && typeof credentials.readRecord === 'function' && typeof credentials.modifyRecord === 'function')
  let importing = false

  // Only the owner's file picker grants access; callers provide bytes, never a host path.
  async function importFile(libraryId, input) {
    if (importing) throw importError('IMPORT_BUSY')
    importing = true
    try { return await importFileSnapshot({ ...input, store, baseDir, libraryId }) }
    finally { importing = false }
  }

  async function readPassword(connectionId) {
    if (!hasCredentials) return undefined
    const record = await credentials.readRecord(credentialKey(connectionId))
    if (record && record.kind === SECRET_KIND && typeof record.key === 'string' && record.key !== '') return record.key
    return undefined
  }

  async function writePassword(connectionId, value) {
    if (!hasCredentials) throw new SemanticError('NO_CREDENTIALS', '当前 DSH 未提供凭证服务，无法保存数据库密码')
    if (value === null) {
      await credentials.deleteRecord(credentialKey(connectionId))
      return false
    }
    if (typeof value !== 'string') throw new SemanticError('INVALID_INPUT', '数据库密码必须是文本')
    if (value.length > 2048) throw new SemanticError('INVALID_INPUT', '数据库密码不能超过 2048 个字符')
    if (value === '') {
      await credentials.deleteRecord(credentialKey(connectionId))
      return false
    }
    await credentials.modifyRecord(credentialKey(connectionId), async () => ({ kind: SECRET_KIND, key: value }))
    return true
  }

  async function listConnections() {
    const connections = await store.listConnections()
    return Promise.all(connections.map(async connection => publicConnection(connection, Boolean(await readPassword(connection.id)))))
  }

  async function getConnection(connectionId) {
    const connection = await store.getConnection(connectionId)
    return publicConnection(connection, Boolean(await readPassword(connection.id)))
  }

  async function createConnection(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new SemanticError('INVALID_INPUT', '连接配置必须是对象')
    const { password, hasPassword: _ignored, ...metadata } = input
    if (CLOUD_IDENTITY_KINDS.includes(metadata.kind) && password !== undefined) throw new SemanticError('INVALID_INPUT', '此云服务使用宿主运行环境的云身份，不接收密码或访问密钥')
    if (['motherduck', ...WAREHOUSE_KINDS].includes(metadata.kind) && (typeof password !== 'string' || !password.trim())) throw new SemanticError('INVALID_INPUT', '需要只读访问令牌')
    if (metadata.kind === 'mssql' && (typeof password !== 'string' || !password || password.length > 128 || password.includes('\0'))) throw new SemanticError('INVALID_INPUT', 'SQL Server 需要有效的 SQL 登录密码（最多 128 个字符）')
    if (password !== undefined && password !== null && typeof password !== 'string') throw new SemanticError('INVALID_INPUT', '数据库密码必须是文本')
    if (typeof password === 'string' && password !== '' && !hasCredentials) throw new SemanticError('NO_CREDENTIALS', '当前 DSH 未提供凭证服务，无法保存数据库密码')
    const created = await store.createConnection(metadata)
    try {
      if (typeof password === 'string' && password !== '') {
        await writePassword(created.id, password)
        await store.updateConnection(created.id, { hasPassword: true })
      }
      return getConnection(created.id)
    } catch (error) {
      await store.deleteConnection(created.id).catch(() => {})
      if (typeof password === 'string' && password !== '' && hasCredentials) {
        try { await credentials.deleteRecord(credentialKey(created.id)) } catch { /* best-effort cleanup */ }
      }
      throw error
    }
  }

  async function updateConnection(connectionId, patch) {
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) throw new SemanticError('INVALID_INPUT', '连接修改必须是对象')
    const { password, hasPassword: _ignored, ...metadata } = patch
    const current = await store.getConnection(connectionId)
    if (current.sourceFile && password !== undefined) throw new SemanticError('INVALID_INPUT', '文件快照不使用数据库密码')
    if (CLOUD_IDENTITY_KINDS.includes(current.kind) && password !== undefined) throw new SemanticError('INVALID_INPUT', '此云服务使用宿主运行环境的云身份，不接收密码或访问密钥')
    if (password !== undefined && password !== null && typeof password !== 'string') throw new SemanticError('INVALID_INPUT', '数据库密码必须是文本')
    if (typeof password === 'string' && password.length > 2048) throw new SemanticError('INVALID_INPUT', '数据库密码不能超过 2048 个字符')
    if (typeof password === 'string' && password !== '' && !hasCredentials) throw new SemanticError('NO_CREDENTIALS', '当前 DSH 未提供凭证服务，无法保存数据库密码')
    if (['motherduck', ...WAREHOUSE_KINDS].includes(current.kind) && (password === undefined ? !(await readPassword(connectionId)) : typeof password !== 'string' || !password.trim())) {
      throw new SemanticError('INVALID_INPUT', '需要只读访问令牌')
    }
    if (current.kind === 'mssql' && password !== undefined && (typeof password !== 'string' || !password || password.length > 128 || password.includes('\0'))) {
      throw new SemanticError('INVALID_INPUT', 'SQL Server 需要有效的 SQL 登录密码（最多 128 个字符）')
    }
    const updated = await store.updateConnection(connectionId, metadata)
    if (password !== undefined) {
      let present
      try {
        present = await writePassword(connectionId, password === null ? null : password)
      } catch (error) {
        // Keep the metadata flag consistent with the store if the secret write fails.
        await store.updateConnection(connectionId, { hasPassword: updated.hasPassword }).catch(() => {})
        throw error
      }
      await store.updateConnection(connectionId, { hasPassword: present })
    }
    return getConnection(connectionId)
  }

  async function deleteConnection(connectionId) {
    const existing = await store.getConnection(connectionId)
    const result = await store.deleteConnection(connectionId)
    if (existing.sourceFile) await removeSnapshot(baseDir, existing.filePath)
    else if (hasCredentials) await credentials.deleteRecord(credentialKey(existing.id))
    return result
  }

  async function testConnection(connectionId) {
    const connection = await store.getConnection(connectionId)
    const password = CLOUD_IDENTITY_KINDS.includes(connection.kind) ? undefined : await readPassword(connectionId)
    const result = await testDatabaseConnection(connection, password, { baseDir, ...timeouts })
    const updated = await store.recordConnectionTest(connectionId, result.ok ? 'ok' : 'error', result.message)
    return { result, connection: publicConnection(updated, Boolean(password)) }
  }

  async function executeQuery({ connectionId, sql, maxRows }) {
    if (typeof connectionId !== 'string' || connectionId.trim() === '') throw new SemanticError('INVALID_INPUT', '需要 connectionId（数据库连接 id）')
    const connection = await store.getConnection(connectionId.trim())
    let limit = 100
    if (maxRows !== undefined) {
      const number = Number(maxRows)
      if (!Number.isInteger(number) || number < 1 || number > 500) throw new SemanticError('INVALID_INPUT', 'maxRows 必须是 1 到 500 之间的整数')
      limit = number
    }
    let guarded
    try {
      guarded = guardReadOnlySql(sql, { maxRows: limit, dialect: connection.kind })
    } catch (error) {
      if (error instanceof QueryRejectedError) {
        const mapped = new SemanticError('QUERY_REJECTED', '只允许执行单条只读 SELECT 查询')
        attach(mapped, 'reason', error.reason)
        throw mapped
      }
      throw error
    }
    const password = CLOUD_IDENTITY_KINDS.includes(connection.kind) ? undefined : await readPassword(connection.id)
    const started = Date.now()
    let result
    try {
      result = await executeSql(connection, password, guarded.wrapped, { baseDir, ...timeouts, maxRows: limit + 1 })
    } catch (error) {
      throw fromDatabaseError(error)
    }
    const durationMs = Date.now() - started
    const truncated = result.truncated === true || result.rows.length > limit
    const rows = result.rows.slice(0, limit)
    return {
      connection: { id: connection.id, name: connection.name, kind: connection.kind, database: connection.database },
      columns: result.columns,
      rows,
      rowCount: rows.length,
      limit,
      truncated,
      durationMs,
      sql: guarded.sql,
    }
  }

  async function listTables(connectionId) {
    if (typeof connectionId !== 'string' || connectionId.trim() === '') throw new SemanticError('INVALID_INPUT', '需要数据库连接 id')
    const connection = await store.getConnection(connectionId.trim())
    const password = CLOUD_IDENTITY_KINDS.includes(connection.kind) ? undefined : await readPassword(connection.id)
    let tables
    try {
      tables = await listDatabaseTables(connection, password, { baseDir, ...timeouts })
    } catch (error) {
      throw fromDatabaseError(error)
    }
    return {
      connection: { id: connection.id, name: connection.name, kind: connection.kind, database: connection.database },
      tables,
      count: tables.length,
    }
  }

  async function readTableColumns(libId, tableId, sampleExamples = false) {
    const source = await store.getTableSource(libId, tableId, { includeExampleNames: sampleExamples })
    const { connection } = source
    const password = connection.kind === 'sqlite' || CLOUD_IDENTITY_KINDS.includes(connection.kind) ? undefined : await readPassword(connection.id)
    let columns
    try {
      columns = await listDatabaseColumns(connection, password, source, { baseDir, ...timeouts, forSampling: sampleExamples })
    } catch (error) {
      throw fromDatabaseError(error)
    }
    if (columns.length === 0) throw new SemanticError('NOT_FOUND', '没有找到可读取的物理字段，请检查表名和数据库权限')
    return { source, password, columns }
  }

  async function listTableColumns(libId, tableId) {
    const { columns } = await readTableColumns(libId, tableId)
    return { columns }
  }

  async function syncTableColumns(libId, tableId, { sampleExamples = false } = {}) {
    const { source, password, columns } = await readTableColumns(libId, tableId, sampleExamples)
    let examples
    if (sampleExamples) {
      const alreadyPresent = new Set(source.fieldsWithExamples)
      const seen = new Set()
      const candidates = columns.filter(({ name }) => {
        const key = name.toLowerCase()
        if (!isImportableColumnName(name) || seen.has(key)) return false
        seen.add(key)
        return !alreadyPresent.has(key)
      })
      try {
        examples = await sampleDatabaseColumnExamples(source.connection, password, source, candidates, { baseDir, ...timeouts })
      } catch (error) {
        throw fromDatabaseError(error)
      }
    }
    if (source.connection.kind !== 'sqlite' && !CLOUD_IDENTITY_KINDS.includes(source.connection.kind) && await readPassword(source.connection.id) !== password) {
      throw new SemanticError('SOURCE_CHANGED', '数据库连接凭证已更改，请重新读取字段')
    }
    return store.appendTableColumns(libId, tableId, source, columns, examples)
  }

  return { listConnections, getConnection, createConnection, updateConnection, deleteConnection, testConnection, executeQuery, listTables, listTableColumns, syncTableColumns, readPassword, importFile }
}

export { publicConnection }
