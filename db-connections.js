/**
 * Database drivers for semantic-layer SQL.
 *
 * Supported kinds: mysql (mysql2/promise), postgres (pg) and sqlite (Node's
 * built-in `node:sqlite`). Every path runs in a read-only mode and wraps the
 * user's statement in a limited derived table. Drivers are imported lazily so
 * bookkeeping and the page still work if a driver is unavailable.
 */
import { Worker } from 'node:worker_threads'
import { access } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

export class DatabaseError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'DatabaseError'
    this.code = code
    this.detail = detail
  }
}

const DEFAULTS = { connectTimeoutMs: 10000, queryTimeoutMs: 15000 }

/** Resolve a SQLite path: absolute as-is; relative paths live under `baseDir`. */
export function resolveSqlitePath(filePath, baseDir) {
  if (filePath === ':memory:') return filePath
  return isAbsolute(filePath) ? filePath : resolve(baseDir, filePath)
}

async function assertReadableFile(filePath) {
  try {
    await access(filePath, fsConstants.R_OK)
  } catch {
    throw new DatabaseError('DB_UNAVAILABLE', '无法读取 SQLite 数据库文件', `文件不存在或不可读：${filePath}`)
  }
}

function normalizeCell(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'bigint') return value >= -9007199254740991n && value <= 9007199254740991n ? Number(value) : value.toString()
  if (value instanceof Date) return value.toISOString()
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) {
    return { $binary: value.toString('base64'), bytes: value.length }
  }
  if (value instanceof Uint8Array) {
    const buffer = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
    return { $binary: buffer.toString('base64'), bytes: value.byteLength }
  }
  if (Array.isArray(value)) return value.map(normalizeCell)
  if (typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = normalizeCell(item)
    return out
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
  return value
}

function normalizeRows(columns, rawRows) {
  return rawRows.map(row => Array.isArray(row) ? row.map(normalizeCell) : columns.map(column => normalizeCell(row?.[column])))
}

let mysqlModule
async function loadMysql() {
  if (!mysqlModule) {
    try {
      const loaded = await import('mysql2/promise')
      mysqlModule = loaded.createConnection ? loaded : (loaded.default ?? loaded)
    } catch (error) {
      throw new DatabaseError('DRIVER_MISSING', 'MySQL 驱动不可用', String(error?.message ?? error))
    }
  }
  return mysqlModule
}

let pgModule
async function loadPg() {
  if (!pgModule) {
    try {
      const loaded = await import('pg')
      pgModule = loaded.Client ? loaded : (loaded.default ?? loaded)
    } catch (error) {
      throw new DatabaseError('DRIVER_MISSING', 'PostgreSQL 驱动不可用', String(error?.message ?? error))
    }
  }
  return pgModule
}

function sslOption(ssl) {
  return ssl ? { rejectUnauthorized: false } : undefined
}

async function withMysql(connection, password, timeoutMs, task) {
  const mysql = await loadMysql()
  let client
  try {
    client = await mysql.createConnection({
      host: connection.host, port: connection.port || 3306, user: connection.user, password: password ?? '',
      database: connection.database, ssl: sslOption(connection.ssl),
      connectTimeout: timeoutMs.connectTimeoutMs, multipleStatements: false,
      dateStrings: true, supportBigNumbers: true, bigNumberStrings: true,
      charset: 'utf8mb4',
    })
  } catch (error) {
    throw new DatabaseError('DB_UNAVAILABLE', '无法连接 MySQL 数据库', String(error?.message ?? error))
  }
  try {
    return await task(client)
  } finally {
    try { client.destroy() } catch { /* already closed */ }
  }
}

async function withPg(connection, password, timeoutMs, task) {
  const pg = await loadPg()
  const client = new pg.Client({
    host: connection.host, port: connection.port || 5432, user: connection.user, password: password ?? '',
    database: connection.database, ssl: sslOption(connection.ssl),
    connectionTimeoutMillis: timeoutMs.connectTimeoutMs,
    statement_timeout: timeoutMs.queryTimeoutMs, query_timeout: timeoutMs.queryTimeoutMs,
    application_name: 'dsh-semantic-layer',
  })
  try {
    await client.connect()
  } catch (error) {
    throw new DatabaseError('DB_UNAVAILABLE', '无法连接 PostgreSQL 数据库', String(error?.message ?? error))
  }
  try {
    return await task(client)
  } finally {
    try { await client.end() } catch { /* already closed */ }
  }
}

/** Test a connection with `SELECT 1`; never throws for a failed connection. */
export async function testDatabaseConnection(connection, password, options = {}) {
  const timeoutMs = { connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs, queryTimeoutMs: options.queryTimeoutMs ?? 5000 }
  const started = Date.now()
  try {
    if (connection.kind === 'sqlite') {
      const filePath = resolveSqlitePath(connection.filePath, options.baseDir)
      await assertReadableFile(filePath)
      const wrapped = 'SELECT 1 AS sl_ok'
      if (options.directSqlite) await runSqliteSync(filePath, wrapped)
      else await runSqliteWorker(filePath, wrapped, 5000)
    } else if (connection.kind === 'mysql') {
      await withMysql(connection, password, timeoutMs, async (client) => {
        await client.query({ sql: 'SELECT 1 AS sl_ok', timeout: timeoutMs.queryTimeoutMs })
      })
    } else if (connection.kind === 'postgres') {
      await withPg(connection, password, timeoutMs, async (client) => {
        await client.query({ text: 'SELECT 1 AS sl_ok', query_timeout: timeoutMs.queryTimeoutMs })
      })
    } else {
      return { ok: false, latencyMs: 0, message: `不支持的数据库类型：${connection.kind}` }
    }
    return { ok: true, latencyMs: Date.now() - started, message: '连接成功' }
  } catch (error) {
    const detail = error instanceof DatabaseError ? (error.detail || error.message) : String(error?.message ?? error)
    return { ok: false, latencyMs: Date.now() - started, message: String(detail).slice(0, 500) }
  }
}

function toDatabaseError(error) {
  if (error instanceof DatabaseError) return error
  const message = String(error?.message ?? error)
  const code = String(error?.code ?? '')
  if (code === 'ETIMEDOUT' || code === 'PROTOCOL_SEQUENCE_TIMEOUT' || /timeout|timed out|canceling statement/i.test(message)) {
    return new DatabaseError('QUERY_TIMEOUT', '查询超时', message)
  }
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EHOSTUNREACH' || code === 'ECONNRESET' || /connect/i.test(message) && /failed|refused|timeout/i.test(message)) {
    return new DatabaseError('DB_UNAVAILABLE', '无法连接数据库', message)
  }
  return new DatabaseError('QUERY_FAILED', 'SQL 执行失败', message)
}

/**
 * List tables and views available to a connection, capped at 2000 entries.
 * Used only by the "pick a table from the connection" helper in the table form.
 *
 * @returns {Promise<Array<{name: string, schema: string, comment: string, type: 'table'|'view'}>>}
 */
export async function listDatabaseTables(connection, password, options = {}) {
  const timeoutMs = { connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs, queryTimeoutMs: options.queryTimeoutMs ?? DEFAULTS.queryTimeoutMs }
  const LIMIT = 2000
  try {
    if (connection.kind === 'sqlite') {
      const filePath = resolveSqlitePath(connection.filePath, options.baseDir)
      await assertReadableFile(filePath)
      const sql = `SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT ${LIMIT}`
      const result = options.directSqlite ? runSqliteSync(filePath, sql) : await runSqliteWorker(filePath, sql, timeoutMs.queryTimeoutMs)
      return result.rows.map(row => ({ name: String(row[0]), schema: '', comment: '', type: String(row[1]).toLowerCase() === 'view' ? 'view' : 'table' }))
    }
    if (connection.kind === 'mysql') {
      return await withMysql(connection, password, timeoutMs, async (client) => {
        await client.query('SET SESSION TRANSACTION READ ONLY')
        const [rows] = await client.query({
          sql: `SELECT table_name AS name, table_schema AS db_name, table_comment AS comment, table_type AS type
                FROM information_schema.tables
                WHERE table_schema = ? AND table_type IN ('BASE TABLE', 'VIEW')
                ORDER BY table_name LIMIT ${LIMIT}`,
          values: [connection.database],
          timeout: timeoutMs.queryTimeoutMs,
        })
        return (rows || []).map(row => ({
          name: String(row.name), schema: String(row.db_name || ''), comment: String(row.comment || ''),
          type: String(row.type || '').toUpperCase() === 'VIEW' ? 'view' : 'table',
        }))
      })
    }
    if (connection.kind === 'postgres') {
      return await withPg(connection, password, timeoutMs, async (client) => {
        await client.query('BEGIN TRANSACTION READ ONLY')
        try {
          const result = await client.query({
            text: `SELECT table_schema, table_name, table_type
                   FROM information_schema.tables
                   WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
                     AND table_type IN ('BASE TABLE', 'VIEW')
                     AND table_catalog = current_database()
                   ORDER BY table_schema, table_name LIMIT ${LIMIT}`,
            query_timeout: timeoutMs.queryTimeoutMs,
          })
          return (result.rows || []).map(row => ({
            name: String(row.table_name), schema: String(row.table_schema || ''), comment: '',
            type: String(row.table_type || '').toUpperCase() === 'VIEW' ? 'view' : 'table',
          }))
        } finally {
          try { await client.query('ROLLBACK') } catch { /* connection may already be aborted */ }
        }
      })
    }
    throw new DatabaseError('UNSUPPORTED', `不支持的数据库类型：${connection.kind}`)
  } catch (error) {
    throw toDatabaseError(error)
  }
}

/** Execute one already-guarded SQL statement and return columns + raw rows. */
export async function executeSql(connection, password, wrappedSql, options = {}) {
  const timeoutMs = { connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs, queryTimeoutMs: options.queryTimeoutMs ?? DEFAULTS.queryTimeoutMs }
  try {
    if (connection.kind === 'sqlite') {
      const filePath = resolveSqlitePath(connection.filePath, options.baseDir)
      await assertReadableFile(filePath)
      if (options.directSqlite) return await runSqliteSync(filePath, wrappedSql)
      return await runSqliteWorker(filePath, wrappedSql, timeoutMs.queryTimeoutMs)
    }
    if (connection.kind === 'mysql') {
      return await withMysql(connection, password, timeoutMs, async (client) => {
        await client.query('SET SESSION TRANSACTION READ ONLY')
        const [rows, fields] = await client.query({ sql: wrappedSql, rowsAsArray: true, timeout: timeoutMs.queryTimeoutMs })
        const columns = (fields || []).map(field => field.name)
        return { columns, rows: normalizeRows(columns, rows || []) }
      })
    }
    if (connection.kind === 'postgres') {
      return await withPg(connection, password, timeoutMs, async (client) => {
        await client.query('BEGIN TRANSACTION READ ONLY')
        try {
          const result = await client.query({ text: wrappedSql, rowMode: 'array', query_timeout: timeoutMs.queryTimeoutMs })
          const columns = (result.fields || []).map(field => field.name)
          return { columns, rows: normalizeRows(columns, result.rows || []) }
        } finally {
          try { await client.query('ROLLBACK') } catch { /* connection may already be aborted */ }
        }
      })
    }
    throw new DatabaseError('UNSUPPORTED', `不支持的数据库类型：${connection.kind}`)
  } catch (error) {
    throw toDatabaseError(error)
  }
}

function runSqliteSync(filePath, sql) {
  // Kept synchronous for direct tests and as a fallback when workers are unavailable.
  // Dynamic import in an async wrapper is not possible here, so this path uses createRequire.
  const require = createRequireForSqlite()
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(filePath, { readOnly: true })
  try {
    const statement = db.prepare(sql)
    // Node >= 24 (the DSH runtime) returns arrays and exposes column metadata; Node 23 returns objects.
    const arrays = typeof statement.setReturnArrays === 'function'
    if (arrays) statement.setReturnArrays(true)
    if (typeof statement.setReadBigInts === 'function') statement.setReadBigInts(true)
    let columns = (typeof statement.columns === 'function' ? statement.columns() : []).map(column => column.name)
    let rows = statement.all()
    if (!arrays) {
      if (columns.length === 0 && rows.length > 0) columns = Object.keys(rows[0])
      rows = rows.map(row => columns.length > 0 ? columns.map(column => row[column]) : Object.values(row))
    } else if (columns.length === 0 && rows.length > 0) {
      columns = []
    }
    return { columns, rows: normalizeRows(columns, rows) }
  } catch (error) {
    if (error instanceof DatabaseError) throw error
    throw new DatabaseError('QUERY_FAILED', 'SQL 执行失败', String(error?.message ?? error))
  } finally {
    try { db.close() } catch { /* already closed */ }
  }
}

import { createRequire } from 'node:module'
let sqliteRequire
function createRequireForSqlite() {
  if (!sqliteRequire) sqliteRequire = createRequire(import.meta.url)
  return sqliteRequire
}

function runSqliteWorker(filePath, sql, timeoutMs) {
  if (process.env.DSH_SEMANTIC_SQLITE_SYNC === '1') {
    try { return Promise.resolve(runSqliteSync(filePath, sql)) } catch (error) { return Promise.reject(error) }
  }
  const workerSource = [
    "const { parentPort, workerData } = require('node:worker_threads');",
    "try {",
    "  const { DatabaseSync } = require('node:sqlite');",
    "  const db = new DatabaseSync(workerData.filePath, { readOnly: true });",
    "  try {",
    "    const statement = db.prepare(workerData.sql);",
    "    const arrays = typeof statement.setReturnArrays === 'function';",
    "    if (arrays) statement.setReturnArrays(true);",
    "    if (typeof statement.setReadBigInts === 'function') statement.setReadBigInts(true);",
    "    let columns = (typeof statement.columns === 'function' ? statement.columns() : []).map(c => c.name);",
    "    let rows = statement.all();",
    "    if (!arrays) { if (columns.length === 0 && rows.length > 0) columns = Object.keys(rows[0]); rows = rows.map(r => columns.length > 0 ? columns.map(c => r[c]) : Object.values(r)); }",
    "    parentPort.postMessage({ ok: true, columns, rows });",
    "  } finally { try { db.close(); } catch {} }",
    "} catch (error) { parentPort.postMessage({ ok: false, message: String(error && error.message ? error.message : error) }); }",
  ].join('\n')
  return new Promise((resolvePromise, rejectPromise) => {
    let worker
    try {
      worker = new Worker(workerSource, { eval: true, workerData: { filePath, sql } })
    } catch (error) {
      try { resolvePromise(runSqliteSync(filePath, sql)) } catch (syncError) { rejectPromise(toDatabaseError(syncError)) }
      return
    }
    let settled = false
    const finish = (fn) => { if (settled) return; settled = true; clearTimeout(timer); worker.removeAllListeners(); worker.terminate().catch(() => {}); fn() }
    const timer = setTimeout(() => finish(() => rejectPromise(new DatabaseError('QUERY_TIMEOUT', '查询超时', `SQLite 查询超过 ${timeoutMs} 毫秒`))), timeoutMs)
    worker.once('message', (message) => {
      if (!message || message.ok !== true) {
        finish(() => rejectPromise(new DatabaseError('QUERY_FAILED', 'SQL 执行失败', message?.message || 'SQLite 查询失败')))
        return
      }
      finish(() => {
        try {
          let columns = message.columns || []
          let rows = message.rows || []
          if (rows.length > 0 && !Array.isArray(rows[0])) {
            if (columns.length === 0) columns = Object.keys(rows[0])
            rows = rows.map(row => columns.map(column => row[column]))
          }
          resolvePromise({ columns, rows: normalizeRows(columns, rows) })
        } catch (error) { rejectPromise(toDatabaseError(error)) }
      })
    })
    worker.once('error', (error) => finish(() => rejectPromise(toDatabaseError(error))))
    worker.once('exit', (code) => { if (code !== 0) finish(() => rejectPromise(new DatabaseError('QUERY_FAILED', 'SQL 执行失败', `SQLite 查询进程异常退出（${code}）`))) })
  })
}

