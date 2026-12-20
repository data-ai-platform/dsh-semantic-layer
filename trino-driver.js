/** Direct HTTPS /v1/statement transport for already-guarded Trino-family SQL. */
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { Readable } from 'node:stream'

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_MAX_ROWS = 501 // Allow the caller to detect truncation.
const MAX_TABLES = 2_000
const MAX_COLUMNS = 4_000
const MAX_SQL_BYTES = 1024 * 1024
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024 // Across all pages of one query.
const MAX_PAGES = 128
const MAX_URI_LENGTH = 2048
const CANCEL_TIMEOUT_MS = 1_000
const STATEMENT_PATH = '/v1/statement'
const CONTINUATION_PATH = /^\/v1\/statement\/[a-z0-9_~.-]+(?:\/[a-z0-9_~.-]+)*\/?$/i
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
const ERROR_MESSAGES = Object.freeze({
  INVALID_INPUT: 'Trino / Presto / Starburst HTTPS 配置或查询参数无效',
  DB_UNAVAILABLE: '无法连接 Trino / Presto / Starburst HTTPS 服务；请检查网络、端口及 TLS 证书',
  QUERY_TIMEOUT: 'Trino / Presto / Starburst 查询超时',
  QUERY_FAILED: 'Trino / Presto / Starburst 查询失败；请检查数据库权限及查询语法',
  RESPONSE_TOO_LARGE: 'Trino / Presto / Starburst 查询响应超过大小或分页限制，请缩小查询范围',
  INVALID_RESPONSE: 'Trino / Presto / Starburst 未返回有效的直连分页查询结果',
})

export class TrinoError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(ERROR_MESSAGES, code) ? code : 'QUERY_FAILED'
    super(ERROR_MESSAGES[safeCode])
    this.name = 'TrinoError'
    this.code = safeCode
  }
}

function validName(name) {
  return typeof name === 'string' && name.length <= 512 && name.trim() !== '' && !/[\x00-\x1f\x7f]/.test(name)
}

function validHeaderValue(value) {
  return validName(value) && /^[\x20-\x7e]+$/.test(value) && value === value.trim()
}

function catalogSchema(database) {
  const parts = typeof database === 'string' ? database.split('/', 3) : []
  if (parts.length !== 2 || !parts.every(validHeaderValue)) throw new TrinoError('INVALID_INPUT')
  return parts
}

function httpsEndpoint(connection) {
  const { host, port = 443, ssl } = connection ?? {}
  if (ssl === false || typeof host !== 'string' || !Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new TrinoError('INVALID_INPUT')
  }
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  const ip = isIP(bare)
  try {
    if (ip === 6) return new URL(`https://[${bare}]:${port}${STATEMENT_PATH}`)
    if (bare !== host || (ip !== 4 && (host.length > 254 || !host.replace(/\.$/, '').split('.').every(label => DNS_LABEL.test(label))))) {
      throw new TrinoError('INVALID_INPUT')
    }
    const url = new URL(`https://${host}:${port}${STATEMENT_PATH}`)
    // Do not accept legacy IPv4 spellings silently normalized by WHATWG URL.
    if (url.hostname !== host.toLowerCase()) throw new TrinoError('INVALID_INPUT')
    return url
  } catch {
    throw new TrinoError('INVALID_INPUT')
  }
}

function requestHeaders(connection, password) {
  const [catalog, schema] = catalogSchema(connection.database)
  const { user } = connection
  const key = password ?? ''
  if (!validHeaderValue(user) || typeof key !== 'string' || key.length > 2048 ||
      (key !== '' && (user.includes(':') || /[\x00-\x1f\x7f]/.test(key)))) {
    throw new TrinoError('INVALID_INPUT')
  }
  const engine = connection.kind ?? connection.provider
  const prefix = engine === 'presto' || engine === 'prestodb' ? 'X-Presto' : 'X-Trino'
  return {
    'Accept': 'application/json',
    'Content-Type': 'text/plain; charset=utf-8',
    [`${prefix}-User`]: user,
    [`${prefix}-Catalog`]: catalog,
    [`${prefix}-Schema`]: schema,
    ...(key && { Authorization: `Basic ${Buffer.from(`${user}:${key}`, 'utf8').toString('base64')}` }),
    // Do not advertise spooling (query-data encodings or capabilities).
  }
}

function continuationUri(value, endpoint) {
  if (value == null) return null
  // Accept only an absolute HTTPS URL or a root-relative URI. Validate the raw
  // path too, before URL can normalize dot segments or backslashes.
  if (typeof value !== 'string' || value.length > MAX_URI_LENGTH || /[\x00-\x20\x7f#\\]/.test(value)) {
    throw new TrinoError('INVALID_RESPONSE')
  }
  const parts = /^(?:https:\/\/([^/?]+))?(\/[^?]*)(?:\?.*)?$/i.exec(value)
  if (!parts || parts[1]?.includes('@') || !CONTINUATION_PATH.test(parts[2]) ||
      parts[2].split('/').some(segment => segment === '.' || segment === '..')) {
    throw new TrinoError('INVALID_RESPONSE')
  }
  let url
  try { url = new URL(value, endpoint) } catch { throw new TrinoError('INVALID_RESPONSE') }
  if (url.origin !== endpoint.origin || url.username || url.password || url.hash || url.pathname !== parts[2]) {
    throw new TrinoError('INVALID_RESPONSE')
  }
  return url
}

// Node HTTPS does not follow redirects. Explicit verification also overrides a
// process with NODE_TLS_REJECT_UNAUTHORIZED=0. fetchImpl is a local test seam.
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
  try { streamOrReader?.cancel()?.catch(() => {}) } catch { /* not readable */ }
}

function cancelStatement(fetchImpl, url, headers) {
  // Only a vetted nextUri can reach here. Cancellation is best-effort and
  // cannot hold up a timeout or successful row-limited result.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CANCEL_TIMEOUT_MS)
  timer.unref?.()
  void (async () => {
    try {
      const response = await fetchImpl(new URL(url), {
        method: 'DELETE', headers: { ...headers }, redirect: 'error', signal: controller.signal,
      })
      discard(response?.body)
    } catch { /* ignore cancellation errors */ } finally {
      clearTimeout(timer)
    }
  })()
}

async function readPage(response, budget, signal) {
  const body = response?.body
  const status = response?.status
  if (signal.aborted || response?.redirected || status !== 200) {
    discard(body)
    if (signal.aborted) throw new TrinoError('QUERY_TIMEOUT')
    throw new TrinoError(!response?.redirected && status >= 400 && status < 600 ? 'QUERY_FAILED' : 'DB_UNAVAILABLE')
  }
  const length = response.headers?.get('content-length')
  if (typeof length === 'string' && /^\d+$/.test(length) && Number(length) > budget.bytesLeft) {
    discard(body)
    throw new TrinoError('RESPONSE_TOO_LARGE')
  }
  if (typeof body?.getReader !== 'function') throw new TrinoError('INVALID_RESPONSE')
  const reader = body.getReader()
  const onAbort = () => discard(reader)
  signal.addEventListener('abort', onAbort, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (signal.aborted) throw new TrinoError('QUERY_TIMEOUT')
      if (done) break
      if (!(value instanceof Uint8Array)) throw new TrinoError('INVALID_RESPONSE')
      budget.bytesLeft -= value.byteLength
      if (budget.bytesLeft < 0) throw new TrinoError('RESPONSE_TOO_LARGE')
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode(), (_key, value, context) => {
      // Legacy JSON can emit BIGINT as an unquoted token; preserve its digits.
      if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value) && /^-?\d+$/.test(context?.source ?? '')) {
        return context.source
      }
      return value
    })
  } catch (error) {
    discard(reader)
    if (signal.aborted) throw new TrinoError('QUERY_TIMEOUT')
    if (error instanceof TrinoError) throw error
    throw new TrinoError('INVALID_RESPONSE')
  } finally {
    signal.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

/** Run SQL already checked by the caller's read-only SQL guard. */
export async function trinoQuery(connection, password, sql, {
  queryTimeoutMs = DEFAULT_TIMEOUT_MS, maxRows = DEFAULT_MAX_ROWS, fetchImpl = requestHttps,
} = {}) {
  const endpoint = httpsEndpoint(connection)
  const headers = requestHeaders(connection, password)
  if (typeof sql !== 'string' || !sql.trim() || Buffer.byteLength(sql) > MAX_SQL_BYTES ||
      !Number.isInteger(queryTimeoutMs) || queryTimeoutMs < 1 || queryTimeoutMs > 2_147_483_647 ||
      !Number.isInteger(maxRows) || maxRows < 1 || maxRows > MAX_COLUMNS || typeof fetchImpl !== 'function') {
    throw new TrinoError('INVALID_INPUT')
  }

  const controller = new AbortController()
  const { signal } = controller
  const budget = { bytesLeft: MAX_RESPONSE_BYTES }
  let cancelUri = null
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new TrinoError('QUERY_TIMEOUT'))
      controller.abort()
    }, queryTimeoutMs)
  })

  const run = async () => {
    let url = endpoint
    let columns
    const rows = []
    const seen = new Set()
    for (let page = 0; page < MAX_PAGES; page++) {
      let response
      try {
        response = await fetchImpl(new URL(url), {
          method: page === 0 ? 'POST' : 'GET', headers: { ...headers },
          ...(page === 0 && { body: sql }), redirect: 'error', signal,
        })
      } catch {
        throw new TrinoError(signal.aborted ? 'QUERY_TIMEOUT' : 'DB_UNAVAILABLE')
      }
      const result = await readPage(response, budget, signal)
      if (signal.aborted) throw new TrinoError('QUERY_TIMEOUT')
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new TrinoError('INVALID_RESPONSE')
      const nextUri = continuationUri(result.nextUri, endpoint)
      if (nextUri) cancelUri = nextUri
      if (result.error != null) {
        if (!nextUri) cancelUri = null
        throw new TrinoError('QUERY_FAILED')
      }
      if (result.columns != null) {
        if (!Array.isArray(result.columns) || result.columns.length === 0 ||
            !result.columns.every(column => typeof column?.name === 'string')) throw new TrinoError('INVALID_RESPONSE')
        const pageColumns = result.columns.map(column => column.name)
        if (columns && (columns.length !== pageColumns.length || columns.some((name, i) => name !== pageColumns[i]))) {
          throw new TrinoError('INVALID_RESPONSE')
        }
        columns = pageColumns
      }
      if (result.data != null) {
        // Spooling's object payload and any data without metadata are invalid.
        if (!Array.isArray(result.data) || (!columns && result.data.length > 0)) throw new TrinoError('INVALID_RESPONSE')
        for (const row of result.data) {
          if (!Array.isArray(row) || row.length !== columns?.length) throw new TrinoError('INVALID_RESPONSE')
          if (rows.length < maxRows) rows.push(row)
        }
      }
      if (!nextUri) {
        if (!columns) throw new TrinoError('INVALID_RESPONSE')
        cancelUri = null
        return { columns, rows }
      }
      if (seen.has(nextUri.href)) throw new TrinoError('INVALID_RESPONSE')
      if (rows.length === maxRows) return { columns, rows }
      seen.add(nextUri.href)
      url = nextUri
    }
    throw new TrinoError('RESPONSE_TOO_LARGE')
  }

  try {
    return await Promise.race([deadline, run()])
  } catch (error) {
    if (error instanceof TrinoError) throw error
    throw new TrinoError('INVALID_RESPONSE')
  } finally {
    clearTimeout(timer)
    if (cancelUri) cancelStatement(fetchImpl, cancelUri, headers)
  }
}

const quoteIdentifier = value => `"${value.replaceAll('"', '""')}"`
const quoteLiteral = value => `'${value.replaceAll("'", "''")}'`

export async function trinoTest(connection, password, options = {}) {
  return trinoQuery(connection, password, 'SELECT 1 AS sl_ok', { ...options, maxRows: 1 })
}

export async function trinoListTables(connection, password, options = {}) {
  const [catalog, schema] = catalogSchema(connection?.database)
  const sql = `SELECT table_name, table_schema, table_type
               FROM ${quoteIdentifier(catalog)}.information_schema.tables
               WHERE table_schema = ${quoteLiteral(schema)} AND table_type IN ('BASE TABLE', 'VIEW', 'MATERIALIZED VIEW')
               ORDER BY table_name LIMIT ${MAX_TABLES}`
  const { rows } = await trinoQuery(connection, password, sql, { ...options, maxRows: MAX_TABLES })
  return rows.map(([name, tableSchema, type]) => ({
    name: String(name), schema: String(tableSchema), comment: '',
    type: String(type).toUpperCase().endsWith('VIEW') ? 'view' : 'table',
  }))
}

export async function trinoListColumns(connection, password, table, options = {}) {
  const [catalog, schema] = catalogSchema(connection?.database)
  const name = table?.tableName
  const tableSchema = table?.database || schema
  if (!validName(name) || tableSchema !== schema) throw new TrinoError('INVALID_INPUT')
  const sql = `SELECT column_name, data_type, comment
               FROM ${quoteIdentifier(catalog)}.information_schema.columns
               WHERE table_schema = ${quoteLiteral(schema)} AND table_name = ${quoteLiteral(name)}
               ORDER BY ordinal_position LIMIT ${MAX_COLUMNS}`
  const { rows } = await trinoQuery(connection, password, sql, { ...options, maxRows: MAX_COLUMNS })
  return rows.map(([columnName, type, description]) => ({
    name: String(columnName), type: String(type ?? ''), description: String(description ?? ''),
  }))
}
