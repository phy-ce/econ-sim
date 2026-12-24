import {build} from 'esbuild'
import {copyFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
await build({
  absWorkingDir:fileURLToPath(new URL('../',import.meta.url)),
  entryPoints:{world:'tools/world.worker.mjs',simulation:'worker/src/sim.worker.ts',economy:'tools/economy.mjs'}, outdir:'dist',
  bundle:true, minify:true, platform:'browser',
  // A git worktree shares node_modules with main, so name this checkout's own simulation.
  alias:{'@econ/sim':fileURLToPath(new URL('../../sim/src/index.ts',import.meta.url))}
})
// The rules text stays out of the bundles: the dictionary window loads one language when it opens.
for(const lang of ['ko','en']){
  const name=`encyclopedia.${lang}.json`
  await copyFile(new URL('../../sim/text/'+name,import.meta.url),new URL('../dist/'+name,import.meta.url))
}
