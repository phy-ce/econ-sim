import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
await build({
  absWorkingDir:fileURLToPath(new URL('../',import.meta.url)),
  entryPoints:{world:'tools/world.worker.mjs',simulation:'../client/src/sim.worker.ts',economy:'tools/economy.mjs'}, outdir:'dist',
  bundle:true, minify:true, platform:'browser',
  // A git worktree shares node_modules with main, so name this checkout's own simulation.
  alias:{'@econ/sim':fileURLToPath(new URL('../../sim/src/index.ts',import.meta.url))}
})
