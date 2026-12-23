import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createStore, exportMarkdown } from '../src/semantic/store.js'
import { createSemanticApiHandler } from '../src/http.js'
import { createSemanticTools } from '../src/tools.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'sl-examples-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createStore(join(dir, 'knowledge.json'))
  const { id } = await store.createLibrary({ name: '交易' })
  const orders = await store.createTable(id, { name: '订单', tableName: 'orders' })
  const table = await store.createTable(id, { name: '渠道', tableName: 'channels' })
  const metric = await store.createMetric(id, { name: 'GMV', tableId: orders.id, definition: '实付成交额', expression: 'SUM(paid)', status: 'verified' })
  const example = { name: '分渠道成交', code: 'SELECT SUM(paid) FROM orders', description: '口径示意', scope: table.id,
    question: '各渠道成交额是多少？', approach: '按首次触达来源分组', caveats: '留意归因时间窗', metricIds: [metric.id], status: 'verified' }
  return { store, id, metric, table, example }
}

test('legacy SQL templates become draft examples on read without a rewrite or ID changes', async t => {
  const { store, id } = await fixture(t)
  const snapshot = await store.read()
  const legacy = { id: 'sql_old', name: '旧 SQL', scope: 'all', code: '  SELECT 42\n', description: '旧版说明', createdAt: '2025-01-01' }
  snapshot.libraries[0].sqlTemplates = [legacy]
  const original = JSON.stringify(snapshot)
  await writeFile(store.filePath, original)
  const [item] = (await store.getLibrary(id)).sqlTemplates
  assert.deepEqual(item, { ...legacy, approach: '', question: '', caveats: '', metricIds: [], status: 'draft' })
  assert.equal(await readFile(store.filePath, 'utf8'), original)
  const updated = await store.updateSqlTemplate(id, legacy.id, { question: '扩展问题' })
  assert.equal(updated.code, legacy.code)
  assert.equal(updated.id, legacy.id)
  assert.equal(updated.description, legacy.description)
})

test('agent writes and reads full examples, without contacting a database', async t => {
  const { store, id, metric, example } = await fixture(t)
  const tools = createSemanticTools(store, { query: () => assert.fail('saving should not execute the example') })
  const save = tools.find(tool => tool.name === 'semantic_upsert_sql_template').execute
  const { data: { template } } = await save({ library: id, ...example, scope: 'channels', metricIds: [metric.id, ` ${metric.id} `] })
  assert.deepEqual(template.metricIds, [metric.id])
  assert.equal(template.scope, example.scope)
  const result = await save({ library: id, id: template.id, name: '改名' })
  assert.equal(result.data.template.status, 'verified')
  const lib = await store.getLibrary(id)
  const markdown = exportMarkdown(lib)
  for (const key of [example.question, example.approach, example.caveats, example.description, example.code, 'GMV', metric.id, 'verified', '分析案例']) {
    assert.ok(markdown.includes(key), key)
    if (key !== '分析案例') assert.equal((await store.search(key))[0].id, id)
  }
  assert.equal((await save({ library: id, id: template.id, code: 'SELECT 1' })).data.template.status, 'draft')
})

test('failed writes, invalid and cross-library references preserve existing examples', async t => {
  const { store, id, example } = await fixture(t)
  const target = await store.createLibrary({ name: '其他库' })
  const table = await store.createTable(target.id, { name: '表' })
  const other = await store.createMetric(target.id, { name: '其他指标', tableId: table.id, definition: '用户量', expression: 'COUNT(*)' })
  const saved = await store.createSqlTemplate(id, example)
  const before = await readFile(store.filePath, 'utf8')
  for (const patch of [{ status: 'active' }, { question: 'q'.repeat(2001) }, { approach: 'x'.repeat(4001) }, { caveats: 'c'.repeat(2001) },
    { metricIds: null }, { metricIds: [' '] }, { metricIds: [1] }, { metricIds: 'GMV' }, { metricIds: Array(21).fill('bad') }]) {
    await assert.rejects(store.updateSqlTemplate(id, saved.id, patch), { code: 'INVALID_INPUT' })
  }
  await assert.rejects(store.createSqlTemplate(id, { ...example, metricIds: [other.id] }), { code: 'NOT_FOUND' })
  await assert.rejects(store.updateSqlTemplate(id, saved.id, { metricIds: [other.id] }), { code: 'NOT_FOUND' })
  assert.equal(await readFile(store.filePath, 'utf8'), before)
  const broken = JSON.parse(before)
  broken.libraries[0].sqlTemplates[0].metricIds = [other.id]
  await writeFile(store.filePath, JSON.stringify(broken))
  await assert.rejects(store.deleteSqlTemplate(id, saved.id), { code: 'CORRUPT' })
  assert.equal(await readFile(store.filePath, 'utf8'), JSON.stringify(broken))
})

test('material edits and metric changes invalidate verified examples but not unrelated records', async t => {
  const { store, id, example, metric } = await fixture(t)
  const saved = await store.createSqlTemplate(id, example)
  const update = patch => store.updateSqlTemplate(id, saved.id, patch)
  for (const patch of [{ code: 'SELECT 123' }, { question: '问题' }, { approach: '思路' }, { caveats: '限制' }, { description: '描述' }, { scope: 'all' }, { metricIds: [] }]) {
    assert.equal((await update(patch)).status, 'draft')
    assert.equal((await update(example)).status, 'verified')
  }
  await store.createSqlTemplate(id, { ...example, metricIds: [], name: '无关案例' })
  await store.createSqlTemplate(id, { ...example, name: '旧案例', status: 'deprecated' })
  const states = async () => (await store.getLibrary(id)).sqlTemplates.map(item => item.status)
  await store.updateMetric(id, metric.id, { aliases: ['成交额'] })
  assert.deepEqual(await states(), ['verified', 'verified', 'deprecated'])
  await store.updateMetric(id, metric.id, { filter: 'paid > 0', status: 'verified' })
  assert.deepEqual(await states(), ['draft', 'verified', 'deprecated'])
  await update({ status: 'verified' })
  await store.updateMetric(id, metric.id, { status: 'deprecated' })
  assert.deepEqual(await states(), ['draft', 'verified', 'deprecated'])
})

test('HTTP preserves SQL template routes and explains conflicts; copy stays independent and move requires unlinking', async t => {
  const { store, id, table, metric, example } = await fixture(t)
  const handle = createSemanticApiHandler(store)
  const request = async (method, path, body, status) => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
    req.url = `/semantic-layer/api/libraries/${id}/${path}`
    req.method = method
    req.headers = { 'content-type': 'application/json' }
    const res = { writeHead(value) { this.status = value }, end(text) { this.body = JSON.parse(text) } }
    await handle(req, res, { principal: { kind: 'owner' } })
    assert.equal(res.status, status)
    return res.body
  }
  const { template } = await request('POST', 'sql-templates', example, 201)
  const target = await store.createLibrary({ name: '移动目标' })
  const reference = { kind: 'example', name: example.name }
  for (const path of [`metrics/${metric.id}`, `tables/${table.id}`]) {
    assert.deepEqual((await request('DELETE', path, null, 409)).error.reference, reference)
  }
  assert.deepEqual((await request('POST', `tables/${table.id}/move`, { targetLibraryId: target.id }, 409)).error.reference, reference)
  const copy = await store.createLibrary({ name: '副本' })
  await store.moveTable(id, table.id, copy.id, true)
  assert.deepEqual((await store.getLibrary(copy.id)).sqlTemplates, [])
  const patched = await request('PATCH', `sql-templates/${template.id}`, { metricIds: [] }, 200)
  assert.equal(patched.template.status, 'draft')
  await request('DELETE', `metrics/${metric.id}`, null, 200)
  await store.moveTable(id, table.id, target.id)
  assert.deepEqual((await store.getLibrary(target.id)).sqlTemplates, [ { ...patched.template, updatedAt: (await store.getLibrary(target.id)).updatedAt } ])
})
