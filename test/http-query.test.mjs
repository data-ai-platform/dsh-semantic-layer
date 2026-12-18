import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'

import { createStore } from '../store.js'
import { createSemanticApiHandler } from '../http.js'
import { createConnectionService } from '../connections.js'
import { createSemanticTools } from '../tools.js'

const require = createRequire(import.meta.url)
const OWNER = { principal: { kind: 'owner' } }

class FakeCredentials {
  constructor() { this.records = new Map() }
  async readRecord(key) { return this.records.get(key) }
  async modifyRecord(key, mutate) { const next = await mutate(this.records.get(key)); if (next !== undefined) this.records.set(key, next); return this.records.get(key) }
  async deleteRecord(key) { this.records.delete(key) }
}

async function harness() {
  const dir = await mkdtemp(join(tmpdir(), 'semantic-layer-http-query-'))
  const file = join(dir, 'shop.sqlite')
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(file)
  db.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY, region TEXT, amount REAL); INSERT INTO orders VALUES (1,'east',10.5),(2,'east',20),(3,'west',7); CREATE VIEW region_totals AS SELECT region, SUM(amount) AS total FROM orders GROUP BY region;")
  db.close()
  const store = createStore(join(dir, 'knowledge.json'))
  const credentials = new FakeCredentials()
  const connections = createConnectionService({ store, credentials, baseDir: dir, timeouts: { connectTimeoutMs: 2000, queryTimeoutMs: 5000 } })
  const errors = []
  const handler = createSemanticApiHandler(store, { connections, onError: e => errors.push(e) })
  let peer = OWNER
  const server = createServer((req, res) => { void handler(req, res, peer) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const request = async (method, path, body, headers = {}) => {
    const response = await fetch(origin + path, { method, headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await response.text(); let json; try { json = JSON.parse(text) } catch { json = undefined }
    return { status: response.status, json, text }
  }
  return { dir, file, store, credentials, connections, request, errors, server, setPeer: next => { peer = next }, close: async () => { await new Promise(r => server.close(r)); await rm(dir, { recursive: true, force: true }) } }
}

test('HTTP connection lifecycle, password secrecy, test, and SQL query endpoints', async () => {
  const h = await harness()
  try {
    assert.deepEqual((await h.request('GET', '/semantic-layer/api/connections')).json, { connections: [] })
    const created = await h.request('POST', '/semantic-layer/api/connections', { name: '本地订单库', kind: 'sqlite', filePath: h.file, description: '演示库' })
    assert.equal(created.status, 201)
    const id = created.json.connection.id
    assert.match(id, /^conn-[a-f0-9]{12}$/)
    assert.equal(created.json.connection.hasPassword, false)

    const mysql = await h.request('POST', '/semantic-layer/api/connections', { name: '数仓', kind: 'mysql', host: 'db.internal', user: 'reader', database: 'dwd', password: 'top-secret' })
    assert.equal(mysql.status, 201)
    assert.equal(mysql.json.connection.hasPassword, true)
    assert.equal(JSON.stringify(mysql.json).includes('top-secret'), false)
    assert.equal((await readFile(join(h.dir, 'knowledge.json'), 'utf8')).includes('top-secret'), false)
    assert.equal(h.credentials.records.get(`semantic-layer/${mysql.json.connection.id}`).key, 'top-secret')
    // hasPassword cannot be forged through the HTTP surface.
    const forged = await h.request('PATCH', `/semantic-layer/api/connections/${id}`, { hasPassword: true })
    assert.equal(forged.json.connection.hasPassword, false)

    const tables = await h.request('GET', `/semantic-layer/api/connections/${id}/tables`)
    assert.equal(tables.status, 200)
    assert.deepEqual(tables.json.tables.map(t => [t.name, t.type]), [['orders', 'table'], ['region_totals', 'view']])
    assert.equal(tables.json.count, 2)
    assert.equal(tables.json.connection.id, id)
    assert.equal(JSON.stringify(tables.json).includes('top-secret'), false)
    assert.equal((await h.request('GET', '/semantic-layer/api/connections/conn-missing/tables')).status, 404)
    assert.equal((await h.request('POST', `/semantic-layer/api/connections/${id}/tables`, {})).status, 404)

    const testResult = await h.request('POST', `/semantic-layer/api/connections/${id}/test`, {})
    assert.equal(testResult.status, 200)
    assert.equal(testResult.json.result.ok, true)
    assert.equal(testResult.json.connection.lastTestStatus, 'ok')

    const list = await h.request('GET', '/semantic-layer/api/connections')
    assert.equal(list.json.connections.length, 2)
    assert.equal(JSON.stringify(list.json).includes('top-secret'), false)

    // Query + no auth / cross origin guards.
    const query = await h.request('POST', '/semantic-layer/api/query', { connectionId: id, sql: 'SELECT region, SUM(amount) AS total FROM orders GROUP BY region ORDER BY region', maxRows: 1 })
    assert.equal(query.status, 200)
    assert.deepEqual(query.json.result.columns, ['region', 'total'])
    assert.deepEqual(query.json.result.rows, [['east', 30.5]])
    assert.equal(query.json.result.truncated, true)

    const rejected = await h.request('POST', '/semantic-layer/api/query', { connectionId: id, sql: 'DELETE FROM orders' })
    assert.equal(rejected.status, 400)
    assert.equal(rejected.json.error.code, 'QUERY_REJECTED')
    assert.equal(rejected.json.error.reason, 'NOT_SELECT')
    const badSql = await h.request('POST', '/semantic-layer/api/query', { connectionId: id, sql: 'SELECT nope FROM missing_table' })
    assert.equal(badSql.status, 400)
    assert.equal(badSql.json.error.code, 'QUERY_FAILED')
    assert.match(badSql.json.error.detail, /missing_table/)

    const cross = await h.request('POST', '/semantic-layer/api/query', { connectionId: id, sql: 'SELECT 1' }, { origin: 'https://evil.example' })
    assert.equal(cross.status, 403)
    h.setPeer({ principal: { kind: 'guest' } })
    assert.equal((await h.request('POST', '/semantic-layer/api/query', { connectionId: id, sql: 'SELECT 1' })).status, 403)
    h.setPeer(OWNER)

    // Connection used by a linked table cannot be deleted until unlinked.
    const lib = (await h.request('POST', '/semantic-layer/api/libraries', { name: '订单分析' })).json.library
    const table = (await h.request('POST', `/semantic-layer/api/libraries/${lib.id}/tables`, { name: '订单', tableName: 'orders', database: 'main', connectionId: id })).json.table
    assert.equal(table.connectionId, id)
    assert.equal(table.connectionName, '本地订单库')
    const inUse = await h.request('DELETE', `/semantic-layer/api/connections/${id}`)
    assert.equal(inUse.status, 409)
    assert.equal(inUse.json.error.code, 'IN_USE')
    assert.equal((await h.request('PATCH', `/semantic-layer/api/libraries/${lib.id}/tables/${table.id}`, { connectionId: '' })).json.table.connectionId, '')
    assert.equal((await h.request('DELETE', `/semantic-layer/api/connections/${id}`)).status, 200)
    assert.equal((await h.request('DELETE', `/semantic-layer/api/connections/${mysql.json.connection.id}`)).status, 200)
    assert.equal(h.credentials.records.size, 0)
    assert.deepEqual(h.errors, [])
  } finally { await h.close() }
})

test('agent tools configure, test, link a table, and query with semantic_query', async () => {
  const h = await harness()
  const tools = Object.fromEntries(createSemanticTools(h.store, h.connections).map(tool => [tool.name, tool]))
  const call = (name, args) => tools[name].execute(args, {})
  try {
    assert.match((await call('semantic_list_connections', {})).text, /还没有配置数据库连接/)
    const configured = await call('semantic_upsert_connection', { name: '本地订单库', kind: 'sqlite', filePath: h.file })
    assert.match(configured.text, /已新建数据库连接「本地订单库」/)
    const id = configured.data.connection.id
    assert.match((await call('semantic_test_connection', { connection: '本地订单库' })).text, /测试成功/)
    const listed = await call('semantic_list_connections', {})
    assert.match(listed.text, /本地订单库/)
    assert.equal(listed.data.connections[0].hasPassword, false)

    const lib = await call('semantic_save_library', { name: '订单语义库', description: '订单金额分析' })
    const libId = lib.data.library.id
    const table = await call('semantic_upsert_table', { library: libId, name: '订单明细', tableName: 'orders', database: 'main', connection: '本地订单库', description: '一行一个订单' })
    assert.equal(table.data.table.connectionId, id)
    assert.equal(table.data.table.connectionName, '本地订单库')
    const ctx = await call('semantic_get_library', { library: '订单语义库' })
    assert.match(ctx.text, /数据库连接：本地订单库/)
    assert.match((await call('semantic_list_libraries', { query: '' })).text, /已配置 1 个数据库连接/)

    const queried = await call('semantic_query', { connection: '本地订单库', sql: 'SELECT COUNT(*) AS n, SUM(amount) AS gmv FROM orders', maxRows: 10 })
    assert.match(queried.text, /^连接：本地订单库（sqlite）/m)
    assert.match(queried.data.columns.join(','), /n,gmv/)
    assert.deepEqual(queried.data.rows, [[3, 37.5]])

    await assert.rejects(call('semantic_query', { connection: '本地订单库', sql: 'DROP TABLE orders' }), /QUERY_REJECTED/)
    await assert.rejects(call('semantic_query', { connection: '不存在', sql: 'SELECT 1' }), /NOT_FOUND/)
    await assert.rejects(call('semantic_upsert_connection', { name: '坏连接', kind: 'mysql', host: 'h', user: 'u', database: 'd' }).then(() => call('semantic_query', { connection: '坏连接', sql: 'SELECT 1' })), /DB_UNAVAILABLE/)
    // Clearing the link by passing an empty connection.
    const unlink = await call('semantic_upsert_table', { library: libId, tableName: 'orders', connection: '' })
    assert.equal(unlink.data.table.connectionId, '')
  } finally { await h.close() }
})
