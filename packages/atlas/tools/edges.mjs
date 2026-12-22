import {EXPANDED_REGIONS} from '../../sim/src/index.ts'
import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync(new URL('../.cache/',import.meta.url),{recursive:true})
const pairs=EXPANDED_REGIONS.flatMap(r=>r.neighbors.filter(n=>n>r.id).map(n=>[r.id,n]))
writeFileSync(new URL('../.cache/edges.json',import.meta.url),JSON.stringify(pairs))
