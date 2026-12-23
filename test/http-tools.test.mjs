import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createStore } from '../src/semantic/store.js'
import { createSemanticApiHandler } from '../src/http.js'
import { createSemanticTools } from '../src/tools.js'

const OWNER = { principal: { kind: 'owner' } }

async function harness() {
  const dir = await mkdtemp(join(tmpdir(), 'semantic-layer-http-'))
  const store = createStore(join(dir, 'knowledge.json'))
  const errors = []
  const handler = createSemanticApiHandler(store, { onError: e => errors.push(e) })
  let peer = OWNER
  const server = createServer((req, res) => { void handler(req, res, peer) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const request = async (method, path, body, headers = {}) => {
    const response = await fetch(origin + path, {
      method,
      headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await response.text()
    let json
    try { json = JSON.parse(text) } catch { json = undefined }
    return { status: response.status, json, text, headers: response.headers }
  }
  return {
    store, request, errors, dir, server, origin,
    setPeer(next) { peer = next },
    close: async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }) },
  }
}

test('HTTP API enforces owner access, same-origin mutation and JSON content type', async () => {
  const h = await harness()
  try {
    h.setPeer({ principal: { kind: 'guest' } })
    assert.equal((await h.request('GET', '/semantic-layer/api/libraries')).status, 403)
    h.setPeer(OWNER)
    const created = await h.request('POST', '/semantic-layer/api/libraries', { name: '销售', scope: 'user' })
    assert.equal(created.status, 201)
    const cross = await h.request('PATCH', `/semantic-layer/api/libraries/${created.json.library.id}`, { name: 'x' }, { origin: 'https://evil.example' })
    assert.equal(cross.status, 403)
    const wrongType = await fetch(h.origin + '/semantic-layer/api/libraries', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })
    assert.equal(wrongType.status, 415)
    const bad = await h.request('POST', '/semantic-layer/api/libraries', '{not json')
    assert.equal(bad.status, 400)
    assert.equal(bad.json.error.code, 'INVALID_JSON')
    const noBody = await fetch(h.origin + '/semantic-layer/api/libraries', { method: 'POST', headers: { 'content-type': 'application/json' } })
    assert.equal(noBody.status, 400)
    const huge = await h.request('POST', '/semantic-layer/api/libraries', JSON.stringify({ name: 'x'.repeat(1024 * 1024 + 10) }))
    assert.equal(huge.status, 413)
    assert.equal(huge.headers.get('cache-control'), 'no-store')
    assert.deepEqual(h.errors, [])
  } finally { await h.close() }
})

test('HTTP API full CRUD round trip with response projections', async () => {
  const h = await harness()
  try {
    assert.deepEqual((await h.request('GET', '/semantic-layer/api/libraries')).json, { libraries: [] })

    const lib = (await h.request('POST', '/semantic-layer/api/libraries', { name: 'Dola知识库', description: '测试', scope: 'user' })).json.library
    assert.match(lib.id, /^lib_/)
    assert.deepEqual(lib.tables, [])

    const patched = await h.request('PATCH', `/semantic-layer/api/libraries/${lib.id}`, { description: '更新简介' })
    assert.equal(patched.status, 200)
    assert.equal(patched.json.library.description, '更新简介')

    const table = (await h.request('POST', `/semantic-layer/api/libraries/${lib.id}/tables`, { name: '订单', tableName: 'dwd_order', database: 'dwd', tags: ['dola'] })).json.table
    assert.equal(table.fieldCount, 0)
    assert.equal(typeof table.qualityScore, 'number')

    const field = (await h.request('POST', `/semantic-layer/api/libraries/${lib.id}/tables/${table.id}/fields`, { name: 'gmv', type: 'decimal', description: '成交金额' })).json.field
    assert.equal(field.name, 'gmv')
    const updatedField = await h.request('PATCH', `/semantic-layer/api/libraries/${lib.id}/tables/${table.id}/fields/${field.id}`, { alias: '成交额' })
    assert.equal(updatedField.json.field.alias, '成交额')

    const list = (await h.request('GET', '/semantic-layer/api/libraries')).json.libraries
    assert.equal(list[0].tables[0].fieldCount, 1)
    assert.ok(list[0].tables[0].qualityScore > 2.5)

    const exported = await h.request('GET', `/semantic-layer/api/libraries/${lib.id}/export`)
    assert.equal(exported.status, 200)
    assert.match(exported.json.markdown, /成交金额/)
    assert.equal(exported.json.name, 'Dola知识库')

    const dup = await h.request('POST', '/semantic-layer/api/libraries', { name: 'Dola知识库' })
    assert.equal(dup.status, 409)
    const missing = await h.request('PATCH', '/semantic-layer/api/libraries/lib_nope', { name: 'x' })
    assert.equal(missing.status, 404)
    const invalid = await h.request('POST', '/semantic-layer/api/libraries', { name: '' })
    assert.equal(invalid.status, 400)

    assert.equal((await h.request('DELETE', `/semantic-layer/api/libraries/${lib.id}/tables/${table.id}/fields/${field.id}`)).status, 200)
    assert.equal((await h.request('DELETE', `/semantic-layer/api/libraries/${lib.id}/tables/${table.id}`)).status, 200)
    assert.equal((await h.request('DELETE', `/semantic-layer/api/libraries/${lib.id}`)).status, 200)
    assert.deepEqual((await h.request('GET', '/semantic-layer/api/libraries')).json.libraries, [])
  } finally { await h.close() }
})

test('HTTP API returns 404 for unknown paths and rejects malformed encodings', async () => {
  const h = await harness()
  try {
    assert.equal((await h.request('GET', '/semantic-layer/api/nope')).status, 404)
    assert.equal((await h.request('GET', '/semantic-layer/api/libraries/x/unknown')).status, 404)
    assert.equal((await h.request('GET', '/semantic-layer/api/libraries/%E0%A4%A')).status, 400)
    assert.equal((await h.request('OPTIONS', '/semantic-layer/api/libraries', {})).status, 400)
  } finally { await h.close() }
})

test('tools: agent can create, find, enrich and read back the same knowledge the page serves', async () => {
  const h = await harness()
  const tools = Object.fromEntries(createSemanticTools(h.store).map(tool => [tool.name, tool]))
  const call = (name, args) => tools[name].execute(args, {})
  try {
    assert.deepEqual(await call('semantic_list_libraries', {}), { text: '语义层中还没有匹配的语义库。', data: { libraries: [], connections: [] } })

    const saved = await call('semantic_save_library', { name: '销售语义库', description: 'GMV 口径：支付口径，不含退款' })
    assert.match(saved.text, /已新建语义库「销售语义库」/)
    const libId = saved.data.library.id

    // Updating by id; a missing id is an input error, not a silent create.
    assert.match((await call('semantic_save_library', { id: libId, description: '更新：支付口径' })).text, /已更新语义库/)
    await assert.rejects(call('semantic_save_library', { id: '销售语义库', description: 'x' }), /INVALID_INPUT/)

    const table = await call('semantic_upsert_table', { library: '销售语义库', name: '订单明细', tableName: 'dwd_order_detail', database: 'dwd', description: '一行一个订单行', tags: ['dola'] })
    assert.match(table.text, /已新建数据表「订单明细」/)
    assert.equal(table.data.table.fieldCount, 0)
    const tableId = table.data.table.id

    // Upsert by physical table name updates rather than duplicating.
    const again = await call('semantic_upsert_table', { library: libId, tableName: 'dwd_order_detail', description: '一行一个订单行（已校验）' })
    assert.match(again.text, /已更新数据表/)
    assert.equal(again.data.table.id, tableId)
    assert.deepEqual(again.data.table.tags, ['dola'])
    assert.equal(again.data.table.description, '一行一个订单行（已校验）')

    const field = await call('semantic_upsert_field', { library: '销售语义库', table: 'dwd_order_detail', name: 'gmv', type: 'decimal(18,2)', description: '支付口径成交金额，不含退款', alias: '成交额', aiName: '成交额', enumMap: '1-已支付，0-未支付', example: '1280.50' })
    assert.match(field.text, /已新增字段 `gmv`/)
    assert.equal(field.data.qualityScore, 8)
    const updatedField = await call('semantic_upsert_field', { library: libId, table: tableId, name: 'gmv', description: '支付口径成交金额' })
    assert.match(updatedField.text, /已更新字段/)
    assert.equal(updatedField.data.created, false)

    const listed = await call('semantic_list_libraries', { query: '成交额' })
    assert.equal(listed.data.libraries.length, 1)
    assert.equal(listed.data.libraries[0].tableCount, 1)

    const ctx = await call('semantic_get_library', { library: '销售语义库' })
    assert.match(ctx.text, /^# 销售语义库/m)
    assert.match(ctx.text, /支付口径成交金额/)
    assert.match(ctx.text, /更新：支付口径/)
    // A tool call without a name still updates by id.
    const noName = await call('semantic_upsert_field', { library: libId, table: tableId, id: field.data.field.id, alias: 'GMV' })
    assert.equal(noName.data.created, false)
    assert.equal(noName.data.field.alias, 'GMV')
    // Missing field name for a new field fails clearly.
    await assert.rejects(call('semantic_upsert_field', { library: libId, table: tableId, description: 'no name' }), /需要 name/)
    await assert.rejects(call('semantic_get_library', { library: '不存在' }), /NOT_FOUND/)

    // Same data through HTTP for the page.
    const httpList = await h.request('GET', '/semantic-layer/api/libraries')
    assert.equal(httpList.json.libraries[0].tables[0].qualityScore, 8)
    assert.equal(httpList.json.libraries[0].tables[0].fields[0].alias, 'GMV')
  } finally { await h.close() }
})

test('HTTP knowledge CRUD, scoped move/copy, and Markdown export share one store', async (t) => {
  const h = await harness()
  t.after(h.close)
  const root = '/semantic-layer/api/libraries'
  const source = await h.store.createLibrary({ name: '业务指标' })
  const target = await h.store.createLibrary({ name: '归档指标' })
  const path = `${root}/${source.id}`
  const table = (await h.request('POST', `${path}/tables`, {
    name: '交易明细', tableName: 'orders', description: '订单行', timeGranularity: 'd', tableScope: 'full',
    fields: [{ name: 'state', aiName: '订单状态', enumMap: '1|有效', example: '1', description: '结算状态' }],
  })).json.table
  assert.equal(table.qualityScore, 10)
  const tablePath = `${path}/tables/${table.id}`
  const pairs = [
    ['analysis-rules', 'rule', { description: '过滤规则', content: '排除未支付', scope: table.id }, { content: '排除无效订单' }],
    ['sql-templates', 'template', { name: '复用查询', code: 'SELECT status FROM orders', scope: table.id }, { description: '有效订单计数' }],
    ['documents', 'document', { name: '核对笔记', content: '    三方支付说明\n\n' }, { name: '结算笔记' }],
    ['recommended-questions', 'question', { description: '统计订单', prompt: '订单量' }, { prompt: '统计 #{日期} 的订单量' }],
  ]
  const ids = {}
  for (const [section, key, body, patch] of pairs) {
    const created = await h.request('POST', `${path}/${section}`, body)
    assert.equal(created.status, 201)
    const id = created.json[key].id
    ids[section] = id
    const patched = await h.request('PATCH', `${path}/${section}/${id}`, patch)
    assert.equal(patched.status, 200)
    assert.equal(patched.json[key].id, id)
    for (const [field, value] of Object.entries({ ...body, ...patch })) assert.equal(patched.json[key][field], value)
    assert.equal((await h.request('PATCH', `${path}/${section}/${id}`, 'null')).status, 400)
  }
  const memory = '# 个人口径\n\n按自然日核对'
  assert.equal((await h.request('PUT', `${path}/memory`, { content: memory })).json.memory.content, memory)
  for (const body of ['null', [], 1, {}, { content: null }, { content: '', typo: true }]) {
    assert.equal((await h.request('PUT', `${path}/memory`, body)).status, 400)
  }
  assert.equal((await h.request('GET', root)).json.libraries.find(item => item.id === source.id).memory.content, memory)
  const { markdown } = (await h.request('GET', `${path}/export`)).json
  for (const value of ['排除无效订单', '适用范围：交易明细', 'SELECT status FROM orders', '自然日核对', '结算笔记', '#{日期}', '订单状态', '1\\|有效']) {
    assert.ok(markdown.includes(value), `Markdown contains ${value}`)
  }
  assert.equal((await h.request('POST', `${tablePath}/move`, { targetLibraryId: target.id, keepOriginal: 'false' })).status, 400)
  assert.equal((await h.request('DELETE', tablePath)).json.error.code, 'IN_USE')
  const moved = await h.request('POST', `${tablePath}/move`, { targetLibraryId: target.id })
  assert.equal(moved.status, 200)
  assert.equal(moved.json.table.id, table.id)
  assert.equal(moved.json.copied, false)
  assert.equal(moved.json.targetLibraryName, target.name)
  const destination = `${root}/${target.id}`
  const copied = await h.request('POST', `${destination}/tables/${table.id}/move`, { targetLibraryId: source.id, keepOriginal: true })
  assert.equal(copied.json.copied, true)
  assert.notEqual(copied.json.table.id, table.id)
  assert.equal(copied.json.table.fields[0].enumMap, '1|有效')
  for (const [section] of pairs) {
    const home = section === 'analysis-rules' || section === 'sql-templates' ? destination : path
    const deleted = await h.request('DELETE', `${home}/${section}/${ids[section]}`)
    assert.equal(deleted.json.deleted, true)
    assert.equal(deleted.json.id, ids[section])
  }
  assert.equal((await h.request('DELETE', `${destination}/tables/${table.id}`)).json.deleted, true)
  assert.deepEqual(h.errors, [])
})

test('HTTP can store large Unicode text while enforcing media type and document size', async (t) => {
  const h = await harness()
  t.after(h.close)
  const lib = await h.store.createLibrary({ name: '文档库' })
  const path = `/semantic-layer/api/libraries/${lib.id}/documents`
  const content = '文'.repeat(400000)
  const saved = await h.request('POST', path, { name: '长文档', content }, { 'content-type': 'application/json; charset=utf-8' })
  assert.equal(saved.status, 201)
  assert.equal(saved.json.document.size, 1200000)
  const mime = await h.request('POST', path, { name: '拒绝类型' }, { 'content-type': 'text/application/json' })
  assert.equal(mime.status, 415)
  const oversize = await h.request('PATCH', `${path}/${saved.json.document.id}`, { content: `${content}文` })
  assert.equal(oversize.json.error.code, 'INVALID_INPUT')
  assert.equal((await h.store.getLibrary(lib.id)).documents[0].content, content)
})

test('tools use persisted knowledge with scope resolution, annotations, and move validation', async (t) => {
  const h = await harness()
  t.after(h.close)
  const tools = Object.fromEntries(createSemanticTools(h.store).map(tool => [tool.name, tool.execute]))
  const source = await h.store.createLibrary({ name: '来源' })
  const dest = await h.store.createLibrary({ name: '目标' })
  const library = source.name
  const { data: { table } } = await tools.semantic_upsert_table({ library, name: '明细', tableName: 'events', timeGranularity: 'm', tableScope: 'snapshot' })
  const { data: { rule } } = await tools.semantic_upsert_analysis_rule({ library, scope: ' EVENTS ', description: '核算规则', content: '已完成事件' })
  const { data: { template } } = await tools.semantic_upsert_sql_template({ library, scope: '明细', name: '模板', code: 'SELECT count(*) FROM events' })
  assert.equal(rule.scope, table.id)
  assert.equal(template.scope, table.id)
  await assert.rejects(tools.semantic_upsert_analysis_rule({ library, id: rule.id, scope: 'missing_table' }), /NOT_FOUND/)
  await assert.rejects(tools.semantic_upsert_sql_template({ library, id: template.id, scope: 123 }), /INVALID_INPUT/)
  await assert.rejects(tools.semantic_save_memory({ library }), /INVALID_INPUT/)
  await tools.semantic_save_memory({ library, content: '记忆里的偏好' })
  const { data: { document } } = await tools.semantic_upsert_document({ library, name: '变更记录', content: '数据字典变更点' })
  assert.equal(Object.hasOwn(document, 'content'), false)
  await tools.semantic_upsert_document({ library, id: document.id, name: '新变更记录' })
  await tools.semantic_upsert_recommended_question({ library, description: '查看事件量', prompt: '查询 #{时间段}' })
  await assert.rejects(tools.semantic_upsert_recommended_question({ library, id: 'q_missing', description: '错误' }), /NOT_FOUND/)
  const context = await tools.semantic_get_library({ library })
  for (const value of ['核算规则', '已完成事件', 'SELECT count(*) FROM events', '记忆里的偏好', '数据字典变更点', '#{时间段}']) {
    assert.ok(context.text.includes(value))
  }
  assert.equal(context.data.library.tables[0].timeGranularity, 'm')
  assert.equal(context.data.library.tables[0].tableScope, 'snapshot')
  assert.equal(context.data.library.documentCount, 1)
  assert.equal((await tools.semantic_list_libraries({ query: '数据字典变更点' })).data.libraries[0].id, source.id)
  await assert.rejects(tools.semantic_move_table({ library, table: table.id, targetLibrary: dest.name, keepOriginal: 'false' }), /INVALID_INPUT/)
  const moved = await tools.semantic_move_table({ library, table: 'events', targetLibrary: dest.name })
  assert.deepEqual(moved.data, { tableId: table.id, targetLibraryId: dest.id, copied: false })
  assert.equal((await h.store.getLibrary(dest.id)).analysisRules[0].id, rule.id)
})
