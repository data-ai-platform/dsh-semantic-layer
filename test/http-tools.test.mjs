import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createStore } from '../store.js'
import { createSemanticApiHandler } from '../http.js'
import { createSemanticTools } from '../tools.js'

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

    const field = await call('semantic_upsert_field', { library: '销售语义库', table: 'dwd_order_detail', name: 'gmv', type: 'decimal(18,2)', description: '支付口径成交金额，不含退款', alias: '成交额', example: '1280.50' })
    assert.match(field.text, /已新增字段 `gmv`/)
    assert.equal(field.data.qualityScore, 10)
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
    assert.equal(httpList.json.libraries[0].tables[0].qualityScore, 10)
    assert.equal(httpList.json.libraries[0].tables[0].fields[0].alias, 'GMV')
  } finally { await h.close() }
})
