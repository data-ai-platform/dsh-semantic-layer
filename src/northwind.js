/** Install the offline Northwind example through the ordinary semantic store. */
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, link, mkdir, readFile, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const NORTHWIND_EXAMPLE_KEY = 'northwind-v1'
export const NORTHWIND_NAME = 'Northwind 示例语义库'
export const NORTHWIND_CONNECTION = 'Northwind 示例数据库'
export const NORTHWIND_PATH = 'examples/northwind-v1.db'
const bundledDatabase = new URL('../examples/northwind.db', import.meta.url)
const bundledSemantics = new URL('../examples/northwind-semantic.json', import.meta.url)

async function installDatabase(dataDir) {
  const destination = join(dataDir, NORTHWIND_PATH)
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 })
  const temporary = `${destination}.${randomUUID()}.tmp`
  try {
    await copyFile(bundledDatabase, temporary, constants.COPYFILE_EXCL)
    try {
      // Publish the complete file without replacing an existing local copy.
      await link(temporary, destination)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const [bundled, local] = await Promise.all([readFile(temporary), readFile(destination)])
      if (!bundled.equals(local)) throw new Error(`Northwind example path already contains a different file: ${destination}`)
    }
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

function availableName(base, records) {
  const names = new Set(records.map(item => item.name.toLowerCase()))
  let name = base
  for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = `${base} (${suffix})`
  return name
}

function resolveReference(index, name) {
  if (!index.has(name)) throw new Error(`Unknown Northwind template reference: ${name}`)
  return index.get(name)
}

export async function populateNorthwind(store, dataDir) {
  const template = JSON.parse(await readFile(bundledSemantics, 'utf8'))
  const { libraries, connections } = await store.read()
  const connection = await store.createConnection({
    name: availableName(NORTHWIND_CONNECTION, connections), kind: 'sqlite', filePath: NORTHWIND_PATH,
    description: '插件随附的离线 Northwind 演示数据，以只读方式打开，无需凭证。',
  })
  const library = await store.createLibrary({
    name: availableName(template.name, libraries.filter(lib => lib.scope === 'user')),
    description: template.description,
  })
  const createdTables = new Map()
  for (const table of template.tables) {
    const created = await store.createTable(library.id, { ...table, connectionId: connection.id })
    createdTables.set(table.tableName, created.id)
  }
  const tableId = name => resolveReference(createdTables, name)
  const scopeId = name => name === 'all' ? name : tableId(name)
  for (const { fromTable, toTable, ...relationship } of template.relationships) {
    await store.createRelationship(library.id, {
      ...relationship, fromTableId: tableId(fromTable), toTableId: tableId(toTable),
    })
  }
  const createdMetrics = new Map()
  for (const { table, ...metric } of template.metrics) {
    const created = await store.createMetric(library.id, { ...metric, tableId: tableId(table) })
    createdMetrics.set(metric.name, created.id)
  }
  for (const { scope, ...rule } of template.analysisRules) {
    await store.createAnalysisRule(library.id, { ...rule, scope: scopeId(scope) })
  }
  for (const document of template.documents) await store.createDocument(library.id, document)
  for (const { scope, metrics, ...example } of template.sqlTemplates) {
    await store.createSqlTemplate(library.id, {
      ...example, scope: scopeId(scope), metricIds: metrics.map(name => resolveReference(createdMetrics, name)),
    })
  }
  for (const question of template.recommendedQuestions) await store.createRecommendedQuestion(library.id, question)
  await installDatabase(dataDir)
}
