import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'

const require = createRequire(import.meta.url)

let cachedClient
function loadClient() {
  if (cachedClient) return cachedClient
  let definition
  globalThis.window = { __ModuleLoader__: { load(def) { definition = def } } }
  require('../client.js')
  assert.ok(definition, 'client bundle registers with the module loader')
  const stub = { createElement() {}, useState() {}, useEffect() {}, useMemo() {}, useRef() {}, useCallback() {}, useId() {} }
  cachedClient = { definition, plugin: definition.factory(name => { assert.equal(name, 'react'); return stub }) }
  return cachedClient
}

test('client bundle id matches its package name and requires only the host React', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const { definition } = loadClient()
  assert.equal(definition.id, pkg.name)
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const requires = [...source.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(match => match[1])
  assert.deepEqual([...new Set(requires)], ['react'])
  assert.equal(/@deepseek-ai\/dsh-client-ui-primitives/.test(source), false)
})

test('client contributes a sidebar entry and a keyed main page using locale-bound text', async () => {
  const { plugin } = loadClient()
  let active = 'zh'
  assert.deepEqual(plugin.inject, ['slots', 'locale'])
  const dictionaries = {}
  const registrations = []
  const cleanups = []
  const ctx = {
    effect(fn) { const dispose = fn(); cleanups.push(dispose); return dispose },
    locale: {
      register(ns, dicts) { dictionaries[ns] = dicts; return () => {} },
      bind(ns) { return (key, params) => {
        let text = dictionaries[ns][active][key] ?? key
        if (params) for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value))
        return text
      } },
    },
    slots: {
      inject(slot, callback) { const dispose = callback(); cleanups.push(dispose); return dispose },
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
  }
  plugin.apply(ctx)
  const sidebar = registrations.find(entry => entry.options.name === 'sidebar.panellist')
  const main = registrations.find(entry => entry.options.name === 'main')
  const seat = registrations.find(entry => entry.options.name === 'conversation.input.left')
  assert.ok(sidebar, 'sidebar entry registered')
  assert.ok(main, 'main page registered')
  assert.ok(seat, 'composer toolbar picker registered')
  assert.equal(seat.options.id, 'semantic-layer-binding')
  assert.equal(seat.component.name, 'SemanticBindingSeat')
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))
  assert.equal(sidebar.options.id, main.options.key, 'sidebar id selects the main panel')
  const sourceText = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.equal(/sl-nav-btn|section === 'connections'/.test(sourceText), false, 'database connections are not a sidebar tab')
  assert.match(sourceText, /openConnectionManager/)
  assert.doesNotMatch(sourceText, /SQLConsole|setSqlOpen|loadIntoSql|linkToQuery|sqlConsole:/, 'client offers no manual SQL query entry point')
  assert.equal(sidebar.options.order, 20)
  assert.equal(sidebar.options.label(), '语义层')
  for (const entry of [sidebar, main, seat]) assert.equal(entry.options.locale, 'semanticLayer')
  const t = ctx.locale.bind('semanticLayer')
  assert.equal(t('languageTag'), 'zh-CN')
  assert.deepEqual(['knowledge', 'metrics', 'templateList', 'allRelationships'].map(key => t(key)), ['知识', '指标', '分析案例', '全部关联关系'])
  active = 'en'
  assert.equal(sidebar.options.label(), 'Semantic layer')
  assert.equal(t('languageTag'), 'en')
  assert.deepEqual(['knowledge', 'metrics', 'templateList', 'allRelationships'].map(key => t(key)), ['Knowledge', 'Metrics', 'Analysis examples', 'All relationships'])
  assert.equal(t('bindSelectedTitle', { name: '订单' }), 'This conversation uses semantic library “订单”; it is added to the conversation context automatically')
  active = 'zh'
  assert.equal(sidebar.options.label(), '语义层')
  assert.equal(sidebar.component.name, 'SemanticPanelIcon')
  assert.equal(main.component.name, 'SemanticLayerPage')
  assert.ok(dictionaries.semanticLayer.zh)
  assert.ok(dictionaries.semanticLayer.en)
})

test('Chinese and English dictionaries carry the same keys and cover every literal t() call', async () => {
  const { plugin } = loadClient()
  const dictionaries = {}
  const noop = () => () => {}
  plugin.apply({
    effect: fn => fn(), locale: { register: (ns, d) => { dictionaries[ns] = d; return () => {} }, bind: () => k => k },
    slots: { inject: (_s, cb) => cb(), register: () => noop },
  })
  const { zh, en } = dictionaries.semanticLayer
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const [key, value] of Object.entries(zh)) {
    assert.equal(typeof value, 'string', key)
    assert.ok(value.trim() !== '', key)
    assert.ok(typeof en[key] === 'string' && en[key].trim() !== '', key)
  }
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const literals = new Set([...source.matchAll(/\bt\('([A-Za-z0-9_]+)'/g)].map(match => match[1]))
  const missing = [...literals].filter(key => !(key in zh))
  assert.deepEqual(missing, [])
  // Keys passed through variables or map tables.
  const dynamic = ['colName', 'colTableName', 'colDbName', 'colDescription', 'colTags', 'colFieldName', 'colFieldType', 'colFieldMeaning', 'colFieldAlias', 'colFieldExample', 'colActions']
  for (const key of dynamic) assert.ok(key in zh && key in en, key)
  for (const key of ['exampleQuestion', 'exampleApproach', 'exampleCaveats', 'exampleReference', 'relatedMetrics', 'draft', 'verified', 'deprecated']) {
    assert.ok(zh[key] && en[key], key)
  }
  // Every interpolation placeholder exists in both languages.
  for (const key of Object.keys(zh)) {
    const a = [...zh[key].matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
    const b = [...en[key].matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
    assert.deepEqual(a, b, `placeholders differ for ${key}`)
  }
})

test('page styles use only theme tokens, not literal colours, and the component never imports host client packages', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const start = source.indexOf('const CSS = `')
  const end = source.indexOf('`\n\n    /* ---', start)
  assert.ok(start > 0 && end > start)
  const css = source.slice(start + 'const CSS = `'.length, end)
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'no hex colours')
  assert.equal(/\b(rgb|rgba|hsl|hsla)\(/.test(css), false, 'no literal functional colours')
  const vars = [...css.matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1])
  const allowed = new Set([
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-overlay',
    '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-brand-primary',
    '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-warn-primary', '--dsw-alias-state-success-primary',
    '--dsw-font-mono',
  ])
  for (const v of vars) assert.ok(allowed.has(v) || v.startsWith('--sl-'), `unexpected CSS variable ${v}`)
  const seatStart = source.indexOf('const SEAT_CSS = `')
  const seatEnd = source.indexOf('`\n\n    /* ---', seatStart)
  assert.ok(seatStart > 0 && seatEnd > seatStart)
  const seatCss = source.slice(seatStart + 'const SEAT_CSS = `'.length, seatEnd)
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(seatCss), false, 'no hex colours in composer chip')
  assert.equal(/\b(rgb|rgba|hsl|hsla)\(/.test(seatCss), false, 'no literal functional colours in composer chip')
  for (const v of [...seatCss.matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1])) assert.ok(allowed.has(v) || v.startsWith('--sl-'), `unexpected composer CSS variable ${v}`)
  // All custom classes are namespaced to this plugin.
  const classes = [...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1])
  for (const c of classes) {
    if (c.startsWith('sl-')) continue
    // keyframe names and numeric fractions like .85s / .18s appear after digits, not as class selectors
    assert.fail(`unexpected global class selector .${c}`)
  }
})
