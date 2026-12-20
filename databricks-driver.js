/** Databricks SQL Statement Execution API v1 over verified workspace HTTPS. */
import { request as httpsRequest } from 'node:https'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'

const STATEMENTS = '/api/2.0/sql/statements'
const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_MAX_ROWS = 501 // Includes the caller's truncation sentinel.
const MAX_TABLES = 2_000
const MAX_COLUMNS = 4_000
const MAX_SQL_BYTES = 1024 * 1024
const SERVER_BYTE_LIMIT = 4 * 1024 * 1024
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024 // Total wire-body budget across all requests.
const MAX_CHUNKS = 128
const POLL_INTERVAL_MS = 250
const CANCEL_TIMEOUT_MS = 1_000
const WORKSPACE_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloud\.databricks\.com|adb-\d{1,20}\.\d{1,20}\.azuredatabricks\.net|\d{1,20}\.\d{1,20}\.gcp\.databricks\.com)$/i
const ERROR_MESSAGES = Object.freeze({
  INVALID_INPUT: 'Databricks SQL 仓库配置或查询参数无效',
  DB_UNAVAILABLE: '无法连接 Databricks SQL 工作区；请检查网络及 TLS 证书',
  QUERY_TIMEOUT: 'Databricks SQL 查询超时',
  QUERY_FAILED: 'Databricks SQL 查询失败；请检查令牌、仓库权限及查询语法',
  RESPONSE_TOO_LARGE: 'Databricks SQL 查询响应超过大小或分页限制，请缩小查询范围',
  INVALID_RESPONSE: 'Databricks SQL 未返回有效的内联查询结果',
})

export class DatabricksError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(ERROR_MESSAGES, code) ? code : 'QUERY_FAILED'
    super(ERROR_MESSAGES[safeCode])
    this.name = 'DatabricksError'
    this.code = safeCode
  }
}

function validName(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 255 &&
    value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value)
}

function catalogSchema(database) {
  const parts = typeof database === 'string' ? database.split('/', 3) : []
  if (parts.length !== 2 || !parts.every(validName)) throw new DatabricksError('INVALID_INPUT')
  return parts
}

export function isDatabricksHost(host) {
  // Reject rather than normalize any userinfo, paths, ports, IPs, or Unicode.
  return typeof host === 'string' && host === host.trim() && WORKSPACE_HOST.test(host)
}

function workspaceOrigin(connection) {
  const { host, port = 443, ssl } = connection ?? {}
  if (!isDatabricksHost(host) || port !== 443 || ssl === false) {
    throw new DatabricksError('INVALID_INPUT')
  }
  return `https://${host.toLowerCase()}`
}

// Unlike fetch, node:https does not follow redirects. These options keep TLS
// checks enabled even if the process disabled verification by default.
function requestHttps(url, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method, headers, signal, agent: false, rejectUnauthorized: true, minVersion: 'TLSv1.2' }, res => {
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

async function readJson(response, budget, signal) {
  const body = response?.body
  const status = response?.status
  if (signal.aborted || response?.redirected || status !== 200) {
    discard(body)
    if (signal.aborted) throw new DatabricksError('QUERY_TIMEOUT')
    throw new DatabricksError(!response?.redirected && status >= 400 && status < 500 ? 'QUERY_FAILED' : 'DB_UNAVAILABLE')
  }
  const length = response.headers?.get('content-length')
  if (typeof length === 'string' && /^\d+$/.test(length) && Number(length) > budget.bytesLeft) {
    discard(body)
    throw new DatabricksError('RESPONSE_TOO_LARGE')
  }
  if (typeof body?.getReader !== 'function') throw new DatabricksError('INVALID_RESPONSE')
  const reader = body.getReader()
  const onAbort = () => discard(reader)
  signal.addEventListener('abort', onAbort, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (signal.aborted) throw new DatabricksError('QUERY_TIMEOUT')
      if (done) break
      if (!(value instanceof Uint8Array)) throw new DatabricksError('INVALID_RESPONSE')
      budget.bytesLeft -= value.byteLength
      if (budget.bytesLeft < 0) throw new DatabricksError('RESPONSE_TOO_LARGE')
      text += decoder.decode(value, { stream: true })
    }
    const doc = JSON.parse(text + decoder.decode())
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new DatabricksError('INVALID_RESPONSE')
    return doc
  } catch (error) {
    discard(reader)
    if (signal.aborted) throw new DatabricksError('QUERY_TIMEOUT')
    if (error instanceof DatabricksError) throw error
    throw new DatabricksError('INVALID_RESPONSE')
  } finally {
    signal.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

function cancelStatement(fetchImpl, url, headers) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CANCEL_TIMEOUT_MS)
  timer.unref?.()
  void (async () => {
    try {
      const response = await fetchImpl(url, { method: 'POST', headers: { ...headers }, signal: controller.signal, redirect: 'error' })
      discard(response?.body)
    } catch { /* best effort; never replace the original error */ } finally {
      clearTimeout(timer)
    }
  })()
}

function validCount(count) {
  return Number.isSafeInteger(count) && count >= 0
}

async function readResults(doc, maxRows, getChunk) {
  const { manifest } = doc
  const schema = manifest?.schema?.columns
  if ((manifest?.format != null && manifest.format !== 'JSON_ARRAY') ||
      !Array.isArray(schema) || !schema.every(column => typeof column?.name === 'string')) {
    throw new DatabricksError('INVALID_RESPONSE')
  }
  const columns = schema.map(column => column.name)
  const rows = []
  const total = manifest.total_row_count
  let truncated = manifest.truncated === true
  let chunk = doc.result
  if (chunk == null && total === 0) return { columns, rows, truncated }

  for (let index = 0; index < MAX_CHUNKS; index++) {
    const data = chunk?.data_array ?? (chunk?.row_count === 0 ? [] : null)
    if (!Array.isArray(data) || chunk.external_links != null || chunk.external_link != null ||
        (chunk.chunk_index != null && chunk.chunk_index !== index) ||
        (chunk.row_offset != null && chunk.row_offset !== rows.length) ||
        (chunk.row_count != null && chunk.row_count !== data.length)) {
      throw new DatabricksError('INVALID_RESPONSE')
    }
    for (const row of data) {
      if (!Array.isArray(row) || row.length !== columns.length || !row.every(cell => cell === null || typeof cell === 'string')) {
        throw new DatabricksError('INVALID_RESPONSE')
      }
      if (rows.length < maxRows) rows.push(row)
      else truncated = true
    }
    const next = chunk.next_chunk_index
    if (next != null && next !== index + 1) throw new DatabricksError('INVALID_RESPONSE')
    if (rows.length === maxRows) {
      return { columns, rows, truncated: truncated || next != null || (validCount(total) && total > rows.length) }
    }
    if (next == null) {
      if (chunk.next_chunk_internal_link != null || (validCount(total) && total !== rows.length)) {
        throw new DatabricksError('INVALID_RESPONSE')
      }
      return { columns, rows, truncated }
    }
    if (next >= MAX_CHUNKS) break
    chunk = await getChunk(next)
  }
  throw new DatabricksError('RESPONSE_TOO_LARGE')
}

async function execute(connection, token, sql, {
  queryTimeoutMs = DEFAULT_TIMEOUT_MS, maxRows = DEFAULT_MAX_ROWS, fetchImpl = requestHttps,
} = {}, parameters) {
  const origin = workspaceOrigin(connection)
  const [catalog, schema] = catalogSchema(connection.database)
  const { warehouseId } = connection
  if (typeof warehouseId !== 'string' || warehouseId.length !== 16 || !/^[a-f0-9]{16}$/i.test(warehouseId) ||
      typeof token !== 'string' || token.length > 2048 || !/^[!-~]+$/.test(token) || token !== token.trim() ||
      typeof sql !== 'string' || !sql.trim() || Buffer.byteLength(sql) > MAX_SQL_BYTES ||
      !Number.isInteger(queryTimeoutMs) || queryTimeoutMs < 1 || queryTimeoutMs > 2_147_483_647 ||
      !Number.isInteger(maxRows) || maxRows < 1 || maxRows > MAX_COLUMNS || typeof fetchImpl !== 'function') {
    throw new DatabricksError('INVALID_INPUT')
  }
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  const requestBody = JSON.stringify({
    statement: sql, warehouse_id: warehouseId, catalog, schema,
    disposition: 'INLINE', format: 'JSON_ARRAY', wait_timeout: '0s', row_limit: maxRows,
    byte_limit: SERVER_BYTE_LIMIT, ...(parameters && { parameters }),
  })
  const controller = new AbortController()
  const { signal } = controller
  const budget = { bytesLeft: MAX_RESPONSE_BYTES }
  let statementPath, terminal, timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new DatabricksError('QUERY_TIMEOUT'))
      controller.abort()
    }, queryTimeoutMs)
  })

  async function request(path, method = 'GET', body) {
    let response
    try {
      response = await fetchImpl(new URL(path, origin), {
        method, signal, redirect: 'error', headers: { ...headers,
          ...(body != null && { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)) }),
        }, body,
      })
    } catch {
      throw new DatabricksError(signal.aborted ? 'QUERY_TIMEOUT' : 'DB_UNAVAILABLE')
    }
    return readJson(response, budget, signal)
  }

  async function run() {
    let doc = await request(STATEMENTS, 'POST', requestBody)
    // Only a single opaque path-segment ID may originate in the server reply.
    const id = doc.statement_id
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(id) || id !== id.trim()) {
      throw new DatabricksError('INVALID_RESPONSE')
    }
    statementPath = `${STATEMENTS}/${id}`
    for (;;) {
      const state = doc.status?.state
      if (doc.statement_id !== id) throw new DatabricksError('INVALID_RESPONSE')
      if (state === 'SUCCEEDED') {
        terminal = true
        // Use the indexed endpoint, never any of the response's URL strings.
        return readResults(doc, maxRows, index => request(`${statementPath}/result/chunks/${index}`))
      }
      if (state === 'FAILED' || state === 'CANCELED' || state === 'CLOSED') {
        terminal = true
        throw new DatabricksError('QUERY_FAILED')
      }
      if (state !== 'PENDING' && state !== 'RUNNING') throw new DatabricksError('INVALID_RESPONSE')
      await delay(POLL_INTERVAL_MS, undefined, { signal })
      doc = await request(statementPath)
    }
  }

  try {
    return await Promise.race([deadline, run()])
  } catch (error) {
    if (signal.aborted) throw new DatabricksError('QUERY_TIMEOUT')
    if (error instanceof DatabricksError) throw error
    throw new DatabricksError('INVALID_RESPONSE')
  } finally {
    clearTimeout(timer)
    if (statementPath && !terminal) cancelStatement(fetchImpl, new URL(`${statementPath}/cancel`, origin), headers)
  }
}

/** The caller guards SQL and supplies a least-privilege, read-only principal. */
export function databricksQuery(connection, token, sql, options) {
  return execute(connection, token, sql, options)
}

const quoteIdentifier = name => `\`${name.replaceAll('`', '``')}\``
const parameter = (name, value) => ({ name, value, type: 'STRING' })

function metadataOptions(options, cap) {
  const maxRows = options?.maxRows ?? cap
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > cap) throw new DatabricksError('INVALID_INPUT')
  return { ...options, maxRows }
}

export async function databricksListTables(connection, token, options) {
  const [catalog, schema] = catalogSchema(connection?.database)
  const sql = `SELECT table_name, table_schema, comment, table_type
               FROM ${quoteIdentifier(catalog)}.information_schema.tables
               WHERE table_catalog = lower(:catalog) AND table_schema = lower(:schema)
               ORDER BY table_name`
  const { rows } = await execute(connection, token, sql, metadataOptions(options, MAX_TABLES), [
    parameter('catalog', catalog), parameter('schema', schema),
  ])
  return rows.map(([name, tableSchema, comment, type]) => ({
    name: String(name), schema: String(tableSchema), comment: comment ?? '',
    type: type?.endsWith('VIEW') ? 'view' : 'table',
  }))
}

export async function databricksListColumns(connection, token, table, options) {
  const [catalog, schema] = catalogSchema(connection?.database)
  const name = table?.tableName
  const tableSchema = table?.database || schema
  if (!validName(name) || !validName(tableSchema) || tableSchema.toLowerCase() !== schema.toLowerCase()) {
    throw new DatabricksError('INVALID_INPUT')
  }
  const sql = `SELECT column_name, full_data_type, comment
               FROM ${quoteIdentifier(catalog)}.information_schema.columns
               WHERE table_catalog = lower(:catalog) AND table_schema = lower(:schema) AND table_name = lower(:table_name)
               ORDER BY ordinal_position`
  const { rows } = await execute(connection, token, sql, metadataOptions(options, MAX_COLUMNS), [
    parameter('catalog', catalog), parameter('schema', schema), parameter('table_name', name),
  ])
  return rows.map(([name, type, comment]) => ({ name: String(name), type: type ?? '', description: comment ?? '' }))
}
