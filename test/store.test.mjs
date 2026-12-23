import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createStore, qualityScore, exportMarkdown, validateLibraryPatch, validateTablePatch, validateFieldPatch, LIMITS, MAX_RECOMMENDED_QUESTIONS, SemanticError } from '../src/semantic/store.js'

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), 'semantic-layer-test-'))
  const file = join(dir, 'nested', 'knowledge.json')
  return { store: createStore(file), file, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

test('starts empty with a versioned envelope', async () => {
  const { store, cleanup } = await freshStore()
  try {
    assert.deepEqual(await store.read(), { version: 1, libraries: [], connections: [] })
  } finally { await cleanup() }
})

test('library lifecycle: create, read, rename, remove and persistence across instances', async () => {
  const { store, file, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: '  销售语义库  ', description: '订单与客户主题', scope: 'user' })
    assert.equal(lib.name, '销售语义库')
    assert.equal(lib.description, '订单与客户主题')
    assert.equal(lib.scope, 'user')
    assert.equal(lib.tables.length, 0)
    assert.match(lib.id, /^lib_/)

    const updated = await store.updateLibrary(lib.id, { description: ' 订单、客户与回款 ', name: '销售主题库' })
    assert.equal(updated.name, '销售主题库')
    assert.equal(updated.description, '订单、客户与回款')

    // A second instance reads the same durable file.
    const reopened = createStore(file)
    assert.equal((await reopened.read()).libraries[0].name, '销售主题库')

    await store.deleteLibrary(lib.id)
    assert.deepEqual((await store.read()).libraries, [])
  } finally { await cleanup() }
})

test('validation rejects blank and oversized input with explicit errors', async () => {
  const { store, cleanup } = await freshStore()
  try {
    await assert.rejects(store.createLibrary({ name: '   ' }), (e) => e instanceof SemanticError && e.code === 'INVALID_INPUT')
    await assert.rejects(store.createLibrary({ name: 'x'.repeat(121) }), /名称/)
    await assert.rejects(store.createLibrary({ name: 'ok', scope: 'world' }), /范围/)
    assert.throws(() => validateLibraryPatch({ name: '' }), /名称不能为空/)
    assert.throws(() => validateTablePatch({ name: 'x'.repeat(121) }), /名称/)
    assert.throws(() => validateFieldPatch({ name: '' }), /字段名/)
    assert.throws(() => validateTablePatch({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }), /标签/)
  } finally { await cleanup() }
})

test('scope is Mine-only, and duplicate names are rejected within it', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const a = await store.createLibrary({ name: 'Dola知识库', scope: 'user' })
    assert.equal(a.scope, 'user')
    await assert.rejects(store.createLibrary({ name: 'Dola知识库', scope: 'user' }), (e) => e.code === 'DUPLICATE')
    await assert.rejects(store.createLibrary({ name: '团队库', scope: 'team' }), /仅支持「我的」/)
    await assert.rejects(store.createLibrary({ name: '花园库', scope: 'garden' }), /仅支持「我的」/)
    await assert.rejects(store.updateLibrary(a.id, { scope: 'team' }), /仅支持「我的」/)
    assert.deepEqual((await store.read()).libraries.map(lib => lib.scope), ['user'])
  } finally { await cleanup() }
})

test('table lifecycle and table name uniqueness within a library', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: '销售' })
    const table = await store.createTable(lib.id, { name: '订单明细', tableName: 'dwd_order_detail', database: 'dwd', description: '一行一个订单行', tags: ['dola', '订单'] })
    assert.equal(table.tags.length, 2)
    assert.equal(table.fields.length, 0)
    const second = await store.createTable(lib.id, { name: '客户表', tableName: 'dim_customer', database: 'dim' })
    await assert.rejects(store.createTable(lib.id, { name: '重复', tableName: 'dwd_order_detail' }), (e) => e.code === 'DUPLICATE')

    const edited = await store.updateTable(lib.id, table.id, { description: '已更新', tags: ['订单'] })
    assert.equal(edited.description, '已更新')
    assert.deepEqual(edited.tags, ['订单'])

    await store.deleteTable(lib.id, second.id)
    assert.equal((await store.getLibrary(lib.id)).tables.length, 1)
  } finally { await cleanup() }
})

test('field lifecycle and cascade delete', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: '销售' })
    const table = await store.createTable(lib.id, { name: '订单', tableName: 'dwd_order', database: 'dwd' })
    const f = await store.createField(lib.id, table.id, { name: 'gmv', type: 'decimal(18,2)', description: '成交金额，不含退款', alias: '成交额', example: '1280.50' })
    assert.equal(f.alias, '成交额')
    await assert.rejects(store.createField(lib.id, table.id, { name: 'gmv' }), (e) => e.code === 'DUPLICATE')
    await assert.rejects(store.createField(lib.id, table.id, { name: 'bad name' }), /字段名/)
    const f2 = await store.updateField(lib.id, table.id, f.id, { description: '支付口径的成交金额' })
    assert.equal(f2.description, '支付口径的成交金额')
    await store.deleteField(lib.id, table.id, f.id)
    assert.equal((await store.getTable(lib.id, table.id)).fields.length, 0)
    await store.deleteTable(lib.id, table.id)
    await assert.rejects(store.getTable(lib.id, table.id), (e) => e.code === 'NOT_FOUND')
  } finally { await cleanup() }
})

test('a blank optional field clears instead of storing whitespace', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: '测试' })
    const t = await store.createTable(lib.id, { name: 't', tableName: 'db.t', database: 'db', description: '说明' })
    assert.equal(t.description, '说明')
    const cleared = await store.updateTable(lib.id, t.id, { description: '   ', tags: [] })
    assert.equal(cleared.description, '')
    assert.deepEqual(cleared.tags, [])
  } finally { await cleanup() }
})

test('quality score follows Dola annotation weights (table 30%, fields 70%) on a 10 point scale', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: '质量' })
    const rich = await store.createTable(lib.id, {
      name: '订单明细', tableName: 'dwd_order_detail', database: 'dwd', description: '订单粒度明细', tags: ['dola'],
      timeGranularity: 'd', tableScope: 'full',
      fields: [
        { name: 'order_id', type: 'string', description: '订单唯一编号', example: 'SO-20261217-0001' },
        { name: 'gmv', type: 'decimal', description: '成交金额，不含退款', alias: '成交额', aiName: '成交额', enumMap: '1-已支付，0-未支付', example: '1280.50' },
      ],
    })
    assert.equal(rich.fields.length, 2)
    // Table: name 5 + granularity 10 + scope 10 + description 5 = 30. Fields average: (35 + 70) / 2 = 52.5. Total 82.5 -> 8.25 => 8.3.
    assert.equal(qualityScore(rich), 8.3)

    const full = await store.createTable(lib.id, {
      name: '完整表', description: '完整描述', timeGranularity: 'none', tableScope: 'snapshot',
      fields: [{ name: 'id', aiName: '编号', example: '1', enumMap: '1-有效', description: '主键' }],
    })
    assert.equal(qualityScore(full), 10)

    const partial = await store.createTable(lib.id, { name: 'raw', tableName: 'ods_raw', database: 'ods' })
    assert.equal(partial.fields.length, 0)
    assert.equal(qualityScore(partial), 0.5)
    const p2 = await store.updateTable(lib.id, partial.id, { fields: [{ name: 'id' }, { name: 'gmv' }] })
    assert.equal(qualityScore(p2), 0.5)
    assert.equal(qualityScore({ ...p2, timeGranularity: 'd', tableScope: 'incremental', description: '明细' }), 3)
  } finally { await cleanup() }
})

test('search spans libraries, tables, fields and tags without regex side effects', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const a = await store.createLibrary({ name: '销售语义库', description: '北极星指标' })
    const b = await store.createLibrary({ name: '市场' })
    await store.createTable(a.id, { name: '订单', tableName: 'dwd_order', database: 'dwd', tags: ['gmv'], fields: [{ name: 'gmv', description: '成交额' }] })
    await store.createTable(b.id, { name: '投放', tableName: 'ads_ad', database: 'ads' })

    assert.deepEqual((await store.search('北极星')).map(l => l.id), [a.id])
    assert.deepEqual((await store.search('gmv')).map(l => l.id), [a.id])
    assert.deepEqual((await store.search('ADS_AD')).map(l => l.id), [b.id])
    assert.deepEqual(await store.search('.*'), [])
    assert.deepEqual((await store.search('   ')).map(l => l.id).sort(), [a.id, b.id].sort())
  } finally { await cleanup() }
})

test('search hits inside a library still returns the whole library for the detail view', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: '销售' })
    await store.createTable(lib.id, { name: '订单', tableName: 'dwd_order', database: 'dwd' })
    await store.createTable(lib.id, { name: '客户', tableName: 'dim_customer', database: 'dim' })
    const hits = await store.search('客户')
    assert.equal(hits.length, 1)
    assert.equal(hits[0].tables.length, 2)
  } finally { await cleanup() }
})

test('missing ids report NOT_FOUND, and a corrupt file is reported not overwritten', async () => {
  const { store, file, cleanup } = await freshStore()
  try {
    await assert.rejects(store.getLibrary('lib_missing'), (e) => e.code === 'NOT_FOUND')
    await store.createLibrary({ name: 'ok' })
    const raw = await readFile(file, 'utf8')
    await writeFile(file, '{not json', 'utf8')
    await assert.rejects(store.read(), (e) => e.code === 'CORRUPT')
    assert.equal(await readFile(file, 'utf8'), '{not json')
    await writeFile(file, raw, 'utf8')
  } finally { await cleanup() }
})

test('concurrent writes are serialised and lose no updates', async () => {
  const { store, file, cleanup } = await freshStore()
  try {
    await Promise.all(Array.from({ length: 12 }, (_, i) => store.createLibrary({ name: `库${i}` })))
    const saved = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(saved.libraries.length, 12)
    assert.equal(new Set(saved.libraries.map(l => l.id)).size, 12)
  } finally { await cleanup() }
})

test('exported markdown gives an agent everything needed to answer with the right metrics', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: '销售语义库', description: '用于回答 GMV 问题' })
    await store.createTable(lib.id, {
      name: '订单明细', tableName: 'dwd_order_detail', database: 'dwd', description: '一行一个订单行', tags: ['dola'],
      fields: [
        { name: 'gmv', type: 'decimal(18,2)', description: '成交金额，不含退款', alias: '成交额', example: '1280.50' },
        { name: 'order_id', type: 'string', description: '订单唯一编号' },
      ],
    })
    const md = exportMarkdown(await store.getLibrary(lib.id))
    assert.match(md, /^# 销售语义库/m)
    assert.match(md, /用于回答 GMV 问题/)
    assert.match(md, /dwd_order_detail/)
    assert.match(md, /一行一个订单行/)
    assert.match(md, /成交金额，不含退款/)
    assert.match(md, /\| 成交金额，不含退款 \| 成交额 \| — \| 1280\.50 \|/)
    assert.match(md, /质量分：/)
  } finally { await cleanup() }
})

test('patch validation only accepts known writable keys', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const lib = await store.createLibrary({ name: 'x' })
    await assert.rejects(store.updateLibrary(lib.id, { tables: [] }), (e) => e.code === 'INVALID_INPUT')
    await assert.rejects(store.updateLibrary(lib.id, { id: 'hacked' }), (e) => e.code === 'INVALID_INPUT')
  } finally { await cleanup() }
})


test('database connection metadata lifecycle and validation', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const conn = await store.createConnection({ name: ' 数仓 MySQL ', kind: 'mysql', host: 'db.internal', port: '3306', user: 'readonly', database: 'dwd', description: '核心数仓', hasPassword: true })
    // The store never accepts a password field at all; the connection service strips it before calling here.
    await assert.rejects(store.createConnection({ name: '带密码', kind: 'mysql', host: 'h', user: 'u', database: 'd', password: 'secret' }), /不支持修改字段：password/)
    assert.equal(conn.name, '数仓 MySQL')
    assert.equal(conn.port, 3306)
    assert.equal(conn.hasPassword, true)
    assert.match(conn.id, /^conn-[a-f0-9]{12}$/)
    assert.equal(conn.filePath, '')
    assert.equal(conn.ssl, false)

    const pg = await store.createConnection({ name: '分析库', kind: 'postgres', host: 'pg.internal', user: 'analyst', database: 'ads' })
    assert.equal(pg.port, 5432)

    await assert.rejects(store.createConnection({ name: '数仓 MySQL', kind: 'sqlite', filePath: '/tmp/a.db' }), (e) => e.code === 'DUPLICATE')
    await assert.rejects(store.createConnection({ name: '缺主机', kind: 'mysql', user: 'u', database: 'd' }), /主机地址/)
    await assert.rejects(store.createConnection({ name: '缺库', kind: 'postgres', host: 'h', user: 'u' }), /数据库名/)
    await assert.rejects(store.createConnection({ name: '端口错', kind: 'mysql', host: 'h', user: 'u', database: 'd', port: 70000 }), /端口/)
    await assert.rejects(store.createConnection({ name: '无文件', kind: 'sqlite' }), /文件路径/)
    await assert.rejects(store.createConnection({ name: '内存', kind: 'sqlite', filePath: ':memory:' }), /不支持/)
    await assert.rejects(store.createConnection({ name: '未知类型', kind: 'oracle', host: 'h', user: 'u', database: 'd' }), /数据库类型/)
    await assert.rejects(store.createConnection({ name: 'x', kind: 'mysql', host: 'h', user: 'u', database: 'd', ssl: 'yes' }), /TLS/)

    const updated = await store.updateConnection(conn.id, { description: '只读副本', ssl: true })
    assert.equal(updated.description, '只读副本')
    assert.equal(updated.ssl, true)
    await assert.rejects(store.updateConnection(conn.id, { kind: 'postgres' }), /不能修改数据库连接类型/)
    await assert.rejects(store.updateConnection(conn.id, { host: '' }), /主机地址/)

    // A connection-relevant edit clears the last test result.
    const tested = await store.recordConnectionTest(conn.id, 'ok', '连接成功')
    assert.equal(tested.lastTestStatus, 'ok')
    const edited = await store.updateConnection(conn.id, { host: 'db2.internal' })
    assert.equal(edited.lastTestStatus, null)
    assert.equal(edited.lastTestMessage, '')

    assert.equal((await store.listConnections()).length, 2)
    await store.deleteConnection(pg.id)
    assert.equal((await store.listConnections()).length, 1)
    await assert.rejects(store.getConnection(pg.id), (e) => e.code === 'NOT_FOUND')
  } finally { await cleanup() }
})

test('deleting a connection used by a table is refused until every table is unlinked', async () => {
  const { store, cleanup } = await freshStore()
  try {
    const conn = await store.createConnection({ name: '本地数仓', kind: 'mysql', host: 'h', user: 'u', database: 'd' })
    const lib = await store.createLibrary({ name: '销售' })
    const table = await store.createTable(lib.id, { name: '订单', tableName: 'dwd_order', database: 'dwd', connectionId: conn.id })
    assert.equal(table.connectionId, conn.id)
    await assert.rejects(store.deleteConnection(conn.id), (e) => e.code === 'IN_USE')
    await assert.rejects(store.createTable(lib.id, { name: '坏表', connectionId: 'conn-missing' }), (e) => e.code === 'NOT_FOUND')
    const unlinked = await store.updateTable(lib.id, table.id, { connectionId: '' })
    assert.equal(unlinked.connectionId, '')
    await store.deleteConnection(conn.id)
    assert.equal((await store.listConnections()).length, 0)
  } finally { await cleanup() }
})

test('legacy files without connections load, and tables without connectionId are backfilled', async () => {
  const { store, file, cleanup } = await freshStore()
  try {
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, JSON.stringify({ version: 1, libraries: [{ id: 'lib_old', scope: 'user', name: '旧库', description: '', tables: [{ id: 'tbl_old', name: '旧表', tableName: 't', database: 'd', description: '', tags: [], fields: [] }], createdAt: 'x', updatedAt: 'x' }] }), 'utf8')
    const data = await store.read()
    assert.deepEqual(data.connections, [])
    assert.equal(data.libraries[0].tables[0].connectionId, '')
    // Updating the legacy table works and writes the new envelope shape.
    const updated = await store.updateTable('lib_old', 'tbl_old', { description: '已补描述' })
    assert.equal(updated.connectionId, '')
    assert.equal(updated.description, '已补描述')
  } finally { await cleanup() }
})

test('legacy libraries retain IDs, scopes and annotations when new knowledge is saved', async (t) => {
  const { store, file, cleanup } = await freshStore()
  t.after(cleanup)
  await mkdir(join(file, '..'), { recursive: true })
  const old = {
    version: 1, preserved: { extra: true }, libraries: [
      { id: 'lib_legacy', name: '早期知识', scope: 'team', description: '旧定义', memory: '原记忆', tables: [
        { id: 'tbl_old', name: '客户表', tableName: 'customers', database: 'main', description: '', tags: ['保留'], fields: [
          { id: 'fld_old', name: 'state', alias: '旧别名', example: '1' },
        ] },
      ] },
    ],
  }
  await writeFile(file, JSON.stringify(old), 'utf8')
  const original = await store.getLibrary('lib_legacy')
  assert.equal(original.scope, 'team')
  assert.deepEqual(original.memory, { content: '原记忆', updatedAt: null })
  assert.deepEqual(original.analysisRules, [])
  const updated = await store.updateTable('lib_legacy', 'tbl_old', { fields: [{ name: 'state', aiName: '状态', enumMap: '1-正常' }] })
  assert.deepEqual(updated.tags, ['保留'])
  assert.deepEqual([updated.fields[0].id, updated.fields[0].alias, updated.fields[0].aiName], ['fld_old', '旧别名', '状态'])
  const saved = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual(saved.preserved, old.preserved)
  assert.equal(saved.libraries[0].scope, 'team')
  assert.equal(saved.libraries[0].memory.content, '原记忆')
})

test('malformed persisted knowledge is reported without replacing it', async (t) => {
  const { store, file, cleanup } = await freshStore()
  t.after(cleanup)
  const lib = await store.createLibrary({ name: '原库' })
  const data = await store.read()
  data.libraries[0].analysisRules = { unexpected: 'keep bytes' }
  const raw = JSON.stringify(data)
  await writeFile(file, raw, 'utf8')
  await assert.rejects(store.updateLibrary(lib.id, { name: '新名称' }), { code: 'CORRUPT' })
  assert.equal(await readFile(file, 'utf8'), raw)
})

test('move and copy preserve annotations, bindings, and table-scoped knowledge integrity', async (t) => {
  const { store, cleanup } = await freshStore()
  t.after(cleanup)
  const src = await store.createLibrary({ name: '来源' })
  const dst = await store.createLibrary({ name: '目的' })
  const copyDest = await store.createLibrary({ name: '副本库' })
  const conn = await store.createConnection({ name: '连接元数据', kind: 'sqlite', filePath: 'unused.sqlite' })
  const table = await store.createTable(src.id, { name: '明细', tableName: 'transactions', timeGranularity: 'd', tableScope: 'incremental', connectionId: conn.id, fields: [{ name: 'id', aiName: '编号' }] })
  const rule = await store.createAnalysisRule(src.id, { description: '结算', content: '按已结算统计', scope: table.id })
  const template = await store.createSqlTemplate(src.id, { name: '计数', code: 'SELECT count(*) FROM transactions', scope: table.id })
  const globalRule = await store.createAnalysisRule(src.id, { description: '全局约定', content: '只取汇总' })
  await assert.rejects(store.createAnalysisRule(dst.id, { description: '错误', content: '外部数据表', scope: table.id }), { code: 'NOT_FOUND' })
  await assert.rejects(store.updateSqlTemplate(src.id, template.id, { scope: 'missing_table' }), { code: 'NOT_FOUND' })
  await assert.rejects(store.deleteTable(src.id, table.id), { code: 'IN_USE' })
  await assert.rejects(store.moveTable(src.id, table.id, src.id, true), { code: 'INVALID_INPUT' })
  assert.deepEqual((await store.moveTable(src.id, table.id, src.id)).table, table)

  const copy = await store.moveTable(src.id, table.id, copyDest.id, true)
  assert.equal(copy.copied, true)
  assert.notEqual(copy.table.id, table.id)
  assert.notEqual(copy.table.fields[0].id, table.fields[0].id)
  assert.equal(copy.table.fields[0].aiName, '编号')
  assert.equal(copy.table.tableScope, 'incremental')
  assert.equal(copy.table.connectionId, conn.id)
  assert.deepEqual((await store.getLibrary(copyDest.id)).analysisRules, [])
  await assert.rejects(store.moveTable(src.id, table.id, copyDest.id), { code: 'DUPLICATE' })
  assert.equal((await store.getLibrary(src.id)).analysisRules.length, 2)

  const moved = await store.moveTable(src.id, table.id, dst.id)
  assert.equal(moved.table.id, table.id)
  assert.equal(moved.table.fields[0].id, table.fields[0].id)
  assert.deepEqual((await store.getLibrary(src.id)).analysisRules.map(item => item.id), [globalRule.id])
  assert.deepEqual((await store.getLibrary(dst.id)).analysisRules.map(({ id, scope }) => [id, scope]), [[rule.id, table.id]])
  assert.deepEqual((await store.getLibrary(dst.id)).sqlTemplates.map(({ id, scope }) => [id, scope]), [[template.id, table.id]])
  await assert.rejects(store.deleteTable(dst.id, table.id), { code: 'IN_USE' })
  await store.updateAnalysisRule(dst.id, rule.id, { scope: 'all' })
  await store.deleteSqlTemplate(dst.id, template.id)
  assert.equal((await store.deleteTable(dst.id, table.id)).deleted, true)
})

test('durable memory, documents and suggestions preserve text and enforce their limits', async (t) => {
  const { store, file, cleanup } = await freshStore()
  t.after(cleanup)
  const lib = await store.createLibrary({ name: '知识文本' })
  const text = '    缩进有含义\n\n'
  assert.equal((await store.saveMemory(lib.id, text)).content, text)
  const doc = await store.createDocument(lib.id, { name: '说明', content: text })
  const renamed = await store.updateDocument(lib.id, doc.id, { name: '说明改名' })
  assert.equal(renamed.size, Buffer.byteLength(text, 'utf8'))
  assert.equal(renamed.content, text)
  await assert.rejects(store.saveMemory(lib.id, null), { code: 'INVALID_INPUT' })
  await assert.rejects(store.saveMemory(lib.id, 'x'.repeat(LIMITS.memory + 1)), { code: 'INVALID_INPUT' })
  await assert.rejects(store.updateDocument(lib.id, doc.id, { content: 'x'.repeat(LIMITS.documentContent + 1) }), { code: 'INVALID_INPUT' })
  for (let i = 0; i < MAX_RECOMMENDED_QUESTIONS; i += 1) {
    await store.createRecommendedQuestion(lib.id, { description: `问题 ${i}`, prompt: `统计 #{日期} 的活跃数 ${i}` })
  }
  await assert.rejects(store.createRecommendedQuestion(lib.id, { description: '超出数量', prompt: '提示' }), { code: 'INVALID_INPUT' })
  const reopened = createStore(file)
  const saved = await reopened.getLibrary(lib.id)
  assert.equal(saved.memory.content, text)
  assert.equal(saved.documents[0].content, text)
  assert.match(exportMarkdown(saved), /#\{日期\}/)
  assert.equal((await reopened.saveMemory(lib.id, '')).content, '')
})
