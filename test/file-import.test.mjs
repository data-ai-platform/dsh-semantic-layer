import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { createStore } from '../src/semantic/store.js'
import { createConnectionService } from '../src/data-sources/connections.js'
import { createSemanticApiHandler } from '../src/http.js'
import { createSemanticTools } from '../src/tools.js'
import { MAX_FILE_BYTES } from '../src/data-sources/file-import/file-import.js'

async function harness(t) {
  const dir = await mkdtemp(join(tmpdir(), 'semantic-file-import-'))
  const storePath = join(dir, 'knowledge.json')
  const store = createStore(storePath)
  const connections = createConnectionService({ store, baseDir: dir })
  const lib = await store.createLibrary({ name: '文件测试库' })
  const errors = []
  const handler = createSemanticApiHandler(store, { connections, onError: error => errors.push(error) })
  let peer = { principal: { kind: 'owner' } }
  const server = createServer((req, res) => void handler(req, res, peer))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  })
  const url = `http://127.0.0.1:${server.address().port}/semantic-layer/api/libraries/${lib.id}/file-imports`
  return {
    dir, store, storePath, connections, lib, errors, setPeer: value => { peer = value },
    async upload(name, body, headers = {}) {
      const response = await fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), ...headers } })
      return { status: response.status, payload: await response.json() }
    },
  }
}

test('CSV import registers a persistent, read-only source with typed data and semantic headers', async t => {
  const h = await harness(t)
  const ordinary = await h.connections.createConnection({ name: 'Existing SQLite', kind: 'sqlite', filePath: 'existing.sqlite' })
  const imported = await h.upload('orders.csv', '\uFEFF订单编号,amount,Note,Note,\r\n001,10,"你好, world",x,\r\n002,2.5,"two\nlines",,z\r\n003,,"literal ""quote""",,\r\n')
  assert.equal(imported.status, 201, JSON.stringify(imported.payload))
  const { connection, tables } = imported.payload
  assert.equal(imported.payload.libraryId, h.lib.id)
  assert.equal(connection.sourceFile, 'orders.csv')
  assert.equal(connection.kind, 'sqlite')
  assert.equal(tables[0].tableName, 'orders')
  assert.equal(tables[0].rowCount, 3)
  const reopened = createStore(h.storePath)
  const persisted = await reopened.getLibrary(h.lib.id)
  assert.deepEqual(persisted.tables[0].fields.map(field => [field.name, field.type, field.alias]), [
    ['column_1', 'TEXT', '订单编号'], ['amount', 'REAL', ''], ['Note', 'TEXT', ''], ['Note_2', 'TEXT', 'Note'], ['column_5', 'TEXT', ''],
  ])
  const live = createConnectionService({ store: reopened, baseDir: h.dir })
  assert.deepEqual((await live.listTables(connection.id)).tables.map(table => table.name), ['orders'])
  assert.equal((await live.testConnection(connection.id)).result.ok, true)
  const tools = createSemanticTools(reopened, live)
  const listed = await tools.find(tool => tool.name === 'semantic_list_connections').execute({})
  assert.equal(listed.data.connections.find(item => item.id === connection.id).sourceFile, 'orders.csv')
  const queried = await tools.find(tool => tool.name === 'semantic_query').execute({ connection: connection.id, sql: 'SELECT SUM(amount) AS total FROM orders' })
  assert.deepEqual(queried.data.rows, [[12.5]])
  const detail = await live.executeQuery({ connectionId: connection.id, sql: 'SELECT column_1, Note, Note_2, column_5 FROM orders ORDER BY column_1' })
  assert.deepEqual(detail.rows, [['001', '你好, world', 'x', null], ['002', 'two\nlines', null, 'z'], ['003', 'literal "quote"', null, null]])
  await assert.rejects(live.executeQuery({ connectionId: connection.id, sql: 'DELETE FROM orders' }), { code: 'QUERY_REJECTED' })
  await assert.rejects(live.updateConnection(connection.id, { filePath: 'other.sqlite' }), { code: 'INVALID_INPUT' })
  await assert.rejects(live.deleteConnection(connection.id), { code: 'IN_USE' })
  await reopened.deleteTable(h.lib.id, tables[0].id)
  await live.deleteConnection(connection.id)
  await assert.rejects(stat(join(h.dir, connection.filePath)), { code: 'ENOENT' })
  assert.deepEqual((await live.listConnections()).map(item => item.id), [ordinary.id])
  assert.deepEqual(h.errors, [])
})

test('XLSX imports multiple sheets and uses cached values without evaluating formulas', async t => {
  const h = await harness(t)
  const workbook = new ExcelJS.Workbook()
  const sales = workbook.addWorksheet('Sales')
  sales.addRow(['store', 'amount', 'recorded', 'verified', 'cached', 'uncached'])
  sales.addRow(['east', 14.5, new Date('2026-01-03T00:00:00Z'), true, { formula: 'B2*2', result: 29 }, { formula: 'B2*3' }])
  workbook.addWorksheet('Empty')
  workbook.addWorksheet('库存').addRows([['SKU', '数量'], ['001', 8], ['002', null]])
  const imported = await h.upload('汇总.XLSX', await workbook.xlsx.writeBuffer(), { 'x-connection-name': encodeURIComponent('report') })
  assert.equal(imported.status, 201, JSON.stringify(imported.payload))
  const { connection, tables } = imported.payload
  assert.deepEqual(tables.map(table => [table.name, table.tableName, table.rowCount]), [['Sales', 'report_Sales', 1], ['库存', 'report', 2]])
  const result = await h.connections.executeQuery({ connectionId: connection.id, sql: 'SELECT * FROM report_Sales' })
  assert.deepEqual(result.rows, [['east', 14.5, '2026-01-03T00:00:00.000Z', 1, 29, null]])
  const inventory = await h.connections.executeQuery({ connectionId: connection.id, sql: 'SELECT * FROM report ORDER BY SKU' })
  assert.deepEqual(inventory.rows, [['001', 8], ['002', null]])
  assert.deepEqual(h.errors, [])
})

test('file import rejects unauthorized, malformed, oversized and duplicate uploads without leaving snapshots', async t => {
  const h = await harness(t)
  h.setPeer({ principal: { kind: 'guest' } })
  assert.equal((await h.upload('orders.csv', 'amount\n1')).status, 403)
  h.setPeer({ principal: { kind: 'owner' } })
  assert.equal((await h.upload('orders.csv', 'amount\n1', { origin: 'https://not-the-owner.example' })).status, 403)
  assert.equal((await h.upload('orders.csv', 'amount\n1', { 'content-type': 'text/csv' })).status, 415)
  assert.equal((await h.upload('orders.csv', Buffer.alloc(MAX_FILE_BYTES + 1))).status, 413)
  for (const [name, data, reason] of [
    ['orders.xls', 'unsupported', 'UNSUPPORTED_FORMAT'], ['../orders.csv', 'amount\n1', 'UNSUPPORTED_FORMAT'],
    ['empty.csv', '\n\n', 'EMPTY_FILE'], ['bad.csv', Buffer.from([0xff]), 'CSV_ENCODING'],
    ['bad.csv', 'a,b\n1,2,3', 'ROW_SHAPE'], ['bad.csv', 'a,b\n"unfinished,2', 'INVALID_CSV'],
    ['bad.xlsx', 'not a workbook', 'INVALID_XLSX'],
  ]) {
    const rejected = await h.upload(name, data)
    assert.equal(rejected.status, 400, JSON.stringify(rejected.payload))
    assert.equal(rejected.payload.error.reason, reason)
  }
  assert.deepEqual(await h.connections.listConnections(), [])
  assert.deepEqual((await h.store.getLibrary(h.lib.id)).tables, [])
  assert.deepEqual(await readdir(join(h.dir, 'file-imports')), [])
  const initial = await h.upload('orders.csv', 'amount\n1')
  assert.equal(initial.status, 201)
  assert.equal((await h.upload('orders.csv', 'amount\n2')).status, 409)
  assert.equal((await h.store.getLibrary(h.lib.id)).tables.length, 1)
  assert.equal((await readdir(join(h.dir, 'file-imports'))).length, 1)
  assert.deepEqual(h.errors, [])
})
