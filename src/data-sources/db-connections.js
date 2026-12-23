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
import { CLOUD_IDENTITY_KINDS, isCloudConnectionProvider, TRINO_KINDS, usesVerifiedHttps } from '../semantic/store.js'
import { ClickHouseError, clickhouseQuery, clickhouseTest, clickhouseListTables, clickhouseListColumns } from './drivers/clickhouse-driver.js'
import { TrinoError, trinoQuery, trinoTest, trinoListTables, trinoListColumns } from './drivers/trino-driver.js'
import { MotherDuckError, motherDuckQuery, motherDuckListTables, motherDuckListColumns } from './drivers/motherduck-driver.js'
import { SqlServerError, sqlServerQuery, sqlServerListTables, sqlServerListColumns } from './drivers/mssql-driver.js'
import { DatabricksError, databricksQuery, databricksListTables, databricksListColumns } from './drivers/databricks-driver.js'
import { SnowflakeError, snowflakeQuery, snowflakeListTables, snowflakeListColumns } from './drivers/snowflake-driver.js'
import { BigQueryError, bigQueryQuery, bigQueryListTables, bigQueryListColumns } from './drivers/bigquery-driver.js'
import { AthenaError, athenaQuery, athenaListTables, athenaListColumns } from './drivers/athena-driver.js'

const WAREHOUSE_DRIVERS = {
  databricks: { query: databricksQuery, tables: databricksListTables, columns: databricksListColumns },
  snowflake: { query: snowflakeQuery, tables: snowflakeListTables, columns: snowflakeListColumns },
  bigquery: { query: bigQueryQuery, tables: bigQueryListTables, columns: bigQueryListColumns },
  athena: { query: athenaQuery, tables: athenaListTables, columns: athenaListColumns },
}
const warehouseDriver = kind => Object.hasOwn(WAREHOUSE_DRIVERS, kind) ? WAREHOUSE_DRIVERS[kind] : null

export class DatabaseError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'DatabaseError'
    this.code = code
    this.detail = detail
  }
}

const DEFAULTS = { connectTimeoutMs: 10000, queryTimeoutMs: 15000 }
const SAMPLE_ROWS = 30
const SAMPLE_TIMEOUT_MS = 5000
// Even if every character must be CSV-escaped, three fields fit within 500 UTF-16 units.
const SAMPLE_CELL_LENGTH = 80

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

export function sslOption(connection) {
  if (!connection.ssl) return undefined
  const verified = isCloudConnectionProvider(connection.provider)
  return { rejectUnauthorized: verified, ...(verified && connection.kind === 'mysql' && { verifyIdentity: true }) }
}

async function prepareMysqlRead(client, connection, timeoutMs) {
  // StarRocks speaks the MySQL wire protocol, not MySQL's transaction dialect.
  // Its connector must use a database account with SELECT-only grants.
  if (connection.provider !== 'starrocks') {
    await client.query({ sql: 'SET SESSION TRANSACTION READ ONLY', timeout: timeoutMs.queryTimeoutMs })
  }
}

async function withMysql(connection, password, timeoutMs, task) {
  const mysql = await loadMysql()
  let client
  try {
    client = await mysql.createConnection({
      host: connection.host, port: connection.port || 3306, user: connection.user, password: password ?? '',
      database: connection.database, ssl: sslOption(connection),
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
    database: connection.database, ssl: sslOption(connection),
    connectionTimeoutMillis: timeoutMs.connectTimeoutMs,
    ...(connection.provider !== 'redshift' && { statement_timeout: timeoutMs.queryTimeoutMs }), query_timeout: timeoutMs.queryTimeoutMs,
    application_name: 'dsh-semantic-layer',
  })
  try {
    await client.connect()
  } catch (error) {
    throw new DatabaseError('DB_UNAVAILABLE', '无法连接 PostgreSQL 数据库', String(error?.message ?? error))
  }
  try {
    if (connection.provider === 'redshift') {
      const millis = Number(timeoutMs.queryTimeoutMs)
      await client.query(`SET statement_timeout TO ${Number.isSafeInteger(millis) && millis > 0 && millis <= 2147483647 ? millis : DEFAULTS.queryTimeoutMs}`)
    }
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
    const warehouse = warehouseDriver(connection.kind)
    if (warehouse) {
      await warehouse.query(connection, password, 'SELECT 1 AS sl_ok', { ...options, queryTimeoutMs: timeoutMs.queryTimeoutMs, maxRows: 1 })
    } else if (connection.kind === 'mssql') {
      await sqlServerQuery(connection, password, 'SELECT 1 AS sl_ok', { ...options, queryTimeoutMs: timeoutMs.queryTimeoutMs, maxRows: 1 })
    } else if (connection.kind === 'motherduck') {
      await motherDuckQuery(connection, password, 'SELECT 1 AS sl_ok', { ...options, queryTimeoutMs: timeoutMs.queryTimeoutMs })
    } else if (connection.kind === 'clickhouse') {
      await clickhouseTest(connection, password, { ...options, queryTimeoutMs: timeoutMs.queryTimeoutMs })
    } else if (TRINO_KINDS.includes(connection.kind)) {
      await trinoTest(connection, password, { ...options, queryTimeoutMs: timeoutMs.queryTimeoutMs })
    } else if (connection.kind === 'sqlite') {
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
  if ([ClickHouseError, TrinoError, MotherDuckError, SqlServerError, DatabricksError, SnowflakeError, BigQueryError, AthenaError].some(Type => error instanceof Type)) return new DatabaseError(error.code, error.message)
  const message = String(error?.message ?? error)
  const code = String(error?.code ?? '')
  if (['ETIMEDOUT', 'PROTOCOL_SEQUENCE_TIMEOUT', 'ER_QUERY_TIMEOUT', 'ER_STATEMENT_TIMEOUT', '57014'].includes(code) ||
      /timeout|timed out|canceling statement/i.test(message)) {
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
    const warehouse = warehouseDriver(connection.kind)
    if (warehouse) return await warehouse.tables(connection, password, options)
    if (connection.kind === 'clickhouse') return await clickhouseListTables(connection, password, options)
    if (connection.kind === 'motherduck') return await motherDuckListTables(connection, password, options)
    if (connection.kind === 'mssql') return await sqlServerListTables(connection, password, options)
    if (TRINO_KINDS.includes(connection.kind)) return await trinoListTables(connection, password, options)
    if (connection.kind === 'sqlite') {
      const filePath = resolveSqlitePath(connection.filePath, options.baseDir)
      await assertReadableFile(filePath)
      const sql = `SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT ${LIMIT}`
      const result = options.directSqlite ? runSqliteSync(filePath, sql) : await runSqliteWorker(filePath, sql, timeoutMs.queryTimeoutMs)
      return result.rows.map(row => ({ name: String(row[0]), schema: '', comment: '', type: String(row[1]).toLowerCase() === 'view' ? 'view' : 'table' }))
    }
    if (connection.kind === 'mysql') {
      return await withMysql(connection, password, timeoutMs, async (client) => {
        await prepareMysqlRead(client, connection, timeoutMs)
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

function tableIdentity(connection, table) {
  const validName = value => typeof value === 'string' && value.trim() !== '' && !value.includes('\0')
  if (!validName(table.tableName)) throw new DatabaseError('INVALID_INPUT', '需要有效的物理表名')
  if (table.database && !validName(table.database)) throw new DatabaseError('INVALID_INPUT', '需要有效的库名')
  if (connection.kind === 'sqlite') {
    if (table.database && table.database !== 'main') throw new DatabaseError('INVALID_INPUT', 'SQLite 字段读取仅支持 main 数据库')
    return ['main', table.tableName]
  }
  if (connection.kind === 'mysql') return [table.database || connection.database, table.tableName]
  if (connection.kind === 'postgres') {
    if (table.database && table.database !== connection.database) throw new DatabaseError('INVALID_INPUT', '物理表库名与 PostgreSQL 连接的数据库不一致')
    // The picker stores public tables unqualified and other tables as schema.table.
    const dot = table.tableName.indexOf('.')
    const schema = dot < 0 ? 'public' : table.tableName.slice(0, dot)
    const name = dot < 0 ? table.tableName : table.tableName.slice(dot + 1)
    if (!validName(schema) || !validName(name)) throw new DatabaseError('INVALID_INPUT', '需要有效的 PostgreSQL 表名或 schema.table')
    return [schema, name]
  }
  throw new DatabaseError('UNSUPPORTED', `不支持的数据库类型：${connection.kind}`)
}

/** Read ordered column metadata from catalogs, never from the selected relation's rows. */
export async function listDatabaseColumns(connection, password, table, options = {}) {
  const timeoutMs = { connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs, queryTimeoutMs: options.queryTimeoutMs ?? DEFAULTS.queryTimeoutMs }
  const column = (name, type, description) => ({ name: String(name), type: String(type ?? ''), description: String(description ?? '') })

  try {
    const warehouse = warehouseDriver(connection.kind)
    if (warehouse) return await warehouse.columns(connection, password, table, options)
    if (connection.kind === 'clickhouse') return await clickhouseListColumns(connection, password, table, options)
    if (connection.kind === 'motherduck') return await motherDuckListColumns(connection, password, table, options)
    if (connection.kind === 'mssql') return await sqlServerListColumns(connection, password, table, options)
    if (TRINO_KINDS.includes(connection.kind)) return await trinoListColumns(connection, password, table, options)
    const [schema, name] = tableIdentity(connection, table)
    if (connection.kind === 'sqlite') {
      const filePath = resolveSqlitePath(connection.filePath, options.baseDir)
      await assertReadableFile(filePath)
      // xinfo includes generated columns; hidden virtual-table columns are not user fields.
      const sql = "SELECT name, type FROM pragma_table_xinfo(?, 'main') WHERE hidden <> 1 ORDER BY cid"
      const values = [name]
      const result = options.directSqlite ? runSqliteSync(filePath, sql, values) : await runSqliteWorker(filePath, sql, timeoutMs.queryTimeoutMs, values)
      return result.rows.map(([name, type]) => column(name, type))
    }
    if (connection.kind === 'mysql') {
      return await withMysql(connection, password, timeoutMs, async (client) => {
        await prepareMysqlRead(client, connection, timeoutMs)
        // Use a server-side prepared statement, not mysql2's client-side query formatting.
        // Compare the exact catalog names so collation cannot match a differently named table.
        const [rows] = await client.execute({
          sql: `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, COLUMN_COMMENT AS description
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
                  AND CAST(TABLE_SCHEMA AS BINARY) = CAST(? AS BINARY)
                  AND CAST(TABLE_NAME AS BINARY) = CAST(? AS BINARY)
                ORDER BY ORDINAL_POSITION`,
          values: [schema, name, schema, name],
          timeout: timeoutMs.queryTimeoutMs,
        })
        return rows.map(row => column(row.name, row.type, row.description))
      })
    }
    if (connection.kind === 'postgres') {
      return await withPg(connection, password, timeoutMs, async (client) => {
        await client.query('BEGIN TRANSACTION READ ONLY')
        try {
          if (connection.provider === 'redshift') {
            const result = await client.query({
              text: `SELECT column_name, data_type, remarks FROM svv_columns
                     WHERE table_catalog = current_database() AND table_schema = $1 AND table_name = $2
                     ORDER BY ordinal_position`,
              values: [schema, name],
            })
            return result.rows.map(row => column(row.column_name, row.data_type, row.remarks))
          }
          await client.query('SET LOCAL search_path = pg_catalog')
          const result = await client.query({
            text: `SELECT a.attname AS name, pg_catalog.format_type(a.atttypid, a.atttypmod) AS type,
                          pg_catalog.col_description(c.oid, a.attnum) AS description
                          ${options.forSampling ? `, CASE WHEN tn.nspname = 'pg_catalog' AND pg_catalog.has_column_privilege(c.oid, a.attnum, 'SELECT') THEN t.typname END AS sample_type` : ''}
                   FROM pg_catalog.pg_class c
                   JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                   JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
                   ${options.forSampling ? 'JOIN pg_catalog.pg_type t ON t.oid = a.atttypid JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace' : ''}
                   WHERE n.nspname::pg_catalog.text = $1 AND c.relname::pg_catalog.text = $2
                     AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.attnum > 0 AND NOT a.attisdropped
                     AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
                     AND pg_catalog.has_column_privilege(c.oid, a.attnum, 'SELECT, INSERT, UPDATE, REFERENCES')
                   ORDER BY a.attnum`,
            values: [schema, name],
            query_timeout: timeoutMs.queryTimeoutMs,
          })
          return result.rows.map(row => ({ ...column(row.name, row.type, row.description), ...(options.forSampling ? { sampleType: row.sample_type } : {}) }))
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

const MYSQL_SAMPLE_TYPES = new Set('tinyint smallint mediumint int integer bigint decimal numeric float double real bool boolean date datetime timestamp time year char varchar tinytext text mediumtext longtext enum set'.split(' '))
const POSTGRES_SAMPLE_TYPES = new Set('bool int2 int4 int8 numeric float4 float8 text varchar bpchar name date time timetz timestamp timestamptz interval uuid'.split(' '))

function sampleExpression(kind, column) {
  const quoted = `sl_source.${quoteIdentifier(kind, column.name)}`
  const prefixLength = SAMPLE_CELL_LENGTH + 1
  if (kind === 'sqlite') {
    if (/\b(?:blob|binary|varbinary)\b/i.test(column.type)) return null
    // Declared SQLite types are affinities, not guarantees about a particular row.
    // Do not carry BLOBs or overlong text over the driver boundary.
    const text = `CAST(${quoted} AS TEXT)`
    return `CASE WHEN typeof(${quoted}) IN ('integer', 'real', 'text')
                 THEN CASE WHEN length(CAST(${quoted} AS BLOB)) <= ${SAMPLE_CELL_LENGTH * 4}
                           THEN CASE WHEN instr(${text}, char(0)) = 0 THEN ${text} END END END`
  }
  if (kind === 'mysql' && MYSQL_SAMPLE_TYPES.has(column.type.match(/^[a-z]+/i)?.[0].toLowerCase())) {
    return `LEFT(CAST(${quoted} AS CHAR CHARACTER SET utf8mb4), ${prefixLength})`
  }
  if (kind === 'postgres' && POSTGRES_SAMPLE_TYPES.has(column.sampleType)) {
    return `pg_catalog.left(CAST(${quoted} AS pg_catalog.text), ${prefixLength})`
  }
  return null
}

function quoteIdentifier(kind, identifier) {
  const delimiter = kind === 'mysql' ? '`' : '"'
  return delimiter + identifier.replaceAll(delimiter, delimiter + delimiter) + delimiter
}

function csvCell(value) {
  return /[",\r\n]/.test(value) || value !== value.trim() ? `"${value.replaceAll('"', '""')}"` : value
}

/** Sample only columns obtained from the catalog for this exact linked relation. */
export async function sampleDatabaseColumnExamples(connection, password, table, columns, options = {}) {
  if (usesVerifiedHttps(connection.kind) || ['motherduck', 'mssql', ...CLOUD_IDENTITY_KINDS].includes(connection.kind)) return new Map()
  const [schema, name] = tableIdentity(connection, table)
  const projections = columns.map(column => ({ name: column.name, expression: sampleExpression(connection.kind, column) }))
    .filter(column => column.expression !== null)
  if (projections.length === 0) return new Map()

  const statementTimeout = Math.max(1, Math.floor(Math.min(options.queryTimeoutMs ?? SAMPLE_TIMEOUT_MS, SAMPLE_TIMEOUT_MS)))
  const hint = connection.kind === 'mysql' ? `/*+ MAX_EXECUTION_TIME(${statementTimeout}) */ ` : ''
  const relation = [schema, name].map(part => quoteIdentifier(connection.kind, part)).join('.')
  const select = projections.map(({ expression }, index) => `${expression} AS sl_sample_${index}`).join(', ')
  const sql = `SELECT ${hint}${select} FROM ${relation} AS sl_source LIMIT ${SAMPLE_ROWS}`
  const { rows } = await executeSql(connection, password, sql, { ...options, queryTimeoutMs: statementTimeout, requireSqliteWorker: true })
  const examples = new Map()
  for (const [index, { name }] of projections.entries()) {
    const values = new Set()
    for (const row of rows) {
      const value = row[index]
      if (typeof value !== 'string' || value.length > SAMPLE_CELL_LENGTH || !value.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) continue
      values.add(value)
      if (values.size === 3) break
    }
    if (values.size) examples.set(name, [...values].map(csvCell).join(','))
  }
  return examples
}

/** Execute one already-guarded SQL statement and return columns + raw rows. */
export async function executeSql(connection, password, wrappedSql, options = {}) {
  const timeoutMs = { connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs, queryTimeoutMs: options.queryTimeoutMs ?? DEFAULTS.queryTimeoutMs }
  try {
    const warehouse = warehouseDriver(connection.kind)
    if (warehouse) return await warehouse.query(connection, password, wrappedSql, options)
    if (connection.kind === 'clickhouse') return await clickhouseQuery(connection, password, wrappedSql, options)
    if (connection.kind === 'mssql') {
      const result = await sqlServerQuery(connection, password, wrappedSql, options)
      return { columns: result.columns, rows: normalizeRows(result.columns, result.rows) }
    }
    if (connection.kind === 'motherduck') {
      const result = await motherDuckQuery(connection, password, wrappedSql, options)
      return { columns: result.columns, rows: normalizeRows(result.columns, result.rows) }
    }
    if (TRINO_KINDS.includes(connection.kind)) return await trinoQuery(connection, password, wrappedSql, options)
    if (connection.kind === 'sqlite') {
      const filePath = resolveSqlitePath(connection.filePath, options.baseDir)
      await assertReadableFile(filePath)
      if (options.directSqlite && !options.requireSqliteWorker) return await runSqliteSync(filePath, wrappedSql)
      return await runSqliteWorker(filePath, wrappedSql, timeoutMs.queryTimeoutMs, [], options.requireSqliteWorker)
    }
    if (connection.kind === 'mysql') {
      return await withMysql(connection, password, timeoutMs, async (client) => {
        await prepareMysqlRead(client, connection, timeoutMs)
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

function runSqliteSync(filePath, sql, values = []) {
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
    let rows = statement.all(...values)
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

function runSqliteWorker(filePath, sql, timeoutMs, values = [], requireWorker = false) {
  if (!requireWorker && process.env.DSH_SEMANTIC_SQLITE_SYNC === '1') {
    try { return Promise.resolve(runSqliteSync(filePath, sql, values)) } catch (error) { return Promise.reject(error) }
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
    "    let rows = statement.all(...workerData.values);",
    "    if (!arrays) { if (columns.length === 0 && rows.length > 0) columns = Object.keys(rows[0]); rows = rows.map(r => columns.length > 0 ? columns.map(c => r[c]) : Object.values(r)); }",
    "    parentPort.postMessage({ ok: true, columns, rows });",
    "  } finally { try { db.close(); } catch {} }",
    "} catch (error) { parentPort.postMessage({ ok: false, message: String(error && error.message ? error.message : error) }); }",
  ].join('\n')
  return new Promise((resolvePromise, rejectPromise) => {
    let worker
    try {
      worker = new Worker(workerSource, { eval: true, workerData: { filePath, sql, values } })
    } catch (error) {
      if (requireWorker) return rejectPromise(toDatabaseError(error))
      try { resolvePromise(runSqliteSync(filePath, sql, values)) } catch (syncError) { rejectPromise(toDatabaseError(syncError)) }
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
