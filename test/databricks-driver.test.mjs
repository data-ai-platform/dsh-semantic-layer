import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabricksError, databricksQuery, databricksListTables, databricksListColumns } from '../src/data-sources/drivers/databricks-driver.js'

const connection = Object.freeze({ host: 'dbc-example.cloud.databricks.com', database: 'main/sales', warehouseId: '0123456789abcdef' })
const token = 'mock-private-pat'
const statements = '/api/2.0/sql/statements'
const id = '01eda0e7-e315-1846-84e2-79a963ffad44'
const statement = `${statements}/${id}`
const json = doc => new Response(JSON.stringify(doc))
const errorCode = code => error => error instanceof DatabricksError && error.code === code && !String(error).includes(token)
const running = (state = 'PENDING') => ({ statement_id: id, status: { state } })

function complete(names = ['n'], rows = [['1']], manifest = {}, result = {}) {
  return {
    ...running('SUCCEEDED'),
    manifest: { format: 'JSON_ARRAY', schema: { columns: names.map(name => ({ name })) }, ...manifest },
    result: { chunk_index: 0, row_offset: 0, row_count: rows.length, data_array: rows, ...result },
  }
}

function mock(...responses) {
  const calls = []
  async function fetchImpl(url, init) {
    calls.push({ url, ...init, body: init.body === undefined ? undefined : JSON.parse(init.body) })
    const reply = responses.shift()
    if (reply === undefined) throw new Error('Unexpected request')
    return typeof reply === 'function' ? reply(url, init) : json(reply)
  }
  return { calls, fetchImpl }
}

test('submits guarded SQL unchanged with fixed INLINE JSON_ARRAY limits and PAT', async () => {
  const { calls, fetchImpl } = mock(complete(['large id', 'no value'], [['9007199254740993', null]]))
  const sql = '/* already guarded */ SELECT 9007199254740993, NULL'
  const result = await databricksQuery(connection, token, sql, { fetchImpl })
  assert.deepEqual(result, { columns: ['large id', 'no value'], rows: [['9007199254740993', null]], truncated: false })
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.url.href, `https://${connection.host}${statements}`)
  assert.equal(call.method, 'POST')
  assert.equal(call.redirect, 'error')
  assert.equal(call.headers.Authorization, `Bearer ${token}`)
  assert.equal(call.headers['Content-Type'], 'application/json')
  assert.deepEqual(call.body, {
    statement: sql, warehouse_id: connection.warehouseId, catalog: 'main', schema: 'sales',
    disposition: 'INLINE', format: 'JSON_ARRAY', wait_timeout: '0s', row_limit: 501, byte_limit: 4 * 1024 * 1024,
  })
})

test('polls and uses only the numeric inline chunk endpoint, never the server-supplied URL', async () => {
  const { calls, fetchImpl } = mock(
    running(), running('RUNNING'),
    complete(['n'], [['first']], { total_row_count: 3 }, { next_chunk_index: 1, next_chunk_internal_link: 'https://other.example/external' }),
    { chunk_index: 1, row_offset: 1, row_count: 2, data_array: [['second'], ['third']] },
  )
  const result = await databricksQuery(connection, token, 'SELECT n FROM t', { fetchImpl })
  assert.deepEqual(result, { columns: ['n'], rows: [['first'], ['second'], ['third']], truncated: false })
  assert.deepEqual(calls.map(({ method, url }) => [method, url.href]), [
    ['POST', `https://${connection.host}${statements}`],
    ['GET', `https://${connection.host}${statement}`],
    ['GET', `https://${connection.host}${statement}`],
    ['GET', `https://${connection.host}${statement}/result/chunks/1`],
  ])
})

test('row limit includes the sentinel; byte truncation also propagates below the row limit', async () => {
  const first = mock(complete(['n'], [['1'], ['2']], { total_row_count: 3 }, { next_chunk_index: 1 }))
  assert.deepEqual(await databricksQuery(connection, token, 'SELECT n FROM t', { fetchImpl: first.fetchImpl, maxRows: 2 }), {
    columns: ['n'], rows: [['1'], ['2']], truncated: true,
  })
  assert.equal(first.calls.length, 1)
  assert.equal(first.calls[0].body.row_limit, 2)
  const second = mock(complete(['n'], [['1']], { truncated: true, total_row_count: 1 }))
  assert.equal((await databricksQuery(connection, token, 'SELECT n FROM t', { fetchImpl: second.fetchImpl })).truncated, true)
})

test('rejects non-workspace hosts and insecure endpoint configurations before sending a PAT', async () => {
  const { calls, fetchImpl } = mock()
  const badHosts = [
    'cloud.databricks.com', 'dbc-example.cloud.databricks.com.evil.example', 'dbc-example.cloud.databricks.com@evil.example',
    'https://dbc-example.cloud.databricks.com', 'dbc-example.cloud.databricks.com:443', 'dbc-example.cloud.databricks.com.',
    'dbc-example.cloud.databricks.com/abc', 'dbc-example.cloud.databricks.com\n', '127.0.0.1', 'foo.azuredatabricks.net',
    '1.0.gcp.databricks.com?other', 'acme.databricks.com',
  ]
  for (const host of badHosts) {
    await assert.rejects(databricksQuery({ ...connection, host }, token, 'SELECT 1', { fetchImpl }), errorCode('INVALID_INPUT'))
  }
  for (const invalid of [{ ssl: false }, { port: 8443 }, { warehouseId: 'not-a-warehouse' }, { database: 'main/a/b' }]) {
    await assert.rejects(databricksQuery({ ...connection, ...invalid }, token, 'SELECT 1', { fetchImpl }), errorCode('INVALID_INPUT'))
  }
  for (const invalidToken of ['', 'secret\r\nInjected: yes']) {
    await assert.rejects(databricksQuery(connection, invalidToken, 'SELECT 1', { fetchImpl }), errorCode('INVALID_INPUT'))
  }
  for (const maxRows of [0, 1.5, 4001]) {
    await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl, maxRows }), errorCode('INVALID_INPUT'))
  }
  assert.equal(calls.length, 0)
})

test('accepts documented Azure and GCP per-workspace hostnames', async () => {
  for (const host of ['adb-1000000000001.21.azuredatabricks.net', '8757561887652360.0.gcp.databricks.com']) {
    const { calls, fetchImpl } = mock(complete())
    await databricksQuery({ ...connection, host, ssl: true, port: 443 }, token, 'SELECT 1', { fetchImpl })
    assert.equal(calls[0].url.origin, `https://${host}`)
  }
})

test('never follows redirects, external links, URL-only or invalid chunk continuations', async () => {
  const redirect = mock(() => Response.redirect('https://other.example/external', 302))
  await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl: redirect.fetchImpl }), errorCode('DB_UNAVAILABLE'))
  assert.equal(redirect.calls.length, 1)
  for (const doc of [
    complete(['n'], [], {}, { external_links: [{ external_link: 'https://other.example/download' }] }),
    complete(['n'], [['1']], {}, { next_chunk_internal_link: 'https://other.example/next' }),
    complete(['n'], [['1']], {}, { next_chunk_index: 0 }),
    { ...running(), statement_id: '../../external?token=mock-private-pat' },
    complete(['n'], [[123]]),
  ]) {
    const { calls, fetchImpl } = mock(doc)
    await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl }), errorCode('INVALID_RESPONSE'))
    assert.equal(calls.length, 1)
  }
})

test('keeps empty result columns and rejects an inconsistent manifest', async () => {
  const empty = complete(['n'], [], { total_row_count: 0 })
  delete empty.result
  await assert.deepEqual(await databricksQuery(connection, token, 'SELECT 1 WHERE false', { fetchImpl: mock(empty).fetchImpl }), {
    columns: ['n'], rows: [], truncated: false,
  })
  const { fetchImpl } = mock(complete(['n'], [['1']], { total_row_count: 2 }))
  await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl }), errorCode('INVALID_RESPONSE'))
})

test('discards sensitive response and network errors', async () => {
  for (const [reply, code] of [
    [{ ...running('FAILED'), status: { state: 'FAILED', error: { message: token } } }, 'QUERY_FAILED'],
    [() => new Response(token, { status: 401 }), 'QUERY_FAILED'],
    [() => { throw new Error(token) }, 'DB_UNAVAILABLE'],
  ]) {
    const { calls, fetchImpl } = mock(reply)
    await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl }), errorCode(code))
    assert.equal(calls.length, 1)
  }
})

test('times out, aborts work, and performs same-origin best-effort cancel without waiting', async () => {
  const { calls, fetchImpl } = mock(running(), () => new Promise(() => {}))
  await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl, queryTimeoutMs: 50 }), errorCode('QUERY_TIMEOUT'))
  assert.deepEqual(calls.map(call => [call.method, call.url.pathname]), [['POST', statements], ['POST', `${statement}/cancel`]])
  assert.equal(calls[0].signal.aborted, true)
  assert.equal(calls[1].signal.aborted, false)
  assert.equal(calls[1].headers.Authorization, `Bearer ${token}`)
  assert.equal(calls[1].redirect, 'error')
  assert.equal(calls[1].url.origin, calls[0].url.origin)
})

test('times out a stalled response stream and cancels the reader', async () => {
  let canceled = false
  const body = new ReadableStream({ cancel() { canceled = true } })
  const { calls, fetchImpl } = mock(() => new Response(body))
  await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl, queryTimeoutMs: 50 }), errorCode('QUERY_TIMEOUT'))
  assert.equal(canceled, true)
  assert.equal(calls.length, 1) // No statement ID was returned.
})

test('uses a cumulative bounded response-body budget even without Content-Length', async () => {
  const largeValue = 'x'.repeat(5 * 1024 * 1024)
  const { calls, fetchImpl } = mock(
    complete(['n'], [[largeValue]], {}, { next_chunk_index: 1 }),
    { chunk_index: 1, row_offset: 1, row_count: 1, data_array: [[largeValue]] },
  )
  await assert.rejects(databricksQuery(connection, token, 'SELECT n FROM t', { fetchImpl }), errorCode('RESPONSE_TOO_LARGE'))
  assert.equal(calls.length, 2)
})

test('bounds the count of inline chunks even when each chunk is small', async () => {
  const pages = Array.from({ length: 127 }, (_, i) => ({ chunk_index: i + 1, data_array: [], next_chunk_index: i + 2 }))
  const { calls, fetchImpl } = mock(complete(['n'], [], {}, { next_chunk_index: 1 }), ...pages)
  await assert.rejects(databricksQuery(connection, token, 'SELECT 1', { fetchImpl }), errorCode('RESPONSE_TOO_LARGE'))
  assert.equal(calls.length, 128)
  assert.equal(calls.at(-1).url.pathname, `${statement}/result/chunks/127`)
})

test('uses scoped catalog metadata with bound names and existing metadata return shapes', async () => {
  const config = { ...connection, database: 'odd`catalog/MixedSchema' }
  const tableName = "orders' or '1'='1"
  const tables = mock(complete(['table_name', 'table_schema', 'comment', 'table_type'], [
    ['daily', 'mixedschema', null, 'MATERIALIZED_VIEW'], [tableName, 'mixedschema', 'Example', 'MANAGED'],
  ]))
  assert.deepEqual(await databricksListTables(config, token, { fetchImpl: tables.fetchImpl }), [
    { name: 'daily', schema: 'mixedschema', comment: '', type: 'view' },
    { name: tableName, schema: 'mixedschema', comment: 'Example', type: 'table' },
  ])
  const tableBody = tables.calls[0].body
  assert.ok(tableBody.statement.includes('`odd``catalog`.information_schema.tables'))
  assert.ok(!tableBody.statement.includes('MixedSchema'))
  assert.equal(tableBody.row_limit, 2000)
  assert.deepEqual(tableBody.parameters, [
    { name: 'catalog', type: 'STRING', value: 'odd`catalog' }, { name: 'schema', type: 'STRING', value: 'MixedSchema' },
  ])

  const fields = mock(complete(['column_name', 'full_data_type', 'comment'], [['amount', 'DECIMAL(38,12)', null]]))
  const options = { fetchImpl: fields.fetchImpl, maxRows: 3, parameters: [{ name: 'schema', value: 'untrusted overwrite' }] }
  assert.deepEqual(await databricksListColumns(config, token, { tableName, database: 'mixedschema' }, options), [
    { name: 'amount', type: 'DECIMAL(38,12)', description: '' },
  ])
  const columnBody = fields.calls[0].body
  assert.equal(columnBody.row_limit, 3)
  assert.ok(columnBody.statement.includes('table_name = lower(:table_name)'))
  assert.ok(!columnBody.statement.includes(tableName))
  assert.deepEqual(columnBody.parameters, [...tableBody.parameters, { name: 'table_name', type: 'STRING', value: tableName }])
  await assert.rejects(databricksListColumns(config, token, { tableName, database: 'other' }, options), errorCode('INVALID_INPUT'))
  assert.equal(fields.calls.length, 1)
})
