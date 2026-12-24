import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'

// Use the Atlas worker entry and local simulation, with only the browser message port replaced.
test('the worker rejects a stale instant cancellation after work starts', { timeout: 30000 }, async t => {
  const resolve = path => fileURLToPath(new URL(path,import.meta.url))
  const bundle = await build({
    entryPoints:[resolve('../../client/src/sim.worker.ts')],
    alias:{'@econ/sim':resolve('../../sim/src/index.ts')},
    bundle:true, platform:'browser', write:false,
  })
  const worker = new Worker(`
    const {parentPort} = require('node:worker_threads')
    globalThis.self = {postMessage: state => parentPort.postMessage(state)}
    ${bundle.outputFiles[0].text}
    parentPort.on('message', data => self.onmessage({data}))
  `, {eval:true})
  t.after(()=>worker.terminate())
  const request = async message => {
    const response = once(worker,'message')
    worker.postMessage(message)
    const [result] = await response
    assert.equal(result.type,'state')
    return result
  }
  const command = cmd => request({type:'command',cmd})
  const {world} = await request({type:'new',seed:42})
  const player = world.companies.find(c=>c.isPlayer)
  const {regionId,typeId,methodId} = world.buildings.find(b=>b.companyId===player.id && b.typeId==='admin')
  const start = async () => {
    const result = await command({type:'build',regionId,typeId,methodId})
    assert.deepEqual(result.errors,[])
    const job = result.world.constructions.find(j=>j.companyId===player.id && j.typeId===typeId)
    assert.deepEqual([job.spent,job.points],[0,0])
    return {type:'cancelConstruction',constructionId:job.id}
  }
  const cancel = await start()
  const find = result => result.world.constructions.find(j=>j.id===cancel.constructionId)
  // The click is based on the zero-cost snapshot, but the worker advances first.
  const invested = find(await request({type:'stepOnce'}))
  assert.ok(invested.points>0 || invested.spent>0)
  const stale = await command({...cancel,onlyIfUntouched:true})
  assert.match(stale.errors[0].text,/공사에 투입/)
  assert.deepEqual(find(stale),invested)
  const confirmed = await command(cancel)
  assert.deepEqual(confirmed.errors,[])
  assert.equal(find(confirmed),undefined)
  const fresh = await start()
  const immediate = await command({...fresh,onlyIfUntouched:true})
  assert.deepEqual(immediate.errors,[])
  assert.ok(!immediate.world.constructions.some(j=>j.id===fresh.constructionId))
})
