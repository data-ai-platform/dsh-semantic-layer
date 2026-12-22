import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { SqlServerError, sqlServerQuery, sqlServerListTables, sqlServerListColumns } from '../src/data-sources/drivers/mssql-driver.js'

const connection = { host: 'db.example.test', database: 'warehouse', user: 'reader' }
const secret = 'not-for-logs'
const int = { name: 'Int', id: 56 }
const nameType = { name: 'NVarChar', id: 231 }

function tds({ connect, execute, cancel } = {}) {
  const state = { cancellations: 0, closes: 0 }
  class Connection extends EventEmitter {
    constructor(config) { super(); state.config = config }
    connect(callback) { (connect ?? (done => done()))(callback, this) }
    execSql(request) {
      state.request = request
      execute?.(request, this)
    }
    close() { state.closes++; this.emit('end') }
    cancel() {
      state.cancellations++
      if (cancel) cancel(state.request, this)
      else state.request.callback({ code: 'ECANCEL' })
    }
  }
  class Request extends EventEmitter {
    constructor(sql, callback) { super(); this.sql = sql; this.callback = callback; this.parameters = [] }
    addParameter(...parameter) { this.parameters.push(parameter) }
  }
  return { state, tedious: { Connection, Request, TYPES: { NVarChar: nameType } } }
}

const fields = (...names) => names.map(colName => ({ colName, type: nameType }))
const columns = (...values) => values.map(value => ({ value }))
const fail = (code, forbidden = []) => error => {
  assert.ok(error instanceof SqlServerError)
  assert.equal(error.code, code)
  assert.equal(error.cause, undefined)
  assert.equal(error.detail, undefined)
  for (const term of [secret, ...forbidden]) assert.ok(!String(error).includes(term), String(error))
  return true
}

test('uses verified TLS, SQL authentication, and sends native SQL without wrapping', async () => {
  const sql = 'WITH source AS (SELECT 1 AS n) SELECT n FROM source ORDER BY n'
  const { state, tedious } = tds({ execute(request) {
    request.emit('columnMetadata', [{ colName: 'n', type: int, flags: 1, precision: 10, scale: 0 },
      { colName: 'n', type: nameType, dataLength: 64, tableName: ['warehouse', 'dbo', 'source'] }])
    request.emit('row', columns(1, 'text'))
    request.callback(null)
  } })
  const result = await sqlServerQuery(connection, secret, sql, { tedious })
  assert.equal(state.request.sql, sql)
  assert.deepEqual(state.config.authentication, { type: 'default', options: { userName: 'reader', password: secret } })
  assert.equal(state.config.server, connection.host)
  assert.equal(state.config.options.port, 1433)
  assert.equal(state.config.options.database, connection.database)
  assert.equal(state.config.options.encrypt, true)
  assert.equal(state.config.options.trustServerCertificate, false)
  assert.equal(state.config.options.cryptoCredentialsDetails.minVersion, 'TLSv1.2')
  assert.equal(state.config.options.rowCollectionOnDone, false)
  assert.equal(state.config.options.rowCollectionOnRequestCompletion, false)
  assert.deepEqual(result, { columns: ['n', 'n'], rows: [[1, 'text']], fields: [
    { name: 'n', type: 'Int', flags: 1, precision: 10, scale: 0, typeId: 56 },
    { name: 'n', type: 'NVarChar', dataLength: 64, typeId: 231, tableName: ['warehouse', 'dbo', 'source'] },
  ] })
  assert.equal(state.closes, 1)
  assert.equal(state.cancellations, 0)
})

test('preserves columns for an empty result and native values for normalization', async () => {
  const values = [Buffer.from('a'), new Date('2000-01-01Z'), null, '9223372036854775807']
  for (const rows of [[], [values]]) {
    const { tedious } = tds({ execute(request) {
      request.emit('columnMetadata', fields('bin', 'date', '', 'bigint'))
      for (const row of rows) request.emit('row', columns(...row))
      request.callback(null)
    } })
    const result = await sqlServerQuery(connection, secret, 'SELECT 1', { tedious })
    assert.deepEqual(result.columns, ['bin', 'date', '', 'bigint'])
    assert.deepEqual(result.rows, rows)
  }
})

test('rejects disabling TLS and malformed endpoints before creating a connection', async () => {
  for (const config of [{ ...connection, ssl: false }, { ...connection, host: 'https://db.example.test' },
    { ...connection, host: 'db\\namedInstance' }, { ...connection, port: 65536 }]) {
    const { state, tedious } = tds()
    await assert.rejects(sqlServerQuery(config, secret, 'SELECT 1', { tedious }), fail('INVALID_INPUT'))
    assert.equal(state.config, undefined)
  }
})

test('caps streamed rows including the sentinel and cancels without retaining late rows', async () => {
  const { state, tedious } = tds({ execute(request) {
    request.emit('columnMetadata', fields('n'))
    for (let n = 1; n <= 5; n++) request.emit('row', columns(n))
    request.callback({ code: 'ECANCEL' })
  } })
  const { rows } = await sqlServerQuery(connection, secret, 'SELECT 1', { maxRows: 3, tedious })
  assert.deepEqual(rows, [[1], [2], [3]])
  assert.equal(state.cancellations, 1)
  assert.equal(state.closes, 1)
})

test('cancels on aggregate response-byte overflow, including binary expansion', async () => {
  const { state, tedious } = tds({ execute(request) {
    request.emit('columnMetadata', fields('n'))
    request.emit('row', columns('雪'.repeat(16)))
    request.emit('row', columns(Buffer.alloc(80)))
  } })
  await assert.rejects(sqlServerQuery(connection, secret, 'SELECT 1', { maxResponseBytes: 200, tedious }), fail('RESPONSE_TOO_LARGE'))
  assert.equal(state.cancellations, 1)
  assert.equal(state.closes, 1)
})

test('times out connecting and also times out a query that stalls after receiving data', async () => {
  const pendingConnect = tds({ connect() {} })
  await assert.rejects(sqlServerQuery(connection, secret, 'SELECT 1', { connectTimeoutMs: 10, tedious: pendingConnect.tedious }),
    fail('DB_UNAVAILABLE'))
  assert.equal(pendingConnect.state.closes, 1)
  assert.equal(pendingConnect.state.cancellations, 0)
  const pendingRequest = tds({ execute(request) {
    request.emit('columnMetadata', fields('n'))
    request.emit('row', columns(1))
  } })
  await assert.rejects(sqlServerQuery(connection, secret, 'SELECT 1', { queryTimeoutMs: 10, tedious: pendingRequest.tedious }),
    fail('QUERY_TIMEOUT'))
  assert.equal(pendingRequest.state.cancellations, 1)
  assert.equal(pendingRequest.state.closes, 1)
})

test('supports external cancellation before login and during a request', async () => {
  const signal = AbortSignal.abort(secret)
  const mock = tds()
  await assert.rejects(sqlServerQuery(connection, secret, 'SELECT 1', { signal, tedious: mock.tedious }), fail('QUERY_CANCELLED'))
  assert.equal(mock.state.config, undefined)
  const controller = new AbortController()
  const { state, tedious } = tds({ execute() { controller.abort(secret) } })
  await assert.rejects(sqlServerQuery(connection, secret, 'SELECT 1', { signal: controller.signal, tedious }), fail('QUERY_CANCELLED'))
  assert.equal(state.closes, 1)
  assert.equal(state.cancellations, 1)
})

test('forcibly closes a capped request if cancellation is not acknowledged', async () => {
  const { state, tedious } = tds({ execute(request) {
    request.emit('columnMetadata', fields('n'))
    request.emit('row', columns(1))
  }, cancel() {} })
  const result = await sqlServerQuery(connection, secret, 'SELECT 1', { maxRows: 1, tedious })
  assert.deepEqual(result.rows, [[1]])
  assert.equal(state.cancellations, 1)
  assert.equal(state.closes, 0)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(state.closes, 1)
})

test('rejects unexpected result-set boundaries rather than mixing rows', async () => {
  const { state, tedious } = tds({ execute(request) {
    request.emit('columnMetadata', fields('a'))
    request.emit('row', columns(1))
    request.emit('columnMetadata', fields('b'))
  } })
  await assert.rejects(sqlServerQuery(connection, secret, 'SELECT 1', { tedious }), fail('INVALID_RESPONSE'))
  assert.equal(state.cancellations, 1)
  assert.equal(state.closes, 1)
})

test('does not expose driver errors from connect, request, or connection events', async () => {
  const rawError = Object.assign(new Error(`raw error ${secret} at ${connection.host}`), { code: 'EREQUEST' })
  const rejectedLogin = tds({ connect: done => done(rawError) })
  const rejectedQuery = tds({ execute: request => request.callback(rawError) })
  const brokenTransport = tds({ execute: (_request, client) => client.emit('error', rawError) })
  for (const [mock, code] of [[rejectedLogin, 'DB_UNAVAILABLE'], [rejectedQuery, 'QUERY_FAILED'], [brokenTransport, 'QUERY_FAILED']]) {
    await assert.rejects(sqlServerQuery(connection, secret, 'SELECT 1', { tedious: mock.tedious }), fail(code, [connection.host]))
    assert.equal(mock.state.closes, 1)
  }
})

test('catalogs SQL Server tables and views via a bounded query', async () => {
  const { state, tedious } = tds({ execute(request) {
    request.emit('columnMetadata', fields('name', 'schema', 'type', 'comment'))
    request.emit('row', columns('orders', 'dbo', 'U ', 'Orders'))
    request.emit('row', columns('monthly', 'sales', 'V ', null))
    request.callback(null)
  } })
  assert.deepEqual(await sqlServerListTables(connection, secret, { tedious }), [
    { name: 'orders', schema: 'dbo', type: 'table', comment: 'Orders' },
    { name: 'monthly', schema: 'sales', type: 'view', comment: '' },
  ])
  assert.match(state.request.sql, /SELECT TOP \(2000\).*FROM sys\.objects/s)
})

test('binds exact table and schema metadata parameters with dbo fallback and quoted names', async () => {
  for (const [tableName, schema, table] of [['orders', 'dbo', 'orders'], [' sales . orders ', 'sales', 'orders'],
    ['[Order.Sales].[Customer]]Orders]', 'Order.Sales', 'Customer]Orders'], ['"Sales"."Q""1"', 'Sales', 'Q"1'],
    ["[sales].[customer's orders]", 'sales', "customer's orders"]]) {
    const { state, tedious } = tds({ execute(request) {
      request.emit('columnMetadata', fields('name', 'type', 'description'))
      request.emit('row', columns('amount', 'decimal', 'Amount in cents'))
      request.callback(null)
    } })
    assert.deepEqual(await sqlServerListColumns(connection, secret, { tableName }, { tedious }), [
      { name: 'amount', type: 'decimal', description: 'Amount in cents' },
    ])
    assert.match(state.request.sql, /s\.name = @schema AND o\.name = @name/)
    assert.ok(!state.request.sql.includes(table))
    assert.deepEqual(state.request.parameters, [['schema', nameType, schema, { length: 128 }], ['name', nameType, table, { length: 128 }]])
  }
  const { state, tedious } = tds()
  for (const table of [{ tableName: 'warehouse.dbo.orders' }, { tableName: 'dbo.' }, { tableName: 'x', database: 'other' }]) {
    await assert.rejects(sqlServerListColumns(connection, secret, table, { tedious }), fail('INVALID_INPUT'))
  }
  assert.equal(state.config, undefined)
})
