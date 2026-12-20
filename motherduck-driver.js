/** MotherDuck Postgres-wire endpoint; SQL and metadata are DuckDB, not PostgreSQL. */
const REGION = /^pg\.[a-z0-9]+(?:-[a-z0-9]+)*-(?:aws|azure)\.motherduck\.com$/i
const MAX_BYTES = 8 * 1024 * 1024

export class MotherDuckError extends Error {
  constructor(code, message) { super(message); this.name = 'MotherDuckError'; this.code = code }
}

export function isMotherDuckHost(host) { return typeof host === 'string' && REGION.test(host) }

export async function motherDuckQuery(connection, token, sql, options = {}, values = []) {
  const { host, port = 5432, database, ssl } = connection
  if (!isMotherDuckHost(host) || port !== 5432 || !database || database === 'md:' || ssl !== true) {
    throw new MotherDuckError('INVALID_INPUT', 'MotherDuck 需要官方区域主机、命名数据库及已验证的 TLS（5432）')
  }
  if (typeof token !== 'string' || !token.trim()) throw new MotherDuckError('INVALID_INPUT', 'MotherDuck 需要只读访问令牌')
  const timeout = options.queryTimeoutMs ?? 15000
  const connectTimeout = options.connectTimeoutMs ?? 10000
  let client
  let established = false
  try {
    const Client = options.pgClient ?? (await import('pg')).Client
    client = new Client({ host, port, database, user: 'postgres', password: token,
      ssl: { rejectUnauthorized: true }, options: '--attach_mode=single',
      connectionTimeoutMillis: connectTimeout, query_timeout: timeout })
    await client.connect()
    established = true
    const result = await client.query({ text: sql, values, rowMode: 'array' })
    const columns = result.fields.map(field => field.name)
    if (Buffer.byteLength(JSON.stringify(result.rows, (_key, value) => typeof value === 'bigint' ? value.toString() : value)) > MAX_BYTES) {
      throw new MotherDuckError('RESPONSE_TOO_LARGE', 'MotherDuck 响应超过大小限制')
    }
    return { columns, rows: result.rows }
  } catch (err) {
    if (err instanceof MotherDuckError) throw err
    if (err?.code === 'ERR_MODULE_NOT_FOUND') throw new MotherDuckError('DRIVER_MISSING', '缺少 PostgreSQL 协议驱动')
    if (err?.code === '57014' || /timeout|timed out/i.test(err?.message || '')) throw new MotherDuckError('QUERY_TIMEOUT', 'MotherDuck 查询超时')
    throw new MotherDuckError(established ? 'QUERY_FAILED' : 'DB_UNAVAILABLE', established
      ? 'MotherDuck 查询失败，请检查 DuckDB SQL 与访问权限' : '无法连接 MotherDuck，请检查端点、网络与令牌')
  } finally {
    if (client) {
      // pg closes the transport if a query is still active. This does not prove server cancellation.
      try { await client.end() } catch { /* already disconnected */ }
    }
  }
}

export async function motherDuckListTables(connection, secret, options) {
  const { rows } = await motherDuckQuery(connection, secret, `SELECT table_name, table_schema, table_type FROM information_schema.tables
    WHERE table_catalog = $1 AND table_schema NOT IN ('information_schema','pg_catalog')
    ORDER BY table_schema,table_name LIMIT 2000`, options, [connection.database])
  return rows.map(([name, schema, type]) => ({ name: String(name), schema: String(schema), comment: '', type: type === 'VIEW' ? 'view' : 'table' }))
}

export async function motherDuckListColumns(connection, secret, table, options) {
  const idx = table.tableName.indexOf('.')
  const schema = idx < 0 ? 'main' : table.tableName.slice(0, idx)
  const name = idx < 0 ? table.tableName : table.tableName.slice(idx + 1)
  const { rows } = await motherDuckQuery(connection, secret, `SELECT column_name, data_type FROM information_schema.columns
    WHERE table_catalog = $1 AND table_schema = $2 AND table_name = $3 ORDER BY ordinal_position LIMIT 4000`, options,
  [connection.database, schema, name])
  return rows.map(([name, type]) => ({ name: String(name), type: String(type), description: '' }))
}
