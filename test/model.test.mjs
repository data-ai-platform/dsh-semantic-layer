import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore, exportMarkdown, qualityScore, summarize } from '../src/semantic/store.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'sl-model-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createStore(join(dir, 'knowledge.json'))
  const { id } = await store.createLibrary({ name: 'Sales' })
  const orders = await store.createTable(id, {
    name: '订单', tableName: 'orders', fields: [
      { name: 'uid' }, { name: 'pay', unit: '美分', semanticType: '货币金额' },
      { name: 'paid_at' }, { name: 'is_valid' }, { name: 'id' },
    ],
  })
  const users = await store.createTable(id, { name: '用户', tableName: 'users', fields: [{ name: 'user_id' }] })
  const metric = { name: 'GMV', tableId: orders.id, definition: '实际支付', expression: 'SUM(pay)' }
  const relationship = { name: '订单用户', fromTableId: orders.id, toTableId: users.id, fromField: 'uid', toField: 'user_id', cardinality: 'N:1' }
  return { store, id, orders, users, metric, relationship }
}

test('model annotations, metrics and joins round-trip, search, export and leave scoring unchanged', async t => {
  const { store, id, orders, users, metric, relationship } = await fixture(t)
  const constraints = {
    rowGrain: '一行一个付款订单', uniqueKey: 'id', partitionField: 'ds', timeField: 'paid_at',
    defaultFilter: 'is_valid = 1', timezone: 'Asia/Shanghai', usageNotes: '仅含已履约订单',
  }
  const table = await store.updateTable(id, orders.id, constraints)
  assert.equal(qualityScore(table), qualityScore(orders))
  const created = await store.createMetric(id, { ...metric, aliases: ['成交额', ' revenue ', 'REVENUE'] })
  assert.equal(created.status, 'draft')
  assert.deepEqual(created.aliases, ['成交额', 'revenue'])
  const saved = await store.updateMetric(id, created.id, {
    status: 'verified', timeField: 'paid_at', filter: 'pay > 0', unit: '美元', aggregationNote: '不可重复累计',
  })
  assert.equal(saved.name, 'GMV')
  const rel = await store.createRelationship(id, relationship)
  assert.equal(rel.joinType, 'LEFT')
  const linked = await store.updateRelationship(id, rel.id, { joinType: 'INNER', condition: 'users.active = 1', risk: '检查关联膨胀' })
  const lib = await createStore(store.filePath).getLibrary(id)
  assert.deepEqual(lib.metrics, [saved])
  assert.deepEqual(lib.relationships, [linked])
  const summary = summarize(lib)
  assert.equal(summary.metricCount, 1)
  assert.equal(summary.relationshipCount, 1)
  for (const [key, value] of Object.entries(constraints)) assert.equal(summary.tables[0][key], value)
  for (const query of ['Revenue', '检查关联膨胀', '美分', '货币金额', '已履约', 'GMV', '不可重复累计', 'Asia/Shanghai']) {
    assert.deepEqual((await store.search(query)).map(item => item.id), [id])
  }
  const markdown = exportMarkdown(lib)
  for (const value of [id, table.id, users.id, table.fields[0].id, rel.id, saved.id, ...Object.values(constraints),
    '美分', '货币金额', '成交额', 'verified', '实际支付', 'SUM(pay)', 'pay > 0', '美元', '不可重复累计', 'N:1', 'INNER JOIN', 'users.active = 1', '检查关联膨胀']) {
    assert.ok(markdown.includes(value), value)
  }
  assert.ok(exportMarkdown(lib, { maxChars: 140 }).length <= 140)
  assert.equal((await store.updateMetric(id, created.id, { status: 'deprecated', aliases: [] })).status, 'deprecated')
  assert.equal((await store.deleteMetric(id, saved.id)).id, saved.id)
  assert.equal((await store.deleteRelationship(id, rel.id)).id, rel.id)
  await assert.rejects(store.updateMetric(id, saved.id, {}), { code: 'NOT_FOUND' })
  await assert.rejects(store.deleteRelationship(id, rel.id), { code: 'NOT_FOUND' })
})

test('verified definitions return to draft only on material edits without explicit status', async t => {
  const { store, id, metric, users } = await fixture(t)
  const saved = await store.createMetric(id, { ...metric, status: 'verified' })
  const update = patch => store.updateMetric(id, saved.id, patch)
  assert.equal((await update({ name: '支付金额', aliases: ['GMV'], expression: '  SUM(pay)  ' })).status, 'verified')
  for (const patch of [{ definition: '剔除退款' }, { expression: 'SUM(pay)/100' }, { filter: 'pay > 0' },
    { unit: '元' }, { aggregationNote: '仅按订单汇总' }, { timeField: 'paid_at' }, { timeField: '' }, { tableId: users.id }]) {
    assert.equal((await update(patch)).status, 'draft')
    assert.equal((await store.getLibrary(id)).metrics[0].status, 'draft')
    await update({ status: 'verified' })
  }
  assert.equal((await update({ expression: 'COUNT(*)', status: 'verified' })).status, 'verified')
  assert.equal((await update({ expression: 'COUNT(user_id)', status: 'deprecated' })).status, 'deprecated')
  assert.equal((await update({ unit: '人' })).status, 'deprecated')
})

test('merged model patches enforce required fields, enums, ownership, lengths and unique names atomically', async t => {
  const { store, id, orders, metric, relationship } = await fixture(t)
  const foreign = await store.createLibrary({ name: 'Other' })
  const outside = await store.createTable(foreign.id, { name: 'foreign', fields: [{ name: 'user_id' }] })
  const m = await store.createMetric(id, { ...metric, timeField: 'paid_at' })
  const r = await store.createRelationship(id, relationship)
  const before = await readFile(store.filePath, 'utf8')
  await assert.rejects(store.createMetric(id, { name: 'M' }), { code: 'INVALID_INPUT' })
  await assert.rejects(store.createRelationship(id, { name: 'R' }), { code: 'INVALID_INPUT' })
  await assert.rejects(store.createMetric(id, { ...metric, name: ' gMv ' }), { code: 'DUPLICATE' })
  await assert.rejects(store.createRelationship(id, relationship), { code: 'DUPLICATE' })
  await assert.rejects(store.updateMetric(id, m.id, { tableId: outside.id }), { code: 'NOT_FOUND' })
  await assert.rejects(store.updateRelationship(id, r.id, { toTableId: outside.id }), { code: 'NOT_FOUND' })
  for (const patch of [{ timeField: 'absent' }, { name: ' ' }, { status: 'ok' }, { definition: '' }, { aliases: 'alias' },
    { aliases: [1] }, { aliases: ['a'.repeat(81)] }, { expression: 'x'.repeat(8001) }, { wrong: true }, { id: 'illegal' }]) {
    await assert.rejects(store.updateMetric(id, m.id, patch), { code: 'INVALID_INPUT' })
  }
  for (const patch of [{ toTableId: orders.id, toField: 'uid' }, { fromField: 'uid, pay' }, { toField: 'uid' },
    { fromField: 'missing' }, { cardinality: 'N:M' }, { joinType: 'RIGHT' }, { condition: 3 }, { status: 'draft' }]) {
    await assert.rejects(store.updateRelationship(id, r.id, patch), { code: 'INVALID_INPUT' })
  }
  await assert.rejects(store.updateTable(id, orders.id, { rowGrain: 1 }), { code: 'INVALID_INPUT' })
  await assert.rejects(store.updateField(id, orders.id, orders.fields[0].id, { unit: 'x'.repeat(65) }), { code: 'INVALID_INPUT' })
  assert.equal(await readFile(store.filePath, 'utf8'), before)
})

test('references protect both sides of a join, metric columns, bulk replacement, moves and deletes; copies stay independent', async t => {
  const { store, id, orders, users, metric, relationship } = await fixture(t)
  const dest = await store.createLibrary({ name: 'Copy' })
  const m = await store.createMetric(id, { ...metric, timeField: 'paid_at', filter: 'is_valid = 1' })
  const r = await store.createRelationship(id, relationship)
  const usedBy = (kind, name) => ({ code: 'IN_USE', reference: { kind, name } })
  for (const table of [orders, users]) {
    const expected = table === orders ? usedBy('metric', m.name) : usedBy('relationship', r.name)
    await assert.rejects(store.moveTable(id, table.id, dest.id), expected)
    await assert.rejects(store.deleteTable(id, table.id), expected)
    await assert.rejects(store.updateTable(id, table.id, { fields: [] }), expected)
    for (const field of table.fields.filter(field => field.name !== 'id')) {
      await assert.rejects(store.updateField(id, table.id, field.id, { name: field.name.toUpperCase() }), { code: 'IN_USE' })
      await assert.rejects(store.deleteField(id, table.id, field.id), { code: 'IN_USE' })
    }
  }
  await store.deleteField(id, orders.id, orders.fields[4].id) // id is not a token in uid or is_valid
  const copied = await store.moveTable(id, orders.id, dest.id, true)
  assert.notEqual(copied.table.id, orders.id)
  assert.equal(copied.table.fields[1].unit, '美分')
  const target = await store.getLibrary(dest.id)
  assert.deepEqual(target.metrics, [])
  assert.deepEqual(target.relationships, [])
  await store.deleteRelationship(id, r.id)
  await store.deleteTable(id, users.id)
  await assert.rejects(store.deleteTable(id, orders.id), { code: 'IN_USE' })
  await store.deleteMetric(id, m.id)
  await store.updateTable(id, orders.id, { uniqueKey: 'uid, paid_at' })
  await assert.rejects(store.deleteField(id, orders.id, orders.fields[0].id), usedBy('table', orders.name))
  const revised = await store.updateTable(id, orders.id, { uniqueKey: '', fields: [{ name: 'pay' }] })
  assert.equal(revised.fields[0].unit, '美分')
  await store.deleteTable(id, orders.id)
})

test('old v1 files backfill defaults without a read-time write; malformed models block writes', async t => {
  const { store, id, metric } = await fixture(t)
  const legacy = await store.read()
  const lib = legacy.libraries[0]
  delete lib.metrics
  delete lib.relationships
  delete lib.tables[0].rowGrain
  delete lib.tables[0].fields[0].semanticType
  await writeFile(store.filePath, JSON.stringify(legacy))
  const loaded = await store.getLibrary(id)
  assert.deepEqual(loaded.metrics, [])
  assert.deepEqual(loaded.relationships, [])
  assert.equal(loaded.tables[0].rowGrain, '')
  assert.equal(loaded.tables[0].fields[0].semanticType, '')
  assert.equal(await readFile(store.filePath, 'utf8'), JSON.stringify(legacy))
  for (const invalid of [{ metrics: {} }, { relationships: [null] }, { metrics: [{ ...metric, id: 'm', aliases: 7 }] },
    { metrics: [{ ...metric, id: 'm', tableId: 'missing' }] }, { metrics: [{ ...metric, id: 'm', status: 'approved' }] }]) {
    const raw = JSON.stringify({ ...legacy, libraries: [{ ...lib, ...invalid }] })
    await writeFile(store.filePath, raw)
    await assert.rejects(store.createLibrary({ name: 'unrelated' }), { code: 'CORRUPT' })
    assert.equal(await readFile(store.filePath, 'utf8'), raw)
  }
})
