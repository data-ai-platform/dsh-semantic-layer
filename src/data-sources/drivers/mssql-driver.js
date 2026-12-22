/** SQL Server TDS transport for already-guarded T-SQL. Use a SELECT-only login. */
import { isIP } from 'node:net'

const DEFAULT_MAX_ROWS = 501 // Includes the caller's truncation sentinel.
const MAX_TABLES = 2_000
const MAX_COLUMNS = 4_000
const MAX_SQL_BYTES = 1024 * 1024
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const MAX_TIMEOUT_MS = 120_000
const CANCEL_GRACE_MS = 250
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
const MESSAGES = Object.freeze({
  INVALID_INPUT: 'SQL Server 配置或查询参数无效；需要 SQL 登录、命名数据库及已验证的 TLS',
  DRIVER_MISSING: 'SQL Server 驱动不可用',
  DB_UNAVAILABLE: '无法连接 SQL Server；请检查网络、TLS 证书及登录凭据',
  QUERY_FAILED: 'SQL Server 查询失败；请检查 T-SQL 语法及数据库权限',
  QUERY_TIMEOUT: 'SQL Server 查询超时',
  QUERY_CANCELLED: 'SQL Server 查询已取消',
  RESPONSE_TOO_LARGE: 'SQL Server 查询响应超过大小限制，请缩小查询范围',
  INVALID_RESPONSE: 'SQL Server 未返回有效的单结果集响应',
})

export class SqlServerError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(MESSAGES, code) ? code : 'QUERY_FAILED'
    super(MESSAGES[safeCode])
    this.name = 'SqlServerError'
    this.code = safeCode
  }
}

let tedious
async function loadTedious() {
  if (!tedious) {
    try {
      const loaded = await import('tedious')
      tedious = loaded.Connection && loaded.Request && loaded.TYPES ? loaded : loaded.default
    } catch {
      throw new SqlServerError('DRIVER_MISSING')
    }
  }
  return tedious
}

function validName(value) {
  return typeof value === 'string' && value.length <= 128 && !!value.trim() && !/[\x00-\x1f\x7f]/.test(value)
}

function serverName(host) {
  if (typeof host !== 'string') return null
  if (isIP(host)) return host
  const ip = /^\[(.+)\]$/.exec(host)?.[1]
  if (ip && isIP(ip) === 6) return ip
  return host.length <= 254 && host.replace(/\.$/, '').split('.').every(label => DNS_LABEL.test(label)) ? host : null
}

function boundedInt(value, fallback, max) {
  if (value == null) return fallback
  if (!Number.isSafeInteger(value) || value < 1) throw new SqlServerError('INVALID_INPUT')
  return Math.min(value, max)
}

function buildConfig(connection, password, options) {
  const { host, port = 1433, database, user, ssl } = connection ?? {}
  const server = serverName(host)
  if (!server || !validName(database) || !validName(user) || (ssl !== undefined && ssl !== true) ||
      !Number.isInteger(port) || port < 1 || port > 65_535 || typeof password !== 'string' || !password ||
      password.length > 128 || password.includes('\0')) throw new SqlServerError('INVALID_INPUT')

  return {
    server,
    authentication: { type: 'default', options: { userName: user, password } },
    options: {
      appName: 'dsh-semantic-layer', database, port, encrypt: true, trustServerCertificate: false,
      cryptoCredentialsDetails: { minVersion: 'TLSv1.2' },
      connectTimeout: boundedInt(options.connectTimeoutMs, 10_000, MAX_TIMEOUT_MS),
      requestTimeout: boundedInt(options.queryTimeoutMs, 15_000, MAX_TIMEOUT_MS),
      cancelTimeout: CANCEL_GRACE_MS, maxRetriesOnTransientErrors: 0, fallbackToDefaultDb: false,
      useColumnNames: false, rowCollectionOnDone: false, rowCollectionOnRequestCompletion: false,
    },
  }
}

function describeField(metadata) {
  if (typeof metadata?.colName !== 'string') throw new SqlServerError('INVALID_RESPONSE')
  const field = { name: metadata.colName, type: typeof metadata.type?.name === 'string' ? metadata.type.name : '' }
  for (const key of ['userType', 'flags', 'precision', 'scale', 'dataLength']) {
    if (Number.isSafeInteger(metadata[key])) field[key] = metadata[key]
  }
  if (Number.isSafeInteger(metadata.type?.id)) field.typeId = metadata.type.id
  if (typeof metadata.tableName === 'string') field.tableName = metadata.tableName
  if (Array.isArray(metadata.tableName) && metadata.tableName.every(name => typeof name === 'string')) {
    field.tableName = [...metadata.tableName]
  }
  return field
}

// Approximate the public JSON size, allowing for binary-to-base64 and JSON
// escaping. Check oversized strings before allocating their escaped form.
function cellSize(value, remaining) {
  switch (typeof value) {
    case 'string':
      if (Buffer.byteLength(value) > remaining) return Infinity
      return Buffer.byteLength(JSON.stringify(value)) + 1
    case 'boolean': return 6
    case 'number': return 32
    case 'bigint': return Buffer.byteLength(value.toString()) + 3
    case 'undefined': return 5
    case 'object':
      if (value === null) return 5
      if (value instanceof Date) return 32
      if (value instanceof Uint8Array) return 4 * Math.ceil(value.byteLength / 3) + 64
  }
  throw new SqlServerError('INVALID_RESPONSE')
}

async function run(connection, password, sql, options, maxRows, parameters = []) {
  const config = buildConfig(connection, password, options)
  const bytes = boundedInt(options.maxResponseBytes, MAX_RESPONSE_BYTES, MAX_RESPONSE_BYTES)
  const signal = options.signal
  if (signal != null && !(signal instanceof AbortSignal)) throw new SqlServerError('INVALID_INPUT')
  if (signal?.aborted) throw new SqlServerError('QUERY_CANCELLED')
  if (typeof sql !== 'string' || !sql.trim() || Buffer.byteLength(sql) > MAX_SQL_BYTES) throw new SqlServerError('INVALID_INPUT')
  const driver = options.tedious ?? await loadTedious()
  if (!driver?.Connection || !driver?.Request || (parameters.length && !driver?.TYPES?.NVarChar)) throw new SqlServerError('DRIVER_MISSING')
  if (signal?.aborted) throw new SqlServerError('QUERY_CANCELLED')

  return new Promise((resolve, reject) => {
    const rows = []
    let fields = []
    let remaining = bytes - 2
    let client, request, timer, closeTimer
    let settled = false, closed = false, connected = false, active = false, hasMetadata = false

    function charge(size) {
      remaining -= size
      if (remaining < 0) throw new SqlServerError('RESPONSE_TOO_LARGE')
    }

    function close() {
      clearTimeout(closeTimer)
      if (closed) return
      closed = true
      try { client?.close() } catch { /* already disconnected */ }
    }

    const onAbort = () => finish(new SqlServerError('QUERY_CANCELLED'), true)

    function finish(error, cancel = false) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (cancel && active) {
        // Send TDS ATTENTION and briefly allow the driver to acknowledge it;
        // a nonresponsive peer cannot delay the result or hold the connection.
        closeTimer = setTimeout(close, CANCEL_GRACE_MS)
        closeTimer.unref?.()
        try { client.cancel() } catch { close() }
      } else {
        close()
      }
      if (error) reject(error)
      else resolve({ columns: fields.map(field => field.name), rows, fields })
    }

    function onConnected(error) {
      if (settled) return
      if (error) return finish(new SqlServerError('DB_UNAVAILABLE'))
      connected = true
      clearTimeout(timer)
      timer = setTimeout(() => finish(new SqlServerError('QUERY_TIMEOUT'), true), config.options.requestTimeout)
      try {
        request = new driver.Request(sql, error => {
          active = false
          if (settled) return close()
          if (!error) return finish()
          const code = error.code === 'ETIMEOUT' ? 'QUERY_TIMEOUT' : error.code === 'ECANCEL' ? 'QUERY_CANCELLED' : 'QUERY_FAILED'
          finish(new SqlServerError(code))
        })
        request.on('columnMetadata', metadata => {
          if (settled) return
          try {
            if (hasMetadata || !Array.isArray(metadata) || metadata.length > MAX_COLUMNS) throw new SqlServerError('INVALID_RESPONSE')
            hasMetadata = true
            fields = metadata.map(describeField)
            for (const field of fields) charge(Buffer.byteLength(JSON.stringify(field)) + cellSize(field.name, remaining) + 2)
          } catch (error) { finish(error instanceof SqlServerError ? error : new SqlServerError('INVALID_RESPONSE'), true) }
        })
        request.on('row', columns => {
          if (settled) return
          try {
            if (!hasMetadata || !Array.isArray(columns) || columns.length !== fields.length) throw new SqlServerError('INVALID_RESPONSE')
            charge(3)
            const row = columns.map(column => {
              const value = column.value
              charge(cellSize(value, remaining))
              return value
            })
            rows.push(row)
            if (rows.length >= maxRows) finish(null, true)
          } catch (error) { finish(error instanceof SqlServerError ? error : new SqlServerError('INVALID_RESPONSE'), true) }
        })
        for (const [name, value] of parameters) request.addParameter(name, driver.TYPES.NVarChar, value, { length: 128 })
        // execSql uses a parameterized sp_executesql RPC; the supplied SQL is not rewritten.
        active = true
        client.execSql(request)
      } catch { finish(new SqlServerError('QUERY_FAILED'), true) }
    }

    try {
      client = new driver.Connection(config)
      client.on('error', () => finish(new SqlServerError(connected ? 'QUERY_FAILED' : 'DB_UNAVAILABLE')))
      client.on('end', () => {
        closed = true
        clearTimeout(closeTimer)
        finish(new SqlServerError(connected ? 'QUERY_FAILED' : 'DB_UNAVAILABLE'))
      })
      timer = setTimeout(() => finish(new SqlServerError('DB_UNAVAILABLE')), config.options.connectTimeout)
      signal?.addEventListener('abort', onAbort, { once: true })
      client.connect(onConnected)
    } catch { finish(new SqlServerError('DB_UNAVAILABLE')) }
  })
}

export async function sqlServerQuery(connection, password, sql, options = {}) {
  return run(connection, password, sql, options, boundedInt(options.maxRows, DEFAULT_MAX_ROWS, DEFAULT_MAX_ROWS))
}

export async function sqlServerListTables(connection, password, options = {}) {
  const { rows } = await run(connection, password, `SELECT TOP (${MAX_TABLES}) o.name, s.name, o.type,
    CONVERT(nvarchar(4000), p.value)
    FROM sys.objects AS o
    JOIN sys.schemas AS s ON s.schema_id = o.schema_id
    LEFT JOIN sys.extended_properties AS p ON p.class = 1 AND p.major_id = o.object_id
      AND p.minor_id = 0 AND p.name = N'MS_Description'
    WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0
    ORDER BY s.name, o.name`, options, MAX_TABLES)
  return rows.map(([name, schema, type, comment]) => ({
    name: String(name), schema: String(schema), comment: String(comment ?? ''), type: String(type).trim() === 'V' ? 'view' : 'table',
  }))
}

function relationIdentity(table, database) {
  if (table?.database && table.database !== database) throw new SqlServerError('INVALID_INPUT')
  let rest = table?.tableName
  if (typeof rest !== 'string' || rest.length > 520) throw new SqlServerError('INVALID_INPUT')
  const parts = []
  while (parts.length < 2) {
    const match = /^\s*(?:\[((?:[^\]]|\]\])*)\]|"((?:[^"]|"")*)"|([^.[\]"]+?))\s*(\.|$)/.exec(rest)
    if (!match) break
    const [, bracketed, quoted, plain, delimiter] = match
    parts.push(bracketed?.replaceAll(']]', ']') ?? quoted?.replaceAll('""', '"') ?? plain)
    if (!delimiter && parts.every(validName)) return parts.length === 1 ? ['dbo', parts[0]] : parts
    rest = rest.slice(match[0].length)
  }
  throw new SqlServerError('INVALID_INPUT')
}

export async function sqlServerListColumns(connection, password, table, options = {}) {
  const [schema, name] = relationIdentity(table, connection?.database)
  const { rows } = await run(connection, password, `SELECT TOP (${MAX_COLUMNS}) c.name, t.name,
    CONVERT(nvarchar(4000), p.value)
    FROM sys.columns AS c
    JOIN sys.objects AS o ON o.object_id = c.object_id
    JOIN sys.schemas AS s ON s.schema_id = o.schema_id
    JOIN sys.types AS t ON t.user_type_id = c.user_type_id
    LEFT JOIN sys.extended_properties AS p ON p.class = 1 AND p.major_id = o.object_id
      AND p.minor_id = c.column_id AND p.name = N'MS_Description'
    WHERE s.name = @schema AND o.name = @name AND o.type IN ('U', 'V') AND o.is_ms_shipped = 0
    ORDER BY c.column_id`, options, MAX_COLUMNS, [['schema', schema], ['name', name]])
  return rows.map(([column, type, description]) => ({ name: String(column), type: String(type), description: String(description ?? '') }))
}
