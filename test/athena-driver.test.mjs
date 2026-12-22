import assert from 'node:assert/strict'
import test from 'node:test'
import { Readable } from 'node:stream'
import { AthenaError, athenaListColumns, athenaListTables, athenaQuery } from '../src/data-sources/drivers/athena-driver.js'

const connection = { database: 'AwsDataCatalog/analytics', location: 'us-east-1', warehouseId: 'semantic-readonly' }
const workgroup = connection.warehouseId
const context = { Catalog: 'AwsDataCatalog', Database: 'analytics' }
const engine = { EffectiveEngineVersion: 'Athena engine version 3' }
const id = '12345678-1234-1234-1234-123456789abc'
const confidential = 's3://secret-bucket/SECRET SQL SELECT access_key'
const managed = { ManagedQueryResultsConfiguration: { Enabled: true } }
const s3 = location => ({ ResultConfiguration: { OutputLocation: location } })

function group(settings = {}, config = {}) {
  return { WorkGroup: { Name: workgroup, State: 'ENABLED', ...settings, Configuration: {
    EnforceWorkGroupConfiguration: true, EngineVersion: engine, ...managed, ...config,
  } } }
}

function execution(state = 'SUCCEEDED', config = {}) {
  return { QueryExecution: { QueryExecutionId: id, WorkGroup: workgroup, QueryExecutionContext: context, EngineVersion: engine,
    Status: { State: state, StateChangeReason: confidential }, ...managed, ...config } }
}

const metadata = { ColumnInfo: [{ Name: 'm1', Label: 'id' }, { Name: 'note' }] }
const row = (...cells) => ({ Data: cells.map(cell => cell == null ? {} : { VarCharValue: cell }) })
function results(rows, NextToken, ResultSetMetadata = metadata) {
  return { ResultSet: { Rows: rows, ResultSetMetadata }, ...(NextToken && { NextToken }) }
}

function mock(services = {}) {
  const calls = [], config = [], destroyed = []
  const responses = {
    GetWorkGroup: group(), StartQueryExecution: { QueryExecutionId: id }, GetQueryExecution: execution(),
    GetQueryResults: results([row('id', 'note'), row('1', 'ok')]),
    StopQueryExecution: {}, GetTableMetadata: {}, ListTableMetadata: {}, ...services,
  }
  const sdk = { AthenaClient: class {
    constructor(options) { config.push(options) }
    send(command, { abortSignal }) {
      const { action, input } = command
      calls.push({ action, input, signal: abortSignal })
      const answer = responses[action]
      return typeof answer === 'function' ? answer(input, abortSignal) : answer
    }
    destroy() { destroyed.push(true) }
  } }
  for (const action of Object.keys(responses)) sdk[`${action}Command`] = class {
    constructor(input) { Object.assign(this, { action, input }) }
  }
  return { sdk, calls, config, destroyed, options: { sdk, pollIntervalMs: 1 }, actions: () => calls.map(call => call.action) }
}

function isError(code) {
  return error => {
    assert.ok(error instanceof AthenaError)
    assert.equal(error.code, code)
    assert.equal(error.cause, undefined)
    assert.ok(!error.message.includes(confidential))
    return true
  }
}

test('uses only region and the SDK credential chain; polls and reads paged Athena data rows', async () => {
  const states = ['QUEUED', 'RUNNING', 'QUEUED', 'SUCCEEDED']
  const h = mock({
    GetQueryExecution: () => execution(states.shift()),
    GetQueryResults: input => input.NextToken
      ? results([row('8', 'more')], 'must-not-use')
      : results([row('id', 'note'), row('9007199254740993', null), row('7', '')], 'page-2'),
  })
  const value = await athenaQuery({ ...connection, host: '169.254.169.254', outputLocation: confidential }, confidential,
    '/* comment */ SELECT id, note FROM reports;', { ...h.options, maxRows: 3, endpoint: confidential })
  assert.deepEqual(value, { columns: ['id', 'note'], rows: [['9007199254740993', null], ['7', ''], ['8', 'more']] })
  assert.deepEqual(h.config, [{ region: 'us-east-1', ignoreConfiguredEndpointUrls: true, maxAttempts: 2,
    requestHandler: { httpsAgent: { rejectUnauthorized: true, minVersion: 'TLSv1.2' } } }])
  assert.deepEqual(h.actions(), ['GetWorkGroup', 'StartQueryExecution', 'GetQueryExecution', 'GetQueryExecution',
    'GetQueryExecution', 'GetQueryExecution', 'GetQueryResults', 'GetQueryResults'])
  assert.deepEqual(h.calls[0].input, { WorkGroup: workgroup })
  const { ClientRequestToken, ...request } = h.calls[1].input
  assert.match(ClientRequestToken, /^[0-9a-f-]{36}$/)
  assert.deepEqual(request, { QueryString: 'SELECT id, note FROM reports', WorkGroup: workgroup, QueryExecutionContext: context })
  assert.deepEqual(h.calls.at(-2).input, { QueryExecutionId: id, QueryResultType: 'DATA_ROWS', MaxResults: 4 })
  assert.deepEqual(h.calls.at(-1).input, { QueryExecutionId: id, QueryResultType: 'DATA_ROWS', MaxResults: 1, NextToken: 'page-2' })
  assert.deepEqual(h.destroyed, [true])
})

test('reads a header-only empty result, and accepts missing repeated metadata', async () => {
  const empty = mock({ GetQueryResults: results([row('id', 'note')]) })
  assert.deepEqual(await athenaQuery(connection, null, 'select id, note from t', empty.options),
    { columns: ['id', 'note'], rows: [] })
  const h = mock({ GetQueryResults: ({ NextToken }) => NextToken
    ? { ResultSet: { Rows: [row('9')] } }
    : results([row('id', 'note')], 'next') })
  assert.deepEqual((await athenaQuery(connection, null, 'select id, note from t', h.options)).rows, [['9', null]])
})

test('fails closed before submitting to misconfigured or non-Athena-SQL workgroups', async () => {
  for (const response of [
    {}, group({ State: 'DISABLED' }), group({ Name: 'other' }), group({}, { EnforceWorkGroupConfiguration: false }),
    group({}, { EngineVersion: { EffectiveEngineVersion: 'DuckDB' } }), group({}, { EngineVersion: {} }),
    group({}, { ManagedQueryResultsConfiguration: { Enabled: false } }), group({}, s3('s3://example-results/out')),
    group({}, { ManagedQueryResultsConfiguration: {}, ...s3('https://example.invalid/results') }),
  ]) {
    const h = mock({ GetWorkGroup: response })
    await assert.rejects(athenaQuery(connection, null, 'SELECT 1', h.options), isError('WORKGROUP_CONFIG'))
    assert.deepEqual(h.actions(), ['GetWorkGroup'])
  }
})

test('allows only administrator-configured and enforced S3 output, and checks effective output before reading', async () => {
  const GetWorkGroup = group({}, { ManagedQueryResultsConfiguration: undefined, ...s3('s3://example-results/workgroup') })
  const effective = location => execution('SUCCEEDED', { ManagedQueryResultsConfiguration: undefined, ...s3(location) })
  const h = mock({ GetWorkGroup, GetQueryExecution: effective('s3://example-results/workgroup/123.csv') })
  assert.deepEqual((await athenaQuery(connection, null, 'SELECT 1', h.options)).rows, [['1', 'ok']])
  assert.equal(Object.hasOwn(h.calls[1].input, 'ResultConfiguration'), false)
  for (const GetQueryExecution of [effective('s3://example-results/workgroup-other/123.csv'),
    effective('s3://other-results/workgroup/123.csv'), execution()]) {
    const rejected = mock({ GetWorkGroup, GetQueryExecution })
    await assert.rejects(athenaQuery(connection, null, 'SELECT 1', rejected.options), isError('WORKGROUP_CONFIG'))
    assert.deepEqual(rejected.actions(), ['GetWorkGroup', 'StartQueryExecution', 'GetQueryExecution'])
  }
  const wrongContext = mock({ GetQueryExecution: execution('SUCCEEDED', { QueryExecutionContext: { Catalog: 'other', Database: 'other' } }) })
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', wrongContext.options), isError('INVALID_RESPONSE'))
  assert.equal(wrongContext.calls.length, 3)
})

test('rejects invalid region, catalog/database, workgroup and write or pass-through SQL without constructing a client', async () => {
  const h = mock()
  for (const patch of [{ database: 'analytics' }, { database: 'catalog/' }, { database: 'catalog/db/other' },
    { location: 'http://169.254.169.254' }, { location: 'us-east-1\n' }, { warehouseId: 'g/r' }, { warehouseId: '' }]) {
    await assert.rejects(athenaQuery({ ...connection, ...patch }, null, 'SELECT 1', h.options), isError('INVALID_INPUT'))
  }
  for (const sql of ['UNLOAD (SELECT 1) TO \'s3://bucket/foo\'', 'SELECT 1; DELETE FROM t', 'SELECT * FROM TABLE(sys.query())',
    'WITH SESSION a = 5 SELECT 1', 'USING EXTERNAL FUNCTION a() RETURNS int LAMBDA \'name\' SELECT a()']) {
    await assert.rejects(athenaQuery(connection, null, sql, h.options), isError('INVALID_INPUT'))
  }
  assert.deepEqual(h.config, [])
})

test('times out a stuck poll, uses a fresh cancellation signal, then disposes the client', async () => {
  const h = mock({ GetQueryExecution: () => new Promise(() => {}),
    StopQueryExecution: () => { throw new Error(confidential) } })
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', { ...h.options, queryTimeoutMs: 60 }), isError('QUERY_TIMEOUT'))
  assert.deepEqual(h.actions(), ['GetWorkGroup', 'StartQueryExecution', 'GetQueryExecution', 'StopQueryExecution'])
  assert.equal(h.calls[2].signal.aborted, true)
  assert.equal(h.calls[3].signal.aborted, false)
  assert.deepEqual(h.calls[3].input, { QueryExecutionId: id })
  assert.deepEqual(h.destroyed, [true])
})

test('handles caller cancellation and never cancels query states already terminal', async () => {
  const controller = new AbortController()
  const h = mock({ GetQueryExecution: () => { controller.abort(new Error(confidential)); return execution('RUNNING') } })
  const options = { ...h.options, signal: controller.signal }
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', options), isError('QUERY_CANCELLED'))
  assert.equal(h.actions().at(-1), 'StopQueryExecution')
  const count = h.calls.length
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', options), isError('QUERY_CANCELLED'))
  assert.equal(h.calls.length, count)
  for (const [state, code] of [['FAILED', 'QUERY_FAILED'], ['CANCELLED', 'QUERY_CANCELLED']]) {
    const terminal = mock({ GetQueryExecution: execution(state) })
    await assert.rejects(athenaQuery(connection, null, 'SELECT 1', terminal.options), isError(code))
    assert.equal(terminal.actions().at(-1), 'GetQueryExecution')
  }
  const denied = mock({ GetWorkGroup: () => { throw Object.assign(new Error(confidential), { name: 'AccessDeniedException' }) } })
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', denied.options), isError('DB_UNAVAILABLE'))
})

test('enforces result byte/page limits and rejects pagination cycles and inconsistent metadata', async () => {
  const big = mock({ GetQueryResults: results([row('id', 'note'), row('1', 'a'.repeat(1000))]) })
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', { ...big.options, maxResponseBytes: 128 }), isError('RESPONSE_TOO_LARGE'))
  assert.equal(big.actions().at(-1), 'GetQueryResults')
  const cycle = mock({ GetQueryResults: ({ NextToken }) => NextToken
    ? results([row('2')], 'same') : results([row('id', 'note'), row('1')], 'same') })
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', { ...cycle.options, maxPages: 1 }), isError('RESPONSE_TOO_LARGE'))
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', cycle.options), isError('INVALID_RESPONSE'))
  const changed = mock({ GetQueryResults: ({ NextToken }) => NextToken
    ? results([row('2')], null, { ColumnInfo: [{ Name: 'other' }] }) : results([row('id', 'note'), row('1')], 'next') })
  await assert.rejects(athenaQuery(connection, null, 'SELECT 1', changed.options), isError('INVALID_RESPONSE'))
})

test('bounds the raw HTTP body before SDK deserialization with or without Content-Length', async () => {
  const h = mock()
  const Base = h.sdk.AthenaClient
  let intercept, setup
  h.sdk.AthenaClient = class extends Base {
    middlewareStack = { add: (middleware, options) => { intercept = middleware; setup = options } }
  }
  await athenaQuery(connection, null, 'SELECT 1', h.options)
  assert.equal(setup.step, 'deserialize')
  const limit = async response => (await intercept(async () => ({ response }))({})).response.body
  assert.deepEqual(await limit({ body: Readable.from([Buffer.from('small')]) }), Buffer.from('small'))
  const body = Readable.from([])
  await assert.rejects(limit({ body, headers: { 'content-length': '9000000' } }), isError('RESPONSE_TOO_LARGE'))
  assert.equal(body.destroyed, true)
  const chunk = Buffer.alloc(1024 * 1024)
  async function* overflow() { for (let i = 0; i < 9; i++) yield chunk }
  await assert.rejects(limit({ body: Readable.from(overflow()) }), isError('RESPONSE_TOO_LARGE'))
})

test('uses only catalog metadata APIs for tables and columns, including partition keys', async () => {
  const h = mock({
    ListTableMetadata: ({ NextToken }) => NextToken
      ? { TableMetadataList: [{ Name: 'report_view', TableType: 'VIRTUAL_VIEW' }] }
      : { TableMetadataList: [{ Name: 'reports', TableType: 'EXTERNAL_TABLE' }], NextToken: 'more' },
    GetTableMetadata: {
      TableMetadata: { Name: 'reports', Columns: [{ Name: 'report_id', Type: 'bigint', Comment: 'identifier' }, { Name: 'day', Type: 'date' }],
        PartitionKeys: [{ Name: 'day', Type: 'date' }, { Name: 'region', Type: 'string', Comment: 'partition key' }] },
    },
  })
  assert.deepEqual(await athenaListTables(connection, confidential, h.options), [
    { name: 'reports', schema: 'analytics', type: 'table', comment: '' },
    { name: 'report_view', schema: 'analytics', type: 'view', comment: '' },
  ])
  assert.deepEqual(await athenaListColumns(connection, confidential, { database: 'analytics', tableName: 'reports' }, h.options), [
    { name: 'report_id', type: 'bigint', description: 'identifier' },
    { name: 'day', type: 'date', description: '' },
    { name: 'region', type: 'string', description: 'partition key' },
  ])
  for (const table of [{ database: 'admin', tableName: 'reports' }, { database: 'AwsDataCatalog/analytics', tableName: 'reports' },
    { database: 'analytics', tableName: 'admin.reports' }]) {
    await assert.rejects(athenaListColumns(connection, null, table, h.options), isError('INVALID_INPUT'))
  }
  const scope = { CatalogName: 'AwsDataCatalog', DatabaseName: 'analytics', WorkGroup: workgroup }
  assert.deepEqual(h.calls.map(({ action, input }) => [action, input]), [
    ['ListTableMetadata', { ...scope, MaxResults: 50, AttributesToGet: ['NAME', 'TABLE_TYPE'] }],
    ['ListTableMetadata', { ...scope, MaxResults: 50, AttributesToGet: ['NAME', 'TABLE_TYPE'], NextToken: 'more' }],
    ['GetTableMetadata', { ...scope, TableName: 'reports' }],
  ])
})
