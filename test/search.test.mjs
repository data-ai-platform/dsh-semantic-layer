import test from 'node:test'
import assert from 'node:assert/strict'
import { searchLibrary } from '../src/semantic/search.js'

function fixture() {
  return {
    id: 'sales', name: 'Sales',
    tables: [
      { id: 'orders', name: '订单', tableName: 'fact_orders', connectionName: 'warehouse', rowGrain: '每个订单一行', uniqueKey: 'order_id', timeField: 'paid_at', defaultFilter: 'valid = 1', fields: [
        { name: 'buyer', aiName: '买家', alias: '购买者，会员标识' },
        { name: 'paid_at' }, { name: 'order_id' }, { name: 'valid' }, { name: 'amount', unit: 'CNY', semanticType: 'money', example: 'private amount' },
        { name: 'private_notes', example: 'sensitive sample' }, { name: 'channel_id' },
      ] },
      { id: 'channels', name: '渠道', tableName: 'channels', fields: [{ name: 'cid' }, { name: 'label', aiName: '投放名称' }] },
      { id: 'campaign', name: '投放', fields: [{ name: 'source' }] },
    ],
    metrics: [{ id: 'revenue', name: '支付金额', aliases: ['GMV', 'Gross merchandise value'], definition: '有效订单的实付总和', expression: 'SUM(amount)', tableId: 'orders', status: 'verified', aggregationNote: '按订单去重' }],
    relationships: [
      { id: 'source', name: '订单归属渠道', fromTableId: 'orders', toTableId: 'channels', fromField: 'channel_id', toField: 'cid', cardinality: 'N:1', risk: '核对快照日期' },
      { id: 'campaign-source', name: '投放批次', fromTableId: 'channels', toTableId: 'campaign', fromField: 'cid', toField: 'source', cardinality: '1:N' },
    ],
    analysisRules: [
      { id: 'global', description: '口径', content: '过滤异常', scope: 'all' },
      { id: 'specific', description: '业务', content: '排除退款', scope: 'orders' },
      { id: 'unrelated', description: 'GMV', content: '仅用于批次', scope: 'campaign' },
    ],
    sqlTemplates: [{ id: 'template', name: 'GMV trend', scope: 'orders', code: 'SELECT SUM(amount) FROM fact_orders' }, { name: 'Unrelated', scope: 'orders', code: 'SELECT 1' }],
    documents: [{ id: 'source-doc', name: '财务手册', content: 'GMV: use paid orders only' }],
    recommendedQuestions: [{ id: 'question', description: '支付', prompt: 'GMV 昨天是多少' }],
    memory: { content: 'private preference' },
  }
}

const ids = list => list.map(item => item.id)

test('Chinese question retrieves aliases, structural fields, one-hop edges, scoped rules and matched knowledge', () => {
  const lib = fixture()
  const before = structuredClone(lib)
  const answer = searchLibrary(lib, '最近一周按渠道看一下ＧＭＶ变化')
  assert.deepEqual(ids(answer.metrics), ['revenue'])
  assert.equal(answer.metrics[0].aggregationNote, '按订单去重')
  assert.deepEqual(ids(answer.tables), ['orders', 'channels'])
  assert.equal(answer.tables[0].connectionName, 'warehouse')
  assert.equal(answer.tables[0].rowGrain, '每个订单一行')
  assert.equal(answer.tables[1].relationshipCount, 2)
  assert.deepEqual(answer.tables[0].fields.map(f => f.name).sort(), ['amount', 'channel_id', 'order_id', 'paid_at', 'valid'])
  assert.equal(answer.tables[0].fields.find(f => f.name === 'amount').unit, 'CNY')
  assert.deepEqual(ids(answer.relationships), ['source'])
  assert.equal(answer.relationships[0].risk, '核对快照日期')
  assert.deepEqual(ids(answer.analysisRules).sort(), ['global', 'specific'])
  assert.deepEqual(ids(answer.sqlTemplates), ['template'])
  assert.deepEqual(ids(answer.documents), ['source-doc'])
  assert.deepEqual(ids(answer.recommendedQuestions), ['question'])
  assert.doesNotMatch(JSON.stringify(answer), /private|sensitive/)
  assert.deepEqual(lib, before)
})

test('English and Chinese terms, physical names and aliases retrieve without speculative joins', () => {
  const lib = fixture()
  for (const q of ['How much GMV did we have last week?', 'Show gross merchandise value', '昨天的支付金额']) {
    const result = searchLibrary(lib, q)
    assert.deepEqual(ids(result.metrics), ['revenue'])
    assert.equal(result.tables[0].relationshipCount, 1)
    assert.deepEqual(result.relationships, [])
  }
  assert.deepEqual(ids(searchLibrary(lib, 'fact_orders').tables), ['orders'])
  assert.deepEqual(searchLibrary(lib, '订单').relationships, [])
  assert.ok(searchLibrary(lib, '按会员标识拆分').tables[0].fields.some(field => field.name === 'buyer'))
  assert.deepEqual(ids(searchLibrary(lib, '投放名称').tables).slice(0, 1), ['channels'])
  assert.deepEqual(ids(searchLibrary(lib, '投放批次').relationships), ['campaign-source'])
})

test('no match, empty input and noise do not trigger fallback rule lists or include examples', () => {
  for (const query of ['', '   ', '昨天是多少？', 'what is the trend this week?', 'GMValues', 'sensitive sample', '大气压强', '.*']) {
    const answer = searchLibrary(fixture(), query)
    for (const key of ['tables', 'metrics', 'relationships', 'analysisRules', 'documents', 'sqlTemplates', 'recommendedQuestions']) assert.deepEqual(answer[key], [], `${query} matched ${key}`)
    assert.ok(answer.limitations.some(message => message.includes('未找到')))
  }
  assert.deepEqual(searchLibrary({ id: 'empty' }, 'what is DAU').metrics, [])
})

test('verified status wins a tie but conflicting aliases are disclosed even at limit one', () => {
  const lib = fixture()
  const other = { ...lib.metrics[0], name: '旧指标', aliases: ['gmv'], tableId: 'channels' }
  lib.metrics.unshift({ ...other, id: 'old', status: 'deprecated' }, { ...other, id: 'new', status: undefined })
  const result = searchLibrary(lib, 'GMV', { limit: 1 })
  assert.deepEqual(ids(result.metrics), ['revenue'])
  assert.ok(result.truncated)
  assert.equal(result.ambiguities[0].term, 'gmv')
  assert.deepEqual(result.ambiguities[0].candidates.map(item => item.status), ['verified', 'draft', 'deprecated'])
  assert.deepEqual(ids(searchLibrary(lib, 'gmv').metrics), ['revenue', 'new', 'old'])
})

test('snippets retain the relevant evidence and results remain bounded', () => {
  const lib = fixture()
  lib.documents = Array.from({ length: 24 }, (_, i) => ({ id: `doc${i}`, name: `销售额${i}`, content: '无'.repeat(9000) + 'GMV rules' + '末'.repeat(2000) }))
  lib.tables[0].fields.push(...Array.from({ length: 50 }, (_, i) => ({ name: `gmv_${i}`, description: 'x'.repeat(900) })))
  const answer = searchLibrary(lib, 'gmv', { limit: 80 })
  assert.equal(answer.limit, 20)
  assert.ok(answer.truncated)
  assert.ok(answer.tables[0].fields.length <= 12)
  assert.ok(answer.documents.length > 0 && answer.documents.length <= 20)
  assert.match(answer.documents[0].content, /GMV rules/)
  assert.ok(JSON.stringify(answer).length <= 24000)
})

test('long SQL and constraints are omitted as a whole, not returned as plausible partial instructions', () => {
  const lib = fixture()
  const long = 'do-not-return-partially '.repeat(30)
  lib.metrics[0].expression = long
  lib.metrics[0].filter = long
  lib.tables[0].defaultFilter = long
  lib.relationships[0].condition = long
  lib.analysisRules[0].content = long
  lib.sqlTemplates[0].code = long
  const answer = searchLibrary(lib, '按渠道查 GMV')
  assert.ok(answer.truncated)
  assert.deepEqual(answer.metrics[0].omittedFields, ['expression', 'filter'])
  assert.equal(answer.metrics[0].expression, undefined)
  assert.deepEqual(answer.relationships[0].omittedFields, ['condition'])
  assert.deepEqual(answer.tables[0].omittedFields, ['defaultFilter'])
  assert.deepEqual(answer.sqlTemplates[0].omittedFields, ['code'])
  assert.deepEqual(answer.analysisRules.find(item => item.id === 'global').omittedFields, ['content'])
  assert.doesNotMatch(JSON.stringify(answer), /do-not-return/)
})

test('direct case hits retrieve linked metrics, scoped tables, join keys and rules without sibling examples', () => {
  const lib = fixture()
  const example = {
    id: 'case', name: '财务复盘', question: '哪些客群实现了增长？', approach: '复核汇率后分组',
    caveats: '排除内部客户', description: '历史样本', scope: 'channels', metricIds: ['revenue'],
    status: 'verified', code: 'SELECT SUM(amount) FROM fact_orders',
  }
  lib.sqlTemplates.push(example, { id: 'sibling', name: 'Other', metricIds: ['revenue'], code: 'SELECT 1' })
  const before = structuredClone(lib)
  for (const query of ['财务复盘', '哪些客群实现了增长？', '汇率', '内部客户', '历史样本']) {
    const result = searchLibrary(lib, query)
    assert.deepEqual(result.sqlTemplates, [example])
    assert.deepEqual(ids(result.metrics), ['revenue'])
    assert.deepEqual(ids(result.tables), ['orders', 'channels'])
    assert.deepEqual(ids(result.relationships), ['source'])
    assert.ok(result.tables[0].fields.some(field => field.name === 'amount'))
    assert.ok(result.analysisRules.some(rule => rule.id === 'specific'))
    assert.equal(result.truncated, false)
  }
  assert.deepEqual(lib, before)
})

test('metric hits rank related cases by status and keep unrelated metrics, cases and empty queries out', () => {
  const lib = fixture()
  lib.metrics.push({ id: 'm2', tableId: 'campaign', name: '预算', expression: 'SUM(spend)' })
  lib.sqlTemplates = [
    { id: 'old', name: 'Old', status: 'deprecated', metricIds: ['revenue'], code: 'SELECT 1' },
    { id: 'draft', name: 'Draft', metricIds: ['revenue'], code: 'SELECT 1' },
    { id: 'current', name: 'Current', status: 'verified', metricIds: ['revenue', 'm2'], code: 'SELECT 1' },
    { id: 'other', name: 'Other', status: 'verified', metricIds: ['m2'], code: 'SELECT 1' },
    { id: 'irrelevant', name: 'GMV', scope: 'campaign', code: 'SELECT 1' },
  ]
  const result = searchLibrary(lib, '昨天的GMV')
  assert.deepEqual(ids(result.sqlTemplates), ['current', 'draft', 'old'])
  assert.equal(result.sqlTemplates[1].status, 'draft')
  assert.deepEqual(ids(result.metrics), ['revenue'])
  assert.deepEqual(ids(result.tables), ['orders'])
  assert.ok(result.limitations.some(text => text.includes('deprecated')))
  assert.deepEqual(searchLibrary(lib, 'unmatched').sqlTemplates, [])
  assert.deepEqual(ids(searchLibrary(lib, '实付总和').sqlTemplates), ['current', 'draft', 'old'])
  const top = searchLibrary(lib, 'GMV', { limit: 1 })
  assert.deepEqual(ids(top.sqlTemplates), ['current'])
  assert.ok(top.truncated)
})

test('legacy templates work and bounded case output distinguishes missing caveats and SQL from snippets', () => {
  const lib = fixture()
  const [legacy] = searchLibrary(lib, 'GMV').sqlTemplates
  assert.deepEqual(legacy, { ...lib.sqlTemplates[0], status: 'draft', metricIds: [] })
  lib.sqlTemplates = Array.from({ length: 20 }, (_, i) => ({
    id: `case-${i}`, scope: 'all', name: `Example ${i}`, approach: 'x'.repeat(1000) + ' audience',
    question: 'Audience cohorts', caveats: 'private-caveat '.repeat(100), code: 'private-query '.repeat(100),
    metricIds: ['revenue'], status: 'verified', description: 'sample '.repeat(60),
  }))
  const result = searchLibrary(lib, 'audience', { limit: 20 })
  assert.equal(result.truncated, true)
  assert.ok(result.sqlTemplates.length > 0)
  assert.ok(result.sqlTemplates[0].approach.includes('audience'))
  assert.deepEqual(result.sqlTemplates[0].omittedFields, ['caveats', 'code'])
  assert.doesNotMatch(JSON.stringify(result), /private-caveat|private-query/)
  assert.ok(JSON.stringify(result).length <= 24000)
})
