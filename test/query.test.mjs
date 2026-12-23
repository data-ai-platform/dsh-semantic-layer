import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'

import { createStore } from '../src/semantic/store.js'
import { createConnectionService } from '../src/data-sources/connections.js'
import { guardReadOnlySql, QueryRejectedError, scanSql } from '../src/data-sources/sql-guard.js'
import { executeSql } from '../src/data-sources/db-connections.js'

const require = createRequire(import.meta.url)

class FakeCredentials {
  constructor() { this.records = new Map() }
  async readRecord(key) { return this.records.get(key) }
  async modifyRecord(key, mutate) {
    const next = await mutate(this.records.get(key))
    if (next !== undefined) this.records.set(key, next)
    return this.records.get(key)
  }
  async deleteRecord(key) { this.records.delete(key) }
}

async function sqliteFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'semantic-layer-query-'))
  const file = join(dir, 'shop.sqlite')
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(file)
  db.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY, region TEXT, amount REAL); INSERT INTO orders (id, region, amount) VALUES (1,'east',10.5),(2,'east',20),(3,'west',7); CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO customers VALUES (1,'Ada'); CREATE VIEW order_totals AS SELECT region, SUM(amount) AS total FROM orders GROUP BY region;")
  db.close()
  const store = createStore(join(dir, 'knowledge.json'))
  const credentials = new FakeCredentials()
  const service = createConnectionService({ store, credentials, baseDir: dir, timeouts: { connectTimeoutMs: 3000, queryTimeoutMs: 5000 } })
  return { dir, file, store, credentials, service, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

test('SQL guard accepts single read-only SELECT/WITH statements and wraps a row limit', () => {
  for (const sql of [
    'SELECT 1',
    'select region, sum(amount) as total from orders group by region;',
    'WITH x AS (SELECT id FROM orders) SELECT * FROM x',
    "SELECT 'DELETE FROM orders' AS note -- DROP TABLE orders\n",
    '/* INSERT */ SELECT /* UPDATE */ id FROM orders',
    'SELECT amount FROM orders WHERE region = "Detele"' .replace('Detele', 'east'),
    // Fallback metadata queries used by the table picker when the dedicated route is unavailable.
    "SELECT table_name AS name, table_schema AS db_name, table_comment AS comment, table_type AS type FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type IN ('BASE TABLE', 'VIEW') ORDER BY table_name LIMIT 500",
    "SELECT table_schema AS schema, table_name AS name, table_type AS type FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema') AND table_type IN ('BASE TABLE', 'VIEW') AND table_catalog = current_database() ORDER BY table_schema, table_name LIMIT 500",
    "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 500",
  ]) {
    const guarded = guardReadOnlySql(sql, { maxRows: 25, dialect: 'postgres' })
    assert.match(guarded.wrapped, /^SELECT \* FROM \(/)
    assert.match(guarded.wrapped, /LIMIT 26$/m)
    assert.equal(guarded.limit, 25)
  }
})

test('SQL guard rejects write, DDL, multi-statement, stacked-query and executable-comment attempts', () => {
  const cases = [
    ['DELETE FROM orders', 'NOT_SELECT'],
    ['UPDATE orders SET amount = 0', 'NOT_SELECT'],
    ['INSERT INTO orders VALUES (9)', 'NOT_SELECT'],
    ['DROP TABLE orders', 'NOT_SELECT'],
    ['WITH x AS (DELETE FROM orders RETURNING *) SELECT * FROM x', 'FORBIDDEN_KEYWORD'],
    ['SELECT 1; DELETE FROM orders', 'MULTIPLE_STATEMENTS'],
    ['SELECT 1; SELECT 2', 'MULTIPLE_STATEMENTS'],
    ['SELECT * INTO new_table FROM orders', 'FORBIDDEN_KEYWORD'],
    ['SELECT * FROM orders FOR UPDATE', 'FORBIDDEN_KEYWORD'],
    ["SELECT 1 /*!50000 ; DROP TABLE orders */", 'EXECUTABLE_COMMENT'],
    ['SELECT pg_sleep(10)', 'FORBIDDEN_FUNCTION'],
    ["SELECT load_file('/etc/passwd')", 'FORBIDDEN_FUNCTION'],
    ["SELECT 'unterminated", 'SYNTAX'],
    ['', 'EMPTY'],
    ['   -- only a comment', 'EMPTY'],
    ['SELECT 1; -- trailing comment only', undefined],
  ]
  for (const [sql, reason] of cases) {
    if (reason === undefined) { assert.doesNotThrow(() => guardReadOnlySql(sql)); continue }
    assert.throws(() => guardReadOnlySql(sql), (error) => error instanceof QueryRejectedError && error.reason === reason, `expected ${reason} for ${JSON.stringify(sql)}`)
  }
  // A write keyword inside a PostgreSQL dollar-quoted string is data, not code.
  assert.doesNotThrow(() => guardReadOnlySql("SELECT $$DELETE FROM orders$$ AS text", { dialect: 'postgres' }))
})

test('SQL scanner treats MySQL # comments and executable comments correctly', () => {
  assert.equal(scanSql('SELECT 1 # DROP TABLE x\n', 'mysql').code.trim(), 'SELECT 1')
  assert.doesNotThrow(() => guardReadOnlySql('SELECT 1 #! just a MySQL line comment', { dialect: 'mysql' }))
  assert.throws(() => guardReadOnlySql('SELECT 1 /*! DROP TABLE x */', { dialect: 'mysql' }), (e) => e.reason === 'EXECUTABLE_COMMENT')
  // In MySQL a doubled quote escapes the string.
  assert.doesNotThrow(() => guardReadOnlySql("SELECT 'it''s; DELETE' AS txt", { dialect: 'mysql' }))
})

test('connection service stores passwords only in the credential store and never in knowledge.json', async () => {
  const f = await sqliteFixture()
  try {
    const conn = await f.service.createConnection({ name: '核心数仓', kind: 'mysql', host: 'db.internal', port: 3306, user: 'readonly', database: 'dwd', password: 'super-secret-password' })
    assert.equal(conn.hasPassword, true)
    assert.equal(conn.password, undefined)
    const raw = await readFile(join(f.dir, 'knowledge.json'), 'utf8')
    assert.equal(raw.includes('super-secret-password'), false)
    assert.equal(raw.includes('password'), false)
    assert.deepEqual(f.credentials.records.get(`semantic-layer/${conn.id}`), { kind: 'api-key', key: 'super-secret-password' })

    const listed = await f.service.listConnections()
    assert.equal(listed.find(item => item.id === conn.id).hasPassword, true)

    // Blank or null password clears; a new value replaces; omitting keeps.
    const kept = await f.service.updateConnection(conn.id, { description: '只读集群' })
    assert.equal(kept.hasPassword, true)
    assert.equal(f.credentials.records.get(`semantic-layer/${conn.id}`).key, 'super-secret-password')
    const replaced = await f.service.updateConnection(conn.id, { password: 'rotated-password' })
    assert.equal(replaced.hasPassword, true)
    assert.equal(f.credentials.records.get(`semantic-layer/${conn.id}`).key, 'rotated-password')
    const cleared = await f.service.updateConnection(conn.id, { password: null })
    assert.equal(cleared.hasPassword, false)
    assert.equal(f.credentials.records.has(`semantic-layer/${conn.id}`), false)

    await f.service.updateConnection(conn.id, { password: 'to-be-deleted' })
    await f.service.deleteConnection(conn.id)
    assert.equal(f.credentials.records.has(`semantic-layer/${conn.id}`), false)
    assert.equal((await f.service.listConnections()).length, 0)
  } finally { await f.cleanup() }
})

test('SQLite connection lifecycle, test status, read-only queries, truncation and errors', async () => {
  const f = await sqliteFixture()
  try {
    const conn = await f.service.createConnection({ name: '本地订单库', kind: 'sqlite', filePath: f.file, description: '测试用' })
    assert.equal(conn.kind, 'sqlite')
    assert.equal(conn.hasPassword, false)

    const tested = await f.service.testConnection(conn.id)
    assert.equal(tested.result.ok, true)
    assert.equal(tested.connection.lastTestStatus, 'ok')

    const grouped = await f.service.executeQuery({ connectionId: conn.id, sql: 'SELECT region, SUM(amount) AS total FROM orders GROUP BY region ORDER BY region' })
    assert.deepEqual(grouped.columns, ['region', 'total'])
    assert.deepEqual(grouped.rows, [['east', 30.5], ['west', 7]])
    assert.equal(grouped.rowCount, 2)
    assert.equal(grouped.truncated, false)
    assert.equal(grouped.durationMs >= 0, true)

    const limited = await f.service.executeQuery({ connectionId: conn.id, sql: 'SELECT id FROM orders ORDER BY id', maxRows: 2 })
    assert.deepEqual(limited.rows, [[1], [2]])
    assert.equal(limited.truncated, true)
    assert.equal(limited.limit, 2)

    const cte = await f.service.executeQuery({ connectionId: conn.id, sql: 'WITH big AS (SELECT * FROM orders WHERE amount >= 10) SELECT COUNT(*) AS n FROM big' })
    assert.deepEqual(cte.rows, [[2]])

    // Read-only is enforced again by the SQLite driver, even when bypassing the SQL gate.
    await assert.rejects(executeSql({ kind: 'sqlite', filePath: f.file }, undefined, 'DELETE FROM orders', { directSqlite: true }), (e) => e.code === 'QUERY_FAILED' && /readonly|read-only/i.test(e.detail))
    // Writes are stopped before reaching the database.
    await assert.rejects(f.service.executeQuery({ connectionId: conn.id, sql: 'DELETE FROM orders' }), (e) => e.code === 'QUERY_REJECTED' && e.reason === 'NOT_SELECT')
    const after = await f.service.executeQuery({ connectionId: conn.id, sql: 'SELECT COUNT(*) AS n FROM orders' })
    assert.deepEqual(after.rows, [[3]])

    // Bad SQL surfaces driver detail as a query failure.
    await assert.rejects(f.service.executeQuery({ connectionId: conn.id, sql: 'SELECT nope FROM missing_table' }), (e) => e.code === 'QUERY_FAILED' && typeof e.detail === 'string' && /missing_table/.test(e.detail))
    await assert.rejects(f.service.executeQuery({ connectionId: conn.id, sql: 'SELECT 1', maxRows: 0 }), /maxRows/)
    await assert.rejects(f.service.executeQuery({ connectionId: 'conn-missing', sql: 'SELECT 1' }), (e) => e.code === 'NOT_FOUND')

    const missing = await f.service.createConnection({ name: '不存在的文件', kind: 'sqlite', filePath: join(f.dir, 'nope.sqlite') })
    const failed = await f.service.testConnection(missing.id)
    assert.equal(failed.result.ok, false)
    assert.equal(failed.connection.lastTestStatus, 'error')
    await assert.rejects(f.service.executeQuery({ connectionId: missing.id, sql: 'SELECT 1' }), (e) => e.code === 'DB_UNAVAILABLE')

    // Deleting a connection linked to a table is refused; unlinking then allows deletion.
    const lib = await f.store.createLibrary({ name: '订单分析' })
    const table = await f.store.createTable(lib.id, { name: '订单明细', tableName: 'orders', database: 'main', connectionId: conn.id })
    await assert.rejects(f.service.deleteConnection(conn.id), (e) => e.code === 'IN_USE')
    await f.store.updateTable(lib.id, table.id, { connectionId: '' })
    await f.service.deleteConnection(conn.id)
  } finally { await f.cleanup() }
})

test('listTables returns tables and views on a SQLite connection without exposing secrets', async () => {
  const f = await sqliteFixture()
  try {
    const conn = await f.service.createConnection({ name: '本地订单库', kind: 'sqlite', filePath: f.file })
    const listed = await f.service.listTables(conn.id)
    assert.equal(listed.connection.id, conn.id)
    assert.equal(listed.connection.kind, 'sqlite')
    assert.deepEqual(listed.tables.map(t => [t.name, t.type]), [['customers', 'table'], ['order_totals', 'view'], ['orders', 'table']])
    assert.equal(listed.count, 3)
    assert.equal(listed.tables[0].schema, '')
    assert.equal('password' in listed.connection, false)
    const fallback = await f.service.executeQuery({ connectionId: conn.id, sql: "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 500", maxRows: 500 })
    assert.deepEqual(fallback.columns.map(name => name.toLowerCase()), ['name', 'type'])
    assert.deepEqual(fallback.rows.map(row => row[0]), ['customers', 'order_totals', 'orders'])
    await assert.rejects(f.service.listTables('conn-missing'), (e) => e.code === 'NOT_FOUND')
    await assert.rejects(f.service.listTables(''), /需要数据库连接/)
    const missing = await f.service.createConnection({ name: '不存在', kind: 'sqlite', filePath: join(f.dir, 'nope.sqlite') })
    await assert.rejects(f.service.listTables(missing.id), (e) => e.code === 'DB_UNAVAILABLE')
  } finally { await f.cleanup() }
})

test('connections work without a credential service for SQLite and refuse password storage for network kinds', async () => {
  const f = await sqliteFixture()
  try {
    const service = createConnectionService({ store: f.store, baseDir: f.dir })
    const conn = await service.createConnection({ name: '无凭证 SQLite', kind: 'sqlite', filePath: f.file })
    assert.equal(conn.hasPassword, false)
    assert.deepEqual((await service.executeQuery({ connectionId: conn.id, sql: 'SELECT 1 AS ok' })).rows, [[1]])
    await assert.rejects(service.createConnection({ name: '带密码', kind: 'mysql', host: 'h', user: 'u', database: 'd', password: 'x' }), (e) => e.code === 'NO_CREDENTIALS')
    // Without a password a network connection metadata entry can still be saved.
    const noPass = await service.createConnection({ name: '免密', kind: 'mysql', host: 'h', user: 'u', database: 'd' })
    assert.equal(noPass.hasPassword, false)
  } finally { await f.cleanup() }
})
