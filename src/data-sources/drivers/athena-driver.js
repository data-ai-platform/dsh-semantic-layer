/** AWS Athena SQL transport. IAM, not the catalog/database context, controls data access. */
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { guardReadOnlySql, scanSql } from '../../../sql-guard.js'

const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 120_000
const CANCEL_TIMEOUT_MS = 1_000
const DEFAULT_MAX_ROWS = 501 // Keep the caller's truncation sentinel.
const MAX_ROWS = 4_000
const MAX_TABLES = 2_000
const MAX_COLUMNS = 4_000
const MAX_PAGES = 128
const MAX_POLLS = 512
const PAGE_SIZE = 50
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024 // Per HTTP body and aggregate retained result.
const SQL_ENGINE = 'Athena engine version 3'
const REGION = /^[a-z]{2}(?:-[a-z0-9]+)+-\d+(?![\s\S])/
const WORKGROUP = /^[A-Za-z0-9._-]{1,128}(?![\s\S])/
const QUERY_ID = /^[A-Za-z0-9_-]{1,128}(?![\s\S])/
const S3_LOCATION = /^s3:\/\/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](?:\/[^\x00-\x1f\x7f?#]*)?(?![\s\S])/

const MESSAGES = Object.freeze({
  INVALID_INPUT: 'Athena 配置或查询参数无效；需要 AWS 区域、CATALOG/DATABASE 和工作组',
  DRIVER_MISSING: 'AWS Athena SDK 不可用',
  DB_UNAVAILABLE: '无法访问 AWS Athena；请检查 AWS 默认凭证链、IAM 权限、区域和网络',
  WORKGROUP_CONFIG: '需要启用 Athena SQL 引擎版本 3 且强制使用工作组查询结果配置；请优先选择 Athena 托管结果',
  QUERY_FAILED: 'Athena 查询失败；请检查查询语法、IAM 权限和工作组设置',
  QUERY_TIMEOUT: 'Athena 查询超时',
  QUERY_CANCELLED: 'Athena 查询已取消',
  RESPONSE_TOO_LARGE: 'Athena 响应超过大小或分页限制，请缩小查询范围',
  INVALID_RESPONSE: 'AWS Athena 返回了无效响应',
})

export class AthenaError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(MESSAGES, code) ? code : 'QUERY_FAILED'
    super(MESSAGES[safeCode])
    this.name = 'AthenaError'
    this.code = safeCode
  }
}

function fail(code) { throw new AthenaError(code) }

function validName(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[\/\x00-\x1f\x7f]/.test(value)
}

function parseConnection(connection) {
  const { database: path, location: region, warehouseId: workgroup } = connection ?? {}
  const parts = typeof path === 'string' && path.length <= 385 ? path.split('/') : []
  if (parts.length !== 2 || !validName(parts[0], 256) || !validName(parts[1], 128) ||
      typeof region !== 'string' || region.length > 63 || !REGION.test(region) ||
      typeof workgroup !== 'string' || !WORKGROUP.test(workgroup)) fail('INVALID_INPUT')
  return { catalog: parts[0], database: parts[1], region, workgroup }
}

function boundedInt(value, fallback, max) {
  if (value == null) return fallback
  if (!Number.isSafeInteger(value) || value < 1) fail('INVALID_INPUT')
  return Math.min(value, max)
}

function checkedSql(sql) {
  try {
    // SQL submitted by the shared layer is already limited. Validate direct
    // callers too, and send the normalized (comment-free) SQL to AWS.
    const statement = guardReadOnlySql(sql, { dialect: 'trino' }).sql
    if (/\b(?:UNLOAD|LAMBDA|PREPARE|S3SELECT)\b/i.test(scanSql(statement, 'trino').code)) fail('INVALID_INPUT')
    return statement
  } catch { fail('INVALID_INPUT') }
}

function raceAbort(task, signal) {
  if (signal.aborted) return Promise.reject(signal.reason)
  let onAbort
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
  })
  return Promise.race([aborted, Promise.resolve().then(() => { signal.throwIfAborted(); return task() })])
    .finally(() => signal.removeEventListener('abort', onAbort))
}

function installBodyLimit(client) {
  // Run inside the SDK's deserialize step, before the JSON protocol buffers a
  // page. The Node HTTP handler exposes the response body as a readable stream.
  client.middlewareStack.add(next => async args => {
    const result = await next(args)
    const response = result.response
    const body = response?.body
    const size = body instanceof Uint8Array ? body.byteLength : Number(response?.headers?.['content-length'])
    if (size > MAX_RESPONSE_BYTES) {
      body?.destroy?.()
      fail('RESPONSE_TOO_LARGE')
    }
    if (body != null && !(body instanceof Uint8Array)) {
      if (!body[Symbol.asyncIterator]) fail('INVALID_RESPONSE')
      const chunks = []
      let bytes = 0
      for await (const chunk of body) {
        if (!(chunk instanceof Uint8Array)) fail('INVALID_RESPONSE')
        bytes += chunk.byteLength
        if (bytes > MAX_RESPONSE_BYTES) fail('RESPONSE_TOO_LARGE')
        chunks.push(chunk)
      }
      response.body = Buffer.concat(chunks, bytes)
    }
    return result
  }, { name: 'semanticAthenaBodyLimit', step: 'deserialize', priority: 'low' })
}

async function stopQuery(client, sdk, id) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CANCEL_TIMEOUT_MS)
  try {
    await raceAbort(() => client.send(new sdk.StopQueryExecutionCommand({ QueryExecutionId: id }), {
      abortSignal: controller.signal,
    }), controller.signal)
  } catch { /* Best effort. Never expose AWS cancellation errors. */ } finally { clearTimeout(timer) }
}

async function run(config, options, task) {
  const external = options.signal
  if (external != null && !(external instanceof AbortSignal)) fail('INVALID_INPUT')
  if (external?.aborted) fail('QUERY_CANCELLED')
  const timeoutMs = boundedInt(options.queryTimeoutMs, DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS)
  const budget = { left: boundedInt(options.maxResponseBytes, MAX_RESPONSE_BYTES, MAX_RESPONSE_BYTES) }
  const controller = new AbortController()
  const { signal } = controller
  const onCancel = () => controller.abort(new AthenaError('QUERY_CANCELLED'))
  external?.addEventListener('abort', onCancel, { once: true })
  const timer = setTimeout(() => controller.abort(new AthenaError('QUERY_TIMEOUT')), timeoutMs)
  let sdk, client, pendingId

  try {
    try {
      // `sdk` is an internal test seam; never populate it from connection data.
      sdk = options.sdk ?? await raceAbort(() => import('@aws-sdk/client-athena'), signal)
    } catch { fail('DRIVER_MISSING') }
    if (typeof sdk.AthenaClient !== 'function') fail('DRIVER_MISSING')
    // The SDK resolves the official regional endpoint and uses its default
    // credential provider chain. No user-configured AWS endpoint overrides.
    client = new sdk.AthenaClient({
      region: config.region, ignoreConfiguredEndpointUrls: true, maxAttempts: 2,
      requestHandler: { httpsAgent: { rejectUnauthorized: true, minVersion: 'TLSv1.2' } },
    })
    // A fake SDK can omit the HTTP stack when it returns already decoded data.
    if (client.middlewareStack) installBodyLimit(client)

    async function send(command, input, code = 'QUERY_FAILED') {
      try {
        return await raceAbort(() => client.send(new sdk[`${command}Command`](input), { abortSignal: signal }), signal)
      } catch (error) {
        if (signal.aborted) throw signal.reason
        if (error instanceof AthenaError) throw error
        const unavailable = ['AccessDeniedException', 'UnrecognizedClientException', 'CredentialsProviderError',
          'ExpiredTokenException', 'InvalidSignatureException', 'TimeoutError', 'NetworkingError'].includes(error?.name) ||
          ['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN', 'ETIMEDOUT'].includes(error?.code)
        fail(unavailable ? 'DB_UNAVAILABLE' : code)
      }
    }

    const result = await task({ send, signal, budget, pending: id => { pendingId = id } })
    signal.throwIfAborted()
    return result
  } catch (error) {
    if (signal.aborted) throw signal.reason
    if (error instanceof AthenaError) throw error
    fail('DB_UNAVAILABLE')
  } finally {
    clearTimeout(timer)
    external?.removeEventListener('abort', onCancel)
    // Only queries with a known ID and no terminal status can be stopped.
    if (pendingId) await stopQuery(client, sdk, pendingId)
    try { client?.destroy() } catch { /* never surface disposal errors */ }
  }
}

async function checkWorkgroup(send, name) {
  const { WorkGroup } = await send('GetWorkGroup', { WorkGroup: name }, 'DB_UNAVAILABLE') ?? {}
  const cfg = WorkGroup?.Configuration
  if (WorkGroup?.Name !== name || WorkGroup.State !== 'ENABLED' ||
      cfg?.EnforceWorkGroupConfiguration !== true || cfg.EngineVersion?.EffectiveEngineVersion !== SQL_ENGINE) fail('WORKGROUP_CONFIG')
  const location = cfg.ResultConfiguration?.OutputLocation
  if (cfg.ManagedQueryResultsConfiguration?.Enabled === true) {
    if (location) fail('WORKGROUP_CONFIG')
    return { managed: true }
  }
  if (typeof location !== 'string' || location.length > 2048 || !S3_LOCATION.test(location)) fail('WORKGROUP_CONFIG')
  return { managed: false, prefix: location.endsWith('/') ? location : `${location}/` }
}

function verifyExecution(execution, output, { workgroup, catalog, database }, id) {
  const executionContext = execution.QueryExecutionContext
  if (execution.QueryExecutionId !== id || execution.WorkGroup !== workgroup ||
      executionContext?.Catalog !== catalog || executionContext.Database !== database ||
      execution.EngineVersion?.EffectiveEngineVersion !== SQL_ENGINE) fail('INVALID_RESPONSE')
  const managed = execution.ManagedQueryResultsConfiguration?.Enabled === true
  const resultLocation = execution.ResultConfiguration?.OutputLocation
  if (output.managed !== managed || (managed ? Boolean(resultLocation) :
    (typeof resultLocation !== 'string' || !S3_LOCATION.test(resultLocation) || !resultLocation.startsWith(output.prefix)))) {
    fail('WORKGROUP_CONFIG')
  }
}

function text(value, budget) {
  if (typeof value !== 'string') fail('INVALID_RESPONSE')
  budget.left -= Buffer.byteLength(value) + 8
  if (budget.left < 0) fail('RESPONSE_TOO_LARGE')
  return value
}

function pageToken(value, seen, budget) {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !value.length || value.length > 1024 || seen.has(value)) fail('INVALID_RESPONSE')
  seen.add(text(value, budget))
  return value
}

async function readResults(send, id, maxRows, maxPages, budget) {
  let token, columns
  const seen = new Set()
  const rows = []
  for (let page = 0; ; page++) {
    if (page >= maxPages) fail('RESPONSE_TOO_LARGE')
    const n = Math.min(PAGE_SIZE, maxRows - rows.length + (page === 0 ? 1 : 0))
    const result = await send('GetQueryResults', {
      QueryExecutionId: id, QueryResultType: 'DATA_ROWS', MaxResults: n, ...(token && { NextToken: token }),
    })
    const { Rows: pageRows, ResultSetMetadata } = result?.ResultSet ?? {}
    if (!Array.isArray(pageRows) || pageRows.length > n) fail('INVALID_RESPONSE')
    const info = ResultSetMetadata?.ColumnInfo
    if (page === 0 || info !== undefined) {
      if (!Array.isArray(info) || !info.length || info.length > MAX_COLUMNS) fail('INVALID_RESPONSE')
      const names = info.map(col => text(col?.Label || col?.Name, budget))
      if (columns && (columns.length !== names.length || columns.some((col, i) => col !== names[i]))) fail('INVALID_RESPONSE')
      columns ??= names
    }
    // Athena DATA_ROWS for SELECT includes its header only on the first page.
    for (let i = page === 0 ? 1 : 0; i < pageRows.length; i++) {
      const data = pageRows[i]?.Data
      if (!Array.isArray(data) || data.length > columns.length) fail('INVALID_RESPONSE')
      rows.push(columns.map((_, column) => {
        const cell = data[column]?.VarCharValue
        if (cell !== undefined) return text(cell, budget)
        budget.left -= 8
        if (budget.left < 0) fail('RESPONSE_TOO_LARGE')
        return null
      }))
    }
    if (rows.length >= maxRows) break
    token = pageToken(result.NextToken, seen, budget)
    if (!token) break
  }
  return { columns, rows }
}

export async function athenaQuery(connection, _unusedSecret, sql, options = {}) {
  options ??= {}
  const config = parseConnection(connection)
  const statement = checkedSql(sql)
  const { catalog, database, workgroup } = config
  const maxRows = boundedInt(options.maxRows, DEFAULT_MAX_ROWS, MAX_ROWS)
  const maxPages = boundedInt(options.maxPages, MAX_PAGES, MAX_PAGES)
  const pollIntervalMs = boundedInt(options.pollIntervalMs, 250, 2_000)

  return run(config, options, async ({ send, signal, budget, pending }) => {
    const output = await checkWorkgroup(send, workgroup)
    const started = await send('StartQueryExecution', {
      QueryString: statement, ClientRequestToken: randomUUID(), WorkGroup: workgroup,
      QueryExecutionContext: { Catalog: catalog, Database: database },
      // No ResultConfiguration, result reuse, endpoint, or S3 output overrides.
    })
    const id = started?.QueryExecutionId
    if (typeof id !== 'string' || !QUERY_ID.test(id)) fail('INVALID_RESPONSE')
    pending(id)
    for (let poll = 0; poll < MAX_POLLS; poll++) {
      const result = await send('GetQueryExecution', { QueryExecutionId: id })
      const execution = result?.QueryExecution
      switch (execution?.Status?.State) {
        case 'SUCCEEDED':
          pending(undefined)
          verifyExecution(execution, output, config, id)
          return readResults(send, id, maxRows, maxPages, budget)
        case 'FAILED':
          pending(undefined); fail('QUERY_FAILED'); break
        case 'CANCELLED':
          pending(undefined); fail('QUERY_CANCELLED'); break
        case 'RUNNING':
        case 'QUEUED':
          await delay(pollIntervalMs, undefined, { signal }); break
        default: fail('INVALID_RESPONSE')
      }
    }
    fail('QUERY_TIMEOUT')
  })
}

export async function athenaListTables(connection, _unusedSecret, options = {}) {
  options ??= {}
  const config = parseConnection(connection)
  const { catalog, database, workgroup } = config
  const maxPages = boundedInt(options.maxPages, MAX_PAGES, MAX_PAGES)
  return run(config, options, async ({ send, budget }) => {
    const seen = new Set()
    const tables = []
    let token
    for (let page = 0; ; page++) {
      if (page >= maxPages) fail('RESPONSE_TOO_LARGE')
      const max = Math.min(PAGE_SIZE, MAX_TABLES - tables.length)
      const result = await send('ListTableMetadata', {
        CatalogName: catalog, DatabaseName: database, WorkGroup: workgroup, MaxResults: max,
        AttributesToGet: ['NAME', 'TABLE_TYPE'], ...(token && { NextToken: token }),
      }, 'DB_UNAVAILABLE')
      const list = result?.TableMetadataList ?? []
      if (!Array.isArray(list) || list.length > max) fail('INVALID_RESPONSE')
      for (const table of list) {
        const name = text(table?.Name, budget)
        if (!validName(name, 128) || name.includes('.')) continue
        tables.push({ name, schema: database, comment: '', type: /VIEW$/i.test(table.TableType ?? '') ? 'view' : 'table' })
      }
      if (tables.length >= MAX_TABLES) break
      token = pageToken(result?.NextToken, seen, budget)
      if (!token) break
    }
    return tables
  })
}

export async function athenaListColumns(connection, _unusedSecret, table, options = {}) {
  const config = parseConnection(connection)
  const { catalog, database, workgroup } = config
  const { tableName, database: tableDatabase } = table ?? {}
  if (!validName(tableName, 128) || tableName.includes('.') ||
      (tableDatabase != null && tableDatabase !== '' && tableDatabase !== database)) fail('INVALID_INPUT')
  return run(config, options ?? {}, async ({ send, budget }) => {
    const result = await send('GetTableMetadata', {
      CatalogName: catalog, DatabaseName: database, WorkGroup: workgroup, TableName: tableName,
    }, 'DB_UNAVAILABLE')
    const metadata = result?.TableMetadata
    if (metadata?.Name !== tableName) fail('INVALID_RESPONSE')
    const columns = metadata.Columns ?? []
    const partitions = metadata.PartitionKeys ?? []
    if (!Array.isArray(columns) || !Array.isArray(partitions)) fail('INVALID_RESPONSE')
    if (columns.length + partitions.length > MAX_COLUMNS) fail('RESPONSE_TOO_LARGE')
    const seen = new Set()
    const output = []
    for (const column of [...columns, ...partitions]) {
      const name = text(column?.Name, budget)
      if (seen.has(name)) continue // Some catalogs include partitions in both arrays.
      seen.add(name)
      output.push({ name, type: text(column.Type ?? '', budget), description: text(column.Comment ?? '', budget) })
    }
    return output
  })
}
