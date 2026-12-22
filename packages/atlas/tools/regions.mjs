// A private random stream keeps map art and the simulation RNG independent.
const roots = ['레브나 Levna','알데르 Alder','비렌 Viren','세르나 Serna','칼도 Caldo','이센 Isen','로벤 Roven','카르멘 Carmen','벨로아 Veloa','아렌 Aren','루헨 Luhen','엘데 Elde','베른 Bern','카시아 Cassia','오르텐 Orten','세라스 Seras']
const suffixes = {산맥:'Range',고원:'Highlands',평원:'Plains',삼림:'Forest',강변:'Riverbanks',해안:'Coast'}
function stream(seed) {
  let s = (seed ^ 0xa7b35f01) >>> 0
  return n => {
    s = (Math.imul(s,1664525)+1013904223)>>>0
    return Math.floor(s/4294967296*n)
  }
}
export function planRegions(atlas, land, definitions) {
  const {seed,cities,rivers,size:[width],origin:[dx,dy]} = atlas
  const pick = stream(seed)
  const names = roots.slice()
  const banks = new Set()
  for(const river of rivers) for(const [x,y] of river) {
    for(const i of [-6,0,6]) for(const j of [-6,0,6]) banks.add(land[(y+dy+j)*width+x+dx+i])
  }
  const coastal = new Set()
  for(let i=0;i<land.length;i++) {
    if(land[i] && (!land[i-1]||!land[i+1]||!land[i-width]||!land[i+width])) coastal.add(land[i])
  }
  const ranked = cities.filter(c=>definitions[c.id-1].veins.iron>0)
    .map(c=>({id:c.id,score:pick(300)+definitions[c.id-1].veins.iron/2}))
    .sort((a,b)=>b.score-a.score).slice(0,2).map(c=>c.id)
  for(const city of cities) {
    const {id} = city
    const inland = !coastal.has(id), river = banks.has(id)
    const mountain = ranked.includes(id)
    const high = !mountain && definitions[id-1].veins.iron>0
    const forest = !mountain && (definitions[id-1].forest>=200 || pick(5)===0)
    const candidates = [mountain?'산맥':high?'고원':forest?'삼림':'평원']
    if(forest && high)candidates.push('삼림')
    if(river)candidates.push('강변')
    if(!inland)candidates.push('해안')
    const [ko,en] = names.splice(pick(names.length),1)[0].split(' ')
    const type = candidates[pick(candidates.length)]
    city.name = ko+' '+type
    city.nameEn = en+' '+suffixes[type]
    const elevation = (mountain?6:high?3:1)+pick(6)*.16
    city.terrain = {type,inland,river,mountain,forest,elevation,adjacent:city.borders.length,portSuitable:!!city.port}
  }
  return atlas
}

// Run once for a new campaign. Only increase usable land and known deposits,
// never invalidate existing buildings or exceed the regional prospecting cap.
export function rollStart(world,cities,definitions) {
  const die = stream(world.seed ^ 0x372919e1)
  for(const r of world.regions) {
    const city = cities[r.id-1], t = city.terrain
    r.name = city.name
    const pick = stream(world.seed ^ Math.imul(r.id,0x5bc61))
    const local = {
      '고원':['고원 목초지','Highland pasture',['ranch','fiber_farm']],
      '해안':['해안 상권','Coastal commerce',['harbor','foodplant']],
      '산맥':['산악 광맥','Mountain veins',['mine','coal_mine']],
      '삼림':['울창한 삼림','Deep forest',['lumber','paper_mill']],
      '강변':['강변 충적토','River silt',['farm','fiber_farm']],
      '평원':['비옥한 평원','Fertile plain',['farm','ranch']]
    }
    const pool = new Set([t.type])
    if(!t.inland)pool.add('해안')
    if(t.river)pool.add('강변')
    if(t.forest)pool.add('삼림')
    if(t.elevation>=3)pool.add(t.mountain?'산맥':'고원')
    const tag = ([name,nameEn,types])=>({name,nameEn,types,percent:10+5*pick(3)})
    r.traits=[tag(local[[...pool][pick(pool.size)]])]
    if(world.kingdoms.some(k=>k.capitalId===r.id)){
      r.traits.push(tag(pick(2)?['공업 중심지','Industrial capital',['workshop','textile','smelter','fab']]:['교역 중심지','Trade hub',['railway','harbor']]))
    }
    r.perks={}
    for(const trait of r.traits)for(const id of trait.types)r.perks[id]=(r.perks[id]??0)+trait.percent/100
    for(const b of world.buildings)if(b.regionId===r.id)b.regionalBonus=r.perks[b.typeId]??0
    const roll = () => 1+die(6)
    const extra = (base,weight) => Math.round(base*roll()*weight/1000)*10
    r.land.arable += extra(r.land.arable,t.type==='평원'?3:t.river?2:1)
    r.land.forest += extra(r.land.forest,t.forest?5:1)
    r.land.plot += extra(r.land.plot,t.type==='해안'?3:1)
    for(const key of ['iron','coal']) {
      const remaining = definitions[r.id-1].veins[key]-r.deposits[key]
      r.deposits[key] += Math.min(remaining,extra(remaining,t.mountain?5:t.type==='고원'?3:1))
    }
    r.land.ore = r.deposits.iron+r.deposits.coal
  }
}
