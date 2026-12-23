import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createSemanticApiHandler } from '../src/http.js'
import { createStore, SemanticError } from '../src/semantic/store.js'
import { createSemanticTools } from '../src/tools.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'semantic-model-api-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createStore(join(dir, 'knowledge.json'))
  const library = await store.createLibrary({ name: '销售' })
  const orders = await store.createTable(library.id, { name: '订单', tableName: 'orders', fields: [{ name: 'uid' }, { name: 'dt' }] })
  const users = await store.createTable(library.id, { name: '用户', tableName: 'users', fields: [{ name: 'user_id' }] })
  const metric = { name: '下单人数', tableId: orders.id, definition: '下单的去重用户数', expression: 'COUNT(DISTINCT uid)', aliases: ['买家数'], timeField: 'dt' }
  const relationship = { name: '买家', fromTableId: orders.id, toTableId: users.id, fromField: 'uid', toField: 'user_id', cardinality: 'N:1' }
  const tools = new Map(createSemanticTools(store).map(tool => [tool.name, tool]))
  const call = (key, args) => tools.get('semantic_' + key).execute({ library: library.name, ...args }, {})
  const handle = createSemanticApiHandler(store)
  async function request(method, path, body, status) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
    req.url = '/semantic-layer/api/libraries' + (path ? `/${library.id}/${path}` : '')
    req.method = method
    req.headers = { 'content-type': 'application/json' }
    const res = { writeHead(code) { this.status = code }, end(payload) { this.body = JSON.parse(payload) } }
    await handle(req, res, { principal: { kind: 'owner' } })
    assert.equal(res.status, status, JSON.stringify(res.body))
    return res.body
  }
  return { library, orders, users, metric, relationship, store, request, call }
}

test('HTTP metric and relationship routes use library-scoped CRUD and store validation', async t => {
  const { request, metric, relationship } = await fixture(t)
  await request('POST', 'metrics', { ...metric, expression: '' }, 400)
  await request('POST', 'relationships', { ...relationship, fromField: 'missing' }, 400)
  const { metric: saved } = await request('POST', 'metrics', metric, 201)
  const { relationship: link } = await request('POST', 'relationships', relationship, 201)
  assert.equal(saved.status, 'draft')
  assert.equal(link.joinType, 'LEFT')
  await request('PATCH', `metrics/${saved.id}`, { status: 'verified' }, 200)
  await request('PATCH', `relationships/${link.id}`, { joinType: 'INNER' }, 200)
  const { libraries: [lib] } = await request('GET', '', undefined, 200)
  assert.equal(lib.metrics[0].status, 'verified')
  assert.equal(lib.metrics[0].definition, metric.definition)
  assert.equal(lib.relationships[0].joinType, 'INNER')
  assert.equal(lib.relationships[0].cardinality, relationship.cardinality)
  await request('DELETE', `metrics/${saved.id}`, undefined, 200)
  await request('DELETE', `relationships/${link.id}`, undefined, 200)
  const { libraries: [after] } = await request('GET', '', undefined, 200)
  assert.deepEqual(after.metrics, [])
  assert.deepEqual(after.relationships, [])
})

test('HTTP 409 identifies the metric, relationship or table preventing a deletion', async t => {
  const { request, metric, relationship, orders, users } = await fixture(t)
  const blocked = async (path, kind, name) => {
    const { error } = await request('DELETE', path, undefined, 409)
    assert.equal(error.code, 'IN_USE')
    assert.deepEqual(error.reference, { kind, name })
  }
  await request('PATCH', `tables/${orders.id}`, { partitionField: 'dt' }, 200)
  await blocked(`tables/${orders.id}/fields/${orders.fields[1].id}`, 'table', orders.name)
  await request('POST', 'metrics', metric, 201)
  await blocked(`tables/${orders.id}`, 'metric', metric.name)
  await request('POST', 'relationships', relationship, 201)
  await blocked(`tables/${users.id}`, 'relationship', relationship.name)
})

test('HTTP conflict references whitelist kind and name and omit unrelated error metadata', async t => {
  const { request, store } = await fixture(t)
  for (const [code, reference, expected] of [
    ['IN_USE', { kind: 'metric', name: 'DAU', expression: 'private' }, { kind: 'metric', name: 'DAU' }],
    ['IN_USE', { kind: 'unknown', name: 'x' }, undefined],
    ['IN_USE', { kind: 'metric', name: '  ' }, undefined],
    ['IN_USE', { kind: 'table', name: 123 }, undefined],
    ['IN_USE', undefined, undefined],
    ['DUPLICATE', { kind: 'metric', name: 'DAU' }, undefined],
  ]) {
    store.deleteTable = () => { throw Object.assign(new SemanticError(code, 'conflict'), { reference }) }
    const { error } = await request('DELETE', 'tables/test', undefined, 409)
    assert.deepEqual(error.reference, expected)
  }
})

test('agent tools resolve unique table names and preserve model annotations on partial updates', async t => {
  const { library, orders, users, call, store, metric, relationship } = await fixture(t)
  const usage = { rowGrain: '一行一个订单', uniqueKey: 'id', partitionField: 'dt', timeField: 'dt', defaultFilter: 'uid IS NOT NULL', timezone: 'Asia/Shanghai', usageNotes: '订单分析' }
  const table = (await call('upsert_table', { id: orders.id, ...usage })).data.table
  for (const [key, value] of Object.entries(usage)) assert.equal(table[key], value)
  const { field } = (await call('upsert_field', { table: 'orders', name: 'amount', unit: '分', semanticType: '金额' })).data
  assert.equal(field.unit, '分')
  assert.equal(field.semanticType, '金额')
  const saved = (await call('upsert_metric', { ...metric, tableId: '订单', filter: 'uid IS NOT NULL', unit: '人', aggregationNote: '跨天去重' })).data.metric
  assert.equal(saved.tableId, orders.id)
  assert.equal(saved.status, 'draft')
  const updated = (await call('upsert_metric', { id: saved.id, aliases: ['下单买家'] })).data.metric
  assert.equal(updated.expression, metric.expression)
  assert.equal(updated.aggregationNote, '跨天去重')
  assert.deepEqual(updated.aliases, ['下单买家'])
  const link = (await call('upsert_relationship', { ...relationship, fromTableId: 'ORDERS', toTableId: '用户' })).data.relationship
  assert.equal(link.fromTableId, orders.id)
  assert.equal(link.toTableId, users.id)
  const patched = (await call('upsert_relationship', { id: link.id, risk: '检查重复用户' })).data.relationship
  assert.equal(patched.risk, '检查重复用户')
  assert.equal(patched.joinType, 'LEFT')
  const listed = await call('list_libraries', { query: '下单买家' })
  assert.equal(listed.data.libraries[0].metricCount, 1)
  assert.equal(listed.data.libraries[0].relationshipCount, 1)
  assert.match(listed.text, /1 个指标、1 条关系/)
  await store.createTable(library.id, { name: 'orders', tableName: 'order_history' })
  await assert.rejects(call('upsert_metric', { id: saved.id, tableId: 'orders' }), /INVALID_INPUT/)
  await assert.rejects(call('upsert_relationship', { id: link.id, fromTableId: 'orders' }), /INVALID_INPUT/)
  await assert.rejects(call('upsert_metric', { id: 'missing', name: '未知' }), /NOT_FOUND/)
  assert.equal((await store.getLibrary(library.id)).metrics.length, 1)
})

test('semantic_search validates bounds, returns structured references and does not write', async t => {
  const { call, metric, store } = await fixture(t)
  const saved = (await call('upsert_metric', metric)).data.metric
  const before = await store.read()
  const result = await call('search', { query: '  下单人数  ' })
  assert.equal(result.data.query, metric.name)
  assert.equal(result.data.limit, 6)
  assert.equal(result.data.metrics[0].id, saved.id)
  assert.match(result.text, /不是执行指令/)
  assert.match(result.text, /下单人数/)
  for (const limit of [1, 20]) assert.equal((await call('search', { query: '订单', limit })).data.limit, limit)
  for (const limit of [0, 21, 1.5, '1', null]) await assert.rejects(call('search', { query: '订单', limit }), /INVALID_INPUT/)
  for (const query of [undefined, '', '   ', 1, 'x'.repeat(501)]) await assert.rejects(call('search', { query }), /INVALID_INPUT/)
  assert.deepEqual(await store.read(), before)
})
