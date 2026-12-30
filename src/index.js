/** Host half of the semantic-layer bundle: store, agent tools and HTTP API. */
import { createActivity, guardUpdates, maintenance } from './update-host.js'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

import { createStore, SemanticError } from './semantic/store.js'
import { createSemanticTools } from './tools.js'
import { createSemanticApiHandler } from './http.js'
import { createConnectionService } from './data-sources/connections.js'
import { createBindingStore } from './semantic/bindings.js'
import { buildSessionSemanticContext, SESSION_CONTEXT_NAME } from './semantic/semantic-context.js'
import { NORTHWIND_EXAMPLE_KEY, populateNorthwind } from './northwind.js'

export const name = 'semantic-layer'

/**
 * Resolve the data file. `dataDir` in the row config wins; otherwise the
 * knowledge lives beside other DSH user data under DSH_HOME.
 */
function resolveDataDir(config) {
  const configured = config?.dataDir
  if (typeof configured === 'string' && configured.trim() !== '') return resolve(configured.trim())
  const home = process.env.DSH_HOME ?? process.env.DSH_PROFILE_DIR ?? join(homedir(), '.dsh')
  return join(home, 'semantic-layer')
}

export function apply(ctx, config = {}) {
  const activity = createActivity()
  const updates = maintenance('dsh-semantic-layer')
  ctx.effect(() => guardUpdates(activity.busy), 'semantic-layer: update protection')
  ctx.inject(['connection'], scoped => {
    if (!scoped.connection?.fetch) return
    scoped.effect(() => {
      const dispose = scoped.connection.fetch.register({
        path: '/api/dsh-semantic-layer/cloud',
        methods: ['POST'],
        requestBody: 'buffered',
        async fetch(request) {
          const input = await request.json().catch(() => null)
          if (input?.action !== 'maintenance') return new Response(null, { status: 400 })
          return Response.json(await updates(input), { headers: { 'cache-control': 'no-store' } })
        },
      })
      return () => { void dispose() }
    }, 'semantic-layer: update API')
  })
  const dataDir = resolveDataDir(config)
  const store = createStore(join(dataDir, 'knowledge.json'), {
    example: {
      key: NORTHWIND_EXAMPLE_KEY,
      populate: store => populateNorthwind(store, dataDir),
      onError: error => ctx.logger?.warn?.('semantic-layer: Northwind example initialization failed', error),
    },
  })
  // Resolve the credential service per operation: it may mount after this plugin.
  const credentials = {
    readRecord(key) {
      const service = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
      return service ? service.readRecord(key) : Promise.resolve(undefined)
    },
    modifyRecord(key, mutate) {
      const service = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
      if (!service) return Promise.reject(new SemanticError('NO_CREDENTIALS', '当前 DSH 未提供凭证服务，无法保存数据库密码'))
      return service.modifyRecord(key, mutate)
    },
    deleteRecord(key) {
      const service = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
      return service ? service.deleteRecord(key) : Promise.resolve()
    },
  }
  const connections = createConnectionService({ store, credentials, baseDir: dataDir, timeouts: config.timeouts })
  const bindings = createBindingStore(join(dataDir, 'bindings.json'))
  const makeTools = () => createSemanticTools(store, connections)

  // A library picked in the composer toolbar is injected into every prompt
  // assembly of that Session, so the model receives the definitions and linked
  // connections before it decides whether to write SQL.
  ctx.inject(['systemPrompt'], (promptCtx) => {
    promptCtx.effect(() => promptCtx.on('system-prompt/assemble', async (assembly, context, next) => {
      // Current AssembleContext supplies session directly; retain legacy callers.
      const sessionId = context?.session?.id ?? context?.agent?.session?.id
      if (typeof sessionId !== 'string') return next()
      const result = await next()
      try {
        const text = await buildSessionSemanticContext({ store, bindings, sessionId })
        if (text !== '') {
          const entry = { name: SESSION_CONTEXT_NAME, text, interpolate: false }
          const index = result.contexts.findIndex(item => item.name === SESSION_CONTEXT_NAME)
          if (index >= 0) result.contexts[index] = entry
          else result.contexts.push(entry)
        }
      } catch (error) {
        promptCtx.logger?.warn?.('semantic-layer: selected library context skipped', error)
      }
      return result
    }, { prepend: true }), 'semantic-layer: selected library prompt context')
  })

  // Tools and the HTTP API are optional halves: the store stays usable if a
  // profile omits either registry.
  ctx.inject(['tools'], (toolsCtx) => {
    for (const tool of makeTools()) {
      toolsCtx.effect(() => toolsCtx.tools.register({
        ...tool,
        execute: (...args) => activity.during(() => tool.execute(...args)),
      }), `semantic-layer: tool ${tool.name}`)
    }
  })

  ctx.inject(['webServer'], (webCtx) => {
    const handler = createSemanticApiHandler(store, {
      connections,
      bindings,
      onError: error => webCtx.logger?.error?.(error),
    })
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'prefix',
      path: '/semantic-layer/api',
      auth: 'required',
      handler: (...args) => activity.during(() => handler(...args)),
    }), 'semantic-layer: HTTP API')
  })
}
