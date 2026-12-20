/** HTTPS transport for already-guarded ClickHouse SQL and fixed catalog queries. */
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { Readable } from 'node:stream'

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_MAX_ROWS = 501 // The caller may need one extra row to report truncation.
const MAX_TABLES = 2_000
const MAX_COLUMNS = 4_000
const MAX_ROWS = MAX_COLUMNS
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const ERROR_MESSAGES = Object.freeze({
  INVALID_INPUT: 'ClickHouse HTTPS 配置或查询参数无效',
  DB_UNAVAILABLE: '无法连接 ClickHouse HTTPS 服务；请检查网络、HTTPS 端口及 TLS 证书',
  QUERY_TIMEOUT: 'ClickHouse 查询超时',
  QUERY_FAILED: 'ClickHouse 查询失败；请检查数据库权限及查询语法',
  RESPONSE_TOO_LARGE: 'ClickHouse 查询响应超过大小限制，请缩小查询范围',
  INVALID_RESPONSE: 'ClickHouse 未返回有效的 JSONCompact 查询结果',
})

export class ClickHouseError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(ERROR_MESSAGES, code) ? code : 'QUERY_FAILED'
    super(ERROR_MESSAGES[safeCode])
    this.name = 'ClickHouseError'
    this.code = safeCode
  }
}

function validCatalogName(name) {
  return typeof name === 'string' && name.trim() !== '' && !name.includes('\0')
}

function httpsEndpoint(connection) {
  const { host, database, port = 8443 } = connection ?? {}
  if (connection?.ssl === false || typeof host !== 'string' || !validCatalogName(database) ||
      !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ClickHouseError('INVALID_INPUT')
  }
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  const ip = isIP(bare)
  if (ip === 6) return new URL(`https://[${bare}]:${port}/`)
  if (bare !== host || (ip !== 4 && (host.length > 254 || !host.replace(/\.$/, '').split('.').every(label => DNS_LABEL.test(label))))) {
    throw new ClickHouseError('INVALID_INPUT')
  }
  try {
    const url = new URL(`https://${host}:${port}/`)
    // WHATWG URLs normalize some nonstandard IPv4 spellings; require explicit hosts.
    if (url.hostname !== host.toLowerCase()) throw new ClickHouseError('INVALID_INPUT')
    return url
  } catch {
    throw new ClickHouseError('INVALID_INPUT')
  }
}

function authorization(user, password) {
  const key = password ?? ''
  if (typeof user !== 'string' || user === '' || /[:\x00-\x1f\x7f]/.test(user) ||
      typeof key !== 'string' || /[\x00-\x1f\x7f]/.test(key)) {
    throw new ClickHouseError('INVALID_INPUT')
  }
  return `Basic ${Buffer.from(`${user}:${key}`, 'utf8').toString('base64')}`
}

function escapedParameter(value) {
  if (typeof value === 'string') {
    // ClickHouse HTTP parameters are parsed in Escaped format, not as SQL literals.
    return value.replace(/[\\\t\n\r\0]/g, char => ({ '\\': '\\\\', '\t': '\\t', '\n': '\\n', '\r': '\\r', '\0': '\\0' })[char])
  }
  if (value === null) return '\\N'
  if (typeof value === 'boolean' || typeof value === 'bigint' ||
      (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)))) {
    return String(value)
  }
  throw new ClickHouseError('INVALID_INPUT')
}

// Native HTTPS does not follow redirects, and verification is explicit even if
// NODE_TLS_REJECT_UNAUTHORIZED is set to 0. The injected fetch is only a test seam.
function requestHttps(url, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method, headers, signal, agent: false, rejectUnauthorized: true }, res => {
      resolve({
        status: res.statusCode,
        headers: { get: name => res.headers[name.toLowerCase()] ?? null },
        body: Readable.toWeb(res),
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

function discard(streamOrReader) {
  try {
    // Don't wait for a cancellation hook: a slow peer must not delay a failure.
    streamOrReader?.cancel()?.catch(() => {})
  } catch { /* already closed or not readable */ }
}

async function readResponse(response, signal) {
  const body = response?.body
  if (signal.aborted) {
    discard(body)
    throw new ClickHouseError('QUERY_TIMEOUT')
  }
  const status = response?.status
  if (!Number.isInteger(status) || status < 200 || status >= 300 || response.redirected) {
    discard(body)
    throw new ClickHouseError(status >= 400 && status < 600 ? 'QUERY_FAILED' : 'DB_UNAVAILABLE')
  }
  // ClickHouse can send exceptions in a successful response after streaming began.
  if (response.headers?.get('x-clickhouse-exception-code')) {
    discard(body)
    throw new ClickHouseError('QUERY_FAILED')
  }
  const declaredLength = response.headers?.get('content-length')
  if (typeof declaredLength === 'string' && /^\d+$/.test(declaredLength) && Number(declaredLength) > MAX_RESPONSE_BYTES) {
    discard(body)
    throw new ClickHouseError('RESPONSE_TOO_LARGE')
  }
  if (typeof body?.getReader !== 'function') throw new ClickHouseError('INVALID_RESPONSE')

  const reader = body.getReader()
  const onAbort = () => discard(reader)
  signal.addEventListener('abort', onAbort, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!(value instanceof Uint8Array)) throw new ClickHouseError('INVALID_RESPONSE')
      bytes += value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) throw new ClickHouseError('RESPONSE_TOO_LARGE')
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } catch (error) {
    discard(reader)
    if (signal.aborted) throw new ClickHouseError('QUERY_TIMEOUT')
    if (error instanceof ClickHouseError) throw error
    throw new ClickHouseError('INVALID_RESPONSE')
  } finally {
    signal.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

function parseRows(text, maxRows) {
  let result
  try { result = JSON.parse(text) } catch { throw new ClickHouseError('INVALID_RESPONSE') }
  if (!Array.isArray(result?.meta) || !Array.isArray(result.data) ||
      (Object.hasOwn(result, 'rows') && result.rows !== result.data.length) ||
      !result.meta.every(column => typeof column?.name === 'string' && typeof column.type === 'string') ||
      !result.data.every(row => Array.isArray(row) && row.length === result.meta.length)) {
    throw new ClickHouseError('INVALID_RESPONSE')
  }
  return { columns: result.meta.map(column => column.name), rows: result.data.slice(0, maxRows) }
}

/** Run already-guarded SQL. Pass URL parameters by name (without `param_`). */
export async function clickhouseQuery(connection, password, sql, {
  queryTimeoutMs = DEFAULT_TIMEOUT_MS, params = {}, maxRows = DEFAULT_MAX_ROWS, fetchImpl = requestHttps,
} = {}) {
  const url = httpsEndpoint(connection)
  if (typeof sql !== 'string' || !sql.trim() || !Number.isInteger(queryTimeoutMs) || queryTimeoutMs < 1 || queryTimeoutMs > 2_147_483_647 ||
      !Number.isInteger(maxRows) || maxRows < 1 || maxRows > MAX_ROWS ||
      !params || ![Object.prototype, null].includes(Object.getPrototypeOf(params)) || typeof fetchImpl !== 'function') {
    throw new ClickHouseError('INVALID_INPUT')
  }

  url.searchParams.set('database', connection.database)
  url.searchParams.set('default_format', 'JSONCompact')
  url.searchParams.set('readonly', '1')
  url.searchParams.set('max_execution_time', String(Math.ceil(queryTimeoutMs / 1000)))
  url.searchParams.set('max_result_rows', String(maxRows))
  url.searchParams.set('result_overflow_mode', 'break')
  url.searchParams.set('output_format_json_quote_64bit_integers', '1')
  url.searchParams.set('output_format_json_quote_decimals', '1')
  url.searchParams.set('output_format_json_quote_denormals', '1')
  for (const [name, value] of Object.entries(params)) {
    if (!PARAM_NAME.test(name)) throw new ClickHouseError('INVALID_INPUT')
    url.searchParams.set(`param_${name}`, escapedParameter(value))
  }

  const controller = new AbortController()
  const headers = {
    Authorization: authorization(connection.user, password),
    'Content-Type': 'text/plain; charset=utf-8',
  }
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new ClickHouseError('QUERY_TIMEOUT'))
      controller.abort()
    }, queryTimeoutMs)
  })
  const operation = async () => {
    let response
    try {
      response = await fetchImpl(url, { method: 'POST', headers, body: sql, redirect: 'error', signal: controller.signal })
    } catch {
      throw new ClickHouseError(controller.signal.aborted ? 'QUERY_TIMEOUT' : 'DB_UNAVAILABLE')
    }
    return parseRows(await readResponse(response, controller.signal), maxRows)
  }
  try {
    return await Promise.race([deadline, operation()])
  } catch (error) {
    if (error instanceof ClickHouseError) throw error
    throw new ClickHouseError('INVALID_RESPONSE')
  } finally {
    clearTimeout(timer)
  }
}

export async function clickhouseTest(connection, password, options = {}) {
  return clickhouseQuery(connection, password, 'SELECT 1 AS sl_ok', { ...options, params: {}, maxRows: 1 })
}

export async function clickhouseListTables(connection, password, options = {}) {
  const sql = `SELECT name, database, comment, engine
               FROM system.tables
               WHERE database = {database:String} AND is_temporary = 0
               ORDER BY name LIMIT ${MAX_TABLES}`
  const { rows } = await clickhouseQuery(connection, password, sql, {
    ...options, params: { database: connection?.database }, maxRows: MAX_TABLES,
  })
  return rows.map(([name, database, comment, engine]) => ({
    name: String(name), schema: String(database), comment: String(comment ?? ''),
    type: ['View', 'MaterializedView', 'LiveView', 'WindowView'].includes(engine) ? 'view' : 'table',
  }))
}

export async function clickhouseListColumns(connection, password, table, options = {}) {
  const database = table?.database || connection?.database
  const name = table?.tableName
  if (!validCatalogName(database) || !validCatalogName(name)) throw new ClickHouseError('INVALID_INPUT')
  const sql = `SELECT name, type, comment
               FROM system.columns
               WHERE database = {database:String} AND table = {table:String}
               ORDER BY position LIMIT ${MAX_COLUMNS}`
  const { rows } = await clickhouseQuery(connection, password, sql, {
    ...options, params: { database, table: name }, maxRows: MAX_COLUMNS,
  })
  return rows.map(([name, type, description]) => ({
    name: String(name), type: String(type ?? ''), description: String(description ?? ''),
  }))
}
