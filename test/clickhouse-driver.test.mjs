import test from 'node:test'
import assert from 'node:assert/strict'
import { createConnectionService } from '../src/data-sources/connections.js'
import { validateConnectionCreate } from '../src/semantic/store.js'
import {
  ClickHouseError, clickhouseQuery, clickhouseTest, clickhouseListTables, clickhouseListColumns,
} from '../src/data-sources/drivers/clickhouse-driver.js'

const connection = { host: 'CH.example.test', database: 'analytics', user: 'reader' }
const password = 'private:password+符号'
const sql = 'SELECT {field:String} AS field'

function result(columns, rows, types = []) {
  return new Response(JSON.stringify({
    meta: columns.map((name, i) => ({ name, type: types[i] ?? 'String' })),
    data: rows,
    rows: rows.length,
  }))
}

const errorCode = expected => error => error instanceof ClickHouseError && error.code === expected

test('connection service wires ClickHouse discovery, guarded queries and metadata-only sync', async () => {
  const config = { ...validateConnectionCreate({ ...connection, kind: 'clickhouse', name: 'Read warehouse' }), id: 'conn-1' }
  const source = { connection: config, tableName: 'events', database: 'analytics', fieldsWithExamples: [] }
  const bodies = []
  const service = createConnectionService({
    store: {
      getConnection: async () => config,
      recordConnectionTest: async (_id, state) => ({ ...config, lastTestStatus: state }),
      getTableSource: async () => source,
      appendTableColumns: async (_lib, _table, actual, columns, examples) => ({ actual, columns, examples }),
    },
    credentials: { readRecord: async () => ({ kind: 'api-key', key: password }), modifyRecord() {} },
    timeouts: { fetchImpl: async (_url, { body }) => {
      bodies.push(body)
      if (body.includes('system.tables')) return result(['name', 'database', 'comment', 'engine'], [['events', 'analytics', '', 'MergeTree']])
      if (body.includes('system.columns')) return result(['name', 'type', 'comment'], [['user_id', 'UInt64', '']])
      if (body.includes('sl_query')) return result(['user_id'], [['42'], ['43']])
      return result(['sl_ok'], [[1]])
    } },
  })
  assert.equal((await service.testConnection(config.id)).result.ok, true)
  assert.equal((await service.listTables(config.id)).tables[0].name, 'events')
  const synced = await service.syncTableColumns('lib-1', 'table-1', { sampleExamples: true })
  assert.deepEqual(synced.columns, [{ name: 'user_id', type: 'UInt64', description: '' }])
  assert.equal(synced.examples.size, 0)
  const query = await service.executeQuery({ connectionId: config.id, sql: 'SELECT user_id FROM events', maxRows: 1 })
  assert.equal(query.truncated, true)
  assert.deepEqual(query.rows, [['42']])
  assert.match(bodies.at(-1), /LIMIT 2$/)
  const count = bodies.length
  await assert.rejects(service.executeQuery({ connectionId: config.id, sql: 'SELECT 1 FORMAT CSV' }), { code: 'QUERY_REJECTED' })
  assert.equal(bodies.length, count)
  assert.throws(() => validateConnectionCreate({ ...connection, name: 'Read warehouse', kind: 'clickhouse', ssl: false }), /HTTPS/)
})

test('posts SQL over HTTPS with header credentials and typed parameter/settings in the URL', async () => {
  const field = "some ' value?readonly=0\\tail\t中文"
  const actual = await clickhouseQuery(connection, password, sql, {
    params: { field }, queryTimeoutMs: 2_501, maxRows: 2,
    fetchImpl: async (url, options) => {
      const endpoint = new URL(url)
      assert.equal(endpoint.origin, 'https://ch.example.test:8443')
      assert.equal(endpoint.pathname, '/')
      assert.equal(endpoint.username, '')
      assert.equal(endpoint.password, '')
      assert.equal(endpoint.searchParams.get('user'), null)
      assert.equal(endpoint.searchParams.get('password'), null)
      assert.equal(endpoint.searchParams.get('database'), 'analytics')
      assert.equal(endpoint.searchParams.get('readonly'), '1')
      assert.equal(endpoint.searchParams.get('default_format'), 'JSONCompact')
      assert.equal(endpoint.searchParams.get('max_execution_time'), '3')
      assert.equal(endpoint.searchParams.get('max_result_rows'), '2')
      assert.equal(endpoint.searchParams.get('output_format_json_quote_64bit_integers'), '1')
      assert.equal(endpoint.searchParams.get('output_format_json_quote_decimals'), '1')
      assert.equal(endpoint.searchParams.get('param_field'), "some ' value?readonly=0\\\\tail\\t中文")
      assert.equal(new Headers(options.headers).get('authorization'), `Basic ${Buffer.from(`reader:${password}`).toString('base64')}`)
      assert.equal(options.method, 'POST')
      assert.equal(options.redirect, 'error')
      assert.equal(options.body, sql)
      assert.ok(options.signal instanceof AbortSignal)
      assert.equal(options.signal.aborted, false)
      return result(['field'], [[field]])
    },
  })
  assert.deepEqual(actual, { columns: ['field'], rows: [[field]] })
})

test('supports explicit HTTPS ports and literal IPv6 addresses', async () => {
  const actual = await clickhouseQuery({ ...connection, host: '2001:db8::1', port: 9440 }, undefined, 'SELECT 1', {
    fetchImpl: async url => {
      assert.equal(new URL(url).origin, 'https://[2001:db8::1]:9440')
      return result(['one'], [[1]])
    },
  })
  assert.deepEqual(actual, { columns: ['one'], rows: [[1]] })
})

test('does not dispatch invalid origins, plaintext configurations, or invalid parameter names', async () => {
  const fetchImpl = () => assert.fail('unexpected request')
  for (const patch of [
    { host: 'http://ch.example.test' }, { host: 'https://ch.example.test' }, { host: 'reader@ch.example.test' },
    { host: 'ch.example.test?readonly=0' }, { host: 'ch.example.test:443' }, { host: 'ch.example.test\\@elsewhere' },
    { host: '127.1' }, { host: '0x7f000001' }, { host: '' }, { port: 0 }, { port: 65536 }, { ssl: false },
  ]) {
    await assert.rejects(clickhouseQuery({ ...connection, ...patch }, password, sql, { fetchImpl }), errorCode('INVALID_INPUT'))
  }
  for (const params of [{ 'x&readonly': 0 }, { field: {} }, { field: 9007199254740992 }]) {
    await assert.rejects(clickhouseQuery(connection, password, sql, { fetchImpl, params }), errorCode('INVALID_INPUT'))
  }
})

test('preserves duplicate columns, precision and nulls while enforcing the local row cap', async () => {
  const exact = ['18446744073709551615', '123456789012345678.9012345678', null, ['9223372036854775807']]
  const columns = ['value', 'value', 'null', 'nested']
  const rows = [exact, exact, exact]
  assert.deepEqual(await clickhouseQuery(connection, password, 'SELECT something', {
    maxRows: 2,
    fetchImpl: async () => result(columns, rows, ['UInt64', 'Decimal(28,10)', 'Nullable(String)', 'Array(Int64)']),
  }), { columns, rows: [exact, exact] })
})

test('rejects malformed response shapes, partial results, and exception headers', async () => {
  const body = JSON.stringify({ meta: [{ name: 'a', type: 'String' }], data: [['a']], rows: 1 })
  for (const invalid of [
    body.slice(0, -1), `${body}\nDB::Exception: secret`,
    JSON.stringify({ meta: [{ name: 'a', type: 'String' }], data: [{ a: 'a' }], rows: 1 }),
    JSON.stringify({ meta: [{ name: 'a', type: 'String' }], data: [[1, 2]], rows: 1 }),
    JSON.stringify({ meta: [{ name: 'a', type: 'String' }], data: [[1]], rows: 2 }),
  ]) {
    await assert.rejects(clickhouseQuery(connection, password, sql, {
      fetchImpl: async () => new Response(invalid),
    }), errorCode('INVALID_RESPONSE'))
  }
  await assert.rejects(clickhouseQuery(connection, password, sql, {
    fetchImpl: async () => new Response(body, { headers: { 'X-ClickHouse-Exception-Code': '1' } }),
  }), errorCode('QUERY_FAILED'))
})

test('rejects redirects and HTTP errors without exposing credential, SQL, or response body', async () => {
  let calls = 0
  const body = `a private response for ${password}: ${sql}`
  for (const [status, expected] of [[302, 'DB_UNAVAILABLE'], [500, 'QUERY_FAILED']]) {
    await assert.rejects(clickhouseQuery(connection, password, sql, {
      fetchImpl: async () => {
        calls++
        return new Response(body, { status, headers: { Location: 'https://another.example.test/' } })
      },
    }), error => {
      assert.ok(errorCode(expected)(error))
      assert.ok(!error.message.includes(password))
      assert.ok(!error.message.includes(sql))
      assert.ok(!error.message.includes('private response'))
      assert.equal(error.cause, undefined)
      return true
    })
  }
  assert.equal(calls, 2)
  await assert.rejects(clickhouseQuery(connection, password, sql, {
    fetchImpl: async () => { throw new Error(body) },
  }), error => errorCode('DB_UNAVAILABLE')(error) && !String(error).includes('private response'))
})

test('bounds streamed bytes and cancels a response above the byte cap', async () => {
  let canceled = false
  const chunk = new Uint8Array(1024 * 1024).fill(32)
  const body = new ReadableStream({
    pull(controller) { controller.enqueue(chunk) },
    cancel() { canceled = true },
  })
  await assert.rejects(clickhouseQuery(connection, password, sql, {
    fetchImpl: async () => new Response(body),
  }), errorCode('RESPONSE_TOO_LARGE'))
  assert.equal(canceled, true)
  await assert.rejects(clickhouseQuery(connection, password, sql, {
    fetchImpl: async () => new Response('', { headers: { 'Content-Length': String(chunk.byteLength * 9) } }),
  }), errorCode('RESPONSE_TOO_LARGE'))
})

test('aborts both stalled requests and stalled response bodies', async () => {
  let signal
  await assert.rejects(clickhouseQuery(connection, password, sql, {
    queryTimeoutMs: 20,
    fetchImpl: async (_url, options) => {
      signal = options.signal
      return new Promise(() => {})
    },
  }), errorCode('QUERY_TIMEOUT'))
  assert.equal(signal.aborted, true)

  let canceled = false
  await assert.rejects(clickhouseQuery(connection, password, sql, {
    queryTimeoutMs: 20,
    fetchImpl: async () => new Response(new ReadableStream({ cancel() { canceled = true } })),
  }), errorCode('QUERY_TIMEOUT'))
  assert.equal(canceled, true)
})

test('uses fixed catalog SQL with bound identities and explicit catalog row limits', async () => {
  const name = "daily ' + logs.events"
  const database = 'other&db'
  assert.deepEqual(await clickhouseListTables(connection, password, {
    fetchImpl: async (url, { body }) => {
      assert.match(body, /FROM system\.tables\s+WHERE database = \{database:String\}/)
      assert.match(body, /LIMIT 2000/)
      assert.equal(new URL(url).searchParams.get('param_database'), 'analytics')
      return result(['name', 'database', 'comment', 'engine'], [[name, 'analytics', 'Description', 'View'], ['raw', 'analytics', null, 'MergeTree']])
    },
  }), [
    { name, schema: 'analytics', comment: 'Description', type: 'view' },
    { name: 'raw', schema: 'analytics', comment: '', type: 'table' },
  ])
  assert.deepEqual(await clickhouseListColumns(connection, password, { tableName: name, database }, {
    fetchImpl: async (url, { body }) => {
      assert.match(body, /FROM system\.columns\s+WHERE database = \{database:String\} AND table = \{table:String\}/)
      assert.match(body, /ORDER BY position LIMIT 4000/)
      assert.ok(!body.includes(name))
      const params = new URL(url).searchParams
      assert.equal(params.get('max_result_rows'), '4000')
      assert.equal(params.get('param_database'), database)
      assert.equal(params.get('param_table'), name)
      return result(['name', 'type', 'comment'], [['amount', 'Decimal(18, 2)', 'Total']])
    },
  }), [{ name: 'amount', type: 'Decimal(18, 2)', description: 'Total' }])
  assert.deepEqual(await clickhouseTest(connection, password, {
    fetchImpl: async (url, { body }) => {
      assert.equal(body, 'SELECT 1 AS sl_ok')
      assert.equal(new URL(url).searchParams.get('max_result_rows'), '1')
      return result(['sl_ok'], [[1]], ['UInt8'])
    },
  }), { columns: ['sl_ok'], rows: [[1]] })
})
