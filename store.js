/**
 * Semantic-layer domain store.
 *
 * Libraries hold table/field metadata and local analysis knowledge in one JSON
 * file under DSH_HOME; writes are serialised, written to a sibling temp file
 * and renamed into place, so readers see either the previous or the next
 * complete snapshot. HTTP routes and agent tools both call these methods.
 */
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { isMotherDuckHost } from './src/data-sources/drivers/motherduck-driver.js'
import { isDatabricksHost } from './src/data-sources/drivers/databricks-driver.js'
import { isSnowflakeHost } from './src/data-sources/drivers/snowflake-driver.js'

export const SCOPES = ['user']
export const SCOPE_LABELS = { user: '我的' }
export const TRINO_KINDS = ['trino', 'presto', 'starburst']
export const WAREHOUSE_KINDS = ['databricks', 'snowflake']
export const CLOUD_IDENTITY_KINDS = ['bigquery', 'athena']
export const CONNECTION_KINDS = ['mysql', 'postgres', 'sqlite', 'clickhouse', 'motherduck', 'mssql', ...TRINO_KINDS, ...WAREHOUSE_KINDS, ...CLOUD_IDENTITY_KINDS]
export const usesVerifiedHttps = kind => kind === 'clickhouse' || TRINO_KINDS.includes(kind) || WAREHOUSE_KINDS.includes(kind)
export const DEFAULT_PORTS = { mysql: 3306, postgres: 5432, clickhouse: 8443, trino: 443, presto: 443, starburst: 443, motherduck: 5432, mssql: 1433, databricks: 443, snowflake: 443 }
const CONNECTION_TEMPLATES = {
  mariadb: { kinds: ['mysql'] },
  starrocks: { kinds: ['mysql'], port: 9030 },
  redshift: { kinds: ['postgres'], port: 5439, cloud: true },
  alloydb: { kinds: ['postgres'], cloud: true },
  'cloud-sql': { kinds: ['mysql', 'postgres'], cloud: true },
  rds: { kinds: ['mysql', 'postgres'], cloud: true },
}
export const CONNECTION_PROVIDERS = Object.keys(CONNECTION_TEMPLATES)
const connectionTemplate = provider => Object.hasOwn(CONNECTION_TEMPLATES, provider) ? CONNECTION_TEMPLATES[provider] : undefined
export const isCloudConnectionProvider = provider => connectionTemplate(provider)?.cloud === true
export const TIME_GRANULARITIES = ['s', 'mi', 'h', 'd', 'w', 'm', 'q', 'y', 'none']
export const TABLE_SCOPES = ['incremental', 'full', 'snapshot']
export const METRIC_STATUSES = ['draft', 'verified', 'deprecated']
export const CARDINALITIES = ['1:1', '1:N', 'N:1', 'N:N']
export const JOIN_TYPES = ['LEFT', 'INNER']
export const MAX_RECOMMENDED_QUESTIONS = 5

export const LIMITS = {
  libraryName: 120,
  libraryDescription: 2000,
  tableName: 160,
  database: 120,
  tableNameLabel: 120,
  tableDescription: 2000,
  fieldName: 128,
  fieldType: 60,
  fieldDescription: 1000,
  fieldAlias: 200,
  fieldAiName: 200,
  fieldEnumMap: 2000,
  fieldExample: 500,
  rowGrain: 500,
  uniqueKey: 500,
  partitionField: 128,
  timeField: 128,
  defaultFilter: 2000,
  timezone: 64,
  usageNotes: 2000,
  unit: 64,
  semanticType: 64,
  metricName: 120,
  definition: 2000,
  expression: 8000,
  aliases: 20,
  aliasLength: 80,
  filter: 2000,
  aggregationNote: 2000,
  relationshipName: 120,
  condition: 2000,
  risk: 2000,
  ruleDescription: 500,
  ruleContent: 8000,
  sqlTemplateName: 120,
  sqlTemplateCode: 20000,
  sqlTemplateDescription: 2000,
  exampleQuestion: 2000,
  exampleApproach: 4000,
  exampleCaveats: 2000,
  exampleMetrics: 20,
  scope: 120,
  memory: 50000,
  documentName: 200,
  documentContent: 400000,
  questionDescription: 500,
  questionPrompt: 5000,
  maxDocuments: 100,
  maxRules: 200,
  maxSqlTemplates: 200,
  tags: 20,
  tagLength: 30,
  exportLibraries: 20,
  exportDescription: 6000,
  connectionName: 80,
  connectionDescription: 500,
  connectionHost: 255,
  connectionUser: 120,
  connectionDatabase: 120,
  connectionFilePath: 1024,
  connectionPassword: 2048,
}

export class SemanticError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'SemanticError'
    this.code = code
  }
}

const now = () => new Date().toISOString()
const newId = (prefix) => `${prefix}_${randomBytes(6).toString('hex')}`

function fail(message) {
  throw new SemanticError('INVALID_INPUT', message)
}

function assertObject(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${label}必须是对象`)
}

function rejectUnknown(patch, allowed) {
  for (const key of Object.keys(patch)) {
    if (!allowed.includes(key)) fail(`不支持修改字段：${key}`)
  }
}

function cleanText(value, label, max, required = false) {
  if (value === undefined || value === null) {
    if (required) fail(`${label}不能为空`)
    return ''
  }
  if (typeof value !== 'string') fail(`${label}必须是文本`)
  const text = value.trim()
  if (required && text === '') fail(`${label}不能为空`)
  if (text.length > max) fail(`${label}不能超过 ${max} 个字符`)
  return text
}

function cleanBody(value, label, max, required = false) {
  if (typeof value !== 'string') fail(`${label}必须是文本`)
  if (required && value.trim() === '') fail(`${label}不能为空`)
  if (value.length > max) fail(`${label}不能超过 ${max} 个字符`)
  return value
}

function normalizeList(value, label, maxItems, maxLength) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail(`${label}必须是文本列表`)
  const seen = new Set()
  const tags = []
  for (const raw of value) {
    if (typeof raw !== 'string') fail(`${label}必须是文本`)
    const tag = raw.trim()
    if (tag === '') continue
    if (tag.length > maxLength) fail(`单个${label}不能超过 ${maxLength} 个字符`)
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
  }
  if (tags.length > maxItems) fail(`${label}不能超过 ${maxItems} 个`)
  return tags
}

export function normalizeTags(value) {
  return normalizeList(value, '标签', LIMITS.tags, LIMITS.tagLength)
}

export function validateScope(value) {
  if (value !== 'user') fail('语义库范围仅支持「我的」')
  return 'user'
}

const LIBRARY_KEYS = ['name', 'description', 'scope']
const TABLE_ANNOTATIONS = {
  rowGrain: '数据粒度', uniqueKey: '唯一键', partitionField: '分区字段', timeField: '时间字段',
  defaultFilter: '默认过滤条件', timezone: '时区', usageNotes: '使用说明',
}
const TABLE_KEYS = Object.keys(TABLE_ANNOTATIONS)
const tableAnnotations = table => Object.fromEntries(TABLE_KEYS.map(key => [key, table[key] ?? '']))
const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const CONNECTION_SOURCE_KEYS = ['id', 'kind', 'provider', 'host', 'port', 'user', 'database', 'warehouseId', 'location', 'filePath', 'ssl']

export function isImportableColumnName(name) {
  return name.length <= LIMITS.fieldName && FIELD_NAME_PATTERN.test(name) && name === name.trim()
}

/** Validate and normalise a library patch; absent keys are left absent. */
export function validateLibraryPatch(patch) {
  assertObject(patch, '语义库修改')
  rejectUnknown(patch, LIBRARY_KEYS)
  const out = {}
  if (patch.name !== undefined) out.name = cleanText(patch.name, '名称', LIMITS.libraryName, true)
  if (patch.description !== undefined) out.description = cleanText(patch.description, '描述', LIMITS.libraryDescription)
  if (patch.scope !== undefined) out.scope = validateScope(patch.scope)
  return out
}

export function validateTablePatch(patch) {
  assertObject(patch, '数据表修改')
  rejectUnknown(patch, ['name', 'tableName', 'database', 'description', 'tags', 'fields', 'connectionId', 'timeGranularity', 'tableScope', ...TABLE_KEYS])
  const out = {}
  for (const key of TABLE_KEYS) {
    if (patch[key] !== undefined) out[key] = cleanText(patch[key], TABLE_ANNOTATIONS[key], LIMITS[key])
  }
  if (patch.connectionId !== undefined) out.connectionId = cleanText(patch.connectionId, '所属连接', 80)
  if (patch.name !== undefined) out.name = cleanText(patch.name, '名称', LIMITS.tableNameLabel, true)
  if (patch.tableName !== undefined) out.tableName = cleanText(patch.tableName, '表名', LIMITS.tableName)
  if (patch.database !== undefined) out.database = cleanText(patch.database, '库名', LIMITS.database)
  if (patch.description !== undefined) out.description = cleanText(patch.description, '描述', LIMITS.tableDescription)
  if (patch.tags !== undefined) out.tags = normalizeTags(patch.tags)
  if (patch.timeGranularity !== undefined) {
    const value = cleanText(patch.timeGranularity, '表时间粒度', 12)
    if (value !== '' && !TIME_GRANULARITIES.includes(value)) fail('表时间粒度取值无效')
    out.timeGranularity = value
  }
  if (patch.tableScope !== undefined) {
    const value = cleanText(patch.tableScope, '表范围', 16)
    if (value !== '' && !TABLE_SCOPES.includes(value)) fail('表范围取值无效')
    out.tableScope = value
  }
  if (patch.fields !== undefined) {
    if (!Array.isArray(patch.fields)) fail('字段必须是列表')
    if (patch.fields.length > 300) fail('单张表不能超过 300 个字段')
    out.fields = patch.fields.map((field, index) => validateFieldPatch(field, `第 ${index + 1} 个字段`))
  }
  return out
}

export function validateFieldPatch(patch, prefix = '') {
  assertObject(patch, `${prefix}字段修改`)
  rejectUnknown(patch, ['name', 'type', 'description', 'alias', 'aiName', 'enumMap', 'example', 'unit', 'semanticType'])
  const label = (name) => (prefix ? `${prefix}的${name}` : name)
  const out = {}
  if (patch.name !== undefined) {
    const name = cleanText(patch.name, label('字段名'), LIMITS.fieldName, true)
    if (!FIELD_NAME_PATTERN.test(name)) fail(`${label('字段名')}只能由字母、数字和下划线组成，且不能以数字开头`)
    out.name = name
  }
  if (patch.type !== undefined) out.type = cleanText(patch.type, label('类型'), LIMITS.fieldType)
  if (patch.description !== undefined) out.description = cleanText(patch.description, label('描述'), LIMITS.fieldDescription)
  if (patch.alias !== undefined) out.alias = cleanText(patch.alias, label('别名'), LIMITS.fieldAlias)
  if (patch.aiName !== undefined) out.aiName = cleanText(patch.aiName, label('AI字段名'), LIMITS.fieldAiName)
  if (patch.enumMap !== undefined) out.enumMap = cleanText(patch.enumMap, label('翻译枚举值'), LIMITS.fieldEnumMap)
  if (patch.example !== undefined) out.example = cleanText(patch.example, label('示例值'), LIMITS.fieldExample)
  if (patch.unit !== undefined) out.unit = cleanText(patch.unit, label('单位'), LIMITS.unit)
  if (patch.semanticType !== undefined) out.semanticType = cleanText(patch.semanticType, label('语义类型'), LIMITS.semanticType)
  return out
}

function newField(field, stamp) {
  if (!field.name) fail('字段名不能为空')
  return {
    id: newId('fld'), type: '', description: '', alias: '', aiName: '', enumMap: '', example: '', unit: '', semanticType: '',
    ...field, createdAt: stamp, updatedAt: stamp,
  }
}

const MODEL_ASSETS = {
  metrics: {
    label: '指标', prefix: 'metric', required: ['name', 'tableId', 'definition', 'expression'],
    text: { name: LIMITS.metricName, tableId: LIMITS.scope, definition: LIMITS.definition, expression: LIMITS.expression,
      filter: LIMITS.filter, timeField: LIMITS.timeField, unit: LIMITS.unit, aggregationNote: LIMITS.aggregationNote },
    choices: { status: METRIC_STATUSES }, defaults: { status: 'draft', aliases: [] },
  },
  relationships: {
    label: '关联关系', prefix: 'rel', required: ['name', 'fromTableId', 'toTableId', 'fromField', 'toField', 'cardinality'],
    text: { name: LIMITS.relationshipName, fromTableId: LIMITS.scope, toTableId: LIMITS.scope,
      fromField: LIMITS.fieldName, toField: LIMITS.fieldName, condition: LIMITS.condition, risk: LIMITS.risk },
    choices: { cardinality: CARDINALITIES, joinType: JOIN_TYPES }, defaults: { joinType: 'LEFT' },
  },
}
const METRIC_DEFINITION_KEYS = ['tableId', 'definition', 'expression', 'filter', 'timeField', 'unit', 'aggregationNote']

function validateModelPatch(key, patch) {
  const { label, text, choices, defaults, required } = MODEL_ASSETS[key]
  assertObject(patch, label)
  rejectUnknown(patch, [...Object.keys(text), ...Object.keys(choices), ...Object.keys(defaults)])
  const out = {}
  for (const [name, limit] of Object.entries(text)) {
    if (patch[name] !== undefined) out[name] = cleanText(patch[name], `${label} ${name}`, limit, required.includes(name))
  }
  for (const [name, options] of Object.entries(choices)) {
    if (patch[name] === undefined) continue
    if (!options.includes(patch[name])) fail(`${label} ${name} 必须是 ${options.join(' / ')} 之一`)
    out[name] = patch[name]
  }
  if (key === 'metrics' && patch.aliases !== undefined) {
    if (!Array.isArray(patch.aliases)) fail('指标别名必须是文本列表')
    out.aliases = normalizeList(patch.aliases, '指标别名', LIMITS.aliases, LIMITS.aliasLength)
  }
  return out
}

function assertModelReferences(lib, key, item) {
  const { label, required } = MODEL_ASSETS[key]
  for (const name of required) if (!item[name]) fail(`${label} ${name} 不能为空`)
  function check(tableId, fieldName) {
    const table = lib.tables.find(table => table?.id === tableId)
    if (!table) throw new SemanticError('NOT_FOUND', `该语义库中找不到数据表：${tableId}`)
    if (fieldName && (!FIELD_NAME_PATTERN.test(fieldName) || !table.fields?.some(field => field?.name === fieldName))) {
      fail(`数据表「${table.name}」未登记字段「${fieldName}」`)
    }
  }
  if (key === 'metrics') check(item.tableId, item.timeField)
  else {
    if (item.fromTableId === item.toTableId) fail('不允许在同一张表内建立关联关系')
    check(item.fromTableId, item.fromField)
    check(item.toTableId, item.toField)
  }
}

function inUse(subject, kind, name) {
  const error = new SemanticError('IN_USE', `${subject}仍被「${name}」引用，请先移除引用`)
  error.reference = { kind, name }
  throw error
}

function assertTableUnused(lib, tableId) {
  const metric = lib.metrics.find(item => item.tableId === tableId)
  if (metric) inUse('数据表', 'metric', metric.name)
  const relationship = lib.relationships.find(item => item.fromTableId === tableId || item.toTableId === tableId)
  if (relationship) inUse('数据表', 'relationship', relationship.name)
}

// Explicit field references are exact. For free-form SQL, conservatively guard
// identifier tokens rather than assuming we can parse every database dialect.
function assertFieldsUnused(lib, table, removed) {
  if (!removed.length) return
  const names = new Set(removed.map(name => name.toLowerCase()))
  const mentions = value => value?.match(/[A-Za-z_][A-Za-z0-9_]*/g)?.some(token => names.has(token.toLowerCase()))
  const metric = lib.metrics.find(item => item.tableId === table.id && [item.timeField, item.expression, item.filter].some(mentions))
  if (metric) inUse('字段', 'metric', metric.name)
  const relationship = lib.relationships.find(item => (item.fromTableId === table.id && [item.fromField, item.condition].some(mentions))
    || (item.toTableId === table.id && [item.toField, item.condition].some(mentions)))
  if (relationship) inUse('字段', 'relationship', relationship.name)
  if ([table.uniqueKey, table.timeField, table.partitionField, table.defaultFilter].some(mentions)) {
    inUse('字段', 'table', table.name)
  }
}

function cleanAssetScope(value) {
  if (typeof value !== 'string') fail('适用范围必须是文本')
  return cleanText(value, '适用范围', LIMITS.scope) || 'all'
}

/** Validate and normalise a rule patch; omitted keys are left unchanged. */
export function validateRulePatch(patch) {
  assertObject(patch, '分析规则修改')
  rejectUnknown(patch, ['description', 'content', 'scope'])
  const out = {}
  if (patch.description !== undefined) out.description = cleanText(patch.description, '分析规则描述', LIMITS.ruleDescription, true)
  if (patch.content !== undefined) out.content = cleanBody(patch.content, '分析规则内容', LIMITS.ruleContent, true)
  if (patch.scope !== undefined) out.scope = cleanAssetScope(patch.scope)
  return out
}

const EXAMPLE_TEXT = {
  question: ['业务问题', LIMITS.exampleQuestion],
  approach: ['分析思路', LIMITS.exampleApproach],
  caveats: ['注意事项', LIMITS.exampleCaveats],
}

function exampleAnnotations(patch) {
  const out = {}
  for (const [key, [label, limit]] of Object.entries(EXAMPLE_TEXT)) {
    if (patch[key] !== undefined) out[key] = cleanBody(patch[key], label, limit)
  }
  if (patch.status !== undefined) {
    if (!METRIC_STATUSES.includes(patch.status)) fail('分析案例状态必须为 draft、verified 或 deprecated')
    out.status = patch.status
  }
  if (patch.metricIds !== undefined) {
    if (!Array.isArray(patch.metricIds) || patch.metricIds.length > LIMITS.exampleMetrics) fail(`关联指标须为不超过 ${LIMITS.exampleMetrics} 项的 ID 数组`)
    out.metricIds = [...new Set(patch.metricIds.map(id => cleanText(id, '关联指标 ID', LIMITS.scope, true)))]
  }
  return out
}

function checkExampleMetrics(lib, ids = []) {
  for (const id of ids) {
    if (!lib.metrics.some(metric => metric.id === id)) throw new SemanticError('NOT_FOUND', `该语义库中找不到关联指标：${id}`)
  }
}

function exampleDefaults() {
  return { question: '', approach: '', caveats: '', status: 'draft', metricIds: [] }
}

export function validateSqlTemplatePatch(patch) {
  assertObject(patch, '分析案例修改')
  rejectUnknown(patch, ['name', 'code', 'scope', 'description', ...Object.keys(EXAMPLE_TEXT), 'metricIds', 'status'])
  const out = exampleAnnotations(patch)
  if (patch.name !== undefined) out.name = cleanText(patch.name, '分析案例名称', LIMITS.sqlTemplateName, true)
  if (patch.code !== undefined) out.code = cleanBody(patch.code, 'SQL代码', LIMITS.sqlTemplateCode, true)
  if (patch.scope !== undefined) out.scope = cleanAssetScope(patch.scope)
  if (patch.description !== undefined) out.description = cleanText(patch.description, '案例描述', LIMITS.sqlTemplateDescription)
  return out
}

export function validateDocumentPatch(patch) {
  assertObject(patch, '知识文档修改')
  rejectUnknown(patch, ['name', 'content'])
  const out = {}
  if (patch.name !== undefined) out.name = cleanText(patch.name, '文档名称', LIMITS.documentName, true)
  if (patch.content !== undefined) out.content = cleanBody(patch.content, '文档内容', LIMITS.documentContent)
  return out
}

export function validateQuestionPatch(patch) {
  assertObject(patch, '推荐问题修改')
  rejectUnknown(patch, ['description', 'prompt'])
  const out = {}
  if (patch.description !== undefined) out.description = cleanText(patch.description, '推荐问题描述', LIMITS.questionDescription, true)
  if (patch.prompt !== undefined) out.prompt = cleanText(patch.prompt, '推荐问题内容', LIMITS.questionPrompt, true)
  return out
}

function cleanConnectionFields(patch, existingKind) {
  assertObject(patch, '数据库连接修改')
  rejectUnknown(patch, ['name', 'description', 'kind', 'provider', 'host', 'port', 'user', 'database', 'warehouseId', 'location', 'filePath', 'ssl', 'hasPassword'])
  const out = {}
  if (patch.kind !== undefined) {
    if (!CONNECTION_KINDS.includes(patch.kind)) fail(`数据库类型必须是 ${CONNECTION_KINDS.join(' / ')} 之一`)
    if (existingKind !== undefined && patch.kind !== existingKind) fail('不能修改数据库连接类型，请新建一个连接')
    out.kind = patch.kind
  }
  if (patch.provider !== undefined) {
    if (patch.provider !== '' && !CONNECTION_PROVIDERS.includes(patch.provider)) fail(`连接模板必须是 ${CONNECTION_PROVIDERS.join(' / ')} 之一；传空字符串清除模板`)
    const kind = out.kind ?? existingKind
    if (patch.provider !== '' && kind !== undefined && !connectionTemplate(patch.provider).kinds.includes(kind)) fail(`连接模板 ${patch.provider} 不支持数据库类型 ${kind}`)
    out.provider = patch.provider
  }
  if (patch.name !== undefined) out.name = cleanText(patch.name, '连接名称', LIMITS.connectionName, true)
  if (patch.description !== undefined) out.description = cleanText(patch.description, '连接描述', LIMITS.connectionDescription)
  if (patch.host !== undefined) out.host = cleanText(patch.host, '主机地址', LIMITS.connectionHost)
  if (patch.user !== undefined) out.user = cleanText(patch.user, '用户名', LIMITS.connectionUser)
  if (patch.database !== undefined) out.database = cleanText(patch.database, '数据库名', LIMITS.connectionDatabase)
  if (patch.warehouseId !== undefined) {
    if (![...WAREHOUSE_KINDS, 'athena'].includes(out.kind ?? existingKind)) fail('此数据库连接不支持计算仓库或工作组')
    out.warehouseId = cleanText(patch.warehouseId, '计算仓库', 128, true)
  }
  if (patch.location !== undefined) {
    if (!CLOUD_IDENTITY_KINDS.includes(out.kind ?? existingKind)) fail('此数据库连接不支持区域配置')
    out.location = cleanText(patch.location, '区域', 64, true)
  }
  if (patch.filePath !== undefined) out.filePath = cleanText(patch.filePath, '数据库文件路径', LIMITS.connectionFilePath)
  if (patch.ssl !== undefined) {
    if (typeof patch.ssl !== 'boolean') fail('TLS 选项必须是布尔值')
    out.ssl = patch.ssl
  }
  if (patch.hasPassword !== undefined) out.hasPassword = Boolean(patch.hasPassword)
  if (patch.port !== undefined && patch.port !== null && patch.port !== '') {
    const port = typeof patch.port === 'string' && /^\d+$/.test(patch.port.trim()) ? Number(patch.port) : patch.port
    if (!Number.isInteger(port) || port < 1 || port > 65535) fail('端口必须是 1 到 65535 之间的整数')
    out.port = port
  }
  return out
}

function assertConnectionKindComplete(connection) {
  if (connection.kind === 'sqlite') {
    if (connection.filePath === undefined || connection.filePath === '') fail('SQLite 连接需要填写数据库文件路径')
    if (connection.filePath === ':memory:') fail('SQLite 连接需要持久化文件路径，不支持 :memory:')
  } else if (CLOUD_IDENTITY_KINDS.includes(connection.kind)) {
    if (connection.host || connection.user || connection.port || connection.filePath || !connection.ssl) fail('此云服务使用固定 HTTPS 端点和宿主运行环境的云身份')
    if (connection.kind === 'bigquery') {
      if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]\/[A-Za-z0-9_]+$/.test(connection.database ?? '') || !/^(?:US|EU|[a-z]+(?:-[a-z0-9]+)+)$/i.test(connection.location ?? '')) fail('BigQuery 需要 PROJECT/DATASET 和数据位置（如 US、EU 或 us-central1）')
    } else if (!/^[\w-]+\/[\w-]+$/.test(connection.database ?? '') || !/^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/.test(connection.location ?? '') || !/^[\w.-]{1,128}$/.test(connection.warehouseId ?? '')) {
      fail('Athena 需要 CATALOG/DATABASE、AWS 区域和工作组')
    }
  } else {
    if (connection.kind === 'motherduck') {
      if (!isMotherDuckHost(connection.host) || !connection.database || connection.database === 'md:' || connection.ssl !== true || (connection.port && connection.port !== 5432)) {
        fail('MotherDuck 需要官方区域主机、具体数据库名和已验证的 TLS（5432）')
      }
      connection.user = 'postgres'
    }
    if (connection.host === undefined || connection.host === '') fail('数据库连接需要填写主机地址')
    if (!WAREHOUSE_KINDS.includes(connection.kind) && !connection.user) fail('数据库连接需要填写用户名')
    if (connection.database === undefined || connection.database === '') fail('数据库连接需要填写数据库名')
    if (!connection.port) connection.port = connectionTemplate(connection.provider)?.port ?? DEFAULT_PORTS[connection.kind]
    if (connection.kind === 'clickhouse' && connection.ssl !== true) fail('ClickHouse 连接需要已验证的 HTTPS')
    if (connection.kind === 'mssql' && connection.ssl !== true) fail('SQL Server 连接需要已验证的 TLS')
    if (WAREHOUSE_KINDS.includes(connection.kind)) {
      if (connection.port !== 443 || connection.ssl !== true) fail('计算仓库连接需要已验证的 HTTPS（443）')
      if (!/^[A-Za-z_][\w$]*\/[A-Za-z_][\w$]*$/.test(connection.database)) fail('请输入数据库或目录/模式（名称须为未加引号的标识符）')
      if (connection.kind === 'databricks' && (!isDatabricksHost(connection.host) || !/^[a-fA-F0-9]{16}$/.test(connection.warehouseId ?? ''))) fail('需要官方 Databricks 主机和 16 位十六进制计算仓库 ID')
      if (connection.kind === 'snowflake' && (!isSnowflakeHost(connection.host) || !/^[A-Za-z_][\w$]*$/.test(connection.warehouseId ?? '') || (connection.user && !/^[A-Za-z_][\w$]*$/.test(connection.user)))) fail('需要官方 Snowflake 主机和计算仓库名称；可选角色须为未加引号的标识符')
      if (connection.kind === 'databricks') connection.user = ''
    }
    if (TRINO_KINDS.includes(connection.kind)) {
      if (connection.ssl !== true) fail('Trino 系列连接需要已验证的 HTTPS')
      if (!/^[\w-]+\/[\w-]+$/.test(connection.database)) fail('Trino 系列连接需要填写 catalog/schema')
    }
  }
}

/** Validate the metadata of a new connection. Password handling belongs to the connection service. */
export function validateConnectionCreate(patch) {
  const out = cleanConnectionFields(patch, undefined)
  if (out.kind === undefined) fail('需要选择数据库类型')
  if (out.name === undefined) fail('连接名称不能为空')
  const connection = {
    kind: out.kind, name: out.name, description: out.description ?? '',
    host: '', port: null, user: '', database: '', filePath: '', ssl: ['motherduck', 'mssql', ...CLOUD_IDENTITY_KINDS].includes(out.kind) || usesVerifiedHttps(out.kind) || isCloudConnectionProvider(out.provider),
    ...out,
  }
  if (connection.provider === '') delete connection.provider
  assertConnectionKindComplete(connection)
  return connection
}

/** Validate a partial metadata update for an existing connection of `existingKind`. */
export function validateConnectionPatch(patch, existingKind) {
  return cleanConnectionFields(patch ?? {}, existingKind)
}

/** Capabilities per connection kind, for display and validation. */
export function connectionCapabilities(kind) {
  return {
    mysql: { label: 'MySQL', defaultPort: 3306, usesNetwork: true, usesFile: false },
    postgres: { label: 'PostgreSQL', defaultPort: 5432, usesNetwork: true, usesFile: false },
    sqlite: { label: 'SQLite', defaultPort: null, usesNetwork: false, usesFile: true },
    clickhouse: { label: 'ClickHouse', defaultPort: 8443, usesNetwork: true, usesFile: false },
    trino: { label: 'Trino', defaultPort: 443, usesNetwork: true, usesFile: false },
    presto: { label: 'Presto', defaultPort: 443, usesNetwork: true, usesFile: false },
    starburst: { label: 'Starburst', defaultPort: 443, usesNetwork: true, usesFile: false },
    motherduck: { label: 'MotherDuck', defaultPort: 5432, usesNetwork: true, usesFile: false },
    mssql: { label: 'SQL Server', defaultPort: 1433, usesNetwork: true, usesFile: false },
    databricks: { label: 'Databricks', defaultPort: 443, usesNetwork: true, usesFile: false },
    snowflake: { label: 'Snowflake', defaultPort: 443, usesNetwork: true, usesFile: false },
    bigquery: { label: 'BigQuery', usesNetwork: true, usesFile: false },
    athena: { label: 'Amazon Athena', usesNetwork: true, usesFile: false },
  }[kind]
}

/**
 * Annotation completeness on Dola's 0–10 scale. Table-level weights total 30%
 * (Chinese name 5, time granularity 10, table scope 10, AI description 5) and
 * field-level weights total 70% averaged across fields (AI field name 30,
 * examples 30, enum translations 5, field remarks 5).
 */
export function qualityScore(table) {
  const fields = Array.isArray(table?.fields) ? table.fields : []
  let points = 0
  if ((table?.name ?? '').trim() !== '') points += 5
  if ((table?.timeGranularity ?? '').trim() !== '') points += 10
  if ((table?.tableScope ?? '').trim() !== '') points += 10
  if ((table?.description ?? '').trim() !== '') points += 5
  if (fields.length > 0) {
    let fieldPoints = 0
    for (const field of fields) {
      if ((field?.aiName || field?.alias || '').trim() !== '') fieldPoints += 30
      if ((field?.example ?? '').trim() !== '') fieldPoints += 30
      if ((field?.enumMap ?? '').trim() !== '') fieldPoints += 5
      if ((field?.description ?? '').trim() !== '') fieldPoints += 5
    }
    points += fieldPoints / fields.length
  }
  return Math.min(10, Math.round(points) / 10)
}

function clone(value) {
  return structuredClone(value)
}

function emptyEnvelope() {
  return { version: 1, libraries: [], connections: [] }
}

const KNOWLEDGE_ITEM_FIELDS = {
  analysisRules: ['description', 'content'],
  sqlTemplates: ['name', 'code'],
  documents: ['name', 'content'],
  recommendedQuestions: ['description', 'prompt'],
}

function defaultAnnotation(record, key) {
  if (record[key] === undefined || record[key] === null) record[key] = ''
  else if (typeof record[key] !== 'string') throw new SemanticError('CORRUPT', `语义知识文件中的 ${key} 格式无效`)
}

function readModelAssets(lib, key) {
  if (lib[key] === undefined) lib[key] = []
  const { defaults, text, label } = MODEL_ASSETS[key]
  const names = new Set()
  const ids = new Set()
  try {
    if (!Array.isArray(lib[key])) fail('需要列表')
    for (const item of lib[key]) {
      assertObject(item, label)
      if (typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)) fail('ID 无效或重复')
      ids.add(item.id)
      const { id, createdAt, updatedAt, ...raw } = item
      for (const name of Object.keys(text)) defaultAnnotation(raw, name)
      Object.assign(item, defaults, validateModelPatch(key, raw))
      assertModelReferences(lib, key, item)
      const name = item.name.toLowerCase()
      if (names.has(name)) fail('名称重复')
      names.add(name)
    }
  } catch (error) {
    throw new SemanticError('CORRUPT', `语义知识文件中的${label}格式无效：${error.message}`)
  }
}

function parseEnvelope(raw) {
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new SemanticError('CORRUPT', '语义知识文件不是有效的 JSON，已停止读取以保护原文件')
  }
  if (data === null || typeof data !== 'object' || data.version !== 1 || !Array.isArray(data.libraries)) {
    throw new SemanticError('CORRUPT', '语义知识文件结构不符合 version 1，已停止读取以保护原文件')
  }
  for (const lib of data.libraries) {
    if (lib === null || typeof lib !== 'object' || typeof lib.id !== 'string' || !Array.isArray(lib.tables)) {
      throw new SemanticError('CORRUPT', '语义知识文件包含无法识别的语义库记录')
    }
    for (const [key, fields] of Object.entries(KNOWLEDGE_ITEM_FIELDS)) {
      if (lib[key] === undefined) lib[key] = []
      if (!Array.isArray(lib[key]) || lib[key].some(item => !item || typeof item.id !== 'string' || fields.some(field => typeof item[field] !== 'string'))) {
        throw new SemanticError('CORRUPT', `语义知识文件中的 ${key} 格式无效`)
      }
    }
    if (lib.memory === null || lib.memory === undefined) lib.memory = { content: '', updatedAt: null }
    else if (typeof lib.memory === 'string') lib.memory = { content: lib.memory, updatedAt: null }
    else if (typeof lib.memory !== 'object' || typeof lib.memory.content !== 'string') throw new SemanticError('CORRUPT', '语义知识文件中的库记忆格式无效')
    for (const table of lib.tables) {
      if (table && typeof table === 'object') {
        if (typeof table.connectionId !== 'string') table.connectionId = ''
        defaultAnnotation(table, 'timeGranularity')
        defaultAnnotation(table, 'tableScope')
        for (const key of TABLE_KEYS) defaultAnnotation(table, key)
        if (Array.isArray(table.fields)) {
          for (const field of table.fields) {
            if (field && typeof field === 'object') {
              defaultAnnotation(field, 'aiName')
              defaultAnnotation(field, 'enumMap')
              defaultAnnotation(field, 'unit')
              defaultAnnotation(field, 'semanticType')
            }
          }
        }
      }
    }
    for (const key of Object.keys(MODEL_ASSETS)) readModelAssets(lib, key)
    // Existing SQL template records retain their IDs, SQL and timestamps. No
    // write is triggered by reading an older version-1 library.
    for (const example of lib.sqlTemplates) {
      try {
        const annotations = exampleAnnotations(example)
        checkExampleMetrics(lib, annotations.metricIds)
        Object.assign(example, exampleDefaults(), annotations)
      } catch (error) {
        throw new SemanticError('CORRUPT', `语义知识文件中的分析案例格式无效：${error.message}`)
      }
    }
  }
  if (data.connections === undefined) data.connections = []
  if (!Array.isArray(data.connections)) throw new SemanticError('CORRUPT', '语义知识文件中的数据库连接列表格式无效')
  for (const connection of data.connections) {
    if (connection === null || typeof connection !== 'object' || typeof connection.id !== 'string' || !CONNECTION_KINDS.includes(connection.kind)) {
      throw new SemanticError('CORRUPT', '语义知识文件包含无法识别的数据库连接记录')
    }
    if (connection.provider !== undefined && (!CONNECTION_PROVIDERS.includes(connection.provider) || !connectionTemplate(connection.provider).kinds.includes(connection.kind))) {
      throw new SemanticError('CORRUPT', '语义知识文件包含无效的数据库连接模板')
    }
  }
  return data
}

/** Export Markdown, optionally omitting blocks that exceed an automatic-context budget. */
export function exportMarkdown(lib, { maxChars = Infinity } = {}) {
  const lines = [`# ${lib.name}`, '']
  if (lib.id) lines.push(`- 语义库 ID：${lib.id}`, '')
  lines.push((lib.description ?? '').trim() === '' ? '_暂无简介_' : lib.description.trim(), '')
  const cell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ') || '—'
  const tables = new Map((lib.tables || []).map(table => [table.id, table]))
  const assetId = item => item.id ? `（${item.id}）` : ''
  const scopeLabel = (scope) => {
    if (!scope || scope === 'all') return '全部资产'
    const table = tables.get(scope)
    return table ? `${table.name}${assetId(table)}` : `数据表已不存在（${scope}）`
  }
  const tableRef = id => `${tables.get(id)?.tableName || tables.get(id)?.name || '未知表'}（${id}）`
  if (lib.metrics?.length) {
    lines.push('## 指标', '')
    for (const metric of lib.metrics) {
      lines.push(`### ${metric.name}${assetId(metric)}`, '', `- 状态：${metric.status}`, `- 来源表：${tableRef(metric.tableId)}`,
        `- 业务定义：${metric.definition}`, `- 计算表达式：${metric.expression}`)
      if (metric.aliases?.length) lines.push(`- 别名：${metric.aliases.join('、')}`)
      if (metric.filter) lines.push(`- 过滤条件：${metric.filter}`)
      if (metric.timeField) lines.push(`- 时间字段：${metric.timeField}`)
      if (metric.unit) lines.push(`- 单位：${metric.unit}`)
      if (metric.aggregationNote) lines.push(`- 聚合限制：${metric.aggregationNote}`)
      lines.push('')
    }
  }
  if (lib.relationships?.length) {
    lines.push('## 关联关系', '')
    for (const rel of lib.relationships) {
      lines.push(`### ${rel.name}${assetId(rel)}`, '', `- 来源：${tableRef(rel.fromTableId)} / ${rel.fromField}`,
        `- 目标：${tableRef(rel.toTableId)} / ${rel.toField}`, `- 基数：${rel.cardinality}`, `- 关联方式：${rel.joinType} JOIN`)
      if (rel.condition) lines.push(`- 附加条件：${rel.condition}`)
      if (rel.risk) lines.push(`- 关联风险：${rel.risk}`)
      lines.push('')
    }
  }
  if ((lib.tables || []).length === 0) {
    lines.push('_尚未沉淀数据表_', '')
  } else {
    for (const table of lib.tables) {
      lines.push(`## ${table.name}`, '')
      if (table.id) lines.push(`- 数据表 ID：${table.id}`)
      lines.push(`- 表名：${table.tableName === '' ? '（未填写）' : `\`${table.tableName}\``}`)
      lines.push(`- 库名：${table.database === '' ? '（未填写）' : `\`${table.database}\``}`)
      lines.push(`- 描述：${table.description === '' ? '（未填写）' : table.description}`)
      lines.push(`- 标签：${(table.tags || []).length === 0 ? '（未填写）' : table.tags.join('、')}`)
      lines.push(`- 数据库连接：${table.connectionName || (table.connectionId ? `\`${table.connectionId}\`` : '（未关联）')}`)
      if ((table.timeGranularity ?? '') !== '') lines.push(`- 表时间粒度：${table.timeGranularity}`)
      if ((table.tableScope ?? '') !== '') lines.push(`- 表范围：${table.tableScope}`)
      for (const key of TABLE_KEYS) if (table[key]) lines.push(`- ${TABLE_ANNOTATIONS[key]}：${table[key]}`)
      lines.push(`- 质量分：${qualityScore(table).toFixed(1)} / 10（标注完整度）`)
      lines.push('')
      if (table.fields.length === 0) {
        lines.push('_尚未添加字段_', '')
        continue
      }
      lines.push('| 字段 | 类型 | 业务含义 | 别名 | AI字段名 | 示例值 | 翻译枚举值 | 单位 | 语义类型 | 字段 ID |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
      for (const field of table.fields) {
        lines.push(`| \`${field.name}\` | ${cell(field.type)} | ${cell(field.description)} | ${cell(field.alias)} | ${cell(field.aiName)} | ${cell(field.example)} | ${cell(field.enumMap)} | ${cell(field.unit)} | ${cell(field.semanticType)} | ${cell(field.id)} |`)
      }
      lines.push('')
    }
  }
  const rules = lib.analysisRules || []
  if (rules.length > 0) {
    lines.push('## 分析规则', '')
    for (const rule of rules) {
      lines.push(`### ${rule.description}${assetId(rule)}`, '', `- 适用范围：${scopeLabel(rule.scope)}`, '', rule.content, '')
    }
  }
  const templates = lib.sqlTemplates || []
  if (templates.length > 0) {
    lines.push('## 分析案例（SQL 模板）', '')
    const metricNames = new Map((lib.metrics || []).map(metric => [metric.id, metric.name]))
    for (const template of templates) {
      const fence = '`'.repeat((template.code.match(/`+/g) || []).reduce((length, run) => Math.max(length, run.length + 1), 3))
      lines.push(`### ${template.name}${assetId(template)}`, '', `- 状态：${template.status || 'draft'}`, `- 适用范围：${scopeLabel(template.scope)}`)
      if (template.description) lines.push(`- 说明：${template.description}`)
      if (template.question) lines.push(`- 业务问题：${template.question}`)
      if (template.metricIds?.length) lines.push(`- 关联指标：${template.metricIds.map(id => `${metricNames.get(id) || '未知指标'}（${id}）`).join('、')}`)
      if (template.approach) lines.push(`- 分析思路：${template.approach}`)
      if (template.caveats) lines.push(`- 注意事项：${template.caveats}`)
      lines.push('', `${fence}sql\n${template.code}\n${fence}`, '')
    }
  }
  if (lib.memory && typeof lib.memory.content === 'string' && lib.memory.content.trim() !== '') {
    lines.push('## 库记忆', '', lib.memory.content, '')
  }
  const documents = lib.documents || []
  if (documents.length > 0) {
    lines.push('## 知识文档', '')
    for (const doc of documents) {
      lines.push(`### ${doc.name}${assetId(doc)}`, '', doc.content.trim() === '' ? '_（空文档）_' : doc.content, '')
    }
  }
  const questions = lib.recommendedQuestions || []
  if (questions.length > 0) {
    lines.push('## 推荐问题', '')
    for (const question of questions) lines.push(`- ${question.description}：${question.prompt}${assetId(question)}`)
    lines.push('')
  }
  if (maxChars === Infinity) return lines.join('\n').trimEnd()
  let length = 0
  let lastComplete = 0
  const notice = '\n\n_语义内容较长，已截断；完整内容可在语义层查看或导出。_'
  for (let i = 0; i < lines.length; i += 1) {
    length += lines[i].length + (i === 0 ? 0 : 1)
    if (length > maxChars) return lines.slice(0, lastComplete).join('\n').trimEnd() + notice.slice(0, Math.max(0, maxChars))
    if (length + notice.length <= maxChars) lastComplete = i + 1
  }
  return lines.join('\n').trimEnd()
}

// Multiple Host activations in the same process can share a data directory.
const exampleInitializations = new Map()

export function createStore(filePath, { example } = {}) {
  async function readDisk() {
    let raw
    try {
      raw = await readFile(filePath, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return emptyEnvelope()
      throw error
    }
    return parseEnvelope(raw)
  }

  async function save(data) {
    const dir = dirname(filePath)
    await mkdir(dir, { recursive: true })
    const temp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    const handle = await open(temp, 'w', 0o600)
    try {
      await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8')
      await handle.sync()
    } catch (error) {
      await handle.close().catch(() => {})
      await unlink(temp).catch(() => {})
      throw error
    }
    await handle.close()
    try {
      await rename(temp, filePath)
    } catch (error) {
      await unlink(temp).catch(() => {})
      throw error
    }
  }

  // Stage against an isolated snapshot using the same validation as ordinary
  // edits. Commit all assets and the receipt together; deletion is intentional.
  let ready = exampleInitializations.get(filePath)
  if (example && !ready) {
    ready = (async () => {
      const data = await readDisk()
      const installed = Array.isArray(data.installedExamples) ? data.installedExamples : []
      if (installed.includes(example.key)) return
      await example.populate(buildStore(filePath, async () => data, async () => {}))
      data.installedExamples = [...installed, example.key]
      await save(data)
    })().catch(error => example.onError?.(error)).finally(() => exampleInitializations.delete(filePath))
    exampleInitializations.set(filePath, ready)
  }

  return buildStore(filePath, ready ? async () => {
    await ready
    return readDisk()
  } : readDisk, save)
}

function buildStore(filePath, load, save) {
  let queue = Promise.resolve()

  const locked = (task) => {
    const run = queue.then(task, task)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  function findLibrary(data, libId) {
    const lib = data.libraries.find(item => item.id === libId)
    if (!lib) throw new SemanticError('NOT_FOUND', `找不到语义库：${libId}`)
    return lib
  }

  function findTable(data, libId, tableId) {
    const lib = findLibrary(data, libId)
    const table = lib.tables.find(item => item.id === tableId)
    if (!table) throw new SemanticError('NOT_FOUND', `找不到数据表：${tableId}`)
    return { lib, table }
  }

  function assertKnownScope(lib, scope) {
    if (scope === undefined || scope === 'all') return
    if (!lib.tables.some(table => table.id === scope)) throw new SemanticError('NOT_FOUND', `该语义库中找不到适用数据表：${scope}`)
  }

  function findField(table, fieldId) {
    const field = table.fields.find(item => item.id === fieldId)
    if (!field) throw new SemanticError('NOT_FOUND', `找不到字段：${fieldId}`)
    return field
  }

  function assertUniqueLibrary(data, name, scope, exceptId) {
    const key = name.toLowerCase()
    if (data.libraries.some(lib => lib.id !== exceptId && lib.scope === scope && lib.name.toLowerCase() === key)) {
      throw new SemanticError('DUPLICATE', `「${SCOPE_LABELS[scope]}」中已存在同名语义库「${name}」`)
    }
  }

  function assertUniqueTable(lib, tableName, exceptId) {
    if (tableName === '') return
    const key = tableName.toLowerCase()
    if (lib.tables.some(item => item.id !== exceptId && item.tableName.toLowerCase() === key)) {
      throw new SemanticError('DUPLICATE', `该语义库中已存在表名为「${tableName}」的数据表`)
    }
  }

  function assertUniqueField(table, name, exceptId) {
    const key = name.toLowerCase()
    if (table.fields.some(item => item.id !== exceptId && item.name.toLowerCase() === key)) {
      throw new SemanticError('DUPLICATE', `该数据表中已存在字段「${name}」`)
    }
  }

  function findConnection(data, connectionId) {
    const connection = data.connections.find(item => item.id === connectionId)
    if (!connection) throw new SemanticError('NOT_FOUND', `找不到数据库连接：${connectionId}`)
    return connection
  }

  function assertKnownConnection(data, connectionId) {
    if (connectionId === '') return
    if (!data.connections.some(item => item.id === connectionId)) {
      throw new SemanticError('NOT_FOUND', `找不到数据库连接：${connectionId}`)
    }
  }

  function assertUniqueConnection(data, name, exceptId) {
    const key = name.toLowerCase()
    if (data.connections.some(item => item.id !== exceptId && item.name.toLowerCase() === key)) {
      throw new SemanticError('DUPLICATE', `已存在同名数据库连接「${name}」`)
    }
  }

  function makeConnection(fields, stamp) {
    return {
      id: 'conn-' + randomBytes(6).toString('hex'),
      name: fields.name, kind: fields.kind, description: fields.description,
      ...(fields.provider && { provider: fields.provider }),
      ...(fields.warehouseId && { warehouseId: fields.warehouseId }),
      ...(fields.location && { location: fields.location }),
      host: fields.host, port: fields.port, user: fields.user, database: fields.database,
      filePath: fields.filePath, ssl: fields.ssl, hasPassword: Boolean(fields.hasPassword),
      lastTestStatus: null, lastTestMessage: '', lastTestedAt: null,
      createdAt: stamp, updatedAt: stamp,
    }
  }

  function addTable(lib, fields, stamp) {
    if (fields.name === undefined) fail('名称不能为空')
    const tableName = fields.tableName ?? ''
    assertUniqueTable(lib, tableName)
    const table = {
      id: newId('tbl'), name: fields.name, tableName, database: fields.database ?? '',
      description: fields.description ?? '', tags: fields.tags ?? [], connectionId: fields.connectionId ?? '',
      timeGranularity: fields.timeGranularity ?? '', tableScope: fields.tableScope ?? '',
      ...tableAnnotations(fields), fields: (fields.fields ?? []).map(field => newField(field, stamp)),
      createdAt: stamp, updatedAt: stamp,
    }
    const seen = new Set()
    for (const field of table.fields) {
      const key = field.name.toLowerCase()
      if (seen.has(key)) throw new SemanticError('DUPLICATE', `该数据表中已存在字段「${field.name}」`)
      seen.add(key)
    }
    lib.tables.push(table)
    lib.updatedAt = stamp
    return table
  }

  function modelOperations(key) {
    const { prefix, label, defaults, text } = MODEL_ASSETS[key]
    function find(lib, id) {
      const item = lib[key].find(item => item.id === id)
      if (!item) throw new SemanticError('NOT_FOUND', `找不到${label}：${id}`)
      return item
    }
    function write(libId, patch, update, id) {
      return locked(async () => {
        const fields = validateModelPatch(key, patch)
        const data = await load()
        const lib = findLibrary(data, libId)
        const stamp = now()
        const item = update ? find(lib, id) : {
          id: newId(prefix), createdAt: stamp, ...Object.fromEntries(Object.keys(text).map(name => [name, ''])), ...defaults,
        }
        // Verification is tied to the calculation, not its display name or aliases.
        if (key === 'metrics' && update) {
          const changed = METRIC_DEFINITION_KEYS.some(name => Object.hasOwn(fields, name) && fields[name] !== item[name])
          if (changed && item.status === 'verified' && fields.status === undefined) fields.status = 'draft'
          // Reconfirming a metric does not revalidate SQL written against its previous definition.
          if (changed || (fields.status === 'deprecated' && item.status !== 'deprecated')) {
            for (const example of lib.sqlTemplates) {
              if (example.status === 'verified' && example.metricIds.includes(id)) {
                example.status = 'draft'
                example.updatedAt = stamp
              }
            }
          }
        }
        Object.assign(item, fields, { updatedAt: stamp })
        assertModelReferences(lib, key, item)
        if (lib[key].some(other => other.id !== item.id && other.name.toLowerCase() === item.name.toLowerCase())) {
          throw new SemanticError('DUPLICATE', `该语义库中已存在同名${label}「${item.name}」`)
        }
        if (!update) lib[key].push(item)
        lib.updatedAt = stamp
        await save(data)
        return clone(item)
      })
    }
    return {
      create: (libId, input) => write(libId, input, false),
      update: (libId, id, patch) => write(libId, patch, true, id),
      delete: (libId, id) => locked(async () => {
        const data = await load()
        const lib = findLibrary(data, libId)
        const item = find(lib, id)
        if (key === 'metrics') {
          const example = lib.sqlTemplates.find(template => template.metricIds.includes(id))
          if (example) inUse('指标', 'example', example.name)
        }
        lib[key] = lib[key].filter(other => other.id !== item.id)
        lib.updatedAt = now()
        await save(data)
        return { deleted: true, id: item.id, name: item.name }
      }),
    }
  }
  const metrics = modelOperations('metrics')
  const relationships = modelOperations('relationships')
  const store = {
    filePath,
    createMetric: metrics.create,
    updateMetric: metrics.update,
    deleteMetric: metrics.delete,
    createRelationship: relationships.create,
    updateRelationship: relationships.update,
    deleteRelationship: relationships.delete,

    async read() {
      return clone(await load())
    },

    async getLibrary(libId) {
      return clone(findLibrary(await load(), libId))
    },

    async getTable(libId, tableId) {
      return clone(findTable(await load(), libId, tableId).table)
    },

    async getTableSource(libId, tableId, { includeExampleNames = false } = {}) {
      const data = await load()
      const { table } = findTable(data, libId, tableId)
      if (!table.connectionId) fail('数据表尚未关联数据库连接')
      if (!table.tableName) fail('数据表尚未填写物理表名')
      return {
        tableName: table.tableName, database: table.database, connection: clone(findConnection(data, table.connectionId)),
        ...(includeExampleNames ? { fieldsWithExamples: table.fields.filter(field => field.example?.trim()).map(field => field.name.toLowerCase()) } : {}),
      }
    },

    async search(query) {
      const data = await load()
      const needle = String(query ?? '').trim().toLowerCase()
      if (needle === '') return clone(data.libraries)
      return clone(data.libraries.filter((lib) => {
        const haystack = [
          lib.id, lib.name, lib.description, SCOPE_LABELS[lib.scope] ?? '',
          ...lib.metrics.flatMap(item => [item.id, ...Object.keys(MODEL_ASSETS.metrics.text).map(key => item[key]), item.status, ...item.aliases]),
          ...lib.relationships.flatMap(item => [item.id, ...Object.keys(MODEL_ASSETS.relationships.text).map(key => item[key]), item.cardinality, item.joinType]),
          ...lib.tables.flatMap(table => [
            table.id, table.name, table.tableName, table.database, table.description, ...table.tags, ...TABLE_KEYS.map(key => table[key]),
            ...table.fields.flatMap(field => [field.id, field.name, field.type, field.description, field.alias, field.aiName, field.example, field.enumMap, field.unit, field.semanticType]),
          ]),
          ...(lib.analysisRules || []).flatMap(rule => [rule.description, rule.content]),
          ...lib.sqlTemplates.flatMap(item => [item.id, item.name, item.code, item.description, item.question, item.approach, item.caveats, item.status, ...item.metricIds]),
          ...(lib.documents || []).flatMap(doc => [doc.name, doc.content]),
          ...(lib.recommendedQuestions || []).flatMap(q => [q.description, q.prompt]),
          lib.memory?.content || '',
        ]
        return haystack.some(text => String(text ?? '').toLowerCase().includes(needle))
      }))
    },

    createLibrary(input) {
      return locked(async () => {
        const fields = validateLibraryPatch(input ?? {})
        if (fields.name === undefined) fail('名称不能为空')
        const scope = fields.scope ?? 'user'
        const data = await load()
        assertUniqueLibrary(data, fields.name, scope)
        const stamp = now()
        const lib = {
          id: newId('lib'), scope, name: fields.name, description: fields.description ?? '',
          createdAt: stamp, updatedAt: stamp, tables: [],
          metrics: [], relationships: [], analysisRules: [], sqlTemplates: [], documents: [], recommendedQuestions: [],
          memory: { content: '', updatedAt: null },
        }
        data.libraries.push(lib)
        await save(data)
        return clone(lib)
      })
    },

    updateLibrary(libId, patch) {
      return locked(async () => {
        const fields = validateLibraryPatch(patch ?? {})
        const data = await load()
        const lib = findLibrary(data, libId)
        const next = { ...lib, ...fields }
        assertUniqueLibrary(data, next.name, next.scope, lib.id)
        Object.assign(lib, fields, { updatedAt: now() })
        await save(data)
        return clone(lib)
      })
    },

    deleteLibrary(libId) {
      return locked(async () => {
        const data = await load()
        const index = data.libraries.findIndex(item => item.id === libId)
        if (index < 0) throw new SemanticError('NOT_FOUND', `找不到语义库：${libId}`)
        const [removed] = data.libraries.splice(index, 1)
        await save(data)
        return { deleted: true, id: removed.id, name: removed.name }
      })
    },

    createTable(libId, input) {
      return locked(async () => {
        const fields = validateTablePatch(input ?? {})
        if (fields.name === undefined) fail('名称不能为空')
        const data = await load()
        const lib = findLibrary(data, libId)
        if (fields.connectionId !== undefined) assertKnownConnection(data, fields.connectionId)
        const table = addTable(lib, fields, now())
        await save(data)
        return clone(table)
      })
    },

    updateTable(libId, tableId, patch) {
      return locked(async () => {
        const fields = validateTablePatch(patch ?? {})
        const data = await load()
        const { lib, table } = findTable(data, libId, tableId)
        if (fields.tableName !== undefined) assertUniqueTable(lib, fields.tableName, table.id)
        if (fields.connectionId !== undefined) assertKnownConnection(data, fields.connectionId)
        const { fields: incomingFields, ...rest } = fields
        Object.assign(table, rest)
        if (incomingFields !== undefined) {
          const stamp = now()
          const existing = new Map(table.fields.map(field => [field.name.toLowerCase(), field]))
          const seen = new Set()
          const nextFields = incomingFields.map((field) => {
            if (field.name === undefined) fail('字段名不能为空')
            const key = field.name.toLowerCase()
            if (seen.has(key)) throw new SemanticError('DUPLICATE', `该数据表中已存在字段「${field.name}」`)
            seen.add(key)
            const prior = existing.get(key)
            return prior
              ? { ...prior, ...field, updatedAt: stamp }
              : newField(field, stamp)
          })
          const nextNames = new Set(nextFields.map(field => field.name))
          assertFieldsUnused(lib, table, table.fields.map(field => field.name).filter(name => !nextNames.has(name)))
          table.fields = nextFields
        }
        const stamp = now()
        table.updatedAt = stamp
        lib.updatedAt = stamp
        await save(data)
        return clone(table)
      })
    },

    deleteTable(libId, tableId) {
      return locked(async () => {
        const data = await load()
        const { lib, table } = findTable(data, libId, tableId)
        assertTableUnused(lib, table.id)
        const example = lib.sqlTemplates.find(item => item.scope === table.id)
        if (example) inUse('数据表', 'example', example.name)
        if (lib.analysisRules.some(item => item.scope === table.id)) {
          throw new SemanticError('IN_USE', '该数据表仍被分析规则引用，请先移除引用')
        }
        lib.tables = lib.tables.filter(item => item.id !== table.id)
        lib.updatedAt = now()
        await save(data)
        return { deleted: true, id: table.id, name: table.name }
      })
    },

    /** Merge into the latest table after DB I/O; only fill examples that are still empty. */
    appendTableColumns(libId, tableId, source, columns, examples = new Map()) {
      return locked(async () => {
        const data = await load()
        const { lib, table } = findTable(data, libId, tableId)
        const connection = data.connections.find(item => item.id === table.connectionId)
        if (!connection || table.tableName !== source.tableName || table.database !== source.database ||
            CONNECTION_SOURCE_KEYS.some(key => connection[key] !== source.connection[key])) {
          throw new SemanticError('SOURCE_CHANGED', '数据表的来源已更改，请重新读取字段')
        }
        const existing = new Map(table.fields.map(field => [field.name.toLowerCase(), field]))
        const seenColumns = new Set()
        const stamp = now()
        let skippedUnsupported = 0
        const fields = []
        let updatedExamples = false
        for (const { name, type, description } of columns) {
          const key = name.toLowerCase()
          if (!isImportableColumnName(name) || seenColumns.has(key)) {
            skippedUnsupported += 1
            continue
          }
          seenColumns.add(key)
          const example = cleanText(examples.get(name), '示例值', LIMITS.fieldExample)
          const field = existing.get(key)
          if (field) {
            if (example && !field.example?.trim()) {
              field.example = example
              field.updatedAt = stamp
              updatedExamples = true
            }
            continue
          }
          fields.push(newField({
            name, type: type.trim().slice(0, LIMITS.fieldType), description: description.trim().slice(0, LIMITS.fieldDescription), example,
          }, stamp))
        }
        if (fields.length > 0 || updatedExamples) {
          table.fields.push(...fields)
          table.updatedAt = stamp
          lib.updatedAt = stamp
          await save(data)
        }
        return { table: clone(table), skippedUnsupported }
      })
    },

    createField(libId, tableId, input) {
      return locked(async () => {
        const fields = validateFieldPatch(input ?? {})
        if (fields.name === undefined) fail('字段名不能为空')
        const data = await load()
        const { lib, table } = findTable(data, libId, tableId)
        assertUniqueField(table, fields.name)
        const stamp = now()
        const field = newField(fields, stamp)
        table.fields.push(field)
        table.updatedAt = stamp
        lib.updatedAt = stamp
        await save(data)
        return clone(field)
      })
    },

    updateField(libId, tableId, fieldId, patch) {
      return locked(async () => {
        const fields = validateFieldPatch(patch ?? {})
        const data = await load()
        const { lib, table } = findTable(data, libId, tableId)
        const field = findField(table, fieldId)
        if (fields.name !== undefined) assertUniqueField(table, fields.name, field.id)
        if (fields.name !== undefined && fields.name !== field.name) assertFieldsUnused(lib, table, [field.name])
        const stamp = now()
        Object.assign(field, fields, { updatedAt: stamp })
        table.updatedAt = stamp
        lib.updatedAt = stamp
        await save(data)
        return clone(field)
      })
    },

    deleteField(libId, tableId, fieldId) {
      return locked(async () => {
        const data = await load()
        const { lib, table } = findTable(data, libId, tableId)
        const field = findField(table, fieldId)
        assertFieldsUnused(lib, table, [field.name])
        table.fields = table.fields.filter(item => item.id !== field.id)
        const stamp = now()
        table.updatedAt = stamp
        lib.updatedAt = stamp
        await save(data)
        return { deleted: true, id: field.id, name: field.name }
      })
    },

    // ---- Analysis rules -------------------------------------------------
    createAnalysisRule(libId, input) {
      return locked(async () => {
        const fields = validateRulePatch(input)
        if (fields.description === undefined) fail('分析规则描述不能为空')
        if (fields.content === undefined) fail('分析规则内容不能为空')
        const data = await load()
        const lib = findLibrary(data, libId)
        assertKnownScope(lib, fields.scope)
        if (lib.analysisRules.length >= LIMITS.maxRules) fail('分析规则数量已达上限')
        const stamp = now()
        const rule = { id: newId('rule'), description: fields.description, content: fields.content, scope: fields.scope ?? 'all', createdAt: stamp, updatedAt: stamp }
        lib.analysisRules.push(rule)
        lib.updatedAt = stamp
        await save(data)
        return clone(rule)
      })
    },
    updateAnalysisRule(libId, ruleId, patch) {
      return locked(async () => {
        const fields = validateRulePatch(patch)
        const data = await load()
        const lib = findLibrary(data, libId)
        const rule = lib.analysisRules.find(item => item.id === ruleId)
        if (!rule) throw new SemanticError('NOT_FOUND', `找不到分析规则：${ruleId}`)
        assertKnownScope(lib, fields.scope)
        Object.assign(rule, fields, { updatedAt: now() })
        lib.updatedAt = now()
        await save(data)
        return clone(rule)
      })
    },
    deleteAnalysisRule(libId, ruleId) {
      return locked(async () => {
        const data = await load()
        const lib = findLibrary(data, libId)
        const rule = lib.analysisRules.find(item => item.id === ruleId)
        if (!rule) throw new SemanticError('NOT_FOUND', `找不到分析规则：${ruleId}`)
        lib.analysisRules = lib.analysisRules.filter(item => item.id !== ruleId)
        lib.updatedAt = now()
        await save(data)
        return { deleted: true, id: rule.id, description: rule.description }
      })
    },

    // ---- Analysis examples (retain SQL template API) --------------------
    createSqlTemplate(libId, input) {
      return locked(async () => {
        const fields = validateSqlTemplatePatch(input)
        if (fields.name === undefined) fail('分析案例名称不能为空')
        if (fields.code === undefined) fail('SQL代码不能为空')
        const data = await load()
        const lib = findLibrary(data, libId)
        assertKnownScope(lib, fields.scope)
        checkExampleMetrics(lib, fields.metricIds)
        if (lib.sqlTemplates.length >= LIMITS.maxSqlTemplates) fail('分析案例数量已达上限')
        const stamp = now()
        const template = { id: newId('sql'), scope: 'all', description: '', ...exampleDefaults(), ...fields, createdAt: stamp, updatedAt: stamp }
        lib.sqlTemplates.push(template)
        lib.updatedAt = stamp
        await save(data)
        return clone(template)
      })
    },
    updateSqlTemplate(libId, templateId, patch) {
      return locked(async () => {
        const fields = validateSqlTemplatePatch(patch)
        const data = await load()
        const lib = findLibrary(data, libId)
        const template = lib.sqlTemplates.find(item => item.id === templateId)
        if (!template) throw new SemanticError('NOT_FOUND', `找不到分析案例：${templateId}`)
        assertKnownScope(lib, fields.scope)
        checkExampleMetrics(lib, fields.metricIds)
        if (template.status === 'verified' && fields.status === undefined) {
          const changed = ['scope', 'code', 'description', ...Object.keys(EXAMPLE_TEXT)].some(key => Object.hasOwn(fields, key) && fields[key] !== template[key])
          const ids = fields.metricIds
          if (changed || (ids && (ids.length !== template.metricIds.length || ids.some(id => !template.metricIds.includes(id))))) fields.status = 'draft'
        }
        Object.assign(template, fields, { updatedAt: now() })
        lib.updatedAt = template.updatedAt
        await save(data)
        return clone(template)
      })
    },
    deleteSqlTemplate(libId, templateId) {
      return locked(async () => {
        const data = await load()
        const lib = findLibrary(data, libId)
        const template = lib.sqlTemplates.find(item => item.id === templateId)
        if (!template) throw new SemanticError('NOT_FOUND', `找不到分析案例：${templateId}`)
        lib.sqlTemplates = lib.sqlTemplates.filter(item => item.id !== templateId)
        lib.updatedAt = now()
        await save(data)
        return { deleted: true, id: template.id, name: template.name }
      })
    },

    // ---- Library memory -------------------------------------------------
    saveMemory(libId, content) {
      return locked(async () => {
        const text = cleanBody(content, '库记忆', LIMITS.memory)
        const data = await load()
        const lib = findLibrary(data, libId)
        const stamp = now()
        lib.memory = { content: text, updatedAt: stamp }
        lib.updatedAt = stamp
        await save(data)
        return clone(lib.memory)
      })
    },

    // ---- Knowledge documents -------------------------------------------
    createDocument(libId, input) {
      return locked(async () => {
        const fields = validateDocumentPatch(input)
        if (fields.name === undefined) fail('文档名称不能为空')
        const data = await load()
        const lib = findLibrary(data, libId)
        if (lib.documents.length >= LIMITS.maxDocuments) fail('知识文档数量已达上限')
        const stamp = now()
        const doc = { id: newId('doc'), name: fields.name, content: fields.content ?? '', size: Buffer.byteLength(fields.content ?? '', 'utf8'), createdAt: stamp, updatedAt: stamp }
        lib.documents.push(doc)
        lib.updatedAt = stamp
        await save(data)
        return clone(doc)
      })
    },
    updateDocument(libId, docId, patch) {
      return locked(async () => {
        const fields = validateDocumentPatch(patch)
        const data = await load()
        const lib = findLibrary(data, libId)
        const doc = lib.documents.find(item => item.id === docId)
        if (!doc) throw new SemanticError('NOT_FOUND', `找不到知识文档：${docId}`)
        Object.assign(doc, fields, { updatedAt: now() })
        if (fields.content !== undefined) doc.size = Buffer.byteLength(fields.content, 'utf8')
        lib.updatedAt = now()
        await save(data)
        return clone(doc)
      })
    },
    deleteDocument(libId, docId) {
      return locked(async () => {
        const data = await load()
        const lib = findLibrary(data, libId)
        const doc = lib.documents.find(item => item.id === docId)
        if (!doc) throw new SemanticError('NOT_FOUND', `找不到知识文档：${docId}`)
        lib.documents = lib.documents.filter(item => item.id !== docId)
        lib.updatedAt = now()
        await save(data)
        return { deleted: true, id: doc.id, name: doc.name }
      })
    },

    // ---- Recommended questions -----------------------------------------
    createRecommendedQuestion(libId, input) {
      return locked(async () => {
        const fields = validateQuestionPatch(input)
        if (fields.description === undefined) fail('推荐问题描述不能为空')
        if (fields.prompt === undefined) fail('推荐问题内容不能为空')
        const data = await load()
        const lib = findLibrary(data, libId)
        if (lib.recommendedQuestions.length >= MAX_RECOMMENDED_QUESTIONS) fail(`推荐问题录入上限为 ${MAX_RECOMMENDED_QUESTIONS} 个`)
        const stamp = now()
        const question = { id: newId('q'), description: fields.description, prompt: fields.prompt, createdAt: stamp, updatedAt: stamp }
        lib.recommendedQuestions.push(question)
        lib.updatedAt = stamp
        await save(data)
        return clone(question)
      })
    },
    updateRecommendedQuestion(libId, questionId, patch) {
      return locked(async () => {
        const fields = validateQuestionPatch(patch)
        const data = await load()
        const lib = findLibrary(data, libId)
        const question = lib.recommendedQuestions.find(item => item.id === questionId)
        if (!question) throw new SemanticError('NOT_FOUND', `找不到推荐问题：${questionId}`)
        Object.assign(question, fields, { updatedAt: now() })
        lib.updatedAt = now()
        await save(data)
        return clone(question)
      })
    },
    deleteRecommendedQuestion(libId, questionId) {
      return locked(async () => {
        const data = await load()
        const lib = findLibrary(data, libId)
        const question = lib.recommendedQuestions.find(item => item.id === questionId)
        if (!question) throw new SemanticError('NOT_FOUND', `找不到推荐问题：${questionId}`)
        lib.recommendedQuestions = lib.recommendedQuestions.filter(item => item.id !== questionId)
        lib.updatedAt = now()
        await save(data)
        return { deleted: true, id: question.id, description: question.description }
      })
    },

    // ---- Move or copy a table to another library ------------------------
    moveTable(libId, tableId, targetLibraryId, keepOriginal = false) {
      return locked(async () => {
        if (typeof keepOriginal !== 'boolean') fail('是否保留原资产必须是布尔值')
        const data = await load()
        const { lib, table } = findTable(data, libId, tableId)
        const target = findLibrary(data, targetLibraryId)
        if (keepOriginal && target.id === lib.id) fail('保留原资产时目标语义库不能是当前语义库')
        if (target.id === lib.id) return { table: clone(table), targetLibraryId: lib.id, targetLibraryName: lib.name, copied: false }
        if (!keepOriginal) {
          const linked = lib.sqlTemplates.find(item => item.scope === table.id && item.metricIds.length)
          if (linked) inUse('待移动数据表', 'example', linked.name)
          assertTableUnused(lib, table.id)
        }
        assertUniqueTable(target, table.tableName)
        const stamp = now()
        let moved
        if (keepOriginal) {
          moved = clone(table)
          moved.id = newId('tbl')
          moved.createdAt = stamp
          moved.updatedAt = stamp
          moved.fields = moved.fields.map(field => ({ ...field, id: newId('fld'), createdAt: stamp, updatedAt: stamp }))
          target.tables.push(moved)
        } else {
          for (const [key, limit] of [['analysisRules', LIMITS.maxRules], ['sqlTemplates', LIMITS.maxSqlTemplates]]) {
            const scoped = lib[key].filter(item => item.scope === table.id)
            if (target[key].length + scoped.length > limit) throw new SemanticError('IN_USE', '目标语义库没有足够空间容纳该表引用的分析规则或分析案例')
            lib[key] = lib[key].filter(item => item.scope !== table.id)
            target[key].push(...scoped.map(item => ({ ...item, updatedAt: stamp })))
          }
          lib.tables = lib.tables.filter(item => item.id !== table.id)
          lib.updatedAt = stamp
          table.updatedAt = stamp
          target.tables.push(table)
          moved = table
        }
        target.updatedAt = stamp
        await save(data)
        return { table: clone(moved), targetLibraryId: target.id, targetLibraryName: target.name, copied: keepOriginal }
      })
    },

    /** Database connection metadata; secrets live in the DSH credential store, never here. */
    listConnections() {
      return locked(async () => {
        const data = await load()
        return clone(data.connections)
      })
    },

    getConnection(connectionId) {
      return locked(async () => clone(findConnection(await load(), connectionId)))
    },

    createConnection(input) {
      return locked(async () => {
        const fields = validateConnectionCreate(input ?? {})
        const data = await load()
        assertUniqueConnection(data, fields.name)
        const connection = makeConnection(fields, now())
        data.connections.push(connection)
        await save(data)
        return clone(connection)
      })
    },

    // Internal only: publish the completed snapshot and all its semantic tables together.
    registerFileImport(libId, { name, filePath, sourceFile, tables }) {
      return locked(async () => {
        const data = await load()
        const lib = findLibrary(data, libId)
        const fields = validateConnectionCreate({ kind: 'sqlite', name, filePath })
        assertUniqueConnection(data, fields.name)
        const stamp = now()
        const connection = { ...makeConnection(fields, stamp), sourceFile }
        const summaries = tables.map(({ rowCount, ...input }) => {
          const metadata = validateTablePatch({ ...input, connectionId: connection.id })
          const table = addTable(lib, metadata, stamp)
          return { id: table.id, name: table.name, tableName: table.tableName, rowCount }
        })
        data.connections.push(connection)
        await save(data)
        return { connection: clone(connection), tables: summaries, libraryId: lib.id }
      })
    },

    updateConnection(connectionId, patch) {
      return locked(async () => {
        const data = await load()
        const connection = findConnection(data, connectionId)
        if (connection.sourceFile && Object.keys(patch ?? {}).some(key => !['name', 'description'].includes(key))) {
          fail('不能修改文件快照的连接配置，请重新导入原文件')
        }
        const fields = validateConnectionPatch(patch ?? {}, connection.kind)
        const changesProvider = fields.provider !== undefined && (fields.provider || undefined) !== connection.provider
        if (changesProvider && fields.ssl === undefined && isCloudConnectionProvider(fields.provider)) fields.ssl = true
        const next = { ...connection, ...fields }
        assertConnectionKindComplete(next)
        if (fields.name !== undefined) assertUniqueConnection(data, next.name, connection.id)
        // Connection-relevant edits invalidate the previous test result.
        const testFields = CONNECTION_SOURCE_KEYS.filter(key => key !== 'id' && key !== 'provider')
        if (changesProvider || testFields.some(key => Object.hasOwn(fields, key))) {
          Object.assign(connection, { lastTestStatus: null, lastTestMessage: '', lastTestedAt: null })
        }
        Object.assign(connection, fields, { updatedAt: now() })
        if (connection.kind === 'databricks') connection.user = ''
        if (connection.provider === '') delete connection.provider
        await save(data)
        return clone(connection)
      })
    },

    deleteConnection(connectionId) {
      return locked(async () => {
        const data = await load()
        const connection = findConnection(data, connectionId)
        const usedBy = []
        for (const lib of data.libraries) {
          for (const table of lib.tables) {
            if (table.connectionId === connection.id) usedBy.push({ libraryId: lib.id, libraryName: lib.name, tableId: table.id, tableName: table.name })
          }
        }
        if (usedBy.length > 0) {
          throw new SemanticError('IN_USE', `连接「${connection.name}」正被 ${usedBy.length} 张数据表使用，请先解除这些数据表的关联`)
        }
        data.connections = data.connections.filter(item => item.id !== connection.id)
        await save(data)
        return { deleted: true, id: connection.id, name: connection.name }
      })
    },

    recordConnectionTest(connectionId, status, message) {
      return locked(async () => {
        const data = await load()
        const connection = findConnection(data, connectionId)
        connection.lastTestStatus = status
        connection.lastTestMessage = cleanText(message ?? '', '测试结果', 500)
        connection.lastTestedAt = now()
        await save(data)
        return clone(connection)
      })
    },
  }

  return store
}

/** Compact display rows with computed scores for UI and tools. */
export function summarize(lib) {
  return {
    id: lib.id, scope: lib.scope, name: lib.name, description: lib.description,
    createdAt: lib.createdAt, updatedAt: lib.updatedAt,
    metricCount: (lib.metrics || []).length, relationshipCount: (lib.relationships || []).length,
    ruleCount: (lib.analysisRules || []).length, sqlTemplateCount: (lib.sqlTemplates || []).length,
    documentCount: (lib.documents || []).length, questionCount: (lib.recommendedQuestions || []).length,
    hasMemory: Boolean(lib.memory && lib.memory.content && lib.memory.content.trim() !== ''),
    tables: lib.tables.map(table => ({
      id: table.id, name: table.name, tableName: table.tableName, database: table.database,
      description: table.description, tags: table.tags, connectionId: table.connectionId || '', fieldCount: table.fields.length,
      timeGranularity: table.timeGranularity || '', tableScope: table.tableScope || '',
      ...tableAnnotations(table),
      qualityScore: qualityScore(table), updatedAt: table.updatedAt,
    })),
  }
}
