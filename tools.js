/**
 * Model-facing semantic-layer tools. They share the store (and therefore the
 * JSON file) with the page, so anything an agent records in a conversation is
 * immediately visible under 语义层, and anything a user annotates is readable
 * by the next agent turn.
 */
import { SemanticError, exportMarkdown, qualityScore, summarize } from './store.js'

const textOutput = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: true,
  },
  render(_args, value) {
    return [{ type: 'text', text: String(value?.text ?? JSON.stringify(value)) }]
  },
}

function toolError(error) {
  if (error instanceof SemanticError) {
    const detail = typeof error.detail === 'string' && error.detail !== '' ? `（${error.detail}）` : ''
    return new Error(`${error.code}: ${error.message}${detail}`)
  }
  return error
}

function resolveConnection(connections, ref) {
  const key = String(ref ?? '').trim()
  if (key === '') throw new SemanticError('INVALID_INPUT', '需要数据库连接 id 或名称')
  const byId = connections.find(connection => connection.id === key)
  if (byId) return byId
  const matches = connections.filter(connection => connection.name.toLowerCase() === key.toLowerCase())
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) throw new SemanticError('INVALID_INPUT', `存在多个同名数据库连接「${key}」，请改用 id：${matches.map(c => c.id).join('、')}`)
  throw new SemanticError('NOT_FOUND', `找不到数据库连接「${key}」，请先用 semantic_list_connections 查看`)
}

function decorateLibrary(lib, connections) {
  return {
    ...lib,
    tables: lib.tables.map((table) => {
      const connection = connections?.find(item => item.id === table.connectionId)
      return { ...table, connectionName: connection?.name || '', connectionKind: connection?.kind || '' }
    }),
  }
}

function formatCell(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'string') return value
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function formatQueryText(result, maxRows = 80) {
  const lines = [`连接：${result.connection.name}（${result.connection.kind}）`, `返回 ${result.rowCount} 行，耗时 ${result.durationMs} ms${result.truncated ? `，已截断到 ${result.limit} 行` : ''}`]
  if (result.columns.length === 0) return lines.join('\n')
  lines.push(result.columns.join('\t'))
  const shown = result.rows.slice(0, maxRows)
  for (const row of shown) lines.push(row.map(cell => formatCell(cell).replace(/[\t\r\n]+/g, ' ')).join('\t'))
  if (result.rows.length > shown.length || result.truncated) lines.push(`… 仅展示前 ${shown.length} 行，完整结果见 data.rows`)
  return lines.join('\n')
}

function resolveLibrary(data, ref) {
  const key = String(ref ?? '').trim()
  if (key === '') throw new SemanticError('INVALID_INPUT', '需要语义库 id 或名称')
  const byId = data.libraries.find(lib => lib.id === key)
  if (byId) return byId
  const matches = data.libraries.filter(lib => lib.name.toLowerCase() === key.toLowerCase())
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) {
    throw new SemanticError('INVALID_INPUT', `存在多个同名语义库「${key}」，请改用 id：${matches.map(lib => lib.id).join('、')}`)
  }
  throw new SemanticError('NOT_FOUND', `找不到语义库「${key}」，请先用 semantic_list_libraries 查看已有语义库`)
}

function resolveTable(lib, ref) {
  const key = String(ref ?? '').trim()
  if (key === '') throw new SemanticError('INVALID_INPUT', '需要数据表 id、表名或名称')
  const byId = lib.tables.find(table => table.id === key)
  if (byId) return byId
  const matches = lib.tables.filter(table => table.tableName.toLowerCase() === key.toLowerCase() || table.name.toLowerCase() === key.toLowerCase())
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) {
    throw new SemanticError('INVALID_INPUT', `「${lib.name}」中有多个匹配「${key}」的数据表，请改用 id：${matches.map(table => table.id).join('、')}`)
  }
  throw new SemanticError('NOT_FOUND', `语义库「${lib.name}」中找不到数据表「${key}」，请先用 semantic_get_library 查看`)
}

function pickDefined(args, keys) {
  const out = {}
  for (const key of keys) if (args[key] !== undefined) out[key] = args[key]
  return out
}

/** Build the five tool definitions bound to one store. */
export function createSemanticTools(store, connections = null) {
  return [
    {
      name: 'semantic_list_libraries',
      description: '列出语义层中已沉淀的语义库（可用 query 按名称、描述、表、字段、标签搜索），返回每个语义库的 id、范围、简介和表数量。需要业务口径、指标含义或表结构前先查看。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '可选关键词；不传列出全部。' },
        },
      },
      output: textOutput,
      async execute(args, exec) {
        try {
          const query = typeof args?.query === 'string' ? args.query : ''
          const libraries = await store.search(query)
          const rows = libraries.map(lib => ({
            id: lib.id, scope: lib.scope, name: lib.name, description: lib.description,
            tableCount: lib.tables.length, updatedAt: lib.updatedAt,
          }))
          const lines = rows.length === 0
            ? ['语义层中还没有匹配的语义库。']
            : [`共 ${rows.length} 个语义库：`, ...rows.map(lib => `- ${lib.name}（${lib.id}，${lib.tableCount} 张表）：${lib.description === '' ? '暂无简介' : lib.description}`)]
          const connectionList = connections ? await connections.listConnections() : []
          if (connectionList.length > 0) lines.push('', `已配置 ${connectionList.length} 个数据库连接：${connectionList.map(item => `${item.name}（${item.id}，${item.kind}）`).join('；')}`)
          return { text: lines.join('\n'), data: { libraries: rows, connections: connectionList.map(item => ({ id: item.id, name: item.name, kind: item.kind })) } }
        } catch (error) { throw toolError(error) }
      },
      isConcurrencySafe: () => true,
      presentCall: args => ({ card: 'generic', title: args?.query ? `搜索语义库：${args.query}` : '查看语义库列表', kind: 'search' }),
    },
    {
      name: 'semantic_get_library',
      description: '读取一个语义库的完整语义上下文（Markdown）：简介、每张表的表名/库名/描述/标签/质量分，以及每个字段的类型、业务含义、别名和示例值。回答业务口径或编写 SQL 前用它确认定义；可用语义库 id 或唯一名称指定。',
      parameters: {
        type: 'object',
        properties: {
          library: { type: 'string', description: '语义库 id 或名称。' },
        },
        required: ['library'],
      },
      output: textOutput,
      async execute(args, exec) {
        try {
          const data = await store.read()
          const all = data.connections || []
          const connectionList = connections ? await connections.listConnections() : all
          const lib = decorateLibrary(resolveLibrary(data, args?.library), connectionList)
          const markdown = exportMarkdown(lib)
          return { text: markdown, data: { library: summarize(lib), markdown } }
        } catch (error) { throw toolError(error) }
      },
      isConcurrencySafe: () => true,
      presentCall: args => ({ card: 'generic', title: `读取语义库：${args?.library ?? ''}`, kind: 'read' }),
    },
    {
      name: 'semantic_save_library',
      description: '新建或更新一个语义库。不传 id 时用 name 新建；传 id 时更新该语义库的 name 或 description。用户确认要保持的业务定义、黑话、指标口径可以沉淀到语义库简介中。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '已有语义库 id；更新时传。' },
          name: { type: 'string', description: '语义库名称；新建时必填。' },
          description: { type: 'string', description: '语义库简介：用途、业务黑话、别名、口径约定等。' },
        },
      },
      output: textOutput,
      async execute(args, exec) {
        try {
          const patch = pickDefined(args ?? {}, ['name', 'description'])
          let lib
          let created = false
          if (typeof args?.id === 'string' && args.id.trim() !== '') {
            if (!args.id.trim().startsWith('lib_')) {
              throw new SemanticError('INVALID_INPUT', 'id 必须是 semantic_list_libraries 返回的语义库 id；新建请不要传 id')
            }
            lib = await store.updateLibrary(args.id.trim(), patch)
          } else {
            if (args?.name === undefined) throw new SemanticError('INVALID_INPUT', '新建语义库需要 name；更新已有语义库需要 id')
            lib = await store.createLibrary(patch)
            created = true
          }
          const view = summarize(lib)
          return {
            text: `${created ? '已新建' : '已更新'}语义库「${view.name}」（${view.id}）。\n${JSON.stringify({ library: view })}`,
            data: { created, library: view },
          }
        } catch (error) { throw toolError(error) }
      },
      presentCall: args => ({ card: 'generic', title: `${args?.id ? '更新' : '新建'}语义库${args?.name ? `：${args.name}` : ''}`, kind: 'edit' }),
    },
    {
      name: 'semantic_upsert_table',
      description: '在语义库中新建或更新一张数据表的语义：中文名称、物理表名、库名、业务描述、标签，以及执行 SQL 时使用的数据库连接（connection）。传 id 按 id 更新；不传 id 时按 tableName 或 name 匹配已有表并更新，否则新建。更新时只改传入的字段，tags 传入会整体替换。先用 semantic_list_connections 查看连接；新建后可用 semantic_upsert_field 补字段业务含义。',
      parameters: {
        type: 'object',
        properties: {
          library: { type: 'string', description: '所属语义库 id 或唯一名称。' },
          id: { type: 'string', description: '已有数据表 id；更新时传。' },
          name: { type: 'string', description: '展示名称；新建时必填。' },
          tableName: { type: 'string', description: '物理表名，如 dwd_order_detail。' },
          database: { type: 'string', description: '库名，如 dwd。' },
          description: { type: 'string', description: '这张表存什么、粒度如何、怎么用。' },
          tags: { type: 'array', items: { type: 'string' }, description: '标签列表，例如 ["dola", "订单"]。' },
          connection: { type: 'string', description: '可选：注册到的数据库连接 id 或名称；传空字符串解除关联。传 connection 后即可用该连接对这个语义库执行 semantic_query。' },
        },
        required: ['library'],
      },
      output: textOutput,
      async execute(args, exec) {
        try {
          if (typeof args?.library !== 'string' || args.library.trim() === '') throw new SemanticError('INVALID_INPUT', '需要 library')
          const lib = resolveLibrary(await store.read(), args.library)
          const patch = pickDefined(args, ['name', 'tableName', 'database', 'description', 'tags'])
          if (args.connection !== undefined) {
            if (!connections) throw new SemanticError('INTERNAL', '数据库连接服务未启用')
            if (args.connection === null || String(args.connection).trim() === '') patch.connectionId = ''
            else {
              const chosen = resolveConnection(await connections.listConnections(), args.connection)
              patch.connectionId = chosen.id
            }
          }
          let existing
          if (typeof args.id === 'string' && args.id.trim() !== '') existing = resolveTable(lib, args.id)
          else if (typeof args.tableName === 'string' && args.tableName.trim() !== '') existing = lib.tables.find(t => t.tableName.toLowerCase() === args.tableName.trim().toLowerCase())
          else if (typeof args.name === 'string' && args.name.trim() !== '') existing = lib.tables.find(t => t.name.toLowerCase() === args.name.trim().toLowerCase())

          let table
          let created = false
          if (existing) {
            table = await store.updateTable(lib.id, existing.id, patch)
          } else {
            if (args?.name === undefined) throw new SemanticError('INVALID_INPUT', '新建数据表需要 name')
            table = await store.createTable(lib.id, patch)
            created = true
          }
          const connectionList = connections ? await connections.listConnections() : []
          const connectionName = table.connectionId ? (connectionList.find(item => item.id === table.connectionId)?.name || table.connectionId) : ''
          const info = { id: table.id, name: table.name, tableName: table.tableName, database: table.database, description: table.description, tags: table.tags, connectionId: table.connectionId || '', connectionName, fieldCount: table.fields.length, qualityScore: qualityScore(table) }
          return {
            text: `${created ? '已新建' : '已更新'}数据表「${table.name}」（${table.id}，表名 ${table.tableName || '未填写'}，${table.fields.length} 个字段，质量分 ${qualityScore(table).toFixed(1)}，数据库连接：${connectionName || '未关联'}）。`,
            data: { created, libraryId: lib.id, table: info },
          }
        } catch (error) { throw toolError(error) }
      },
      presentCall: args => ({ card: 'generic', title: `${args?.id ? '更新' : '沉淀'}数据表${args?.name ? `：${args.name}` : args?.tableName ? `：${args.tableName}` : ''}`, kind: 'edit' }),
    },
    {
      name: 'semantic_upsert_field',
      description: '为数据表中的字段沉淀业务语义：字段名、类型、业务含义描述、别名/黑话和示例值。传 id 或同名字段时更新，否则新增。只改传入的字段。字段描述越完整，数据表的质量分越高。',
      parameters: {
        type: 'object',
        properties: {
          library: { type: 'string', description: '语义库 id 或唯一名称。' },
          table: { type: 'string', description: '数据表 id、物理表名或表展示名称。' },
          id: { type: 'string', description: '已有字段 id；更新时传。' },
          name: { type: 'string', description: '字段名，只能含字母、数字、下划线，不能以数字开头；不传 id 的新增必须提供。' },
          type: { type: 'string', description: '字段类型，例如 decimal(18,2)、string、bigint。' },
          description: { type: 'string', description: '业务含义：统计口径、是否含税/退款、粒度等。' },
          alias: { type: 'string', description: '业务别名或黑话，例如「成交额」。' },
          example: { type: 'string', description: '示例值。' },
        },
        required: ['library', 'table'],
      },
      output: textOutput,
      async execute(args, exec) {
        try {
          if (typeof args?.table !== 'string' || args.table.trim() === '') throw new SemanticError('INVALID_INPUT', '需要 table')
          const lib = resolveLibrary(await store.read(), args.library)
          const table = resolveTable(lib, args.table)
          const patch = pickDefined(args, ['name', 'type', 'description', 'alias', 'example'])
          let existing
          if (typeof args.id === 'string' && args.id.trim() !== '') existing = table.fields.find(field => field.id === args.id.trim())
          else if (typeof args.name === 'string') existing = table.fields.find(field => field.name.toLowerCase() === args.name.trim().toLowerCase())
          if (typeof args.id === 'string' && args.id.trim() !== '' && !existing) throw new SemanticError('NOT_FOUND', `数据表「${table.name}」中找不到字段：${args.id}`)
          if (!existing && (typeof args.name !== 'string' || args.name.trim() === '')) throw new SemanticError('INVALID_INPUT', '新增字段需要 name')

          let field
          let created = false
          if (existing) field = await store.updateField(lib.id, table.id, existing.id, patch)
          else { field = await store.createField(lib.id, table.id, patch); created = true }
          const updatedTable = await store.getTable(lib.id, table.id)
          return {
            text: `${created ? '已新增' : '已更新'}字段 \`${field.name}\`（${field.id}）：${field.description || '尚无业务描述'}。数据表「${updatedTable.name}」现有 ${updatedTable.fields.length} 个字段，质量分 ${qualityScore(updatedTable).toFixed(1)}。`,
            data: { created, libraryId: lib.id, tableId: table.id, field, fieldCount: updatedTable.fields.length, qualityScore: qualityScore(updatedTable) },
          }
        } catch (error) { throw toolError(error) }
      },
      presentCall: args => ({ card: 'generic', title: `沉淀字段语义：${args?.table ?? ''}.${args?.name ?? ''}`, kind: 'edit' }),
    },
    {
      name: 'semantic_list_connections',
      description: '列出语义层已配置的数据库连接（名称、类型、主机、端口、数据库、是否已保存密码、最近连通性测试结果），不返回密码。编写 semantic_query 前先用它确认可用的连接。',
      parameters: { type: 'object', properties: {} },
      output: textOutput,
      async execute(args, exec) {
        try {
          if (!connections) throw new SemanticError('INTERNAL', '数据库连接服务未启用')
          const list = await connections.listConnections()
          const lines = list.length === 0
            ? ['还没有配置数据库连接。请让用户在「语义层 → 数据库连接」中配置，或由用户提供连接信息后使用 semantic_upsert_connection。']
            : list.map((item) => {
              const where = item.kind === 'sqlite' ? item.filePath : `${item.host}:${item.port}/${item.database}（用户 ${item.user}）`
              const test = item.lastTestStatus === 'ok' ? '连接正常' : item.lastTestStatus === 'error' ? `上次测试失败：${item.lastTestMessage}` : '尚未测试'
              return `- ${item.name}（${item.id}，${item.kind}）：${where}，${test}`
            })
          return { text: lines.join('\n'), data: { connections: list.map(item => ({ id: item.id, name: item.name, kind: item.kind, description: item.description, host: item.host, port: item.port, user: item.user, database: item.database, filePath: item.filePath, ssl: item.ssl, hasPassword: item.hasPassword, lastTestStatus: item.lastTestStatus, lastTestMessage: item.lastTestMessage })) } }
        } catch (error) { throw toolError(error) }
      },
      isConcurrencySafe: () => true,
      presentCall: () => ({ card: 'generic', title: '查看数据库连接', kind: 'read' }),
    },
    {
      name: 'semantic_upsert_connection',
      description: '新建或更新一个数据库连接（MySQL / PostgreSQL / SQLite）。传 id 或同名连接时更新，否则新建。password 会交给 DSH 凭证服务保存，不会写入知识文件，也不要在回复中复述密码；更新时 password 不传表示保持原密码，传空字符串表示清除密码。连接配置完成后可调用 semantic_test_connection 检查连通性。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '已有连接 id（conn- 开头）；更新时传。' },
          name: { type: 'string', description: '连接名称；新建时必填。' },
          kind: { type: 'string', enum: ['mysql', 'postgres', 'sqlite'], description: '数据库类型；新建时必填，更新时不可改变。' },
          description: { type: 'string', description: '连接用途说明，例如只读数仓、测试库。' },
          host: { type: 'string', description: 'MySQL / PostgreSQL 主机地址。' },
          port: { type: 'integer', description: 'MySQL / PostgreSQL 端口；默认 3306 / 5432。' },
          user: { type: 'string', description: 'MySQL / PostgreSQL 用户名。建议使用只读账号。' },
          password: { type: 'string', description: '数据库密码；由 DSH 凭证服务保存，不要回显。' },
          database: { type: 'string', description: 'MySQL / PostgreSQL 数据库名。' },
          filePath: { type: 'string', description: 'SQLite 数据库文件路径（绝对路径，或相对于 DSH_HOME/semantic-layer 的路径）。' },
          ssl: { type: 'boolean', description: 'MySQL / PostgreSQL 是否使用 TLS（不校验证书）。' },
        },
      },
      output: textOutput,
      async execute(args, exec) {
        try {
          if (!connections) throw new SemanticError('INTERNAL', '数据库连接服务未启用')
          const patch = pickDefined(args ?? {}, ['name', 'kind', 'description', 'host', 'port', 'user', 'database', 'filePath', 'ssl', 'password'])
          let list = await connections.listConnections()
          let existing
          if (typeof args.id === 'string' && args.id.trim() !== '') {
            existing = list.find(item => item.id === args.id.trim())
            if (!existing) throw new SemanticError('NOT_FOUND', `找不到数据库连接：${args.id}`)
          } else if (typeof args.name === 'string' && args.name.trim() !== '') {
            existing = list.find(item => item.name.toLowerCase() === args.name.trim().toLowerCase())
          } else {
            throw new SemanticError('INVALID_INPUT', '新建数据库连接需要 name；更新已有连接请传 id')
          }
          let connection
          let created = false
          if (existing) connection = await connections.updateConnection(existing.id, patch)
          else {
            if (typeof args.kind !== 'string') throw new SemanticError('INVALID_INPUT', '新建数据库连接需要 kind')
            connection = await connections.createConnection(patch); created = true
          }
          const where = connection.kind === 'sqlite' ? connection.filePath : `${connection.host}:${connection.port}/${connection.database}（用户 ${connection.user}）`
          return {
            text: `${created ? '已新建' : '已更新'}数据库连接「${connection.name}」（${connection.id}，${connection.kind}，${where}，密码${connection.hasPassword ? '已保存' : '未设置'}）。请勿在回复中暴露密码。`,
            data: { created, connection },
          }
        } catch (error) { throw toolError(error) }
      },
      presentCall: args => ({ card: 'generic', title: `${args?.id ? '更新' : '配置'}数据库连接${args?.name ? `：${args.name}` : ''}`, kind: 'edit' }),
    },
    {
      name: 'semantic_test_connection',
      description: '测试一个已配置数据库连接是否可连通（执行 SELECT 1），返回是否成功、耗时和错误信息，并把测试结果记录到连接上。',
      parameters: {
        type: 'object',
        properties: { connection: { type: 'string', description: '数据库连接 id 或名称。' } },
        required: ['connection'],
      },
      output: textOutput,
      async execute(args, exec) {
        try {
          if (!connections) throw new SemanticError('INTERNAL', '数据库连接服务未启用')
          const chosen = resolveConnection(await connections.listConnections(), args?.connection)
          const { result, connection } = await connections.testConnection(chosen.id)
          return {
            text: result.ok ? `连接「${connection.name}」测试成功，耗时 ${result.latencyMs} ms。` : `连接「${connection.name}」测试失败（${result.latencyMs} ms）：${result.message}`,
            data: { ok: result.ok, latencyMs: result.latencyMs, message: result.message, connection: { id: connection.id, name: connection.name, lastTestStatus: connection.lastTestStatus, lastTestedAt: connection.lastTestedAt } },
          }
        } catch (error) { throw toolError(error) }
      },
      presentCall: args => ({ card: 'generic', title: `测试数据库连接：${args?.connection ?? ''}`, kind: 'execute' }),
    },
    {
      name: 'semantic_query',
      description: '在一个已配置的数据库连接上执行单条只读 SQL 查询（仅 SELECT / WITH），用于使用语义层做数据分析。connection 传连接 id 或名称；sql 不要包含多条语句，也不要写 INSERT/UPDATE/DELETE/DDL。默认最多返回 100 行、上限 500 行，超时 15 秒。返回列名、行数组、耗时和是否截断。先用 semantic_get_library 确认业务口径再写 SQL，并给查询加上合理过滤和 LIMIT；建议使用只读数据库账号。',
      parameters: {
        type: 'object',
        properties: {
          connection: { type: 'string', description: '数据库连接 id 或名称。' },
          sql: { type: 'string', description: '单条只读 SELECT 或 WITH 查询。' },
          maxRows: { type: 'integer', description: '最多返回的行数，1–500，默认 100。' },
        },
        required: ['connection', 'sql'],
      },
      output: textOutput,
      async execute(args, exec) {
        let result
        try {
          if (!connections) throw new SemanticError('INTERNAL', '数据库连接服务未启用')
          const chosen = resolveConnection(await connections.listConnections(), args?.connection)
          result = await connections.executeQuery({ connectionId: chosen.id, sql: args?.sql, maxRows: args?.maxRows })
        } catch (error) { throw toolError(error) }
        return { text: formatQueryText(result), data: result }
      },
      presentCall: args => ({ card: 'generic', title: `只读 SQL 查询：${args?.connection ?? ''}`, kind: 'execute', rawInput: { sql: args?.sql } }),
    },
  ]
}
