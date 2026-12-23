import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from '../src/semantic/store.js'
import { createConnectionService } from '../src/data-sources/connections.js'
import { createSemanticTools } from '../src/tools.js'
import { buildSessionSemanticContext } from '../src/semantic/semantic-context.js'

// Exercise the same interfaces used by an agent, without executing text read
// from a semantic record. This is a deterministic fixture, not an LLM benchmark.
test('a channel question retrieves the right grain, filters and join before a read-only query', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sl-metric-flow-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const filePath = join(dir, 'activity.sqlite')
  const db = new DatabaseSync(filePath)
  try {
    db.exec(`CREATE TABLE activity (dt TEXT, uid INTEGER, valid INTEGER);
      CREATE TABLE acquisition (uid INTEGER PRIMARY KEY, channel TEXT);
      INSERT INTO activity VALUES ('2026-01-01', 1, 1), ('2026-01-02', 1, 1), ('2026-01-02', 2, 0), ('2026-01-02', 3, 1);
      INSERT INTO acquisition VALUES (1, 'organic'), (2, 'organic'), (3, 'paid');`)
  } finally { db.close() }
  const store = createStore(join(dir, 'knowledge.json'))
  const lib = await store.createLibrary({ name: '产品分析' })
  const conn = await store.createConnection({ name: '产品仓库', kind: 'sqlite', filePath })
  const source = await store.createTable(lib.id, {
    name: '每日活跃', tableName: 'activity', connectionId: conn.id, rowGrain: '每人每天一行', uniqueKey: 'dt,uid',
    defaultFilter: 'valid = 1', timeField: 'dt', fields: [{ name: 'dt' }, { name: 'uid', example: 'hidden-example' }, { name: 'valid' }],
  })
  await store.createTable(lib.id, {
    name: '首次获客渠道', tableName: 'acquisition', connectionId: conn.id, uniqueKey: 'uid',
    fields: [{ name: 'uid' }, { name: 'channel', aiName: '渠道' }],
  })
  await store.createAnalysisRule(lib.id, { scope: source.id, description: '有效性', content: '排除测试账号' })
  const service = createConnectionService({ store, baseDir: dir, credentials: { readRecord: async () => undefined } })
  const tools = new Map(createSemanticTools(store, service).map(tool => [tool.name, tool]))
  const call = (name, args) => tools.get(name).execute(args, {})
  const library = lib.id
  await call('semantic_upsert_metric', {
    library, name: '周期活跃人数', aliases: ['活跃用户数'], tableId: 'activity', definition: '周期内有效的去重用户数',
    timeField: 'dt', expression: 'COUNT(DISTINCT uid)', aggregationNote: '不可直接相加日活人数', status: 'verified',
  })
  await call('semantic_upsert_relationship', {
    library, name: '获客渠道', fromTableId: 'activity', toTableId: 'acquisition', fromField: 'uid', toField: 'uid',
    cardinality: 'N:1', risk: '渠道表每人必须唯一',
  })
  const ctx = await buildSessionSemanticContext({ store, bindings: { get: async () => library }, sessionId: 'fixture' })
  assert.match(ctx, /周期活跃人数/)
  assert.doesNotMatch(ctx, /hidden-example|activity\.sqlite/)
  const result = await call('semantic_search', { library, query: '按获客渠道统计这两天的活跃用户数' })
  assert.doesNotMatch(result.text, /hidden-example|activity\.sqlite/)
  const { metrics, tables, relationships, analysisRules } = result.data
  assert.equal(metrics[0].aggregationNote, '不可直接相加日活人数')
  assert.equal(metrics[0].expression, 'COUNT(DISTINCT uid)')
  assert.equal(relationships[0].cardinality, 'N:1')
  assert.equal(relationships[0].risk, '渠道表每人必须唯一')
  assert.equal(analysisRules[0].content, '排除测试账号')
  const table = tables.find(item => item.id === metrics[0].tableId)
  assert.equal(table.rowGrain, '每人每天一行')
  assert.equal(table.defaultFilter, 'valid = 1')
  assert.equal(tables.find(item => item.id === relationships[0].toTableId).tableName, 'acquisition')
  const query = await call('semantic_query', {
    connection: table.connectionId,
    sql: `SELECT b.channel, COUNT(DISTINCT a.uid) AS users FROM activity a
      LEFT JOIN acquisition b ON a.uid = b.uid
      WHERE a.valid = 1 AND a.dt BETWEEN '2026-01-01' AND '2026-01-02'
      GROUP BY b.channel ORDER BY b.channel`,
  })
  assert.deepEqual(query.data.rows, [['organic', 1], ['paid', 1]])
})
