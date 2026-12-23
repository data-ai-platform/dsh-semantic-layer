/**
 * Read-only SQL gate shared by every database driver.
 *
 * It is intentionally conservative: exactly one statement, beginning with
 * SELECT or WITH, no data-changing/DDL/session keywords outside strings and
 * comments, no executable MySQL comments, and no well-known server-side file
 * or network functions. The database connection is additionally opened in a
 * read-only mode by each driver, so this gate is one of several layers.
 */

export class QueryRejectedError extends Error {
  constructor(reason, message, params = {}) {
    super(message)
    this.name = 'QueryRejectedError'
    this.code = 'QUERY_REJECTED'
    this.reason = reason
    this.params = params
  }
}

const FORBIDDEN_KEYWORDS = [
  'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'REPLACE', 'UPSERT', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'RENAME',
  'GRANT', 'REVOKE', 'CALL', 'EXEC', 'EXECUTE', 'COPY', 'LOAD', 'ATTACH', 'DETACH', 'PRAGMA', 'VACUUM', 'ANALYZE',
  'REINDEX', 'CLUSTER', 'DO', 'SET', 'RESET', 'DISCARD', 'LISTEN', 'NOTIFY', 'UNLISTEN', 'BEGIN', 'COMMIT', 'ROLLBACK',
  'SAVEPOINT', 'RELEASE', 'LOCK', 'UNLOCK', 'KILL', 'SHUTDOWN', 'USE', 'OPTIMIZE', 'REPAIR', 'INTO', 'EXCHANGE',
  'MOVE', 'REFRESH', 'SYSTEM', 'SYNC',
]

const FORBIDDEN_FUNCTIONS = [
  'LOAD_FILE', 'LOAD_EXTENSION', 'PG_READ_FILE', 'PG_READ_BINARY_FILE', 'PG_LS_DIR', 'PG_STAT_FILE', 'DBLINK',
  'DBLINK_EXEC', 'LO_IMPORT', 'LO_EXPORT', 'SLEEP', 'BENCHMARK', 'PG_SLEEP', 'SYS_EVAL',
]

const CLICKHOUSE_TABLE_FUNCTIONS = [
  'URL', 'FILE', 'S3', 'HDFS', 'JDBC', 'ODBC', 'MYSQL', 'POSTGRESQL', 'CLUSTER', 'REMOTE', 'REMOTE_SECURE',
  'AZURE', 'AZURE_BLOB_STORAGE', 'GCS', 'OSS', 'HUDI', 'DELTA', 'ICEBERG', 'INPUT', 'LOCAL', 'SQLITE', 'MONGODB',
]
const TRINO_DIALECTS = new Set(['trino', 'presto', 'starburst', 'athena'])

function isWhitespace(ch) {
  return ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f' || ch === '\v'
}

/**
 * Strip comments and blank out literals in a second "code only" copy used for
 * keyword checks. `executable` preserves strings but removes comments.
 *
 * @param {string} sql raw user SQL
 * @param {string} dialect one of mysql, postgres, sqlite, clickhouse
 */
export function scanSql(sql, dialect = 'postgres') {
  let executable = ''
  let code = ''
  let i = 0
  const n = sql.length
  const backslashEscapes = dialect === 'mysql' || dialect === 'clickhouse' || dialect === 'bigquery'
  const dashNeedsSpace = dialect === 'mysql' || dialect === 'clickhouse'
  const hashComments = dialect === 'mysql'
  while (i < n) {
    const ch = sql[i]
    // -- line comment
    if (ch === '-' && sql[i + 1] === '-') {
      const next = sql[i + 2]
      const isComment = !dashNeedsSpace || next === undefined || isWhitespace(next) || next === '\n' || next === '\r'
      if (isComment) {
        i += 2
        while (i < n && sql[i] !== '\n') i++
        executable += ' '
        code += ' '
        continue
      }
    }
    if (ch === '#' && hashComments) {
      i++
      while (i < n && sql[i] !== '\n') i++
      executable += ' '
      code += ' '
      continue
    }
    // block comment
    if (ch === '/' && sql[i + 1] === '*') {
      const marker = sql.slice(i, i + 3)
      if (marker === '/*!') {
        throw new QueryRejectedError('EXECUTABLE_COMMENT', '不允许使用 MySQL 可执行注释（/*! ... */）')
      }
      let depth = 1
      i += 2
      executable += ' '
      code += ' '
      while (i < n && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          // nested comments are accepted by PostgreSQL; keep depth for safety in every dialect
          depth += 1; i += 2
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth -= 1; i += 2
        } else {
          if (sql[i] === '\n') code += '\n'
          i += 1
        }
      }
      if (depth > 0) throw new QueryRejectedError('SYNTAX', 'SQL 中包含未闭合的块注释')
      continue
    }
    // quoted literal or identifier
    if (ch === "'" || ch === '"' || ch === '`' || (ch === '[' && dialect === 'mssql')) {
      const quote = ch === '[' ? ']' : ch
      executable += ch
      code += ' '
      i += 1
      let closed = false
      while (i < n) {
        const c = sql[i]
        if (c === '\\' && backslashEscapes && quote !== '`') {
          if (i + 1 < n) { executable += c + sql[i + 1]; if (sql[i + 1] === '\n') code += '\n'; else code += '  '; i += 2; continue }
        }
        if (c === quote) {
          if (sql[i + 1] === quote) { executable += c + quote; code += '  '; i += 2; continue }
          executable += c; code += ' '; i += 1; closed = true; break
        }
        executable += c
        code += c === '\n' ? '\n' : ' '
        i += 1
      }
      if (!closed) throw new QueryRejectedError('SYNTAX', 'SQL 中包含未闭合的引号')
      continue
    }
    // PostgreSQL dollar-quoted string
    if (ch === '$' && (dialect === 'postgres' || dialect === 'snowflake')) {
      const rest = sql.slice(i)
      const match = (dialect === 'snowflake' ? /^\$\$/ : /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/).exec(rest)
      if (match) {
        const tag = match[0]
        const end = sql.indexOf(tag, i + tag.length)
        if (end < 0) throw new QueryRejectedError('SYNTAX', 'SQL 中包含未闭合的美元引号字符串')
        const segment = sql.slice(i, end + tag.length)
        executable += segment
        code += segment.replace(/[^\n]/g, ' ')
        i = end + tag.length
        continue
      }
    }
    executable += ch
    code += ch
    i += 1
  }
  return { executable: executable.trim(), code: code.trim() }
}

/**
 * Validate and wrap a query for row-limited execution.
 *
 * @param {unknown} raw
 * @param {{maxRows?: number, dialect?: string}} [options]
 * @returns {{sql: string, wrapped: string, limit: number}}
 */
export function guardReadOnlySql(raw, options = {}) {
  if (typeof raw !== 'string') throw new QueryRejectedError('EMPTY', '请输入 SQL 查询')
  const maxRows = Math.max(1, Math.min(500, Number.isFinite(Number(options.maxRows)) ? Math.trunc(Number(options.maxRows)) : 100))
  const dialect = options.dialect || 'postgres'
  if (raw.length > 50000) throw new QueryRejectedError('TOO_LONG', 'SQL 语句过长（最多 50,000 个字符）')
  if (raw.includes('\u0000')) throw new QueryRejectedError('SYNTAX', 'SQL 中不能包含空字符')
  const scanned = scanSql(raw, dialect)
  let code = scanned.code
  if (code === '') throw new QueryRejectedError('EMPTY', '请输入 SQL 查询')
  code = code.replace(/[\s;]+$/g, '')
  if (code.includes(';')) throw new QueryRejectedError('MULTIPLE_STATEMENTS', '一次只能执行一条 SQL 语句')
  const first = /^([A-Za-z]+)/.exec(code)
  const keyword = first ? first[1].toUpperCase() : ''
  if (keyword !== 'SELECT' && keyword !== 'WITH') {
    throw new QueryRejectedError('NOT_SELECT', '只允许只读查询：SQL 必须以 SELECT 或 WITH 开头', { keyword: keyword || '?' })
  }
  if (keyword === 'WITH' && !/\bSELECT\b/i.test(code)) {
    throw new QueryRejectedError('NOT_SELECT', 'WITH 查询必须包含 SELECT')
  }
  const upper = code.toUpperCase()
  if (['bigquery', 'athena'].includes(dialect) && /\b(?:UNLOAD|EXPORT|IMPORT|EXTERNAL|FUNCTION|PROCEDURE|SESSION)\b/.test(upper)) {
    throw new QueryRejectedError('FORBIDDEN_KEYWORD', '不允许外部连接、导出、内联函数或会话覆盖')
  }
  if (['snowflake', 'databricks'].includes(dialect) && /\b(?:PUT|GET|REMOVE|LIST|UNLOAD|EXPORT|IMPORT|INSTALL)\b|\b(?:READ_FILES|AI_QUERY|REMOTE_QUERY)\s*\(/.test(upper)) {
    throw new QueryRejectedError('FORBIDDEN_FUNCTION', '云数仓查询不允许文件传输、外部扫描或远程查询操作')
  }
  if (dialect === 'mssql' && /\b(?:OPENROWSET|OPENQUERY|OPENDATASOURCE|WAITFOR|OPTION|DECLARE|PRINT|RAISERROR|THROW|BACKUP|RESTORE|DBCC|BULK)\b/.test(upper)) {
    throw new QueryRejectedError('FORBIDDEN_FUNCTION', 'SQL Server 查询不允许外部数据访问、批处理命令或查询提示')
  }
  if (dialect === 'motherduck' && /\b(?:INSTALL|EXPORT|IMPORT|SECRET|CHECKPOINT)\b|\b(?:READ_[A-Z0-9_]+|[A-Z0-9_]+_SCAN|GLOB|GETVARIABLE|QUERY|QUERY_TABLE)\s*\(/.test(upper)) {
    throw new QueryRejectedError('FORBIDDEN_FUNCTION', 'MotherDuck 只查询已登记数据库，不允许外部扫描函数或动态查询')
  }
  if (TRINO_DIALECTS.has(dialect) && /\b(?:FUNCTION|SESSION)\b|\b(?:TABLE|QUERY|SYSTEM_QUERY|RAW_QUERY)\s*\(/.test(upper)) {
    throw new QueryRejectedError('FORBIDDEN_FUNCTION', '不允许 Trino 系列查询使用内联函数、会话覆盖或连接器透传')
  }
  for (const bad of FORBIDDEN_KEYWORDS) {
    if (new RegExp(`\\b${bad}\\b`).test(upper)) {
      throw new QueryRejectedError('FORBIDDEN_KEYWORD', `只允许只读查询，检测到不允许的关键字：${bad}`, { keyword: bad })
    }
  }
  for (const fn of FORBIDDEN_FUNCTIONS) {
    if (new RegExp(`\\b${fn}\\s*\\(`).test(upper)) {
      throw new QueryRejectedError('FORBIDDEN_FUNCTION', `出于安全原因不允许调用函数：${fn}`, { keyword: fn })
    }
  }
  if (dialect === 'clickhouse') {
    // Neither per-query configuration nor a response format can override the transport's settings.
    if (/\b(?:SETTINGS|FORMAT|OUTFILE)\b/.test(upper)) {
      throw new QueryRejectedError('FORBIDDEN_KEYWORD', 'ClickHouse 不允许查询指定 SETTINGS、FORMAT 或 OUTFILE')
    }
    for (const fn of CLICKHOUSE_TABLE_FUNCTIONS) {
      if (new RegExp(`\\b${fn}\\s*\\(`).test(upper)) {
        throw new QueryRejectedError('FORBIDDEN_FUNCTION', `出于安全原因不允许使用 ClickHouse 表函数：${fn}`, { keyword: fn })
      }
    }
  }
  let statement = scanned.executable.replace(/[\s;]+$/g, '')
  if (statement === '') throw new QueryRejectedError('EMPTY', '请输入 SQL 查询')
  // For MySQL/ClickHouse, strip leading optimizer hint-like comments is already done by scanner.
  // T-SQL has no LIMIT; the driver caps returned rows and cancels when it reaches the sentinel.
  const wrapped = dialect === 'mssql' ? statement : `SELECT * FROM (\n${statement}\n) AS sl_query LIMIT ${maxRows + 1}`
  return { sql: statement, wrapped, limit: maxRows }
}
