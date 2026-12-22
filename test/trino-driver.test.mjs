import test from 'node:test'
import assert from 'node:assert/strict'
import { TrinoError, trinoQuery, trinoTest, trinoListTables, trinoListColumns } from '../src/data-sources/drivers/trino-driver.js'

const connection = { host: 'Query.example.test', user: 'reader', database: 'lake/analytics', kind: 'trino' }
const password = 'private:password＋'
const sql = 'SELECT one, one FROM events'
const endpoint = 'https://query.example.test/v1/statement'
const token = i => `/v1/statement/executing/query_1/xslug/${i}`
const column = (name, type = 'bigint') => ({ name, type })
const page = data => new Response(JSON.stringify(data))
const single = (columns = ['one'], rows = [[1]]) => page({ columns: columns.map(name => column(name)), data: rows })
const code = expected => error => error instanceof TrinoError && error.code === expected

test('uses verified-transport-compatible HTTPS requests and direct pages with Trino or Presto headers', async () => {
  for (const kind of ['trino', 'starburst', 'presto']) {
    const requests = []
    const expectedPrefix = kind === 'presto' ? 'x-presto-' : 'x-trino-'
    const actual = await trinoQuery({ ...connection, kind }, password, sql, {
      fetchImpl: async (url, options) => {
        const headers = new Headers(options.headers)
        requests.push({ url: url.href, method: options.method, body: options.body, headers, redirect: options.redirect })
        if (requests.length === 1) return page({ nextUri: `https://query.example.test:443${token(1)}` })
        if (requests.length === 2) return page({ columns: [column('one'), column('one')], data: [[1, null]], nextUri: token(2) })
        return new Response('{"data":[[9223372036854775807,3]]}')
      },
    })
    assert.deepEqual(requests.map(({ url, method, body }) => [url, method, body]), [
      [endpoint, 'POST', sql], [`https://query.example.test${token(1)}`, 'GET', undefined],
      [`https://query.example.test${token(2)}`, 'GET', undefined],
    ])
    for (const { headers, redirect } of requests) {
      assert.equal(redirect, 'error')
      assert.equal(headers.get('authorization'), `Basic ${Buffer.from(`${connection.user}:${password}`).toString('base64')}`)
      assert.equal(headers.get(`${expectedPrefix}user`), 'reader')
      assert.equal(headers.get(`${expectedPrefix}catalog`), 'lake')
      assert.equal(headers.get(`${expectedPrefix}schema`), 'analytics')
      assert.deepEqual([...headers.keys()].filter(name => name.startsWith('x-')), ['catalog', 'schema', 'user'].map(name => expectedPrefix + name))
    }
    assert.deepEqual(actual, { columns: ['one', 'one'], rows: [[1, null], ['9223372036854775807', 3]] })
  }
})

test('supports literal IPv6, explicit HTTPS ports and optional Basic credentials', async () => {
  let request
  const result = await trinoTest({ ...connection, host: '[2001:db8::1]', port: 8443 }, undefined, {
    fetchImpl: async (url, options) => { request = { url, options }; return single(['sl_ok'], [[1], [2]]) },
  })
  assert.equal(request.url.href, 'https://[2001:db8::1]:8443/v1/statement')
  assert.equal(new Headers(request.options.headers).get('authorization'), null)
  assert.equal(request.options.body, 'SELECT 1 AS sl_ok')
  assert.deepEqual(result, { columns: ['sl_ok'], rows: [[1]] })
})

test('rejects invalid request settings before contacting the server', async () => {
  const fetchImpl = () => assert.fail('unexpected request')
  for (const patch of [
    { host: 'http://query.example.test' }, { host: 'query.example.test:443' }, { host: 'foo@query.example.test' },
    { host: 'query.example.test\\' }, { host: '127.1' }, { host: '0x7f000001' }, { host: '1.2.3.04' },
    { host: 'bad_name.example.test' }, { host: '' }, { port: 0 }, { port: 65536 }, { ssl: false },
    { database: 'lake' }, { database: 'lake/' }, { database: 'lake/analytics/other' }, { database: 'lake/reports\nfoo' },
    { user: 'reader\r\nx-header: value' }, { user: 'reader:other' },
  ]) {
    await assert.rejects(trinoQuery({ ...connection, ...patch }, password, sql, { fetchImpl }), code('INVALID_INPUT'))
  }
  for (const patch of [{ maxRows: 4001 }, { maxRows: 0 }, { queryTimeoutMs: 0 }, { queryTimeoutMs: Infinity }]) {
    await assert.rejects(trinoQuery(connection, password, sql, { fetchImpl, ...patch }), code('INVALID_INPUT'))
  }
  await assert.rejects(trinoQuery(connection, password, ' '.repeat(1024 * 1024) + sql, { fetchImpl }), code('INVALID_INPUT'))
  await assert.rejects(trinoQuery(connection, 'private\r\npassword', sql, { fetchImpl }), code('INVALID_INPUT'))
})

test('never follows or cancels unsafe continuation URIs or spooling segment URLs', async () => {
  for (const nextUri of [
    `https://other.example.test${token(1)}`, `http://query.example.test${token(1)}`,
    `https://query.example.test:8443${token(1)}`, `https://foo@query.example.test${token(1)}`,
    `https://@query.example.test${token(1)}`, `//query.example.test${token(1)}`, `${token(1)}#ignore`,
    '/v1/statement', '/v1/query/q1', '/v1/statement/%2e%2e/statements', '/v1/statement/safe/../q1',
    `${token(1)}${'x'.repeat(2048)}`, `${token(1)}\\x`, { url: token(1) }, '',
  ]) {
    const calls = []
    await assert.rejects(trinoQuery(connection, password, sql, {
      fetchImpl: async (url, options) => { calls.push([url.href, options.method]); return page({ nextUri }) },
    }), code('INVALID_RESPONSE'))
    assert.deepEqual(calls, [[endpoint, 'POST']])
  }
  const calls = []
  await assert.rejects(trinoQuery(connection, password, sql, {
    fetchImpl: async (url, options) => {
      calls.push([url.href, options.method])
      return page({ columns: [column('one')], data: { segments: [{ uri: 'https://object-storage.example.test/private' }] } })
    },
  }), code('INVALID_RESPONSE'))
  assert.deepEqual(calls, [[endpoint, 'POST']])
})

test('stops after maxRows and cancels the latest same-origin statement with a separate signal', async () => {
  const requests = []
  const actual = await trinoQuery(connection, password, sql, {
    maxRows: 2,
    fetchImpl: async (url, options) => {
      requests.push([url.href, options])
      if (options.method === 'DELETE') return new Promise(() => {})
      if (options.method === 'POST') return page({ columns: [column('one')], data: [[1]], nextUri: token(1) })
      return page({ data: [[2], [3]], nextUri: token(2), partialCancelUri: 'https://elsewhere.example.test/secret' })
    },
  })
  assert.deepEqual(actual, { columns: ['one'], rows: [[1], [2]] })
  assert.deepEqual(requests.map(([url, opts]) => [url, opts.method]), [
    [endpoint, 'POST'], [`https://query.example.test${token(1)}`, 'GET'], [`https://query.example.test${token(2)}`, 'DELETE'],
  ])
  const deletion = requests.at(-1)[1]
  assert.equal(deletion.body, undefined)
  assert.equal(deletion.redirect, 'error')
  assert.ok(deletion.headers.Authorization.startsWith('Basic '))
  assert.notEqual(deletion.signal, requests[0][1].signal)
  assert.equal(deletion.signal.aborted, false)
})

test('bounds pagination and rejects repeated continuation URIs', async () => {
  for (const repeat of [true, false]) {
    let pages = 0
    let canceled
    await assert.rejects(trinoQuery(connection, password, sql, {
      fetchImpl: async (url, { method }) => {
        if (method === 'DELETE') { canceled = url.pathname; return new Response(null, { status: 204 }) }
        pages++
        return page({ nextUri: token(repeat ? 1 : pages) })
      },
    }), code(repeat ? 'INVALID_RESPONSE' : 'RESPONSE_TOO_LARGE'))
    assert.equal(pages, repeat ? 2 : 128)
    assert.equal(canceled, token(repeat ? 1 : 128))
  }
})

test('bounds cumulative streaming bytes and discards oversized bodies and the running query', async () => {
  let bodyCanceled = false
  let queryCanceled = false
  const chunk = new Uint8Array(1024 * 1024).fill(32)
  const paddedPage = new Response(`${JSON.stringify({ nextUri: token(1) })}${' '.repeat(chunk.byteLength * 5)}`)
  await assert.rejects(trinoQuery(connection, password, sql, {
    fetchImpl: async (url, { method }) => {
      if (method === 'DELETE') { queryCanceled = url.pathname === token(1); return new Response(null, { status: 204 }) }
      if (method === 'POST') return paddedPage
      return new Response(new ReadableStream({
        pull(controller) { controller.enqueue(chunk) },
        cancel() { bodyCanceled = true },
      }))
    },
  }), code('RESPONSE_TOO_LARGE'))
  assert.equal(bodyCanceled, true)
  assert.equal(queryCanceled, true)
  await assert.rejects(trinoQuery(connection, password, sql, {
    fetchImpl: async () => new Response('', { headers: { 'Content-Length': String(chunk.length * 9) } }),
  }), code('RESPONSE_TOO_LARGE'))
})

test('aborts hanging requests or streams and cancels only if a valid continuation is known', async () => {
  for (const stalledBody of [false, true]) {
    let executionSignal
    let cancelSignal
    let streamCanceled = false
    await assert.rejects(trinoQuery(connection, password, sql, {
      queryTimeoutMs: 35,
      fetchImpl: async (_url, { method, signal }) => {
        if (method === 'DELETE') { cancelSignal = signal; return new Response(null, { status: 204 }) }
        executionSignal = signal
        if (!stalledBody) return new Promise(() => {})
        return method === 'POST' ? page({ nextUri: token(1) }) : new Response(new ReadableStream({ cancel() { streamCanceled = true } }))
      },
    }), code('QUERY_TIMEOUT'))
    assert.equal(executionSignal.aborted, true)
    assert.equal(streamCanceled, stalledBody)
    if (stalledBody) assert.equal(cancelSignal.aborted, false)
    else assert.equal(cancelSignal, undefined)
  }
})

test('sanitizes redirects, HTTP and coordinator errors, and rejects malformed results', async () => {
  const secret = `${password}; ${sql}; raw server response`
  const failures = [
    ['DB_UNAVAILABLE', () => { throw new Error(secret) }],
    ['DB_UNAVAILABLE', () => new Response(secret, { status: 307, headers: { Location: 'https://other.example.test' } })],
    ['QUERY_FAILED', () => new Response(secret, { status: 401 })],
    ['QUERY_FAILED', () => page({ error: { message: secret, failureInfo: { cause: secret } } })],
    ['INVALID_RESPONSE', () => new Response(`{"columns": ${secret}`)],
    ['INVALID_RESPONSE', () => page({ data: [[1]] })],
    ['INVALID_RESPONSE', () => page({ columns: [column('one')], data: [{ one: 1 }] })],
    ['INVALID_RESPONSE', () => page({ columns: [column('one')], data: [[1, 2]] })],
    ['INVALID_RESPONSE', () => page({})],
  ]
  for (const [expected, fetchImpl] of failures) {
    await assert.rejects(trinoQuery(connection, password, sql, { fetchImpl }), error =>
      code(expected)(error) && error.cause === undefined && [password, sql, 'raw server response'].every(part => !String(error).includes(part)))
  }
  await assert.rejects(trinoQuery(connection, password, sql, {
    fetchImpl: async (_url, { method }) => method === 'POST'
      ? page({ columns: [column('one')], nextUri: token(1) }) : single(['different']),
  }), code('INVALID_RESPONSE'))
})

test('metadata is confined to the configured catalog/schema and safely quotes identities', async () => {
  const catalog = 'data"lake'
  const schema = "daily'log"
  const tableName = "events' OR 'a'='a"
  const config = { ...connection, database: `${catalog}/${schema}`, kind: 'presto' }
  let tablesSql
  assert.deepEqual(await trinoListTables(config, undefined, {
    fetchImpl: async (_url, { body }) => {
      tablesSql = body
      return single(['table_name', 'table_schema', 'table_type'], [[tableName, schema, 'BASE TABLE'], ['view', schema, 'MATERIALIZED VIEW']])
    },
  }), [
    { name: tableName, schema, type: 'table', comment: '' },
    { name: 'view', schema, type: 'view', comment: '' },
  ])
  assert.match(tablesSql, /FROM "data""lake"\.information_schema\.tables\s+WHERE table_schema = 'daily''log'/)
  assert.match(tablesSql, /ORDER BY table_name LIMIT 2000$/)
  let columnsSql
  assert.deepEqual(await trinoListColumns(config, undefined, { tableName, database: schema }, {
    fetchImpl: async (_url, { body }) => { columnsSql = body; return single(['column_name', 'data_type', 'comment'], [['id', 'bigint', 'Identifier']]) },
  }), [{ name: 'id', type: 'bigint', description: 'Identifier' }])
  assert.match(columnsSql, /FROM "data""lake"\.information_schema\.columns\s+WHERE table_schema = 'daily''log' AND table_name = 'events'' OR ''a''=''a'/)
  assert.match(columnsSql, /ORDER BY ordinal_position LIMIT 4000$/)
  await assert.rejects(trinoListColumns(config, undefined, { tableName, database: 'other' }, { fetchImpl: () => assert.fail('unexpected request') }), code('INVALID_INPUT'))
})
