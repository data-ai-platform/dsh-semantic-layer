/** BigQuery transport for guarded SQL. Use ADC with a least-privilege principal. */
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const API_ENDPOINT = 'https://bigquery.googleapis.com'
const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9](?![\s\S])/
const DATASET_ID = /^[A-Za-z0-9_]{1,1024}(?![\s\S])/
const REGION = /^[a-z]+(?:-[a-z]+)+[0-9]+(?![\s\S])/
const TABLE_ID = /^[\p{L}\p{M}\p{N}\p{Pc}\p{Pd}\p{Zs}]+(?![\s\S])/u
const MAX_BYTES_BILLED = String(1024 ** 3)
const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 120_000
const DEFAULT_MAX_ROWS = 501 // Includes the caller's truncation sentinel.
const MAX_TABLES = 2_000
const MAX_COLUMNS = 4_000
const PAGE_SIZE = 100
const MAX_PAGES = 128
const MAX_SQL_BYTES = 1024 * 1024
const RESULTS_BYTES = 8 * 1024 * 1024
const METADATA_BYTES = 4 * 1024 * 1024

const MESSAGES = Object.freeze({
  INVALID_INPUT: 'BigQuery 配置或查询参数无效；需要 PROJECT/DATASET 和数据集位置',
  DB_UNAVAILABLE: '无法连接 BigQuery；请检查网络与应用默认凭据（ADC）',
  QUERY_FAILED: 'BigQuery 查询失败；请检查查询语法、访问权限、数据集位置和扫描量限制',
  QUERY_TIMEOUT: 'BigQuery 查询超时',
  QUERY_CANCELLED: 'BigQuery 查询已取消',
  INVALID_RESPONSE: 'BigQuery 未返回有效的结果',
  RESPONSE_TOO_LARGE: 'BigQuery 响应超出大小或分页限制，请缩小查询范围',
})

export class BigQueryError extends Error {
  constructor(code) {
    const safeCode = Object.hasOwn(MESSAGES, code) ? code : 'QUERY_FAILED'
    super(MESSAGES[safeCode])
    this.name = 'BigQueryError'
    this.code = safeCode
  }
}

function connectionScope(connection) {
  const path = connection?.database
  const parts = typeof path === 'string' && path.length <= 1055 ? path.split('/') : []
  const [projectId, datasetId] = parts
  const rawLocation = connection?.location
  const location = typeof rawLocation === 'string' && rawLocation.length <= 64 ? rawLocation.toLowerCase() : ''
  if (parts.length !== 2 || !PROJECT_ID.test(projectId) || !DATASET_ID.test(datasetId) ||
      !(['us', 'eu'].includes(location) || REGION.test(location))) throw new BigQueryError('INVALID_INPUT')
  return { projectId, datasetId, location: location.length === 2 ? location.toUpperCase() : location }
}

function validTableName(name) {
  return typeof name === 'string' && name.length <= 1024 && Buffer.byteLength(name) <= 1024 &&
    name.trim().length > 0 && TABLE_ID.test(name)
}

function bounded(value, fallback, max) {
  if (value == null) return fallback
  if (!Number.isSafeInteger(value) || value < 1) throw new BigQueryError('INVALID_INPUT')
  return Math.min(value, max)
}

// Do not pass SDK errors (which can carry credentials, SQL, and request bodies) to callers.
async function sdkCall(fn) {
  try { return await fn() } catch (error) {
    const code = error?.code ?? error?.response?.status
    throw new BigQueryError(
      [400, 401, 403, 404, 409].includes(Number(code)) ? 'QUERY_FAILED' : 'DB_UNAVAILABLE',
    )
  }
}

async function makeClient({ projectId, location }, injected) {
  // The SDK may prioritize its emulator environment variable even if apiEndpoint is supplied.
  if (!injected && process.env.BIGQUERY_EMULATOR_HOST !== undefined) throw new BigQueryError('DB_UNAVAILABLE')
  return sdkCall(async () => {
    const BigQuery = injected ?? (await import('@google-cloud/bigquery')).BigQuery
    return new BigQuery({ projectId, location, apiEndpoint: API_ENDPOINT, universeDomain: 'googleapis.com', autoRetry: false })
  })
}

async function timed(scope, options, operation) {
  const timeout = bounded(options.queryTimeoutMs ?? options.timeoutMs, DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS)
  const signal = options.signal
  if ((options.BigQuery != null && typeof options.BigQuery !== 'function') ||
      (signal != null && !(signal instanceof AbortSignal))) throw new BigQueryError('INVALID_INPUT')
  if (signal?.aborted) throw new BigQueryError('QUERY_CANCELLED')

  const controller = new AbortController()
  const onAbort = () => controller.abort(new BigQueryError('QUERY_CANCELLED'))
  const stopAt = performance.now() + timeout
  const expire = () => controller.abort(new BigQueryError('QUERY_TIMEOUT'))
  const timer = setTimeout(expire, timeout)
  signal?.addEventListener('abort', onAbort, { once: true })
  const failure = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true }))
  function check() {
    if (performance.now() >= stopAt) expire()
    controller.signal.throwIfAborted()
  }

  try {
    return await Promise.race([failure, (async () => {
      const client = await makeClient(scope, options.BigQuery)
      check()
      const result = await operation(client, { timeout, check, signal: controller.signal })
      check()
      return result
    })()])
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason
    if (error instanceof BigQueryError) throw error
    throw new BigQueryError('INVALID_RESPONSE')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

function byteBudget(limit) {
  return value => {
    const json = JSON.stringify(value, (_, cell) => typeof cell === 'bigint' ? cell.toString() : cell)
    limit -= Buffer.byteLength(json)
    if (limit < 0) throw new BigQueryError('RESPONSE_TOO_LARGE')
    return json
  }
}

function nextPage(next, rawToken, seen) {
  const token = rawToken || next?.pageToken
  if (token == null || token === '') {
    if (next != null) throw new BigQueryError('INVALID_RESPONSE')
    return undefined
  }
  if (typeof token !== 'string' || token.length > 16_384 || seen.has(token) ||
      (next?.pageToken != null && token !== next.pageToken)) throw new BigQueryError('INVALID_RESPONSE')
  seen.add(token)
  return token
}

function cancelJob(job) {
  // Do not wait for a cancellation response or let its rejection escape.
  void Promise.resolve().then(() => job?.cancel()).catch(() => {})
}

async function queryResults(job, maxRows, { signal, check }, budget) {
  const rows = []
  const seen = new Set()
  let columns, pageToken
  for (let i = 0; i < MAX_PAGES; i++) {
    check()
    // An explicit timeoutMs makes the SDK throw rather than expose an incomplete job.
    const [page, next, response] = await sdkCall(() => job.getQueryResults({
      autoPaginate: false,
      maxResults: Math.min(PAGE_SIZE, maxRows - rows.length),
      wrapIntegers: { integerTypeCastFunction: value => String(value) },
      ...(pageToken && { pageToken }),
    }))
    check()
    if (!Array.isArray(page) || !response || typeof response.jobComplete !== 'boolean') {
      throw new BigQueryError('INVALID_RESPONSE')
    }
    budget(response) // The SDK handles the wire and parses one bounded server page first.
    if (!response.jobComplete) {
      if (page.length || pageToken) throw new BigQueryError('INVALID_RESPONSE')
      await delay(100, undefined, { signal })
      continue
    }
    if (response.schema != null) {
      const fields = response.schema.fields
      if (!Array.isArray(fields)) throw new BigQueryError('INVALID_RESPONSE')
      if (fields.length > MAX_COLUMNS) throw new BigQueryError('RESPONSE_TOO_LARGE')
      const names = fields.map(field => field?.name)
      if (!names.every(name => typeof name === 'string' && name.length > 0) || new Set(names).size !== names.length ||
          (columns && (columns.length !== names.length || columns.some((name, index) => name !== names[index])))) {
        throw new BigQueryError('INVALID_RESPONSE')
      }
      columns = names
    }
    if (!columns && Array.isArray(response.errors) && response.errors.length) throw new BigQueryError('QUERY_FAILED')
    if (!columns || page.length > PAGE_SIZE) throw new BigQueryError('INVALID_RESPONSE')
    const overLimit = page.length > maxRows - rows.length
    for (const row of page) {
      if (!row || typeof row !== 'object' || !columns.every(name => Object.hasOwn(row, name))) {
        throw new BigQueryError('INVALID_RESPONSE')
      }
      // Field order is from the schema, not from JavaScript's property ordering.
      const json = budget(columns.map(name => row[name]))
      if (rows.length < maxRows) rows.push(JSON.parse(json))
    }
    pageToken = nextPage(next, response.pageToken, seen)
    if (rows.length === maxRows || !pageToken) {
      const total = response.totalRows
      const hasMore = typeof total === 'string' && /^\d{1,20}$/.test(total) && BigInt(total) > BigInt(rows.length)
      return { columns, rows, truncated: Boolean(pageToken || overLimit || hasMore) }
    }
  }
  throw new BigQueryError('RESPONSE_TOO_LARGE')
}

/** Execute guarded GoogleSQL; the configured project owns both the job and default dataset. */
export async function bigQueryQuery(connection, _unusedSecret, sql, options = {}) {
  const scope = connectionScope(connection)
  if (typeof sql !== 'string' || !sql.trim() || sql.includes('\0') || Buffer.byteLength(sql) > MAX_SQL_BYTES) {
    throw new BigQueryError('INVALID_INPUT')
  }
  options ??= {}
  const maxRows = bounded(options.maxRows, DEFAULT_MAX_ROWS, MAX_COLUMNS)
  const budget = byteBudget(bounded(options.maxResponseBytes, RESULTS_BYTES, RESULTS_BYTES))
  return timed(scope, options, async (client, control) => {
    const { projectId, datasetId, location } = scope
    const jobId = randomUUID()
    let job
    const onAbort = () => {
      if (job) cancelJob(job)
      else {
        // A jobs.insert can have succeeded without its response reaching us.
        try { cancelJob(client.job(jobId, { location })) } catch { /* best effort */ }
      }
    }
    control.signal.addEventListener('abort', onAbort, { once: true })
    try {
      const [createdJob, response] = await sdkCall(() => client.createQueryJob({
        query: sql, useLegacySql: false, defaultDataset: { projectId, datasetId }, location, jobId,
        maximumBytesBilled: MAX_BYTES_BILLED, jobTimeoutMs: control.timeout,
      }))
      job = createdJob
      // If insert completed after the deadline, the first cancel may have raced its creation.
      if (control.signal.aborted && job) cancelJob(job)
      control.check()
      if (response?.status?.errorResult) throw new BigQueryError('QUERY_FAILED')
      if (!job || typeof job.getQueryResults !== 'function') throw new BigQueryError('INVALID_RESPONSE')
      if (response) budget(response)
      return await queryResults(job, maxRows, control, budget)
    } finally {
      control.signal.removeEventListener('abort', onAbort)
    }
  })
}

export async function bigQueryListTables(connection, _unusedSecret, options = {}) {
  const scope = connectionScope(connection)
  options ??= {}
  const cap = bounded(options.maxRows, MAX_TABLES, MAX_TABLES)
  const budget = byteBudget(bounded(options.maxResponseBytes, METADATA_BYTES, METADATA_BYTES))
  return timed(scope, options, async (client, { check }) => {
    const dataset = client.dataset(scope.datasetId)
    const tables = []
    const seen = new Set()
    let pageToken
    for (let i = 0; i < MAX_PAGES; i++) {
      check()
      const [page, next, response] = await sdkCall(() => dataset.getTables({
        autoPaginate: false, maxResults: Math.min(PAGE_SIZE, cap - tables.length), ...(pageToken && { pageToken }),
      }))
      check()
      if (!Array.isArray(page) || page.length > PAGE_SIZE) throw new BigQueryError('INVALID_RESPONSE')
      // SDK Table instances reference the client; never serialize the instance itself.
      budget(response ?? page.map(table => table.metadata))
      for (const table of page) {
        const info = table?.metadata
        const ref = info?.tableReference
        const name = ref?.tableId ?? table?.id
        if (!validTableName(name) || (ref?.projectId != null && ref.projectId !== scope.projectId) ||
            (ref?.datasetId != null && ref.datasetId !== scope.datasetId)) throw new BigQueryError('INVALID_RESPONSE')
        tables.push({ name, schema: scope.datasetId, comment: typeof info?.description === 'string' ? info.description : '',
          type: info?.type === 'VIEW' || info?.type === 'MATERIALIZED_VIEW' ? 'view' : 'table' })
        if (tables.length === cap) return tables
      }
      pageToken = nextPage(next, response?.nextPageToken, seen)
      if (!pageToken) return tables
    }
    throw new BigQueryError('RESPONSE_TOO_LARGE')
  })
}

export async function bigQueryListColumns(connection, _unusedSecret, table, options = {}) {
  const scope = connectionScope(connection)
  const { tableName, database } = table ?? {}
  if (!validTableName(tableName) || (database != null && database !== '' && database !== scope.datasetId)) {
    throw new BigQueryError('INVALID_INPUT')
  }
  options ??= {}
  const cap = bounded(options.maxRows, MAX_COLUMNS, MAX_COLUMNS)
  const budget = byteBudget(bounded(options.maxResponseBytes, METADATA_BYTES, METADATA_BYTES))
  return timed(scope, options, async (client, { check }) => {
    const target = client.dataset(scope.datasetId).table(tableName)
    const [metadata] = await sdkCall(() => target.getMetadata({ fields: 'tableReference,schema' }))
    check()
    const fields = metadata?.schema?.fields
    const ref = metadata?.tableReference
    if (!Array.isArray(fields) || (ref?.projectId != null && ref.projectId !== scope.projectId) ||
        (ref?.datasetId != null && ref.datasetId !== scope.datasetId) ||
        (ref?.tableId != null && ref.tableId !== tableName)) throw new BigQueryError('INVALID_RESPONSE')
    budget(metadata)
    return fields.slice(0, cap).map(field => {
      if (typeof field?.name !== 'string' || !field.name || typeof field.type !== 'string' || !field.type) {
        throw new BigQueryError('INVALID_RESPONSE')
      }
      return { name: field.name, type: field.mode === 'REPEATED' ? `ARRAY<${field.type}>` : field.type,
        description: typeof field.description === 'string' ? field.description : '' }
    })
  })
}
