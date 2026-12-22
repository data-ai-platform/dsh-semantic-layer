import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { Readable } from 'node:stream'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { isSnowflakeHost, SnowflakeError, snowflakeListColumns, snowflakeListTables, snowflakeQuery } from '../src/data-sources/drivers/snowflake-driver.js'

const conn = { host: 'ORG-ACCOUNT.snowflakecomputing.com', port: 443, ssl: true, database: 'ANALYTICS/PUBLIC', warehouseId: 'ANALYTICS_WH', user: 'READ_ONLY' }
const token = 'only-a-mock-snowflake-PAT'
const handle = '536fad38-b564-4dc5-9892-a4543504df6c'
const base = `https://${conn.host.toLowerCase()}/api/v2/statements`
const query = 'SELECT 1 AS N'
const json = (body, status = 200, headers) => new Response(JSON.stringify(body), { status, headers })
const result = (data, { names = ['N'], numRows = data.length, partitionInfo = [{ rowCount: data.length }], ...extra } = {}) => ({
  code: '090001', sqlState: '00000', statementHandle: handle, ...extra,
  resultSetMetaData: { format: 'jsonv2', rowType: names.map(name => ({ name })), numRows, partitionInfo },
  data,
})
const status = statementHandle => json({ statementHandle, statementStatusUrl: 'https://ignore.example/private' }, 202)
const failsWith = code => error => error instanceof SnowflakeError && error.code === code
const mock = (...responses) => {
  const calls = []
  const fetchImpl = (url, init) => {
    calls.push({ url: String(url), ...init })
    const response = responses.shift()
    if (!response) throw new Error('unexpected network call')
    return typeof response === 'function' ? response(url, init) : response
  }
  return { calls, fetchImpl, options: { fetchImpl, pollIntervalMs: 1 } }
}

test('direct HTTP 200 uses the PAT and documented bounded single-statement request', async () => {
  const { calls, options } = mock(json(result([['900719925474099300123', null]], { names: ['N', 'M'] })))
  const statement = String.raw`SELECT 'one\';two', $$three;four$$, "a"";b"; -- ignored ;`
  const response = await snowflakeQuery(conn, token, statement, { ...options, queryTimeoutMs: 4100, maxRows: 6 })
  assert.deepEqual(response, { columns: ['N', 'M'], rows: [['900719925474099300123', null]] })
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.url, `${base}?async=true`)
  assert.equal(call.method, 'POST')
  assert.equal(call.redirect, 'error')
  assert.equal(call.headers.Authorization, `Bearer ${token}`)
  assert.equal(call.headers['X-Snowflake-Authorization-Token-Type'], 'PROGRAMMATIC_ACCESS_TOKEN')
  assert.equal(call.headers['Content-Type'], 'application/json')
  assert.ok(call.headers['User-Agent'])
  assert.deepEqual(JSON.parse(call.body), {
    statement, timeout: 5, database: 'ANALYTICS', schema: 'PUBLIC', warehouse: 'ANALYTICS_WH', role: 'READ_ONLY',
    parameters: { multi_statement_count: '1', rows_per_resultset: 6 },
  })
})

test('host, TLS, config, SQL and token validation precede requests', async () => {
  const { calls, options } = mock()
  const invalidHosts = [undefined, 'snowflakecomputing.com', '.snowflakecomputing.com', 'example.org', '127.0.0.1',
    'https://a.snowflakecomputing.com', 'a@snowflakecomputing.com', 'a.snowflakecomputing.com:443', 'a.snowflakecomputing.com.evil',
    'evil-snowflakecomputing.com', 'a.snowflakecomputing.com.', 'a.snowflakecomputing.com/evil', 'a\n.snowflakecomputing.com',
    'a..snowflakecomputing.com', '-a.snowflakecomputing.com', 'a_snowflake.snowflakecomputing.com']
  for (const host of invalidHosts) {
    assert.equal(isSnowflakeHost(host), false)
    await assert.rejects(snowflakeQuery({ ...conn, host }, token, query, options), failsWith('INVALID_INPUT'))
  }
  for (const host of [conn.host, 'locator.region.aws.snowflakecomputing.com', 'org-account.privatelink.snowflakecomputing.com']) {
    assert.equal(isSnowflakeHost(host), true)
  }
  for (const patch of [{ port: 8443 }, { ssl: false }, { database: 'PUBLIC' }, { database: 'DB//PUBLIC' }, { warehouseId: '' }, { user: 'foo\nbar' }]) {
    await assert.rejects(snowflakeQuery({ ...conn, ...patch }, token, query, options), failsWith('INVALID_INPUT'))
  }
  for (const sql of ['', '-- only a comment', ';SELECT 1', 'SELECT 1; SELECT 2', 'SELECT 1; -- x\r\nSELECT 2', "SELECT 'unclosed", 'SELECT $$unclosed', 'SELECT 1/* nested /* block */ */', 'SELECT \0']) {
    await assert.rejects(snowflakeQuery(conn, token, sql, options), failsWith('INVALID_INPUT'))
  }
  for (const badToken of ['', 'two words', `${token}\n`, `${token}\r\nX-Foo: injected`, 'a'.repeat(8193)]) {
    await assert.rejects(snowflakeQuery(conn, badToken, query, options), failsWith('INVALID_INPUT'))
  }
  assert.equal(calls.length, 0)
})

test('polls 202 and 429, then downloads bounded partitions using only fixed same-origin URLs', async () => {
  const { calls, options } = mock(
    status(handle), json({ statementHandle: 'ignored' }, 429, { 'Retry-After': '0' }), status(handle.toUpperCase()),
    json(result([['1']], { numRows: 7, partitionInfo: [{ rowCount: 1 }, { rowCount: 2 }, { rowCount: 4 }],
      statementStatusUrl: 'https://ignore.example/private' }), 200, { Link: '<https://ignore.example/partition>; rel="next"' }),
    json({ data: [['2'], ['3']] }),
  )
  const response = await snowflakeQuery({ ...conn, user: '' }, token, query, { ...options, maxRows: 2 })
  assert.deepEqual(response, { columns: ['N'], rows: [['1'], ['2']] })
  assert.equal('role' in JSON.parse(calls[0].body), false)
  assert.deepEqual(calls.map(({ method, url }) => [method, url]), [
    ['POST', `${base}?async=true`], ['GET', `${base}/${handle}`], ['GET', `${base}/${handle}`],
    ['GET', `${base}/${handle}`], ['GET', `${base}/${handle}?partition=1`],
  ])
  assert.ok(calls.every(call => call.redirect === 'error' && call.headers.Authorization === `Bearer ${token}`))
})

test('invalid or unexpected handles never change the poll, partition or cancel endpoint', async () => {
  for (const invalid of ['../../evil', `${handle}\n`, '%2e%2e', `https://ignore.example/${handle}`]) {
    const { calls, options } = mock(status(invalid))
    await assert.rejects(snowflakeQuery(conn, token, query, options), failsWith('INVALID_RESPONSE'))
    assert.equal(calls.length, 1)
  }
  const { calls, options } = mock(status(handle), status('019c07a7-0000-df4f-0000-001000067872'), json({}))
  await assert.rejects(snowflakeQuery(conn, token, query, options), failsWith('INVALID_RESPONSE'))
  assert.deepEqual(calls.map(call => call.url), [`${base}?async=true`, `${base}/${handle}`, `${base}/${handle}/cancel`])
  assert.equal(calls[2].method, 'POST')
  assert.equal(calls[2].signal.aborted, false)
})

test('rejects redirects and strips unstable or sensitive upstream error details', async () => {
  const redirect = new Response(null, { status: 307, headers: { Location: 'https://ignore.example/collect' } })
  const secret = `${token} ${query} https://internal.example/`
  for (const [response, code] of [
    [redirect, 'DB_UNAVAILABLE'],
    [() => { throw new Error(secret) }, 'DB_UNAVAILABLE'],
    [json({ message: secret, code: secret }, 422), 'QUERY_FAILED'],
    [json({ message: secret }, 401), 'QUERY_FAILED'],
    [json({ message: secret }, 502), 'DB_UNAVAILABLE'],
    [json({ message: secret }, 408), 'QUERY_TIMEOUT'],
    [new Response(secret), 'INVALID_RESPONSE'],
    [json(result([['1']], { message: secret, code: '391908' })), 'RESPONSE_TOO_LARGE'],
    [json(result([['1']], { statementHandles: [handle] })), 'INVALID_RESPONSE'],
    [json(result([[123]])), 'INVALID_RESPONSE'],
    [json(result([['yes']], { numRows: 2 })), 'INVALID_RESPONSE'],
  ]) {
    const { calls, options } = mock(response)
    await assert.rejects(snowflakeQuery(conn, token, query, options), error => {
      assert.ok(failsWith(code)(error))
      assert.ok(!error.message.includes(token) && !error.message.includes(query) && !error.message.includes('internal.example'))
      assert.equal(error.cause, undefined)
      return true
    })
    assert.equal(calls.length, 1)
  }
})

test('stops on the cumulative decoded-byte budget and partition cap', async () => {
  const first = result([['1']], { numRows: 2, partitionInfo: [{ rowCount: 1 }, { rowCount: 1 }] })
  const firstLength = Buffer.byteLength(JSON.stringify(first))
  const next = { data: [['this content is larger than one decoded byte']] }
  const bytes = mock(json(first), json(next, 200, { 'Content-Encoding': 'gzip', 'Content-Length': '1' }))
  await assert.rejects(snowflakeQuery(conn, token, query, { ...bytes.options, maxResponseBytes: firstLength + 1 }), failsWith('RESPONSE_TOO_LARGE'))
  assert.equal(bytes.calls.length, 2)
  const pages = mock(json(first))
  await assert.rejects(snowflakeQuery(conn, token, query, { ...pages.options, maxPages: 1 }), failsWith('RESPONSE_TOO_LARGE'))
  assert.equal(pages.calls.length, 1)
})

test('native transport explicitly verifies TLS and decompresses Snowflake gzip partitions', async t => {
  const first = result([['1']], { numRows: 2, partitionInfo: [{ rowCount: 1 }, { rowCount: 1 }] })
  const compressed = gzipSync(JSON.stringify({ data: [['2']] }))
  const replies = [[Buffer.from(JSON.stringify(first)), {}], [compressed, { 'content-encoding': 'gzip' }]]
  const calls = []
  const request = t.mock.method(https, 'request', (url, init, onResponse) => {
    calls.push({ url: String(url), init })
    const req = new EventEmitter()
    req.end = () => {
      const [payload, headers] = replies.shift()
      const response = Readable.from([payload])
      onResponse(Object.assign(response, { statusCode: 200, headers }))
    }
    return req
  })
  syncBuiltinESMExports()
  try {
    assert.deepEqual(await snowflakeQuery(conn, token, query), { columns: ['N'], rows: [['1'], ['2']] })
    assert.deepEqual(calls.map(call => call.url), [`${base}?async=true`, `${base}/${handle}?partition=1`])
    assert.ok(calls.every(({ init }) => init.rejectUnauthorized === true && init.minVersion === 'TLSv1.2' && init.agent === false))
  } finally {
    request.mock.restore()
    syncBuiltinESMExports()
  }
})

test('time limits stop a nonresponsive poll and cancel once with a fresh signal', async () => {
  const { calls, options } = mock(status(handle), () => new Promise(() => {}), json({}))
  await assert.rejects(snowflakeQuery(conn, token, query, { ...options, queryTimeoutMs: 75 }), failsWith('QUERY_TIMEOUT'))
  assert.deepEqual(calls.map(({ method, url }) => [method, url]), [
    ['POST', `${base}?async=true`], ['GET', `${base}/${handle}`], ['POST', `${base}/${handle}/cancel`],
  ])
  assert.equal(calls[1].signal.aborted, true)
  assert.equal(calls[2].signal.aborted, false)
})

test('aborting a hanging response stream releases its reader; a pre-abort makes no request', async () => {
  const abort = new AbortController()
  let cancelled = false
  const stalled = new ReadableStream({
    pull() { abort.abort('arbitrary private abort reason') },
    cancel() { cancelled = true },
  }, { highWaterMark: 0 })
  const { calls, options } = mock(new Response(stalled))
  await assert.rejects(snowflakeQuery(conn, token, query, { ...options, signal: abort.signal }), failsWith('QUERY_CANCELLED'))
  assert.equal(cancelled, true)
  await assert.rejects(snowflakeQuery(conn, token, query, { ...options, signal: abort.signal }), failsWith('QUERY_CANCELLED'))
  assert.equal(calls.length, 1)
})

test('metadata uses quoted catalog and binds exact schema and table names', async () => {
  const connection = { ...conn, database: 'Mixed"Catalog/Schema\'Case' }
  const tableName = 'a\'b\\c; -- named table'
  const { calls, options } = mock(
    json(result([['SALES', "Schema'Case", 'BASE TABLE', null], ['V_SALES', "Schema'Case", 'MATERIALIZED VIEW', 'summary']], { names: ['NAME', 'SCHEMA', 'TYPE', 'COMMENT'] })),
    json(result([['SALE_ID', 'NUMBER', 'primary key'], ['DATE', 'DATE', null]], { names: ['NAME', 'TYPE', 'COMMENT'] })),
  )
  assert.deepEqual(await snowflakeListTables(connection, token, options), [
    { name: 'SALES', schema: "Schema'Case", type: 'table', comment: '' },
    { name: 'V_SALES', schema: "Schema'Case", type: 'view', comment: 'summary' },
  ])
  assert.deepEqual(await snowflakeListColumns(connection, token, { tableName }, options), [
    { name: 'SALE_ID', type: 'NUMBER', description: 'primary key' },
    { name: 'DATE', type: 'DATE', description: '' },
  ])
  const [tables, columns] = calls.map(call => JSON.parse(call.body))
  assert.match(tables.statement, /"Mixed""Catalog"\.INFORMATION_SCHEMA\.TABLES/)
  assert.match(tables.statement, /LIMIT 2000$/)
  assert.match(columns.statement, /"Mixed""Catalog"\.INFORMATION_SCHEMA\.COLUMNS/)
  assert.match(columns.statement, /LIMIT 4000$/)
  assert.ok(!columns.statement.includes(tableName))
  assert.deepEqual(tables.bindings, { 1: { type: 'TEXT', value: "Schema'Case" } })
  assert.deepEqual(columns.bindings, { 1: { type: 'TEXT', value: "Schema'Case" }, 2: { type: 'TEXT', value: tableName } })
  await assert.rejects(snowflakeListColumns(connection, token, { tableName, database: 'OTHER_SCHEMA' }, options), failsWith('INVALID_INPUT'))
  assert.equal(calls.length, 2)
})
