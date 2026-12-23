// Local lexical retrieval only: do not read connections, execute SQL or infer joins.
const MAX_OUTPUT = 24000
const MAX_FIELDS = 12
const normalize = text => String(text ?? '').normalize('NFKC').toLowerCase().trim()
const phrases = text => normalize(text).replace(/[^\p{L}\p{N}]+/gu, ' ')
  .replace(/\p{Script=Han}(?=[a-z])|[a-z0-9](?=\p{Script=Han})/gu, '$& ').trim()
const noise = new Set(`a an the and or is are was were in of to from with for at on by per how many much what which when why who did do does please get find list show me my give about using use check compare help calculate total all every overall data analysis analyze metric table field query sql last latest past previous recent this next today yesterday day days week weeks month months year years trend trends daily weekly monthly count id date time
帮我 请问 我想 知道 看看 最近 过去 上周 上月 今年 去年 本月 本周 今天 昨天 昨日 每天 每日 每周 每月 分别 计算 统计 总计 总共 按照 根据 分析 查询 对比 趋势 变化 多少 如何 什么 为什么 是否 数据 指标 字段 数据表 情况 表现 同比 环比 还有 哪些 一个 近七天`.split(/\s+/))

const filler = new RegExp([...noise].filter(word => /^\p{Script=Han}/u.test(word)).sort((a, b) => b.length - a.length).join('|'), 'gu')

function matcher(query) {
  const q = phrases(query)
  const words = new Set()
  const segments = q.replace(filler, ' ').match(/[\p{Script=Han}]+|[a-z][a-z0-9]*/gu) || []
  for (const segment of segments) {
    if (noise.has(segment) || segment.length < 2) continue
    if (/^\p{Script=Han}/u.test(segment)) {
      for (let i = 0; i + 1 < segment.length; i++) {
        const pair = segment.slice(i, i + 2)
        if (!noise.has(pair)) words.add(pair)
      }
    } else words.add(segment)
  }
  const terms = [...words].slice(0, 32)
  // Latin abbreviations must be whole words (e.g. MAU must not match 'Maui').
  const contains = (text, term) => {
    if (/^\p{Script=Han}+$/u.test(term)) return text.includes(term)
    return (' ' + text + ' ').includes(' ' + term + ' ')
  }
  const title = value => {
    const key = phrases(value)
    if (!key || noise.has(key) || !q) return 0
    if (key === q) return 120
    if (key.length > 1 && contains(q, key)) return 100
    if (!terms.length) return 0
    const hits = terms.filter(term => contains(key, term)).length
    return hits ? Math.min(85, 40 + 12 * hits) : 0
  }
  const content = value => {
    if (!value || !terms.length) return 0
    const text = ' ' + phrases(value) + ' '
    let hits = 0
    for (const term of terms) {
      const token = /^\p{Script=Han}/u.test(term) ? term : ` ${term} `
      if (text.includes(token) && ++hits === 4) break
    }
    return hits * 8
  }
  return { title, content, terms, termsLimited: words.size > terms.length }
}

function rank(items, score) {
  return items.map(item => ({ item, score: score(item) })).filter(hit => hit.score > 0).sort((a, b) => b.score - a.score)
}

const metricTerms = item => [item.name, ...(item.aliases || [])]
const statusOf = item => item.status || 'draft'
function statusScore(item, match) {
  if (!match) return 0
  return match * (statusOf(item) === 'deprecated' ? 0.2 : 1) + (statusOf(item) === 'verified' ? 5 : 0)
}
const requireWhole = new Set(['definition', 'expression', 'filter', 'aggregationNote', 'rowGrain', 'uniqueKey', 'defaultFilter', 'usageNotes', 'condition', 'risk', 'code', 'enumMap', 'caveats'])
const keys = {
  metrics: 'id name tableId definition expression filter timeField unit aggregationNote',
  tables: 'id name tableName database connectionId connectionName connectionKind description timeGranularity tableScope rowGrain uniqueKey partitionField timeField defaultFilter timezone usageNotes',
  fields: 'id name type description aiName alias enumMap unit semanticType',
  relationships: 'id name fromTableId toTableId fromField toField cardinality joinType condition risk',
  analysisRules: 'id scope description content',
  sqlTemplates: 'id scope name question approach caveats description code',
  documents: 'id name content',
  recommendedQuestions: 'id description prompt',
}

/** Returns bounded reference data, not executable fragments. No input mutation or I/O. */
export function searchLibrary(lib, query, { limit = 6 } = {}) {
  const input = String(query ?? '').trim()
  const size = Number.isInteger(limit) ? Math.max(1, Math.min(20, limit)) : 6
  const result = {
    library: { id: lib.id, name: lib.name }, query: input.slice(0, 500), limit: size,
    metrics: [], tables: [], relationships: [], analysisRules: [], sqlTemplates: [], documents: [], recommendedQuestions: [],
    ambiguities: [], truncated: input.length > 500, limitations: ['关键词检索，仅展示候选和有依据的一跳关系；未检查数据、表达式或口径正确性。'],
  }
  const { title, content, terms, termsLimited } = matcher(result.query)
  if (termsLimited) result.truncated = true
  let remaining = MAX_OUTPUT - JSON.stringify(result).length - 600
  function take(array, count = size) {
    if (array.length > count) result.truncated = true
    return array.slice(0, count)
  }
  function add(array, value) {
    const cost = JSON.stringify(value).length + 1
    if (cost > remaining) { result.truncated = true; return false }
    remaining -= cost
    array.push(value)
    return true
  }
  function clip(value, max, excerpt = false) {
    if (typeof value !== 'string' || value.length <= max) return value
    result.truncated = true
    let start = 0
    if (excerpt) {
      const lower = value.toLowerCase()
      const offsets = terms.map(term => lower.indexOf(term)).filter(index => index >= 0)
      if (offsets.length) start = Math.max(0, Math.min(...offsets) - 80)
    }
    return (start ? '…' : '') + value.slice(start, start + max) + (start + max < value.length ? '…' : '')
  }
  function project(kind, item) {
    const record = {}
    for (const key of keys[kind].split(' ')) {
      const value = item[key]
      if (value == null || value === '') continue
      const max = kind === 'fields' ? 180 : 480
      if (value.length > max && (requireWhole.has(key) || kind === 'analysisRules')) {
        result.truncated = true
        ;(record.omittedFields ??= []).push(key)
      } else record[key] = clip(value, max, ['content', 'prompt', 'question', 'approach'].includes(key))
    }
    return record
  }
  const bestTitle = values => values.reduce((score, value) => Math.max(score, title(value)), 0)
  const tables = new Map((lib.tables || []).map(table => [table.id, table]))
  const links = (lib.relationships || []).filter(link => tables.has(link.fromTableId) && tables.has(link.toTableId))
  const metrics = rank(lib.metrics || [], item => statusScore(item, Math.max(bestTitle(metricTerms(item)), content(item.definition))))
  // Report collisions before limiting, so limit=1 cannot silently resolve an ambiguity.
  const collisions = new Map()
  for (const { item } of metrics) {
    for (const term of new Set(metricTerms(item).map(phrases))) {
      if (title(term) < 100) continue
      if (!collisions.has(term)) collisions.set(term, [])
      collisions.get(term).push({ id: item.id, name: item.name, tableId: item.tableId, status: statusOf(item) })
    }
  }
  for (const [term, candidates] of collisions) {
    if (candidates.length < 2) continue
    if (result.ambiguities.length >= size) { result.truncated = true; break }
    add(result.ambiguities, { term, candidates: take(candidates, 5) })
  }
  if (result.ambiguities.length) result.limitations.push('同名或别名对应多个指标，请确认口径，不要只按排序选择。')
  const matchedFields = new Map()
  const hits = rank([...tables.values()], table => {
    const fields = rank(table.fields || [], field => Math.max(
      bestTitle([field.name, field.aiName, ...(field.alias || '').split(/[,，、;；/]/)]), content(field.description),
    ))
    matchedFields.set(table.id, fields)
    return Math.max(bestTitle([table.name, table.tableName, ...(table.tags || [])]), fields[0]?.score || 0, content(table.description), content(table.usageNotes))
  })
  // Only direct hits seed the reverse lookup. A case linked to a matched metric
  // does not pull in all its other metrics, or their other cases, recursively.
  const primaryMetrics = metrics.slice(0, size).map(hit => hit.item)
  const metricIds = new Set(primaryMetrics.map(m => m.id))
  const namedMetric = primaryMetrics.some(m => bestTitle(metricTerms(m)) >= 100)
  const direct = new Set([...primaryMetrics.map(m => m.tableId), ...hits.slice(0, size).map(hit => hit.item.id)])
  const directCases = new Set()
  const examples = take(rank(lib.sqlTemplates || [], item => {
    const linked = item.metricIds?.some(id => metricIds.has(id))
    const heading = bestTitle([item.name, item.question])
    const scoped = item.scope && item.scope !== 'all'
    if (!linked && scoped && direct.size && !direct.has(item.scope) && (namedMetric || heading < 100)) return 0
    const match = Math.max(heading, content(item.description), content(item.approach), content(item.caveats), content(item.code))
    if (match) directCases.add(item)
    return statusScore(item, Math.max(match, linked ? 70 : 0))
  }))
  const caseMetrics = new Set()
  const caseTables = new Set()
  for (const { item } of examples) {
    if (!directCases.has(item)) continue
    for (const id of item.metricIds || []) caseMetrics.add(id)
    if (tables.has(item.scope)) caseTables.add(item.scope)
  }
  const directScores = new Map(metrics.map(({ item, score }) => [item.id, score]))
  const expanded = rank(lib.metrics || [], item => Math.max(directScores.get(item.id) || 0,
    caseMetrics.has(item.id) ? statusScore(item, 90) : 0))
  const prioritized = new Set()
  for (const { item } of take(expanded)) {
    const record = { ...project('metrics', item), aliases: take(item.aliases || [], 8), status: statusOf(item) }
    if (add(result.metrics, record)) prioritized.add(item.tableId)
  }
  for (const id of caseTables) prioritized.add(id)
  for (const id of prioritized) direct.add(id)
  // Give the top example a place before a wide schema consumes the budget;
  // the remaining examples share space with lower-priority reference material.
  function addExample({ item }) {
    add(result.sqlTemplates, { ...project('sqlTemplates', item), status: statusOf(item), metricIds: take(item.metricIds || [], 20) })
  }
  if (examples.length) addExample(examples[0])
  const tableTerms = id => {
    const table = tables.get(id)
    return [table.name, table.tableName, ...(table.tags || [])].map(phrases).filter(Boolean)
  }
  // Freeze seed set before expansion, never walk through a second edge.
  const relevantLinks = rank(links, link => {
    const both = direct.has(link.fromTableId) && direct.has(link.toTableId)
    const match = title(link.name)
    if (!both && match < 100) {
      const seed = [link.fromTableId, link.toTableId].find(id => direct.has(id))
      if (!seed || !match) return 0
      // An edge called “orders → channel” is not evidence of a channel request
      // when the only matching term is the already-selected table “orders”.
      const source = tableTerms(seed)
      const label = phrases(link.name)
      if (!terms.some(term => label.includes(term) && !source.some(name => name.includes(term)))) return 0
    }
    return (both ? 90 : 0) + match
  })
  for (const { item } of take(relevantLinks)) {
    if (add(result.relationships, { ...project('relationships', item), joinType: item.joinType || 'LEFT' })) {
      prioritized.add(item.fromTableId)
      prioritized.add(item.toTableId)
    }
  }
  for (const hit of hits) prioritized.add(hit.item.id)
  const selected = new Set()
  for (const id of take([...prioritized])) {
    const table = tables.get(id)
    if (!table) continue
    const record = { ...project('tables', table), relationshipCount: links.filter(link => link.fromTableId === id || link.toTableId === id).length, fields: [] }
    if (add(result.tables, record)) selected.add(id)
  }
  for (const record of result.tables) {
    const table = tables.get(record.id)
    const references = [table.uniqueKey, table.timeField, table.partitionField, table.defaultFilter]
    for (const metric of result.metrics) {
      if (metric.tableId === table.id) references.push(metric.timeField, metric.filter, metric.expression)
    }
    for (const link of result.relationships) {
      if (link.fromTableId === table.id) references.push(link.fromField)
      if (link.toTableId === table.id) references.push(link.toField)
    }
    const identifiers = new Set(references.join(' ').toLowerCase().match(/[a-z_][a-z0-9_]*/g) || [])
    const relevant = new Set((table.fields || []).filter(field => identifiers.has(normalize(field.name))))
    for (const hit of matchedFields.get(table.id)) relevant.add(hit.item)
    for (const field of take([...relevant], MAX_FIELDS)) add(record.fields, project('fields', field))
  }
  const hasMatch = selected.size || result.metrics.length || result.relationships.length
  for (const kind of ['analysisRules', 'documents', 'recommendedQuestions']) {
    const candidates = rank(lib[kind] || [], item => {
      const scoped = item.scope && item.scope !== 'all'
      if (scoped && hasMatch && !selected.has(item.scope)) return 0
      const match = Math.max(title(item.name || item.description), content(item.description), content(item.content || item.prompt))
      return match + (kind === 'analysisRules' && hasMatch ? (scoped ? 4 : 2) : 0)
    })
    for (const { item } of take(candidates)) add(result[kind], project(kind, item))
    if (kind === 'analysisRules') examples.slice(1).forEach(addExample)
  }
  if ([...result.metrics, ...result.sqlTemplates].some(item => item.status !== 'verified')) {
    result.limitations.push('指标和分析案例中，draft 未验证，deprecated 已废弃；不要当作已确认口径。')
  }
  if (!hasMatch && !result.analysisRules.length && !result.sqlTemplates.length && !result.documents.length && !result.recommendedQuestions.length) {
    result.limitations.push('未找到相关资产，建议更换关键词或向用户确认。')
  }
  if (result.truncated) result.limitations.push('关键词、条数、字段数或文本长度受限。omittedFields 中的约束或代码已整项省略；请读取完整定义，勿直接执行截断内容。')
  return result
}
