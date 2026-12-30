import { NORTHWIND_NAME } from '../src/northwind.js'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'
import { maintenance } from '@data-ai-platform/dsh-plugin-sdk/host'

test('semantic tools block peer updates until their requests settle', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'semantic-updates-'))
  const other = maintenance('other', dataDir)
  const tools = []
  const ctx = {
    effect(fn) { const off = fn(); if (off) t.after(off) },
    inject(deps, fn) { if (deps.includes('tools')) fn(ctx) },
    tools: { register(tool) { tools.push(tool) } },
  }
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  apply(ctx, { dataDir })
  const pending = tools.find(tool => tool.name === 'semantic_search').execute({library:NORTHWIND_NAME,query:'orders'})
  const busy = [...globalThis[Symbol.for("dsh.analysis.maintenance.v1")]].some(check => check())
  await pending
  assert.equal(busy, true)
  assert.equal((await other({})).busy, false)
})
