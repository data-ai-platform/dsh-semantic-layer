import { parentPort, workerData } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { parse } from 'csv-parse'
import ExcelJS from 'exceljs'
import yauzl from 'yauzl'
import { LIMITS } from '../../semantic/store.js'

const MAX_EXPANDED_BYTES = 40 * 1024 * 1024
const MAX_ROWS = 50_000
const MAX_COLUMNS = 300
const MAX_CELLS = 1_000_000
const MAX_SHEETS = 20
const MAX_CELL_LENGTH = 32_767

class InvalidImport extends Error {}
const invalid = reason => { throw new InvalidImport(reason) }
const blank = value => value === null || value === undefined || value === ''
const quote = value => `"${value.replaceAll('"', '""')}"`

function uniqueName(label, fallback, used, max) {
  let base = label.trim().replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || fallback
  if (/^\d|^sqlite_/i.test(base)) base = '_' + base
  let name = base.slice(0, max)
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const suffix = '_' + n
    name = base.slice(0, max - suffix.length) + suffix
  }
  used.add(name.toLowerCase())
  return name
}

// Check actual expanded sizes before letting the workbook reader build an in-memory model.
async function checkArchive(buffer) {
  const zip = await new Promise((resolve, reject) => yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, opened) => err ? reject(err) : resolve(opened)))
  try {
    if (zip.entryCount > 2048) invalid('IMPORT_LIMIT')
    let expanded = 0
    for await (const entry of zip.eachEntry()) {
      if (entry.uncompressedSize > MAX_EXPANDED_BYTES - expanded) invalid('IMPORT_LIMIT')
      const stream = await new Promise((resolve, reject) => zip.openReadStream(entry, (err, opened) => err ? reject(err) : resolve(opened)))
      for await (const chunk of stream) {
        expanded += chunk.length
        if (expanded > MAX_EXPANDED_BYTES) invalid('IMPORT_LIMIT')
      }
    }
  } finally {
    zip.close()
  }
}

function excelValue(value) {
  if (value == null || ['string', 'number', 'boolean'].includes(typeof value)) return value ?? null
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString() : null
  if (Object.hasOwn(value, 'formula') || Object.hasOwn(value, 'sharedFormula')) return excelValue(value.result)
  if (Array.isArray(value.richText)) return value.richText.map(part => part.text).join('')
  if (typeof value.text === 'string') return value.text
  return typeof value.error === 'string' ? value.error : null
}

async function* csvRows(buffer) {
  let text
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer) } catch { invalid('CSV_ENCODING') }
  if (text.includes('\0')) invalid('CSV_ENCODING')
  const parser = parse({ bom: true, skip_empty_lines: true, relax_column_count: true, max_record_size: 512 * 1024 })
  parser.end(text)
  try { yield* parser } catch (error) {
    invalid(error.code === 'CSV_MAX_RECORD_SIZE' ? 'IMPORT_LIMIT' : 'INVALID_CSV')
  } finally { parser.destroy() }
}

function infer(value, csv) {
  if (typeof value === 'boolean') return 'INTEGER'
  if (typeof value === 'number') return Number.isSafeInteger(value) ? 'INTEGER' : Number.isFinite(value) ? 'REAL' : 'TEXT'
  if (csv && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    const number = Number(value)
    // Preserve identifiers and numbers with more significant digits than JS can round-trip.
    if (!value.includes('.')) return Number.isSafeInteger(number) ? 'INTEGER' : 'TEXT'
    if (Number.isFinite(number) && value.replace(/[-.]/g, '').replace(/^0+/, '').length <= 15) return 'REAL'
  }
  return 'TEXT'
}

function mergeType(left, right) {
  if (!left || left === right) return right
  return left === 'TEXT' || right === 'TEXT' ? 'TEXT' : 'REAL'
}

async function materialize(db, rawRows, { name, tableName, csv, budget }) {
  let header
  let types
  const rows = []
  for await (const raw of rawRows) {
    if (raw.length > MAX_COLUMNS) invalid('IMPORT_LIMIT')
    if (raw.every(value => blank(value) || (!header && typeof value === 'string' && !value.trim()))) continue
    if (raw.some(value => typeof value === 'string' && value.length > MAX_CELL_LENGTH)) invalid('IMPORT_LIMIT')
    if (!header) {
      header = raw.map(value => blank(value) ? '' : String(value).trim())
      types = Array(header.length).fill(null)
      continue
    }
    if ((csv && raw.length !== header.length) || raw.length > header.length) invalid('ROW_SHAPE')
    budget.cells += header.length
    if (++budget.rows > MAX_ROWS || budget.cells > MAX_CELLS) invalid('IMPORT_LIMIT')
    const row = Array.from({ length: header.length }, (_, col) => {
      const value = raw[col]
      if (blank(value)) return null
      types[col] = mergeType(types[col], infer(value, csv))
      return value
    })
    rows.push(row)
  }
  if (!header) return null
  const used = new Set()
  const fields = header.map((label, index) => {
    const name = uniqueName(label, `column_${index + 1}`, used, LIMITS.fieldName)
    return { name, type: types[index] || 'TEXT', ...(label && label !== name && { alias: label.slice(0, LIMITS.fieldAlias) }) }
  })
  db.exec(`CREATE TABLE ${quote(tableName)} (${fields.map(field => `${quote(field.name)} ${field.type}`).join(', ')})`)
  const insert = db.prepare(`INSERT INTO ${quote(tableName)} VALUES (${fields.map(() => '?').join(', ')})`)
  for (const row of rows) insert.run(...row.map((value, index) => value === null ? null : fields[index].type === 'TEXT' ? String(value) : Number(value)))
  return { name, tableName, fields, rowCount: rows.length }
}

function* excelRows(sheet) {
  // ExcelJS rows are sparse; avoid materializing large ranges of absent cells.
  const rows = []
  sheet.eachRow(row => rows.push(row))
  if (rows.length > MAX_ROWS + 1) invalid('IMPORT_LIMIT')
  for (const row of rows) {
    if (row.cellCount > MAX_COLUMNS) invalid('IMPORT_LIMIT')
    const values = row.values.slice(1)
    yield Array.from(values, excelValue)
  }
}

async function main({ path, data, extension, stem, namespace, usedNames }) {
  const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  let workbook
  if (extension === '.xlsx') {
    try {
      await checkArchive(buffer)
      workbook = new ExcelJS.Workbook()
      await workbook.xlsx.load(buffer, { ignoreNodes: ['drawing', 'picture', 'conditionalFormatting', 'dataValidations'] })
    } catch (error) {
      if (error instanceof InvalidImport) throw error
      invalid('INVALID_XLSX')
    }
    if (workbook.worksheets.length > MAX_SHEETS) invalid('IMPORT_LIMIT')
  }
  const db = new DatabaseSync(path)
  const used = new Set(usedNames.map(name => name.toLowerCase()))
  const tables = []
  const budget = { rows: 0, cells: 0 }
  const add = async (rawRows, name, label, fallback, csv) => {
    const tableName = uniqueName(label, fallback, used, LIMITS.tableName)
    const table = await materialize(db, rawRows, { name: name.trim().slice(0, LIMITS.tableNameLabel) || tableName, tableName, csv, budget })
    if (table) tables.push(table)
    else used.delete(tableName.toLowerCase())
  }
  try {
    db.exec('BEGIN')
    if (!workbook) await add(csvRows(buffer), stem, namespace, 'data', true)
    else {
      for (const [index, sheet] of workbook.worksheets.entries()) {
        await add(excelRows(sheet), sheet.name, `${namespace}_${sheet.name}`, `sheet_${index + 1}`, false)
      }
    }
    if (!tables.length) invalid('EMPTY_FILE')
    db.exec('COMMIT')
    return tables
  } finally { db.close() }
}

try {
  parentPort.postMessage({ tables: await main(workerData) })
} catch (error) {
  parentPort.postMessage(error instanceof InvalidImport ? { reason: error.message } : { failure: true })
}
