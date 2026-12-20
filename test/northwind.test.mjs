import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { NORTHWIND_CONNECTION, NORTHWIND_EXAMPLE_KEY, NORTHWIND_NAME, NORTHWIND_PATH } from '../northwind.js'
import { createStore } from '../store.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'semantic-layer-northwind-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'knowledge.json')
  return { dir, file, store: createStore(file) }
}

function activate(dir) {
  const registered = new Map()
  const warnings = []
  const ctx = {
    inject(deps, fn) { if (deps.includes('tools')) fn(ctx) },
    effect(fn) { return fn() },
    tools: { register(tool) { registered.set(tool.name, tool); return () => {} } },
    logger: { warn(...args) { warnings.push(args) } },
  }
  apply(ctx, { dataDir: dir })
  return { run: async (name, args = {}) => (await registered.get(name).execute(args)).data, warnings }
}

function portableModel(model) {
  const fields = ({ id, createdAt, updatedAt, ...metadata }) => metadata
  const tables = new Map(model.tables.map(table => [table.id, table.tableName]))
  const metrics = new Map(model.metrics.map(metric => [metric.id, metric.name]))
  const scopeName = scope => scope === 'all' ? scope : tables.get(scope)
  return {
    name: model.name,
    description: model.description,
    tables: model.tables.map(({ connectionId, ...table }) => ({ ...fields(table), fields: table.fields.map(fields) })),
    metrics: model.metrics.map(({ tableId, ...metric }) => ({ ...fields(metric), table: tables.get(tableId) })),
    relationships: model.relationships.map(({ fromTableId, toTableId, ...relationship }) => ({
      ...fields(relationship), fromTable: tables.get(fromTableId), toTable: tables.get(toTableId),
    })),
    analysisRules: model.analysisRules.map(rule => ({ ...fields(rule), scope: scopeName(rule.scope) })),
    sqlTemplates: model.sqlTemplates.map(({ metricIds, ...example }) => ({
      ...fields(example), scope: scopeName(example.scope), metrics: metricIds.map(id => metrics.get(id)),
    })),
    recommendedQuestions: model.recommendedQuestions.map(fields),
  }
}

test('Host activation makes the bundled SQLite and example query immediately available', async t => {
  const { dir, store } = await fixture(t)
  const host = activate(dir)
  const second = activate(dir)
  const [firstList, secondList] = await Promise.all([host.run('semantic_list_libraries'), second.run('semantic_list_libraries')])
  assert.deepEqual(firstList, secondList)
  assert.equal(firstList.libraries.length, 1)
  assert.equal(firstList.connections.length, 1)
  const [library] = firstList.libraries
  const [connection] = firstList.connections
  assert.equal(library.name, NORTHWIND_NAME)
  assert.equal(connection.kind, 'sqlite')
  assert.equal((await store.getConnection(connection.id)).filePath, NORTHWIND_PATH)
  const installed = await readFile(join(dir, NORTHWIND_PATH))
  assert.ok(installed.equals(await readFile(new URL('../examples/northwind.db', import.meta.url))))

  const model = await store.getLibrary(library.id)
  assert.deepEqual(model.tables.map(table => [table.tableName, table.fields.length]), [
    ['Orders', 14], ['Order Details', 5], ['Customers', 11], ['Products', 10],
  ])
  assert.ok(model.tables.every(table => table.connectionId === connection.id))
  assert.equal(model.metrics.length, 2)
  assert.equal(model.relationships.length, 3)
  assert.equal(model.analysisRules.length, 2)
  assert.equal(model.recommendedQuestions.length, 1)
  const template = JSON.parse(await readFile(new URL('../examples/northwind-semantic.json', import.meta.url), 'utf8'))
  assert.deepEqual(portableModel(model), template)
  const result = await host.run('semantic_query', { connection: connection.id, sql: model.sqlTemplates[0].code })
  assert.deepEqual(result.columns, ['order_month', 'net_sales'])
  assert.equal(result.rowCount, 10)
  assert.equal(result.rows.reduce((sum, [, sales]) => sum + sales, 0), 33054490)
  assert.deepEqual(host.warnings, [])
  assert.deepEqual(second.warnings, [])
})

test('initialization preserves existing records, user edits and intentional deletion', async t => {
  const { dir, file, store } = await fixture(t)
  const existing = await store.createLibrary({ name: NORTHWIND_NAME, description: '已有语义库' })
  const existingConnection = await store.createConnection({ name: NORTHWIND_CONNECTION, kind: 'sqlite', filePath: 'custom.db' })
  const first = activate(dir)
  const { libraries, connections } = await first.run('semantic_list_libraries')
  assert.equal(libraries.length, 2)
  assert.deepEqual(await store.getLibrary(existing.id), existing)
  assert.deepEqual(await store.getConnection(existingConnection.id), existingConnection)
  const example = libraries.find(item => item.name === `${NORTHWIND_NAME} (2)`)
  const exampleConnection = connections.find(item => item.name === `${NORTHWIND_CONNECTION} (2)`)
  assert.ok(example && exampleConnection)
  await store.updateLibrary(example.id, { description: '用户的修改' })
  const edited = await readFile(file, 'utf8')
  await activate(dir).run('semantic_list_libraries')
  assert.equal(await readFile(file, 'utf8'), edited)
  await store.deleteLibrary(example.id)
  await store.deleteConnection(exampleConnection.id)
  const deleted = await readFile(file, 'utf8')
  const after = await activate(dir).run('semantic_list_libraries')
  assert.deepEqual(after.libraries.map(item => item.id), [existing.id])
  assert.deepEqual(after.connections.map(item => item.id), [existingConnection.id])
  assert.equal(await readFile(file, 'utf8'), deleted)
})

test('a previous Northwind installation is not overwritten by the richer template', async t => {
  const { dir, file, store } = await fixture(t)
  const library = await store.createLibrary({ name: NORTHWIND_NAME, description: '之前的自定义内容' })
  const before = JSON.stringify({ ...await store.read(), installedExamples: [NORTHWIND_EXAMPLE_KEY] })
  await writeFile(file, before)
  const { libraries } = await activate(dir).run('semantic_list_libraries')
  assert.deepEqual(libraries.map(item => item.id), [library.id])
  assert.equal(await readFile(file, 'utf8'), before)
})

test('a failed example install leaves existing knowledge unchanged and can retry', async t => {
  const { file, store } = await fixture(t)
  await store.createLibrary({ name: '已有语义库' })
  const before = await readFile(file, 'utf8')
  const errors = []
  const example = { key: 'test', onError: error => errors.push(error) }
  const failed = createStore(file, { example: { ...example, async populate(staged) {
    await staged.createLibrary({ name: '不完整的示例' })
    throw new Error('installation failed')
  } } })
  assert.equal((await failed.read()).libraries.length, 1)
  assert.equal(await readFile(file, 'utf8'), before)
  assert.equal(errors[0].message, 'installation failed')
  const retried = createStore(file, { example: { ...example, populate: staged => staged.createLibrary({ name: '完整的示例' }) } })
  assert.equal((await retried.read()).libraries.length, 2)
})
