import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { BigQueryError, bigQueryListColumns, bigQueryListTables, bigQueryQuery } from '../src/data-sources/drivers/bigquery-driver.js'

const connection = { database: 'billing-project/analytics', location: 'US' }
const table = { database: 'analytics', tableName: 'orders' }
const schema = (...names) => ({ fields: names.map(name => ({ name, type: 'STRING' })) })
const result = (rows, fields, extras = {}) => [rows, extras.pageToken ? { pageToken: extras.pageToken } : null,
  { jobComplete: true, ...(fields && { schema: schema(...fields) }), ...extras }]
const safeError = code => error => error instanceof BigQueryError && error.code === code && error.cause === undefined &&
  !JSON.stringify(error).includes('DO-NOT-REVEAL') && !error.message.includes('DO-NOT-REVEAL')

function mock({ create, poll, cancel, cancelById, tables, columns } = {}) {
  const calls = []
  const job = {
    getQueryResults: options => (calls.push(['results', options]), poll(options)),
    cancel: () => (calls.push(['cancel']), cancel?.()),
  }
  class BigQuery {
    constructor(options) { calls.push(['client', options]) }
    createQueryJob(options) { calls.push(['create', options]); return create ? create(job) : [job, { status: {} }] }
    job(id, options) {
      calls.push(['job', id, options])
      return { cancel: () => (calls.push(['cancelById']), cancelById?.()) }
    }
    dataset(id) {
      calls.push(['dataset', id])
      return {
        getTables: options => (calls.push(['tables', options]), tables(options)),
        table: name => {
          calls.push(['table', name])
          return { getMetadata: options => (calls.push(['columns', options]), columns(options)) }
        },
      }
    }
  }
  return { BigQuery, calls }
}

test('creates a fixed-endpoint ADC job, pages in schema order, and preserves INT64 strings', async () => {
  const { BigQuery, calls } = mock({ poll: options => {
    if (options.pageToken) {
      assert.equal(options.pageToken, 'cursor')
      assert.equal(options.maxResults, 1)
      return result([{ first: null, second: 9007199254740995n }], null, { pageToken: 'more', totalRows: '3' })
    }
    assert.equal(options.autoPaginate, false)
    assert.equal(options.maxResults, 2)
    const cast = options.wrapIntegers.integerTypeCastFunction
    return result([{ first: 'x', second: cast('9007199254740993') }], ['second', 'first'], { pageToken: 'cursor' })
  } })
  const query = 'SELECT n AS second, tag AS first FROM orders ORDER BY ts'
  const configured = { ...connection, location: 'EUROPE-WEST1', host: 'bad.local', password: 'DO-NOT-REVEAL' }
  assert.deepEqual(await bigQueryQuery(configured, 'DO-NOT-REVEAL', query, { BigQuery, queryTimeoutMs: 2000, maxRows: 2 }), {
    columns: ['second', 'first'], rows: [['9007199254740993', 'x'], ['9007199254740995', null]], truncated: true,
  })
  assert.deepEqual(calls[0], ['client', {
    projectId: 'billing-project', location: 'europe-west1', apiEndpoint: 'https://bigquery.googleapis.com',
    universeDomain: 'googleapis.com', autoRetry: false,
  }])
  const { jobId, ...jobOptions } = calls[1][1]
  assert.match(jobId, /^[\da-f-]{36}$/)
  assert.deepEqual(jobOptions, {
    query, useLegacySql: false, defaultDataset: { projectId: 'billing-project', datasetId: 'analytics' },
    location: 'europe-west1', maximumBytesBilled: '1073741824', jobTimeoutMs: 2000,
  })
  assert.equal(calls.length, 4)
})

test('default 501 rows retain the caller sentinel, with exact-cap and truncation results', async () => {
  for (const count of [501, 700]) {
    let cursor = 0
    const { BigQuery, calls } = mock({ poll: ({ pageToken, maxResults }) => {
      assert.equal(pageToken, cursor ? String(cursor) : undefined)
      const size = Math.min(maxResults, count - cursor)
      const rows = Array.from({ length: size }, (_, i) => ({ n: cursor + i }))
      cursor += size
      return result(rows, ['n'], { totalRows: String(count), ...(cursor < count && { pageToken: String(cursor) }) })
    } })
    const page = await bigQueryQuery(connection, undefined, 'SELECT n FROM some_table', { BigQuery })
    assert.equal(page.rows.length, 501)
    assert.deepEqual(page.rows.at(-1), [500])
    assert.equal(page.truncated, count > 501)
    assert.deepEqual(calls.filter(([method]) => method === 'results').map(([, opts]) => opts.maxResults), [100, 100, 100, 100, 100, 1])
  }
})

test('polls incomplete jobs and keeps columns for an empty result', async () => {
  let polls = 0
  const { BigQuery } = mock({ poll: options => ++polls === 1
    ? [[], { ...options }, { jobComplete: false }]
    : result([], ['n'], { totalRows: '0' }) })
  assert.deepEqual(await bigQueryQuery(connection, undefined, 'SELECT n FROM orders WHERE false', { BigQuery }), {
    columns: ['n'], rows: [], truncated: false,
  })
  assert.equal(polls, 2)
})

test('rejects duplicate result labels and cyclic pagination rather than conflating data', async () => {
  const dupes = mock({ poll: () => result([{ same: 2 }], ['same', 'same']) })
  await assert.rejects(bigQueryQuery(connection, undefined, 'SELECT 1 AS same, 2 AS same', dupes), safeError('INVALID_RESPONSE'))
  const repeated = mock({ poll: () => result([{ n: 1 }], ['n'], { pageToken: 'repeated' }) })
  await assert.rejects(bigQueryQuery(connection, undefined, 'SELECT n FROM orders', repeated), safeError('INVALID_RESPONSE'))
  assert.equal(repeated.calls.filter(([method]) => method === 'results').length, 2)
})

test('validates configuration, location and bare table scope before constructing the SDK', async () => {
  const { BigQuery, calls } = mock()
  for (const bad of [
    { ...connection, database: 'analytics' }, { ...connection, database: 'UPPER/data' },
    { ...connection, database: 'billing-project/analytics/other' }, { ...connection, location: undefined },
    { ...connection, location: 'us-central1\n' }, { ...connection, location: 'https://example.test' },
  ]) await assert.rejects(bigQueryQuery(bad, undefined, 'SELECT 1', { BigQuery }), safeError('INVALID_INPUT'))
  for (const bad of [{ ...table, tableName: 'other.orders' }, { ...table, tableName: 'orders/123' },
    { ...table, tableName: 'orders$20260101' }, { ...table, database: 'elsewhere' }]) {
    await assert.rejects(bigQueryListColumns(connection, undefined, bad, { BigQuery }), safeError('INVALID_INPUT'))
  }
  await assert.rejects(bigQueryQuery(connection, undefined, 'SELECT 1', { BigQuery, maxResponseBytes: -1 }), safeError('INVALID_INPUT'))
  assert.deepEqual(calls, [])
})

test('times out a polling job and suppresses cancellation errors', async () => {
  const { BigQuery, calls } = mock({ poll: () => new Promise(() => {}),
    cancel: () => Promise.reject(new Error('DO-NOT-REVEAL')) })
  await assert.rejects(bigQueryQuery(connection, null, 'SELECT 1', { BigQuery, queryTimeoutMs: 25 }), safeError('QUERY_TIMEOUT'))
  await flush()
  assert.deepEqual(calls.map(([method]) => method), ['client', 'create', 'results', 'cancel'])
})

test('cancels an in-flight job insert using its known ID and cancels again if it arrives late', async () => {
  let finishInsert
  const { BigQuery, calls } = mock({ create: job => new Promise(resolve => { finishInsert = () => resolve([job]) }) })
  const controller = new AbortController()
  const pending = bigQueryQuery(connection, null, 'SELECT 1', { BigQuery, signal: controller.signal })
  await flush()
  controller.abort('DO-NOT-REVEAL')
  await assert.rejects(pending, safeError('QUERY_CANCELLED'))
  assert.deepEqual(calls[2], ['job', calls[1][1].jobId, { location: 'US' }])
  assert.deepEqual(calls.map(([method]) => method), ['client', 'create', 'job', 'cancelById'])
  finishInsert()
  await flush()
  assert.deepEqual(calls.map(([method]) => method), ['client', 'create', 'job', 'cancelById', 'cancel'])
})

test('reports only fixed errors for SDK failures and enforces the row byte budget', async () => {
  const raw = Object.assign(new Error('DO-NOT-REVEAL'), { code: 403, response: { credentials: 'DO-NOT-REVEAL' } })
  await assert.rejects(bigQueryQuery(connection, null, 'SELECT 1', mock({ create: () => { throw raw } })), safeError('QUERY_FAILED'))
  await assert.rejects(bigQueryQuery(connection, null, 'SELECT 1', mock({ poll: () => { throw new Error('DO-NOT-REVEAL') } })), safeError('DB_UNAVAILABLE'))
  await assert.rejects(bigQueryQuery(connection, null, 'SELECT 1', {
    ...mock({ poll: () => result([{ n: '界'.repeat(512) }], ['n']) }), maxResponseBytes: 512,
  }), safeError('RESPONSE_TOO_LARGE'))
})

test('bounds the total number of pages even for empty pages and distinct opaque cursors', async () => {
  let pages = 0
  const sdk = mock({ poll: () => result([], ['n'], { pageToken: String(++pages) }) })
  await assert.rejects(bigQueryQuery(connection, null, 'SELECT n FROM orders', sdk), safeError('RESPONSE_TOO_LARGE'))
  assert.equal(pages, 128)
})

test('lists scoped tables and reads column metadata without running SQL', async () => {
  const first = { tableReference: { tableId: 'orders', projectId: 'billing-project', datasetId: 'analytics' },
    type: 'TABLE', description: 'Daily orders' }
  const second = { tableReference: { tableId: 'daily view', projectId: 'billing-project', datasetId: 'analytics' },
    type: 'MATERIALIZED_VIEW' }
  const { BigQuery, calls } = mock({
    tables: options => options.pageToken === 'second' ? [[{ id: 'daily view', metadata: second }], null, { tables: [second] }]
      : [[{ id: 'orders', metadata: first }], { pageToken: 'second' }, { tables: [first], nextPageToken: 'second' }],
    columns: () => [{ tableReference: first.tableReference, schema: { fields: [
      { name: 'id', type: 'INTEGER', description: 'Order ID' }, { name: 'labels', type: 'STRING', mode: 'REPEATED' },
    ] } }],
  })
  assert.deepEqual(await bigQueryListTables(connection, 'DO-NOT-REVEAL', { BigQuery }), [
    { name: 'orders', schema: 'analytics', comment: 'Daily orders', type: 'table' },
    { name: 'daily view', schema: 'analytics', comment: '', type: 'view' },
  ])
  assert.deepEqual(await bigQueryListColumns(connection, 'DO-NOT-REVEAL', table, { BigQuery }), [
    { name: 'id', type: 'INTEGER', description: 'Order ID' }, { name: 'labels', type: 'ARRAY<STRING>', description: '' },
  ])
  assert.deepEqual(calls.filter(([method]) => method === 'dataset'), [['dataset', 'analytics'], ['dataset', 'analytics']])
  assert.deepEqual(calls.filter(([method]) => method === 'tables').map(([, options]) => options), [
    { autoPaginate: false, maxResults: 100 }, { autoPaginate: false, maxResults: 100, pageToken: 'second' },
  ])
  assert.deepEqual(calls.at(-1), ['columns', { fields: 'tableReference,schema' }])
  assert.ok(calls.every(([method]) => method !== 'create'))
})

test('metadata caps output and bytes, and rejects an unexpected project', async () => {
  const sdk = mock({ tables: () => [[{ id: 'orders', metadata: { description: 'x'.repeat(1000) } }], { pageToken: 'more' }],
    columns: () => [{ tableReference: { projectId: 'other-project' }, schema: schema('n') }] })
  assert.equal((await bigQueryListTables(connection, null, { ...sdk, maxRows: 1 })).length, 1)
  assert.equal(sdk.calls.filter(([method]) => method === 'tables').length, 1)
  await assert.rejects(bigQueryListTables(connection, null, { ...sdk, maxResponseBytes: 128 }), safeError('RESPONSE_TOO_LARGE'))
  await assert.rejects(bigQueryListColumns(connection, null, table, sdk), safeError('INVALID_RESPONSE'))
})
