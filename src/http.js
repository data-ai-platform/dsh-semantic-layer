/**
 * Authenticated HTTP surface for the semantic-layer page.
 *
 * The host's webServer has already checked the session credential and admits
 * only the owner principal to these routes. Mutations additionally reject
 * cross-origin browser requests.
 */
import { LIMITS, SemanticError, exportMarkdown, qualityScore } from './semantic/store.js'
import { assertSessionId } from './semantic/bindings.js'
import { MAX_FILE_BYTES, importError } from './data-sources/file-import/file-import.js'

const API_PREFIX = '/semantic-layer/api'
const MAX_BODY = 1024 * 1024
// JSON may encode one code unit as six bytes (\uXXXX), including Unicode text.
const MAX_DOCUMENT_BODY = 6 * (LIMITS.documentContent + LIMITS.documentName) + 1024
const CHILD_ROUTES = new Map([
  ['metrics', ['metric', 'createMetric', 'updateMetric', 'deleteMetric']],
  ['relationships', ['relationship', 'createRelationship', 'updateRelationship', 'deleteRelationship']],
  ['analysis-rules', ['rule', 'createAnalysisRule', 'updateAnalysisRule', 'deleteAnalysisRule']],
  ['sql-templates', ['template', 'createSqlTemplate', 'updateSqlTemplate', 'deleteSqlTemplate']],
  ['documents', ['document', 'createDocument', 'updateDocument', 'deleteDocument']],
  ['recommended-questions', ['question', 'createRecommendedQuestion', 'updateRecommendedQuestion', 'deleteRecommendedQuestion']],
])

const STATUS = {
  INVALID_INPUT: 400,
  INVALID_JSON: 400,
  IMPORT_INVALID: 400,
  NOT_FOUND: 404,
  DUPLICATE: 409,
  IN_USE: 409,
  SOURCE_CHANGED: 409,
  CORRUPT: 500,
  FORBIDDEN: 403,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INTERNAL: 500,
  NO_CREDENTIALS: 503,
  QUERY_REJECTED: 400,
  QUERY_FAILED: 400,
  QUERY_TIMEOUT: 504,
  DB_UNAVAILABLE: 502,
  WORKGROUP_CONFIG: 400,
  INVALID_RESPONSE: 502,
  RESPONSE_TOO_LARGE: 413,
  DRIVER_MISSING: 500,
  UNSUPPORTED: 400,
}

function presentTable(table, connections = []) {
  const connection = connections.find(item => item.id === table.connectionId)
  return { ...table, fieldCount: table.fields.length, qualityScore: qualityScore(table), connectionName: connection?.name || '', connectionKind: connection?.kind || '' }
}

function presentLibrary(lib, connections = []) {
  return { ...lib, tables: lib.tables.map(table => presentTable(table, connections)) }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function sendError(res, error) {
  const code = error instanceof SemanticError ? error.code : 'INTERNAL'
  const payload = { error: { code, message: error instanceof SemanticError ? error.message : '语义层服务内部错误' } }
  if (typeof error?.detail === 'string' && error.detail !== '') payload.error.detail = error.detail.slice(0, 1000)
  if (typeof error?.reason === 'string' && error.reason !== '') payload.error.reason = error.reason
  if (code === 'IN_USE' && error.reference) {
    const { kind, name } = error.reference
    if (['metric', 'relationship', 'table', 'example'].includes(kind) && typeof name === 'string' && name.trim()) {
      payload.error.reference = { kind, name }
    }
  }
  sendJson(res, STATUS[code] ?? 500, payload)
}

async function readJsonBody(req, method, maxBody) {
  if (method === 'DELETE' || method === 'GET') return undefined
  const contentType = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    throw new SemanticError('UNSUPPORTED_MEDIA_TYPE', '请求体必须是 application/json')
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBody) throw new SemanticError('PAYLOAD_TOO_LARGE', '请求体过大')
    chunks.push(chunk)
  }
  if (size === 0) throw new SemanticError('INVALID_JSON', '请求体不能为空')
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new SemanticError('INVALID_JSON', '请求体不是有效的 JSON')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SemanticError('INVALID_INPUT', '请求体必须是 JSON 对象')
  return body
}

async function readFileBody(req) {
  if (String(req.headers['content-type'] ?? '').toLowerCase() !== 'application/octet-stream') {
    throw new SemanticError('UNSUPPORTED_MEDIA_TYPE', '文件请求体必须是 application/octet-stream')
  }
  const decodeHeader = key => {
    const value = req.headers[key]
    if (value === undefined) return undefined
    try { return decodeURIComponent(value) } catch { throw new SemanticError('INVALID_INPUT', '文件导入请求头编码无效') }
  }
  const fileName = decodeHeader('x-file-name')
  const connectionName = decodeHeader('x-connection-name')
  if (!fileName) throw importError('UNSUPPORTED_FORMAT')
  const tooLarge = () => new SemanticError('PAYLOAD_TOO_LARGE', '文件不能超过 10 MiB')
  if (Number(req.headers['content-length']) > MAX_FILE_BYTES) throw tooLarge()
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > MAX_FILE_BYTES) {
      req.resume()
      throw tooLarge()
    }
    chunks.push(chunk)
  }
  return { fileName, connectionName, data: Buffer.concat(chunks, size) }
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(String(origin)).host === req.headers.host
  } catch {
    return false
  }
}

/**
 * @param {ReturnType<import('./semantic/store.js').createStore>} store
 * @param {{ connections?: ReturnType<import('./data-sources/connections.js').createConnectionService>, bindings?: ReturnType<import('./semantic/bindings.js').createBindingStore>, onError?: (error: unknown) => void }} [options]
 */
export function createSemanticApiHandler(store, options = {}) {
  const connections = options.connections
  const bindings = options.bindings
  const requireConnections = () => {
    if (!connections) throw new SemanticError('INTERNAL', '数据库连接服务未启用')
    return connections
  }
  return async function handleSemanticApi(req, res, peer) {
    try {
      if (peer?.principal?.kind !== 'owner') {
        throw new SemanticError('FORBIDDEN', '仅本机所有者可以访问语义层')
      }
      const method = String(req.method ?? 'GET').toUpperCase()
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE')
        throw new SemanticError('INVALID_INPUT', `不支持的请求方法：${method}`)
      }
      if (method !== 'GET' && !sameOrigin(req)) {
        throw new SemanticError('FORBIDDEN', '拒绝跨站修改语义层')
      }
      const url = new URL(String(req.url), 'http://localhost')
      if (url.pathname !== API_PREFIX && !url.pathname.startsWith(`${API_PREFIX}/`)) {
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      let segments
      try {
        segments = url.pathname.slice(API_PREFIX.length).split('/').filter(Boolean).map(decodeURIComponent)
      } catch {
        throw new SemanticError('INVALID_INPUT', '路径编码无效')
      }
      if (method === 'POST' && segments.length === 3 && segments[0] === 'libraries' && segments[2] === 'file-imports') {
        return sendJson(res, 201, await requireConnections().importFile(segments[1], await readFileBody(req)))
      }
      const isDocumentWrite = segments[0] === 'libraries' && segments[2] === 'documents' &&
        ((segments.length === 3 && method === 'POST') || (segments.length === 4 && method === 'PATCH'))
      const body = await readJsonBody(req, method, isDocumentWrite ? MAX_DOCUMENT_BODY : MAX_BODY)

      // Per-Session semantic library binding used by the composer picker.
      if (segments[0] === 'sessions') {
        if (!bindings) throw new SemanticError('INTERNAL', '会话语义库绑定服务未启用')
        if (segments.length !== 3 || segments[2] !== 'binding') throw new SemanticError('NOT_FOUND', '接口不存在')
        const sessionId = assertSessionId(segments[1])
        if (method === 'GET') {
          const libraryId = await bindings.get(sessionId)
          let library = null
          if (libraryId) {
            const data = await store.read()
            const found = data.libraries.find(item => item.id === libraryId)
            if (found) library = { id: found.id, name: found.name, tableCount: found.tables.length }
          }
          return sendJson(res, 200, { binding: library ? { sessionId, libraryId: library.id, library } : null })
        }
        if (method === 'PUT') {
          const { libraryId } = body
          if (libraryId === null || libraryId === '') {
            await bindings.set(sessionId, null)
            return sendJson(res, 200, { binding: null })
          }
          if (typeof libraryId !== 'string') throw new SemanticError('INVALID_INPUT', 'libraryId 必须是语义库 id 或 null')
          const library = await store.getLibrary(libraryId.trim())
          await bindings.set(sessionId, library.id)
          return sendJson(res, 200, { binding: { sessionId, libraryId: library.id, library: { id: library.id, name: library.name, tableCount: library.tables.length } } })
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      if (segments[0] === 'connections') {
        const service = requireConnections()
        // /connections
        if (segments.length === 1) {
          if (method === 'GET') return sendJson(res, 200, { connections: await service.listConnections() })
          if (method === 'POST') return sendJson(res, 201, { connection: await service.createConnection(body) })
          throw new SemanticError('NOT_FOUND', '接口不存在')
        }
        const connectionId = segments[1]
        // /connections/:id
        if (segments.length === 2) {
          if (method === 'GET') return sendJson(res, 200, { connection: await service.getConnection(connectionId) })
          if (method === 'PATCH') return sendJson(res, 200, { connection: await service.updateConnection(connectionId, body) })
          if (method === 'DELETE') return sendJson(res, 200, await service.deleteConnection(connectionId))
          throw new SemanticError('NOT_FOUND', '接口不存在')
        }
        // /connections/:id/tables
        if (segments.length === 3 && segments[2] === 'tables' && method === 'GET') {
          return sendJson(res, 200, await service.listTables(connectionId))
        }
        // /connections/:id/test
        if (segments.length === 3 && segments[2] === 'test' && method === 'POST') {
          return sendJson(res, 200, await service.testConnection(connectionId))
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      if (segments[0] === 'query') {
        if (method === 'POST' && segments.length === 1) {
          const result = await requireConnections().executeQuery(body ?? {})
          return sendJson(res, 200, { result })
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      if (method === 'GET' && segments.length === 1 && segments[0] === 'libraries') {
        const data = await store.read()
        const connectionList = await store.listConnections()
        return sendJson(res, 200, { libraries: data.libraries.map(lib => presentLibrary(lib, connectionList)) })
      }
      if (segments[0] !== 'libraries') throw new SemanticError('NOT_FOUND', '接口不存在')

      // /libraries
      if (segments.length === 1) {
        if (method === 'POST') {
          const library = await store.createLibrary(body)
          return sendJson(res, 201, { library: presentLibrary(library, await store.listConnections()) })
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }

      const libId = segments[1]
      // /libraries/:id
      if (segments.length === 2) {
        if (method === 'PATCH') {
          const library = await store.updateLibrary(libId, body)
          return sendJson(res, 200, { library: presentLibrary(library, await store.listConnections()) })
        }
        if (method === 'DELETE') {
          const deleted = await store.deleteLibrary(libId)
          if (bindings) await bindings.clearLibrary(libId)
          return sendJson(res, 200, deleted)
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      if (method === 'GET' && segments.length === 3 && segments[2] === 'export') {
        const library = await store.getLibrary(libId)
        const connectionList = await store.listConnections()
        const byId = new Map(connectionList.map(item => [item.id, item]))
        for (const table of library.tables) {
          const connection = byId.get(table.connectionId)
          table.connectionName = connection ? connection.name : ''
        }
        return sendJson(res, 200, { markdown: exportMarkdown(library), name: library.name })
      }
      // Library-scoped model definitions and knowledge assets.
      const section = segments[2]
      const childRoute = CHILD_ROUTES.get(section)
      if (childRoute) {
        const itemId = segments[3]
        const [key, create, update, remove] = childRoute
        if (segments.length === 3 && method === 'POST') {
          return sendJson(res, 201, { [key]: await store[create](libId, body) })
        }
        if (segments.length === 4) {
          if (method === 'PATCH') return sendJson(res, 200, { [key]: await store[update](libId, itemId, body) })
          if (method === 'DELETE') return sendJson(res, 200, await store[remove](libId, itemId))
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      if (section === 'memory') {
        if (segments.length === 3 && method === 'PUT') {
          if (Object.keys(body).some(key => key !== 'content')) throw new SemanticError('INVALID_INPUT', '库记忆仅支持 content 字段')
          return sendJson(res, 200, { memory: await store.saveMemory(libId, body.content) })
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      if (segments[2] !== 'tables') throw new SemanticError('NOT_FOUND', '接口不存在')

      // /libraries/:id/tables
      if (segments.length === 3) {
        if (method === 'POST') {
          const table = await store.createTable(libId, body)
          return sendJson(res, 201, { table: presentTable(table, await store.listConnections()) })
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }

      const tableId = segments[3]
      // /libraries/:id/tables/:tableId
      if (segments.length === 4) {
        if (method === 'PATCH') {
          const table = await store.updateTable(libId, tableId, body)
          return sendJson(res, 200, { table: presentTable(table, await store.listConnections()) })
        }
        if (method === 'DELETE') {
          return sendJson(res, 200, await store.deleteTable(libId, tableId))
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      // /libraries/:id/tables/:tableId/move
      if (segments.length === 5 && segments[4] === 'move' && method === 'POST') {
        const { targetLibraryId, keepOriginal } = body
        if (Object.keys(body).some(key => key !== 'targetLibraryId' && key !== 'keepOriginal')) throw new SemanticError('INVALID_INPUT', '不支持的移动参数')
        if (typeof targetLibraryId !== 'string' || targetLibraryId.trim() === '') throw new SemanticError('INVALID_INPUT', '需要目标语义库 id')
        const moved = await store.moveTable(libId, tableId, targetLibraryId.trim(), keepOriginal)
        return sendJson(res, 200, { ...moved, table: presentTable(moved.table, await store.listConnections()) })
      }
      // /libraries/:id/tables/:tableId/columns
      if (segments.length === 5 && segments[4] === 'columns') {
        if (method === 'GET') {
          return sendJson(res, 200, await requireConnections().listTableColumns(libId, tableId))
        }
        if (method === 'POST') {
          if (Object.keys(body).some(key => key !== 'sampleExamples') ||
              (Object.hasOwn(body, 'sampleExamples') && typeof body.sampleExamples !== 'boolean')) {
            throw new SemanticError('INVALID_INPUT', '字段同步仅接受布尔类型的 sampleExamples 参数')
          }
          const { table, skippedUnsupported } = await requireConnections().syncTableColumns(libId, tableId, { sampleExamples: body.sampleExamples === true })
          return sendJson(res, 200, {
            table: presentTable(table, await store.listConnections()),
            ...(skippedUnsupported > 0 ? { skippedUnsupported } : {}),
          })
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      if (segments[4] !== 'fields') throw new SemanticError('NOT_FOUND', '接口不存在')

      // /libraries/:id/tables/:tableId/fields
      if (segments.length === 5) {
        if (method === 'POST') {
          const field = await store.createField(libId, tableId, body)
          return sendJson(res, 201, { field })
        }
        throw new SemanticError('NOT_FOUND', '接口不存在')
      }
      // /libraries/:id/tables/:tableId/fields/:fieldId
      if (segments.length === 6) {
        const fieldId = segments[5]
        if (method === 'PATCH') {
          const field = await store.updateField(libId, tableId, fieldId, body)
          return sendJson(res, 200, { field })
        }
        if (method === 'DELETE') {
          return sendJson(res, 200, await store.deleteField(libId, tableId, fieldId))
        }
      }
      throw new SemanticError('NOT_FOUND', '接口不存在')
    } catch (error) {
      if (!(error instanceof SemanticError)) options.onError?.(error)
      if (res.headersSent) {
        res.end()
        return
      }
      sendError(res, error)
    }
  }
}
