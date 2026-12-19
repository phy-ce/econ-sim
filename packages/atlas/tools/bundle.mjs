import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
await build({
  absWorkingDir:fileURLToPath(new URL('../',import.meta.url)),
  entryPoints:{world:'tools/world.worker.mjs',simulation:'../client/src/sim.worker.ts',economy:'tools/economy.mjs'}, outdir:'dist',
  bundle:true, minify:true, platform:'browser'
})
