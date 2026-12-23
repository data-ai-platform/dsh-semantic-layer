import assert from 'node:assert/strict'
import test from 'node:test'
import { createConnectionService } from '../src/data-sources/connections.js'
import { validateConnectionCreate } from '../src/semantic/store.js'
import { motherDuckQuery, motherDuckListColumns } from '../src/data-sources/drivers/motherduck-driver.js'

const connection = { ...validateConnectionCreate({ kind: 'motherduck', name: 'Warehouse', host: 'pg.us-east-1-aws.motherduck.com', database: 'analytics' }), id: 'conn-1' }
const token = 'fixture-not-a-real-credential'

test('MotherDuck verifies the official endpoint and attaches only the selected database', async () => {
  let closed = 0
  class Client {
    constructor(config) {
      assert.deepEqual(config, { host: connection.host, port: 5432, database: 'analytics', user: 'postgres', password: token,
        ssl: { rejectUnauthorized: true }, options: '--attach_mode=single', connectionTimeoutMillis: 10000, query_timeout: 15000 })
    }
    async connect() {}
    async query({ text, values, rowMode }) {
      assert.equal(rowMode, 'array')
      if (text.includes('information_schema.columns')) {
        assert.deepEqual(values, ['analytics', 'warehouse', "example'quoted"])
        return { fields: [{ name: 'column_name' }, { name: 'data_type' }], rows: [['key', 'BIGINT']] }
      }
      return { fields: [{ name: 'sl_ok' }], rows: [[1]] }
    }
    async end() { closed++ }
  }
  assert.equal(connection.user, 'postgres')
  assert.equal(connection.ssl, true)
  assert.deepEqual(await motherDuckQuery(connection, token, 'SELECT 1 AS sl_ok', { pgClient: Client }), { columns: ['sl_ok'], rows: [[1]] })
  assert.deepEqual(await motherDuckListColumns(connection, token, { tableName: "warehouse.example'quoted" }, { pgClient: Client }), [{ name: 'key', type: 'BIGINT', description: '' }])
  assert.equal(closed, 2)
})

test('MotherDuck is exposed through the connection service without exposing the credential', async () => {
  const calls = []
  class Client {
    async connect() {}
    async query({ text }) { calls.push(text); return { fields: [{ name: 'id' }], rows: [[1], [2]] } }
    async end() {}
  }
  const service = createConnectionService({
    store: { getConnection: async () => connection },
    credentials: { readRecord: async () => ({ kind: 'api-key', key: token }), modifyRecord() {} },
    timeouts: { pgClient: Client },
  })
  const result = await service.executeQuery({ connectionId: connection.id, sql: 'SELECT id FROM events', maxRows: 1 })
  assert.match(calls[0], /LIMIT 2$/)
  assert.equal(result.truncated, true)
  assert.deepEqual(result.rows, [[1]])
  assert.doesNotMatch(JSON.stringify(result), new RegExp(token))
  await assert.rejects(service.executeQuery({ connectionId: connection.id, sql: 'DELETE FROM events' }), { code: 'QUERY_REJECTED' })
  assert.equal(calls.length, 1)
})

test('MotherDuck refuses untrusted endpoints and sanitizes driver errors', async () => {
  class FailingClient {
    async connect() { throw new Error(token) }
    async end() {}
  }
  for (const patch of [{ host: 'other.test' }, { ssl: false }, { database: 'md:' }, { port: 999 }]) {
    await assert.rejects(motherDuckQuery({ ...connection, ...patch }, token, 'SELECT 1', { pgClient: FailingClient }), { code: 'INVALID_INPUT' })
  }
  await assert.rejects(motherDuckQuery(connection, token, 'SELECT 1', { pgClient: FailingClient }), err => err.code === 'DB_UNAVAILABLE' && !err.message.includes(token))
})
