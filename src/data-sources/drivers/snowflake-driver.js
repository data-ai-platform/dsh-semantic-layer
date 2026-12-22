/** Snowflake SQL API transport for guarded SQL. Use a role-restricted PAT with read-only grants. */
import { request as httpsRequest } from 'node:https'
import { Readable, pipeline } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { createGunzip } from 'node:zlib'

const PATH = '/api/v2/statements'
const ACCOUNT_SUFFIX = '.snowflakecomputing.com'
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?![\s\S])/i
const HANDLE = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}(?![\s\S])/i
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 120_000
const CANCEL_TIMEOUT_MS = 1_000
const DEFAULT_MAX_ROWS = 501 // Preserve the caller's extra row for detecting truncation.
const MAX_TABLES = 2_000
const MAX_COLUMNS = 4_000
const MAX_SQL_BYTES = 1024 * 1024
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024 // Decoded body bytes, across status and data responses.
const MAX_PAGES = 128
const MAX_POLLS = 64

const MESSAGES = Object.freeze({
  INVALID_INPUT: 'Snowflake 配置或查询参数无效；需要 Snowflake HTTPS 主机、DATABASE/SCHEMA、仓库及 PAT',
  DB_UNAVAILABLE: '无法连接 Snowflake SQL API；请检查网络、TLS 证书及 PAT 设置',
  QUERY_FAILED: 'Snowflake 查询失败；请检查 PAT、访问权限及查询语法',
  QUERY_TIMEOUT: 'Snowflake 查询超时',
  QUERY_CANCELLED: 'Snowflake 查询已取消',
  RESPONSE_TOO_LARGE: 'Snowflake 查询响应超过大小或分页限制，请缩小查询范围',
  INVALID_RESPONSE: 'Snowflake SQL API 未返回有效的单结果集响应',
})

export class SnowflakeError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(MESSAGES, code) ? code : 'QUERY_FAILED'
    super(MESSAGES[safeCode])
    this.name = 'SnowflakeError'
    this.code = safeCode
  }
}

function validName(value) {
  return typeof value === 'string' && value.length <= 255 && value.trim() !== '' && !/[\x00-\x1f\x7f]/.test(value)
}

function databaseSchema(value) {
  const parts = typeof value === 'string' && value.length <= 511 ? value.split('/') : []
  if (parts.length !== 2 || !parts.every(validName)) throw new SnowflakeError('INVALID_INPUT')
  return parts
}

export function isSnowflakeHost(host) {
  return typeof host === 'string' && host.length <= 253 && host.toLowerCase().endsWith(ACCOUNT_SUFFIX) &&
    host.split('.').every(label => DNS_LABEL.test(label))
}

function endpoint(connection) {
  const { host, port = 443, ssl = true } = connection ?? {}
  if (port !== 443 || ssl !== true || !isSnowflakeHost(host)) {
    throw new SnowflakeError('INVALID_INPUT')
  }
  return new URL(`https://${host}${PATH}`)
}

function boundedInt(value, defaultValue, max) {
  if (value == null) return defaultValue
  if (!Number.isSafeInteger(value) || value < 1) throw new SnowflakeError('INVALID_INPUT')
  return Math.min(value, max)
}

// The server independently enforces multi_statement_count=1. This local scan
// rejects batches before sending them; the caller still owns read-only policy.
function validateStatement(sql) {
  const fail = () => { throw new SnowflakeError('INVALID_INPUT') }
  if (typeof sql !== 'string' || Buffer.byteLength(sql) > MAX_SQL_BYTES || sql.includes('\0')) fail()
  let i = 0
  let started = false
  let ended = false
  while (i < sql.length) {
    const ch = sql[i++]
    if (/[ \t\r\n\f\v]/.test(ch)) continue
    if (ch === '-' && sql[i] === '-') {
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++
      continue
    }
    if (ch === '/' && sql[i] === '*') {
      const end = sql.indexOf('*/', i + 1)
      const nested = sql.indexOf('/*', i + 1)
      if (end < 0 || (nested >= 0 && nested < end)) fail()
      i = end + 2
      continue
    }
    if (ended) fail()
    if (ch === ';') {
      if (!started) fail()
      ended = true
      continue
    }
    started = true
    if (ch === '$' && sql[i] === '$') {
      const end = sql.indexOf('$$', i + 1)
      if (end < 0) fail()
      i = end + 2
    } else if (ch === "'" || ch === '"') {
      let closed = false
      while (i < sql.length) {
        const c = sql[i++]
        if (c === '\\' && ch === "'") i++
        else if (c === ch) {
          if (sql[i] === ch) i++
          else { closed = true; break }
        }
      }
      if (!closed) fail()
    }
  }
  if (!started) fail()
}

// https.request never follows redirects. Explicitly require verification even
// if the process set NODE_TLS_REJECT_UNAUTHORIZED=0, and do not use a proxy agent.
function requestHttps(url, { method, headers, body, signal }) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, {
      method, headers, signal, agent: false, rejectUnauthorized: true, minVersion: 'TLSv1.2',
    }, res => {
      const encoding = res.headers['content-encoding']?.toLowerCase()
      if (encoding && encoding !== 'identity' && encoding !== 'gzip') {
        res.destroy()
        reject(new SnowflakeError('INVALID_RESPONSE'))
        return
      }
      const stream = encoding === 'gzip' ? createGunzip() : res
      if (stream !== res) pipeline(res, stream, () => {})
      resolve({
        status: res.statusCode,
        headers: { get: name => res.headers[name.toLowerCase()] ?? null },
        body: Readable.toWeb(stream, { strategy: { highWaterMark: 64 * 1024, size: chunk => chunk.byteLength } }),
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

function discard(stream) {
  try { stream?.cancel()?.catch(() => {}) } catch { /* already closed */ }
}

async function readJson(response, budget, signal) {
  const body = response?.body
  const encoding = response.headers?.get('content-encoding')?.toLowerCase()
  const length = response.headers?.get('content-length')
  // Compressed Content-Length is not an estimate of the decoded bytes.
  if ((!encoding || encoding === 'identity') && /^\d+$/.test(length ?? '') && Number(length) > budget.left) {
    discard(body)
    throw new SnowflakeError('RESPONSE_TOO_LARGE')
  }
  if (typeof body?.getReader !== 'function') throw new SnowflakeError('INVALID_RESPONSE')
  const reader = body.getReader()
  const onAbort = () => discard(reader)
  signal.addEventListener('abort', onAbort, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  try {
    signal.throwIfAborted()
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      if (!(value instanceof Uint8Array)) throw new SnowflakeError('INVALID_RESPONSE')
      budget.left -= value.byteLength
      if (budget.left < 0) throw new SnowflakeError('RESPONSE_TOO_LARGE')
      text += decoder.decode(value, { stream: true })
    }
    const result = JSON.parse(text + decoder.decode())
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new SnowflakeError('INVALID_RESPONSE')
    return result
  } catch (error) {
    discard(reader)
    signal.throwIfAborted()
    if (error instanceof SnowflakeError) throw error
    throw new SnowflakeError('INVALID_RESPONSE')
  } finally {
    signal.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

function cancelStatement(fetchImpl, url, headers) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CANCEL_TIMEOUT_MS)
  timer.unref?.()
  // Best effort, outside the user's deadline. Never read or report the body.
  void (async () => {
    try {
      const response = await fetchImpl(new URL(url), { method: 'POST', headers: { ...headers }, signal: controller.signal, redirect: 'error' })
      discard(response?.body)
    } catch { /* ignore cancellation errors */ } finally { clearTimeout(timer) }
  })()
}

function checkResult(result, handle) {
  if ((result.statementHandles != null && (!Array.isArray(result.statementHandles) || result.statementHandles.length > 0)) ||
      (result.statementHandle != null && (typeof result.statementHandle !== 'string' || !HANDLE.test(result.statementHandle) ||
       (handle && handle.toLowerCase() !== result.statementHandle.toLowerCase())))) throw new SnowflakeError('INVALID_RESPONSE')
  if (result.code === '391908') throw new SnowflakeError('RESPONSE_TOO_LARGE')
  if (result.sqlState != null && result.sqlState !== '00000') throw new SnowflakeError('QUERY_FAILED')
}

async function run(connection, token, sql, options, bindings) {
  const url = endpoint(connection)
  const [database, schema] = databaseSchema(connection.database)
  const { warehouseId: warehouse, user: role } = connection
  if (!validName(warehouse) || (role != null && role !== '' && !validName(role)) ||
      typeof token !== 'string' || token.length > 8192 || !/^[a-z\d._~+/-]+=*(?![\s\S])/i.test(token)) {
    throw new SnowflakeError('INVALID_INPUT')
  }
  validateStatement(sql)
  const queryTimeoutMs = boundedInt(options.queryTimeoutMs, DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS)
  const maxRows = boundedInt(options.maxRows, DEFAULT_MAX_ROWS, MAX_COLUMNS)
  const maxPages = boundedInt(options.maxPages, MAX_PAGES, MAX_PAGES)
  const pollIntervalMs = boundedInt(options.pollIntervalMs, 250, 2_000)
  const budget = { left: boundedInt(options.maxResponseBytes, MAX_RESPONSE_BYTES, MAX_RESPONSE_BYTES) }
  const fetchImpl = options.fetchImpl ?? requestHttps
  const externalSignal = options.signal
  if (typeof fetchImpl !== 'function' || (externalSignal != null && !(externalSignal instanceof AbortSignal))) {
    throw new SnowflakeError('INVALID_INPUT')
  }
  if (externalSignal?.aborted) throw new SnowflakeError('QUERY_CANCELLED')

  const headers = {
    Authorization: `Bearer ${token}`,
    'X-Snowflake-Authorization-Token-Type': 'PROGRAMMATIC_ACCESS_TOKEN',
    'Content-Type': 'application/json',
    'User-Agent': 'dsh-semantic-layer/1.0',
    Accept: 'application/json',
    'Accept-Encoding': 'gzip',
  }
  const controller = new AbortController()
  const { signal } = controller
  const onExternalAbort = () => controller.abort(new SnowflakeError('QUERY_CANCELLED'))
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
  const timer = setTimeout(() => controller.abort(new SnowflakeError('QUERY_TIMEOUT')), queryTimeoutMs)
  const deadline = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  let pendingHandle

  async function send(target, method, body) {
    signal.throwIfAborted()
    let response
    try {
      response = await fetchImpl(new URL(target), {
        method, headers: { ...headers }, ...(body !== undefined && { body }), redirect: 'error', signal,
      })
    } catch (error) {
      signal.throwIfAborted()
      throw new SnowflakeError(error instanceof SnowflakeError ? error.code : 'DB_UNAVAILABLE')
    }
    if (signal.aborted || response?.redirected || (response?.status >= 300 && response?.status < 400)) {
      discard(response?.body)
      signal.throwIfAborted()
      throw new SnowflakeError('DB_UNAVAILABLE')
    }
    return response
  }

  const statementUrl = (handle, suffix = '') => new URL(`${PATH}/${handle}${suffix}`, url)

  function failedResponse(response) {
    discard(response?.body)
    const status = response?.status
    if (status === 408) return new SnowflakeError('QUERY_TIMEOUT')
    if (status >= 500) return new SnowflakeError('DB_UNAVAILABLE')
    if (status >= 400) return new SnowflakeError('QUERY_FAILED')
    return new SnowflakeError('INVALID_RESPONSE')
  }

  async function execute() {
    const submit = new URL(url)
    submit.searchParams.set('async', 'true')
    let response = await send(submit, 'POST', JSON.stringify({
      statement: sql, timeout: Math.ceil(queryTimeoutMs / 1000), database, schema, warehouse, ...(role && { role }),
      parameters: { multi_statement_count: '1', rows_per_resultset: maxRows },
      ...(bindings && { bindings }),
    }))
    let polls = 0
    let sleepMs = pollIntervalMs
    while (response?.status === 202 || (pendingHandle && response?.status === 429)) {
      if (response.status === 202) {
        const status = await readJson(response, budget, signal)
        checkResult(status, pendingHandle)
        if (!status.statementHandle) throw new SnowflakeError('INVALID_RESPONSE')
        pendingHandle ??= status.statementHandle
        sleepMs = pollIntervalMs
      } else {
        discard(response.body)
        const retryAfter = response.headers?.get('retry-after')
        const retryMs = /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter) * 1000 : Date.parse(retryAfter ?? '') - Date.now()
        sleepMs = Number.isFinite(retryMs) && retryMs > sleepMs ? retryMs : Math.min(2 * sleepMs, 2_000)
      }
      if (polls++ >= MAX_POLLS) throw new SnowflakeError('QUERY_TIMEOUT')
      await delay(Math.min(sleepMs, queryTimeoutMs), undefined, { signal })
      // Ignore statementStatusUrl and Link. Only the validated UUID changes the fixed endpoint.
      response = await send(statementUrl(pendingHandle), 'GET')
    }
    if (response?.status === 408 || response?.status === 422) pendingHandle = undefined // Server reports a terminal result.
    if (response?.status !== 200) throw failedResponse(response)

    const handle = pendingHandle
    pendingHandle = undefined // Execution is complete; abandoning downloads does not require cancellation.
    const result = await readJson(response, budget, signal)
    checkResult(result, handle)
    const meta = result.resultSetMetaData
    if (!Array.isArray(meta?.rowType) || !meta.rowType.length || meta.rowType.length > MAX_COLUMNS ||
        !meta.rowType.every(column => typeof column?.name === 'string') || (meta.format != null && meta.format !== 'jsonv2')) {
      throw new SnowflakeError('INVALID_RESPONSE')
    }
    const partitions = meta.partitionInfo
    if (partitions != null && !Array.isArray(partitions)) throw new SnowflakeError('INVALID_RESPONSE')
    const columns = meta.rowType.map(column => column.name)
    const rows = []
    function append(data) {
      if (!Array.isArray(data)) throw new SnowflakeError('INVALID_RESPONSE')
      for (const row of data) {
        if (rows.length === maxRows) return
        if (!Array.isArray(row) || row.length !== columns.length ||
            !row.every(value => value === null || typeof value === 'string')) throw new SnowflakeError('INVALID_RESPONSE')
        rows.push(row)
      }
    }
    append(result.data)
    const resultHandle = handle ?? result.statementHandle
    for (let partition = 1; partition < (partitions?.length ?? 0) && rows.length < maxRows; partition++) {
      if (partition >= maxPages || partitions[partition]?.uncompressedSize > budget.left) throw new SnowflakeError('RESPONSE_TOO_LARGE')
      if (!resultHandle) throw new SnowflakeError('INVALID_RESPONSE')
      const page = await send(statementUrl(resultHandle, `?partition=${partition}`), 'GET')
      if (page?.status !== 200) throw failedResponse(page)
      const part = await readJson(page, budget, signal)
      checkResult(part, resultHandle)
      append(part.data)
    }
    if (meta.numRows != null && (!Number.isSafeInteger(meta.numRows) || meta.numRows < 0 ||
        rows.length !== Math.min(maxRows, meta.numRows))) throw new SnowflakeError('INVALID_RESPONSE')
    return { columns, rows }
  }

  try {
    return await Promise.race([deadline, execute()])
  } catch (error) {
    if (signal.aborted) throw signal.reason
    if (error instanceof SnowflakeError) throw error
    throw new SnowflakeError('INVALID_RESPONSE')
  } finally {
    clearTimeout(timer)
    externalSignal?.removeEventListener('abort', onExternalAbort)
    if (pendingHandle) cancelStatement(fetchImpl, statementUrl(pendingHandle, '/cancel'), headers)
  }
}

export function snowflakeQuery(connection, token, sql, options = {}) {
  return run(connection, token, sql, options ?? {})
}

const quoteIdentifier = value => `"${value.replaceAll('"', '""')}"`
const textBinding = value => ({ type: 'TEXT', value })

export async function snowflakeListTables(connection, token, options = {}) {
  const [database, schema] = databaseSchema(connection?.database)
  const { rows } = await run(connection, token, `SELECT table_name, table_schema, table_type, comment
    FROM ${quoteIdentifier(database)}.INFORMATION_SCHEMA.TABLES
    WHERE table_schema = ? AND table_type IN ('BASE TABLE', 'VIEW', 'MATERIALIZED VIEW', 'EXTERNAL TABLE')
    ORDER BY table_name LIMIT ${MAX_TABLES}`, { ...options, maxRows: MAX_TABLES }, { 1: textBinding(schema) })
  return rows.map(([name, schema, type, comment]) => ({
    name: String(name), schema: String(schema), comment: String(comment ?? ''), type: /VIEW$/.test(type ?? '') ? 'view' : 'table',
  }))
}

export async function snowflakeListColumns(connection, token, table, options = {}) {
  const [database, schema] = databaseSchema(connection?.database)
  const { tableName, database: tableSchema } = table ?? {}
  if (!validName(tableName) || (tableSchema != null && tableSchema !== '' && tableSchema !== schema)) throw new SnowflakeError('INVALID_INPUT')
  const { rows } = await run(connection, token, `SELECT column_name, data_type, comment
    FROM ${quoteIdentifier(database)}.INFORMATION_SCHEMA.COLUMNS
    WHERE table_schema = ? AND table_name = ?
    ORDER BY ordinal_position LIMIT ${MAX_COLUMNS}`, { ...options, maxRows: MAX_COLUMNS }, { 1: textBinding(schema), 2: textBinding(tableName) })
  return rows.map(([name, type, description]) => ({ name: String(name), type: String(type ?? ''), description: String(description ?? '') }))
}
