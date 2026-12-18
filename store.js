/**
 * Semantic-layer domain store.
 *
 * Library -> table -> field is the whole model. Everything lives in one JSON
 * file under DSH_HOME; writes are serialised, written to a sibling temp file
 * and renamed into place, so readers see either the previous or the next
 * complete snapshot. HTTP routes and agent tools both call these methods.
 */
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

export const SCOPES = ['user']
export const SCOPE_LABELS = { user: '我的' }
export const CONNECTION_KINDS = ['mysql', 'postgres', 'sqlite']
export const DEFAULT_PORTS = { mysql: 3306, postgres: 5432 }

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
  fieldExample: 500,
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

export function normalizeTags(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail('标签必须是文本列表')
  const seen = new Set()
  const tags = []
  for (const raw of value) {
    if (typeof raw !== 'string') fail('标签必须是文本')
    const tag = raw.trim()
    if (tag === '') continue
    if (tag.length > LIMITS.tagLength) fail(`单个标签不能超过 ${LIMITS.tagLength} 个字符`)
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
  }
  if (tags.length > LIMITS.tags) fail(`标签不能超过 ${LIMITS.tags} 个`)
  return tags
}

export function validateScope(value) {
  if (value !== 'user') fail('语义库范围仅支持「我的」')
  return 'user'
}

const LIBRARY_KEYS = ['name', 'description', 'scope']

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
  rejectUnknown(patch, ['name', 'tableName', 'database', 'description', 'tags', 'fields', 'connectionId'])
  const out = {}
  if (patch.connectionId !== undefined) out.connectionId = cleanText(patch.connectionId, '所属连接', 80)
  if (patch.name !== undefined) out.name = cleanText(patch.name, '名称', LIMITS.tableNameLabel, true)
  if (patch.tableName !== undefined) out.tableName = cleanText(patch.tableName, '表名', LIMITS.tableName)
  if (patch.database !== undefined) out.database = cleanText(patch.database, '库名', LIMITS.database)
  if (patch.description !== undefined) out.description = cleanText(patch.description, '描述', LIMITS.tableDescription)
  if (patch.tags !== undefined) out.tags = normalizeTags(patch.tags)
  if (patch.fields !== undefined) {
    if (!Array.isArray(patch.fields)) fail('字段必须是列表')
    if (patch.fields.length > 300) fail('单张表不能超过 300 个字段')
    out.fields = patch.fields.map((field, index) => validateFieldPatch(field, `第 ${index + 1} 个字段`))
  }
  return out
}

export function validateFieldPatch(patch, prefix = '') {
  assertObject(patch, `${prefix}字段修改`)
  rejectUnknown(patch, ['name', 'type', 'description', 'alias', 'example'])
  const label = (name) => (prefix ? `${prefix}的${name}` : name)
  const out = {}
  if (patch.name !== undefined) {
    const name = cleanText(patch.name, label('字段名'), LIMITS.fieldName, true)
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail(`${label('字段名')}只能由字母、数字和下划线组成，且不能以数字开头`)
    out.name = name
  }
  if (patch.type !== undefined) out.type = cleanText(patch.type, label('类型'), LIMITS.fieldType)
  if (patch.description !== undefined) out.description = cleanText(patch.description, label('描述'), LIMITS.fieldDescription)
  if (patch.alias !== undefined) out.alias = cleanText(patch.alias, label('别名'), LIMITS.fieldAlias)
  if (patch.example !== undefined) out.example = cleanText(patch.example, label('示例值'), LIMITS.fieldExample)
  return out
}

function cleanConnectionFields(patch, existingKind) {
  assertObject(patch, '数据库连接修改')
  rejectUnknown(patch, ['name', 'description', 'kind', 'host', 'port', 'user', 'database', 'filePath', 'ssl', 'hasPassword'])
  const out = {}
  if (patch.kind !== undefined) {
    if (!CONNECTION_KINDS.includes(patch.kind)) fail(`数据库类型必须是 ${CONNECTION_KINDS.join(' / ')} 之一`)
    if (existingKind !== undefined && patch.kind !== existingKind) fail('不能修改数据库连接类型，请新建一个连接')
    out.kind = patch.kind
  }
  if (patch.name !== undefined) out.name = cleanText(patch.name, '连接名称', LIMITS.connectionName, true)
  if (patch.description !== undefined) out.description = cleanText(patch.description, '连接描述', LIMITS.connectionDescription)
  if (patch.host !== undefined) out.host = cleanText(patch.host, '主机地址', LIMITS.connectionHost)
  if (patch.user !== undefined) out.user = cleanText(patch.user, '用户名', LIMITS.connectionUser)
  if (patch.database !== undefined) out.database = cleanText(patch.database, '数据库名', LIMITS.connectionDatabase)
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
  } else if (connection.kind === 'mysql' || connection.kind === 'postgres') {
    if (connection.host === undefined || connection.host === '') fail('数据库连接需要填写主机地址')
    if (connection.user === undefined || connection.user === '') fail('数据库连接需要填写用户名')
    if (connection.database === undefined || connection.database === '') fail('数据库连接需要填写数据库名')
    if (!connection.port) connection.port = DEFAULT_PORTS[connection.kind]
  }
}

/** Validate the metadata of a new connection. Password handling belongs to the connection service. */
export function validateConnectionCreate(patch) {
  const out = cleanConnectionFields(patch, undefined)
  if (out.kind === undefined) fail('需要选择数据库类型')
  if (out.name === undefined) fail('连接名称不能为空')
  const connection = {
    kind: out.kind, name: out.name, description: out.description ?? '',
    host: '', port: null, user: '', database: '', filePath: '', ssl: false,
    ...out,
  }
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
  }[kind]
}

/** Annotation completeness, 0–10, rounded to one decimal. */
export function qualityScore(table) {
  const fields = Array.isArray(table?.fields) ? table.fields : []
  let score = 0
  if ((table?.tableName ?? '').trim() !== '') score += 0.5
  if ((table?.database ?? '').trim() !== '') score += 0.5
  if ((table?.description ?? '').trim() !== '') score += 2.5
  if (Array.isArray(table?.tags) && table.tags.length > 0) score += 1
  if (fields.length > 0) {
    const documented = fields.filter(field => (field?.description ?? '').trim() !== '').length
    score += 4.5 * (documented / fields.length)
    if (fields.some(field => (field?.alias ?? '').trim() !== '' || (field?.example ?? '').trim() !== '')) score += 1
  }
  return Math.min(10, Math.round(score * 10) / 10)
}

function clone(value) {
  return structuredClone(value)
}

function emptyEnvelope() {
  return { version: 1, libraries: [], connections: [] }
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
    for (const table of lib.tables) {
      if (table && typeof table === 'object' && typeof table.connectionId !== 'string') table.connectionId = ''
    }
  }
  if (data.connections === undefined) data.connections = []
  if (!Array.isArray(data.connections)) throw new SemanticError('CORRUPT', '语义知识文件中的数据库连接列表格式无效')
  for (const connection of data.connections) {
    if (connection === null || typeof connection !== 'object' || typeof connection.id !== 'string' || !CONNECTION_KINDS.includes(connection.kind)) {
      throw new SemanticError('CORRUPT', '语义知识文件包含无法识别的数据库连接记录')
    }
  }
  return data
}

/** Produce the Markdown an agent can paste into context. */
export function exportMarkdown(lib) {
  const lines = [`# ${lib.name}`, '']
  lines.push(lib.description.trim() === '' ? '_暂无简介_' : lib.description.trim(), '')
  if (lib.tables.length === 0) {
    lines.push('_尚未沉淀数据表_')
    return lines.join('\n')
  }
  for (const table of lib.tables) {
    lines.push(`## ${table.name}`, '')
    lines.push(`- 表名：${table.tableName === '' ? '（未填写）' : `\`${table.tableName}\``}`)
    lines.push(`- 库名：${table.database === '' ? '（未填写）' : `\`${table.database}\``}`)
    lines.push(`- 描述：${table.description === '' ? '（未填写）' : table.description}`)
    lines.push(`- 标签：${table.tags.length === 0 ? '（未填写）' : table.tags.join('、')}`)
    lines.push(`- 数据库连接：${table.connectionName || (table.connectionId ? `\`${table.connectionId}\`` : '（未关联）')}`)
    lines.push(`- 质量分：${qualityScore(table).toFixed(1)} / 10（标注完整度）`)
    lines.push('')
    if (table.fields.length === 0) {
      lines.push('_尚未添加字段_', '')
      continue
    }
    lines.push('| 字段 | 类型 | 业务含义 | 别名 | 示例值 |', '| --- | --- | --- | --- | --- |')
    const cell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ') || '—'
    for (const field of table.fields) {
      lines.push(`| \`${field.name}\` | ${cell(field.type)} | ${cell(field.description)} | ${cell(field.alias)} | ${cell(field.example)} |`)
    }
    lines.push('')
  }
  return lines.join('\n').trimEnd()
}

export function createStore(filePath) {
  let queue = Promise.resolve()

  const locked = (task) => {
    const run = queue.then(task, task)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  async function load() {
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

  const store = {
    filePath,

    async read() {
      return clone(await load())
    },

    async getLibrary(libId) {
      return clone(findLibrary(await load(), libId))
    },

    async getTable(libId, tableId) {
      return clone(findTable(await load(), libId, tableId).table)
    },

    async search(query) {
      const data = await load()
      const needle = String(query ?? '').trim().toLowerCase()
      if (needle === '') return clone(data.libraries)
      return clone(data.libraries.filter((lib) => {
        const haystack = [
          lib.name, lib.description, SCOPE_LABELS[lib.scope] ?? '',
          ...lib.tables.flatMap(table => [
            table.name, table.tableName, table.database, table.description, ...table.tags,
            ...table.fields.flatMap(field => [field.name, field.type, field.description, field.alias, field.example]),
          ]),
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
        const tableName = fields.tableName ?? ''
        assertUniqueTable(lib, tableName)
        if (fields.connectionId !== undefined) assertKnownConnection(data, fields.connectionId)
        const stamp = now()
        const table = {
          id: newId('tbl'), name: fields.name, tableName, database: fields.database ?? '',
          description: fields.description ?? '', tags: fields.tags ?? [], connectionId: fields.connectionId ?? '',
          fields: (fields.fields ?? []).map(field => {
            if (field.name === undefined) fail('字段名不能为空')
            return { id: newId('fld'), name: field.name, type: field.type ?? '', description: field.description ?? '', alias: field.alias ?? '', example: field.example ?? '', createdAt: stamp, updatedAt: stamp }
          }),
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
          table.fields = incomingFields.map((field) => {
            if (field.name === undefined) fail('字段名不能为空')
            const key = field.name.toLowerCase()
            if (seen.has(key)) throw new SemanticError('DUPLICATE', `该数据表中已存在字段「${field.name}」`)
            seen.add(key)
            const prior = existing.get(key)
            return prior
              ? { ...prior, ...field, updatedAt: stamp }
              : { id: newId('fld'), name: field.name, type: field.type ?? '', description: field.description ?? '', alias: field.alias ?? '', example: field.example ?? '', createdAt: stamp, updatedAt: stamp }
          })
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
        lib.tables = lib.tables.filter(item => item.id !== table.id)
        lib.updatedAt = now()
        await save(data)
        return { deleted: true, id: table.id, name: table.name }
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
        const field = {
          id: newId('fld'), name: fields.name, type: fields.type ?? '', description: fields.description ?? '',
          alias: fields.alias ?? '', example: fields.example ?? '', createdAt: stamp, updatedAt: stamp,
        }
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
        table.fields = table.fields.filter(item => item.id !== field.id)
        const stamp = now()
        table.updatedAt = stamp
        lib.updatedAt = stamp
        await save(data)
        return { deleted: true, id: field.id, name: field.name }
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
        const stamp = now()
        const connection = {
          id: 'conn-' + randomBytes(6).toString('hex'),
          name: fields.name, kind: fields.kind, description: fields.description,
          host: fields.host, port: fields.port, user: fields.user, database: fields.database,
          filePath: fields.filePath, ssl: fields.ssl, hasPassword: Boolean(fields.hasPassword),
          lastTestStatus: null, lastTestMessage: '', lastTestedAt: null,
          createdAt: stamp, updatedAt: stamp,
        }
        data.connections.push(connection)
        await save(data)
        return clone(connection)
      })
    },

    updateConnection(connectionId, patch) {
      return locked(async () => {
        const data = await load()
        const connection = findConnection(data, connectionId)
        const fields = validateConnectionPatch(patch ?? {}, connection.kind)
        const next = { ...connection, ...fields }
        assertConnectionKindComplete(next)
        if (fields.name !== undefined) assertUniqueConnection(data, next.name, connection.id)
        // Connection-relevant edits invalidate the previous test result.
        const testFields = ['kind', 'host', 'port', 'user', 'database', 'filePath', 'ssl']
        if (testFields.some(key => Object.hasOwn(fields, key))) {
          Object.assign(connection, { lastTestStatus: null, lastTestMessage: '', lastTestedAt: null })
        }
        Object.assign(connection, fields, { updatedAt: now() })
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
    tables: lib.tables.map(table => ({
      id: table.id, name: table.name, tableName: table.tableName, database: table.database,
      description: table.description, tags: table.tags, connectionId: table.connectionId || '', fieldCount: table.fields.length,
      qualityScore: qualityScore(table), updatedAt: table.updatedAt,
    })),
  }
}
