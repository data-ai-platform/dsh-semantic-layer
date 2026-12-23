import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONNECTION_KINDS, CONNECTION_PROVIDERS, connectionCapabilities, createStore, validateConnectionCreate } from '../src/semantic/store.js'
import { sslOption } from '../src/data-sources/db-connections.js'
import { guardReadOnlySql } from '../src/data-sources/sql-guard.js'
import { createConnectionService } from '../src/data-sources/connections.js'
import { createSemanticTools } from '../src/tools.js'

const metadata = { name: 'warehouse', host: 'db.example.test', user: 'readonly', database: 'analytics' }

test('connection catalog covers every reference option and keeps SQLite', async () => {
  assert.deepEqual(new Set(CONNECTION_KINDS), new Set(['mysql', 'postgres', 'clickhouse', 'mssql', 'snowflake', 'databricks', 'bigquery', 'trino', 'presto', 'starburst', 'athena', 'motherduck', 'sqlite']))
  assert.deepEqual(new Set(CONNECTION_PROVIDERS), new Set(['mariadb', 'starrocks', 'redshift', 'alloydb', 'cloud-sql', 'rds']))
  assert.ok(CONNECTION_KINDS.every(kind => connectionCapabilities(kind)?.label))
  const upsert = createSemanticTools({}).find(tool => tool.name === 'semantic_upsert_connection')
  assert.deepEqual(upsert.parameters.properties.kind.enum, CONNECTION_KINDS)
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const clientKinds = ['TRINO_KINDS', 'WAREHOUSE_KINDS', 'CLOUD_IDENTITY_KINDS', 'CONNECTION_KINDS'].flatMap(name =>
    [...(source.match(new RegExp(`const ${name} = \\[([^\\n]+)\\]`))?.[1] || '').matchAll(/'([a-z]+)'/g)].map(match => match[1]))
  assert.deepEqual(new Set(clientKinds), new Set(CONNECTION_KINDS))
})

test('BigQuery and Athena persist only cloud configuration and reject passwords and custom endpoints', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sl-cloud-identity-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'knowledge.json')
  const store = createStore(file)
  const service = createConnectionService({ store })
  const list = createSemanticTools(store, service).find(tool => tool.name === 'semantic_list_connections')
  for (const config of [
    { kind: 'bigquery', name: 'Google', database: 'example-project/analytics', location: 'US' },
    { kind: 'athena', name: 'AWS', database: 'AwsDataCatalog/analytics', location: 'us-east-1', warehouseId: 'semantic-readonly' },
  ]) {
    await assert.rejects(service.createConnection({ ...config, password: 'fake-secret' }), { code: 'INVALID_INPUT' })
    const saved = await service.createConnection(config)
    assert.equal(saved.ssl, true)
    assert.equal(saved.location, config.location)
    assert.equal(saved.warehouseId, config.warehouseId)
    assert.equal(saved.hasPassword, false)
    for (const patch of [{ password: 'fake-secret' }, { host: 'invalid.test' }, { ssl: false }, { location: 'https://invalid.test/' }]) {
      await assert.rejects(service.updateConnection(saved.id, patch), { code: 'INVALID_INPUT' })
    }
  }
  const listed = await list.execute({})
  assert.match(listed.text, /example-project\/analytics · US · 宿主云身份/)
  assert.match(listed.text, /AwsDataCatalog\/analytics · us-east-1 · semantic-readonly/)
  assert.equal(listed.data.connections.find(item => item.kind === 'athena').warehouseId, 'semantic-readonly')
  assert.doesNotMatch(await readFile(file, 'utf8'), /fake-secret/)
})

test('cloud warehouses require fixed TLS endpoints and validated warehouse context', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sl-warehouse-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createStore(join(dir, 'knowledge.json'))
  for (const config of [
    { kind: 'snowflake', name: 'Snow', host: 'org-account.snowflakecomputing.com', database: 'ANALYTICS/PUBLIC', warehouseId: 'COMPUTE_WH', user: 'REPORT_READER' },
    { kind: 'databricks', name: 'Databricks', host: 'dbc-example.cloud.databricks.com', database: 'main/default', warehouseId: '0011223344556677' },
  ]) {
    const saved = await store.createConnection(config)
    assert.equal(saved.port, 443)
    assert.equal(saved.ssl, true)
    assert.equal((await store.getConnection(saved.id)).warehouseId, config.warehouseId)
    for (const patch of [{ ssl: false }, { port: 80 }, { host: 'attacker.test' }, { warehouseId: '' }, { database: 'no_schema' }]) {
      await assert.rejects(store.updateConnection(saved.id, patch), { code: 'INVALID_INPUT' })
    }
  }
})

test('SQL Server requires TLS and leaves T-SQL unwrapped for the driver', () => {
  const config = { ...metadata, kind: 'mssql' }
  assert.equal(validateConnectionCreate(config).port, 1433)
  assert.equal(validateConnectionCreate(config).ssl, true)
  assert.throws(() => validateConnectionCreate({ ...config, ssl: false }), /TLS/)
  const sql = 'WITH [year] AS (SELECT 1 AS [value]) SELECT * FROM [year] ORDER BY [value]'
  assert.equal(guardReadOnlySql(sql, { dialect: 'mssql' }).wrapped, sql)
  assert.throws(() => guardReadOnlySql('SELECT 1 INTO [copy]', { dialect: 'mssql' }), { code: 'QUERY_REJECTED' })
})

test('Trino-family profiles require HTTPS and a catalog/schema pair', () => {
  for (const kind of ['trino', 'presto', 'starburst']) {
    const config = { ...metadata, database: 'hive/analytics', kind }
    assert.equal(validateConnectionCreate(config).port, 443)
    assert.equal(validateConnectionCreate(config).ssl, true)
    assert.throws(() => validateConnectionCreate({ ...config, ssl: false }), /HTTPS/)
    assert.throws(() => validateConnectionCreate({ ...config, database: 'hive' }), /catalog\/schema/)
    assert.match(guardReadOnlySql('WITH t AS (SELECT 1) SELECT * FROM t', { dialect: kind, maxRows: 1 }).wrapped, /LIMIT 2$/)
    assert.throws(() => guardReadOnlySql('SELECT * FROM TABLE(example())', { dialect: kind }), { code: 'QUERY_REJECTED' })
  }
})

test('protocol templates validate engine and default port and TLS without changing legacy defaults', () => {
  for (const [provider, kind, port, ssl] of [
    ['mariadb', 'mysql', 3306, false], ['starrocks', 'mysql', 9030, false],
    ['redshift', 'postgres', 5439, true], ['alloydb', 'postgres', 5432, true],
    ['cloud-sql', 'mysql', 3306, true], ['cloud-sql', 'postgres', 5432, true],
    ['rds', 'mysql', 3306, true], ['rds', 'postgres', 5432, true],
  ]) {
    const fields = validateConnectionCreate({ ...metadata, provider, kind })
    assert.equal(fields.provider, provider)
    assert.equal(fields.port, port)
    assert.equal(fields.ssl, ssl)
    if (ssl) assert.deepEqual(sslOption(fields), kind === 'mysql'
      ? { rejectUnauthorized: true, verifyIdentity: true } : { rejectUnauthorized: true })
  }
  for (const provider of ['starrocks', 'snowflake', '__proto__']) {
    assert.throws(() => validateConnectionCreate({ ...metadata, kind: 'postgres', provider }), { code: 'INVALID_INPUT' })
  }
  assert.deepEqual(sslOption(validateConnectionCreate({ ...metadata, kind: 'mysql', ssl: true })), { rejectUnauthorized: false })
})

test('template metadata survives reopening; changing it invalidates test status without resetting the port', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sl-provider-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const filename = join(directory, 'knowledge.json')
  const store = createStore(filename)
  const existing = await store.createConnection({ ...metadata, kind: 'postgres', port: 15432 })
  await store.recordConnectionTest(existing.id, 'ok', '')
  await store.updateConnection(existing.id, { provider: 'alloydb' })
  const loaded = await createStore(filename).getConnection(existing.id)
  assert.equal(loaded.provider, 'alloydb')
  assert.equal(loaded.ssl, true)
  assert.equal(loaded.port, 15432)
  assert.equal(loaded.lastTestStatus, null)
  const before = await readFile(filename, 'utf8')
  await assert.rejects(store.updateConnection(existing.id, { provider: 'mariadb' }), { code: 'INVALID_INPUT' })
  assert.equal(await readFile(filename, 'utf8'), before)
})
