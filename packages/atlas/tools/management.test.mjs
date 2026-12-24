import test from 'node:test'
import assert from 'node:assert/strict'
import {createWorld,playerCompany,applyCommand,step,igChangeShock,IG_NAMES,TUNE} from '../../sim/src/index.ts'
import {industry,management,technologies,catalogue,buildForecast} from './management.mjs'
import {populationReader} from './population.mjs'
import {householdWindow} from '../../client/src/householdAverages.ts'
import {workplace,production} from './workplace.mjs'
import {alertReader} from './alerts.mjs'
import {budgetDetail} from './budget.mjs'
import {trends} from './trends.mjs'
import {captureConstruction,constructionActivity} from '../../client/src/constructionActivity.ts'

test('rail projects distinguish relay stations from steam railway upgrades',()=>{
  const w=createWorld(42)
  w.constructions=['rail_wagon','rail_steam'].map((methodId,i)=>({
    typeId:'railway',methodId,companyId:playerCompany(w).id,regionId:1,id:i+1,upgrade:i===1,points:0,required:1
  }))
  assert.deepEqual(management(w,'projects').jobs.map(j=>[j.name,j.tier]),[['역참',1],['증기 철도',2]])
})

test('law previews use the current law, without applying a proposal',()=>{
  const w=createWorld(42)
  const k=w.kingdoms.find(k=>k.id===playerCompany(w).kingdomId)
  k.investLaw='middle'
  const laws=management(w,'laws')
  assert.equal(laws.lawDays,TUNE.lawDays)
  assert.equal(laws.invest.options.find(o=>o.id==='upper').threshold,null)
  for(const kind of ['tax','invest','welfare']){
    const {current:from,options}=laws[kind]
    for(const option of options)for(const [id,name] of Object.entries(IG_NAMES)){
      const row=option.reactions?.find(r=>r.name===name.ko)
      assert.equal(row?.points??0,igChangeShock(id,{kind,from,to:option.id}))
    }
  }
  assert.equal(k.lawChange?.invest,undefined)
})

test('research rewards have matching English labels',()=>{
  const rewards=id=>technologies.find(t=>t.id===id).rewards
  assert.deepEqual(rewards('navigation').map(r=>[r.kind,r.tier,r.detail]),[['build',1,'연안 부두']])
  assert.equal(rewards('printing').filter(r=>r.kind==='tier').length,3)
  assert.equal(rewards('poll_register')[0].kind,'policy')
  for(const t of technologies){
    assert.equal(t.unlocksEn.length,t.unlocks.length)
    for(const text of t.unlocksEn)assert.ok(text && !/undefined|[가-힣]/.test(text))
  }
})

test('daily construction points include completed jobs and exclude stale activity',()=>{
  const w=createWorld(42)
  const me=playerCompany(w)
  const admin=w.buildings.find(b=>b.companyId===me.id && b.typeId==='admin')
  assert.equal(applyCommand(w,me.id,{type:'build',typeId:admin.typeId,regionId:admin.regionId,methodId:admin.methodId,levels:2}),null)
  const jobs=()=>w.constructions.filter(j=>j.companyId===me.id)
  const done=jobs()[0]
  done.points=done.required-0.25
  const before=captureConstruction(w)
  step(w)
  const activity=constructionActivity(before,w.tick)
  const read=()=>management(w,'projects',undefined,activity)
  assert.ok(!jobs().includes(done))
  assert.equal(read().jobs[0].target,admin.id)
  assert.ok(Math.abs(read().royalPoints-read().jobs[0].today-0.25)<1e-6)
  step(w)
  assert.equal(read().royalPoints,null)
  assert.equal(read().jobs[0].today,null)
})

test('royal facility actions follow ownership, project and demolition state',()=>{
  const w=createWorld(42)
  const me=playerCompany(w)
  const admin=w.buildings.find(b=>b.companyId===me.id && b.typeId==='admin')
  const read=()=>industry(w,admin.regionId,admin.id).actions
  const run=cmd=>assert.equal(applyCommand(w,me.id,{buildingId:admin.id,...cmd}),null)
  assert.equal(read().sale,null)
  assert.ok(read().salvage.length>0)
  assert.equal(industry(w,4,0).actions,null)
  run({type:'demolish'})
  assert.equal(read().shrinking,1)
  assert.equal(read().limit.max,0)
  run({type:'cancelDemolish'})
  assert.equal(read().shrinking,0)
  run({type:'build',typeId:admin.typeId,regionId:admin.regionId,methodId:admin.methodId,levels:5})
  assert.equal(read().queued,5)
  assert.ok(applyCommand(w,me.id,{type:'demolish',buildingId:admin.id}))
  for(const job of w.constructions.filter(j=>j.targetBuildingId===admin.id))
    run({type:'cancelConstruction',constructionId:job.id})
  run({type:'build',regionId:4,typeId:'farm'})
  for(let i=0;i<120 && w.constructions.some(j=>j.companyId===me.id);i++)step(w)
  const farm=w.buildings.find(b=>b.companyId===me.id && b.typeId==='farm')
  const sale=()=>industry(w,4,farm.id).actions.sale
  assert.ok(sale().price>0)
  for(const on of [true,false]){
    run({type:'setPrivatize',buildingId:farm.id,on})
    assert.equal(sale().on,on)
  }
})

test('all budget breakdowns reconcile with weekly lines without issuing commands',()=>{
  const w=createWorld(42)
  for(let i=0;i<8;i++)step(w)
  const before=JSON.stringify(w)
  const kingdom=playerCompany(w).kingdomId
  const preview=management(w,'budget')
  assert.equal(preview.lines.length,9)
  assert.equal(preview.cash,playerCompany(w).cash)
  assert.ok(preview.credit>0)
  for(const key of ['tax','wages','welfare']){
    assert.equal(preview.netByLevel[key].length,5)
    assert.equal(preview.netByLevel[key][preview.steps[key]-1],preview.net)
  }
  for(const line of preview.lines){
    const detail=budgetDetail(w,kingdom,line.key)
    if(line.key==='tax'){
      assert.deepEqual(detail.laws.map(row=>row.law).sort(),['income','land','poll'])
      const current=detail.laws.find(row=>row.law===detail.law)
      assert.ok(Math.abs(current.weekly-(detail.weekly-detail.smoothing))<0.001)
    }
    for(const view of detail.alternate?[detail,budgetDetail(w,kingdom,line.key,true)]:[detail]){
      const total=view.items.reduce((sum,item)=>sum+item.weekly,view.smoothing)
      assert.ok(Math.abs(total-view.weekly)<0.001,line.key)
      assert.ok(view.items.every(row=>row.name && !row.name.includes('undefined')))
      assert.equal(view.preview,line.weekly,line.key)
    }
  }
  assert.equal(JSON.stringify(w),before)
})

test('owner groups count units rather than people and separate legacy weights',()=>{
  const w=createWorld(42)
  const finance=w.buildings.find(b=>b.typeId==='finance')
  for(const p of w.pops)delete p.fund
  const [a,b]=w.pops
  a.fund={id:[finance.id],u:[3]}
  b.fund={id:[finance.id],u:[5]}
  const before=JSON.stringify(w)
  const result=industry(w,finance.regionId,finance.id)
  assert.equal(result.holders.stats.units,8)
  assert.equal(result.holders.rows.reduce((sum,item)=>sum+item.weight,0),8)
  assert.equal(JSON.stringify(w),before)
  const other=w.buildings.find(b=>b.typeId==='farm')
  assert.equal(industry(w,other.regionId,other.id).holders,null)
})

test('household stakes include the full fund denominator across regions',()=>{
  const w=createWorld(42)
  const finance=w.buildings.find(b=>b.typeId==='finance')
  const a=w.pops.find(p=>p.size>10)
  const b=w.pops.find(p=>p.regionId!==a.regionId && p.size>10)
  for(const p of w.pops)delete p.fund
  a.fund={id:[finance.id],u:[2]}
  b.fund={id:[finance.id],u:[8]}
  const read=populationReader()
  const holding=()=>read(w,a.regionId).households.find(item=>item.id===a.prof).portfolio
  assert.equal(holding()[0].share,0.2)
  assert.equal(holding()[0].id,finance.id)
  delete a.fund
  assert.deepEqual(holding(),[])
})

test('live owner totals exclude rent and work before monthly sampling',()=>{
  const w=createWorld(42)
  const before=JSON.stringify(w)
  const {owners,home}=trends(w,'royal:assets')
  assert.equal(home,playerCompany(w).kingdomId)
  assert.ok(owners.some(b=>b.realm===home && b.type==='manor' && b.rent))
  for(const owner of owners){
    const owned=w.buildings.filter(b=>b.owners?.[owner.id]>0 && b.id!==owner.id && b.level>0)
    assert.equal(owner.count,owned.length)
    assert.equal(owner.levels,owned.reduce((n,b)=>n+b.owners[owner.id],0))
  }
  assert.equal(trends(w,'royal').owners,undefined)
  assert.equal(JSON.stringify(w),before)
})

test('monthly trends separate continental goods from kingdom occupations',()=>{
  const w=createWorld(42)
  for(let i=0;i<30;i++)step(w)
  const month=w.metrics.at(-1)
  const kingdom=month.kingdoms[w.kingdoms[0].id]
  for(const [topic,expected] of Object.entries({
    construction:[kingdom.projects,kingdom.officeLevels,kingdom.pointsPerDay,kingdom.queuePoints,kingdom.levelsState,kingdom.levelsPrivate],
    budget:[kingdom.revenueWeek,kingdom.govSpendWeek,kingdom.interest,kingdom.feesWeek,kingdom.taxRatio*100],
    assets:[kingdom.privateCash,kingdom.manorCash,kingdom.financeCash,kingdom.assetsManor,kingdom.assetsFinance,kingdom.levelsManor,kingdom.levelsFinance],
    productivity:[kingdom.livingCost5,kingdom.peasantIncome,kingdom.valueAddedPerWorker,kingdom.wageShare*100]
  })){
    const chart=trends(w,'royal:'+topic)
    assert.deepEqual(chart.realms[0].values[0],expected)
    assert.equal(chart.labels.length,expected.length)
    assert.equal(chart.units.length,expected.length)
  }
  const good=trends(w,'good:grain')
  assert.deepEqual(good.ticks,[30])
  const g=month.goods.grain
  assert.deepEqual(good.realms[0].values[0],[g.ratio*100,g.supply,g.demand,g.sold])
  const farmers=trends(w,'class:farmer')
  for(const realm of farmers.realms){
    const m=month.kingdoms[realm.id]
    assert.deepEqual(realm.values[0],[m.popBy.farmer,m.solBy.farmer,m.wealthBy.farmer,m.foodBy.farmer*100,m.growthBy.farmer])
  }
  assert.equal(trends(w,'missing').topic,'royal')
  const farms=trends(w,'building:farm')
  const workers=trends(w,'labor:farmer')
  assert.equal(farms.kind,'building')
  assert.equal(workers.units[0],'wage')
  for(const realm of farms.realms){
    const m=month.kingdoms[realm.id], t=m.typeBy.farm
    assert.deepEqual(realm.values[0],[m.levelsBy.farm,t.employed,t.slots,t.profit,t.lossLevels])
    const l=m.labor.farmer
    assert.deepEqual(workers.realms.find(k=>k.id===realm.id).values[0],[l.wage,l.employed,l.slots,l.jobless])
  }
  const m=month.kingdoms[farms.realms[0].id]
  delete m.typeBy.farm
  delete m.levelsBy.farm
  assert.deepEqual(trends(w,'building:farm').realms[0].values[0],[0,0,0,0,0])
  delete m.typeBy
  delete m.labor
  assert.deepEqual(trends(w,'building:farm').ticks,[])
  assert.deepEqual(trends(w,'labor:farmer').ticks,[])
  delete month.goods.grain
  assert.deepEqual(trends(w,'good:grain').ticks,[])
})

test('construction forecast follows ordered levels and never places an order',()=>{
  const w=createWorld(42)
  const me=playerCompany(w)
  const region=w.regions.find(r=>r.kingdomId===me.kingdomId).id
  const before=JSON.stringify(w)
  const f=buildForecast(w,region,'farm',2)
  assert.ok(Math.abs(f.profit-(f.revenue-f.inputs-f.wages))<1e-6)
  assert.equal(f.payback,Math.ceil(catalogue(w,me).find(b=>b.id==='farm').cost*2/f.profit))
  assert.notEqual(f.profit,2*buildForecast(w,region,'farm',1).profit)
  assert.equal(buildForecast(w,region,'admin',1),null)
  assert.equal(buildForecast(w,region,'farm',0),null)
  assert.equal(buildForecast(w,region,'paper_mill',1),null)
  assert.equal(JSON.stringify(w),before)
})

test('owner buildings link back to private holdings and distinguish rents',()=>{
  const w=createWorld(42)
  const manor=w.buildings.find(b=>b.typeId==='manor')
  const portfolio=industry(w,manor.regionId,manor.id).holdings
  assert.ok(portfolio.some(h=>h.kind==='rent'&&h.regionId===manor.regionId))
  const privateBuilding=w.buildings.find(b=>Object.keys(b.owners??{}).length)
  const owner=industry(w,privateBuilding.regionId,privateBuilding.id).econ.owners[0]
  const holdings=industry(w,owner.regionId,owner.ownerBuildingId).holdings
  assert.equal(holdings.find(h=>h.id===privateBuilding.id).share,owner.share)
})

test('news searches the whole filtered history before pagination',()=>{
  const w=createWorld(42)
  const companyId=playerCompany(w).id
  w.events=Array.from({length:50},(_,tick)=>({companyId,tick,kind:tick===1?'danger':'info',text:tick<3?'곡물 농장':'일반'}))
  const options={filter:'all',query:' 곡물농장 ',read:-1,limit:1}
  w.events[1].textEn='Grain farm'
  const english=management(w,'news',{...options,query:'GRAINfarm'})
  assert.equal(english.total,1)
  assert.equal(english.events[0].textEn,'Grain farm')
  assert.equal(english.events[0].text,'곡물 농장')
  const view=management(w,'news',options)
  assert.equal(view.events[0].textEn,'곡물 농장')
  assert.equal(view.total,3)
  assert.deepEqual(view.events.map(e=>e.tick),[2])
  assert.equal(view.unread,50)
  assert.deepEqual(view.events[0].destination,{kind:'company',id:companyId})
  const {company}=management(w,'news',{companyId})
  assert.equal(company.cash,playerCompany(w).cash)
  assert.deepEqual(company.facilities.map(b=>b.id),w.buildings.filter(b=>b.companyId===companyId).map(b=>b.id))
  assert.equal(management(w,'news',{companyId:-1}).company,null)
  assert.deepEqual(management(w,'news',{...options,filter:'alerts'}).events.map(e=>e.tick),[1])
  assert.equal(management(w,'news',{...options,query:''}).total,50)
  w.events[0].topic='lawChanged'
  w.events[1].topic='lawFailed'
  w.events[2].topic='researchDone'
  const laws=management(w,'news',{...options,category:'laws'})
  assert.equal(laws.total,2)
  assert.deepEqual(laws.events.map(e=>e.tick),[1])
  assert.equal(laws.unread,50)
  assert.equal(management(w,'news',{...options,category:'research',filter:'alerts'}).total,0)
  assert.equal(management(w,'news',{...options,category:'research'}).total,1)
})

test('alert baseline, repeat suppression, pause preference and research priority',()=>{
  const read=alertReader()
  const danger={companyId:100,tick:1,kind:'danger',text:'미지급 100'}
  const research={companyId:100,tick:2,kind:'info',topic:'researchDone',text:'연구 완료'}
  assert.equal(read([danger],true,true),null)
  assert.equal(read([danger],true,true),null)
  assert.equal(read([{...danger,tick:2}],true,false).pause,false)
  assert.equal(read([{...danger,tick:3}],true,true).pause,true)
  assert.equal(read([{...danger,tick:4}],true,true).pause,false)
  assert.equal(read([{...danger,tick:41}],true,true).pause,true)
  assert.equal(read([{...danger,companyId:null}],true,true).pause,false)
  assert.equal(read([{...research,companyId:99}],true,true),null)
  assert.deepEqual(read([research,danger],true,false),{event:research,pause:true})
  assert.equal(alertReader()([research],true,true),null)
})

test('building flows and household members are scoped to one workplace',()=>{
  const w=createWorld(42)
  step(w)
  const farm=w.buildings.find(b=>b.typeId==='farm' && b.last.output.grain>0)
  const flows=production(w,farm)
  assert.equal(flows.outputs.find(g=>g.id==='grain').amount,farm.last.output.grain)
  // First-step farming works bare-handed, so check materials at a workplace that buys them.
  assert.equal(flows.inputs.length,0)
  const shop=w.buildings.find(b=>b.typeId!=='farm' && b.last.inputFill>0 && production(w,b).inputs.length>0 && production(w,b).outputs.some(g=>g.amount>0))
  const used=production(w,shop)
  assert.equal(used.inputs[0].amount,used.inputs[0].capacity*shop.last.inputFill)
  assert.ok(used.inputs[0].amount>0)
  for(const place of [farm,shop]){
    const stopped=production(w,{...place,active:false})
    assert.ok([...stopped.inputs,...stopped.outputs].every(item=>item.amount===0))
  }
  const row={prof:'farmer',work:12,quals:{},food:1,lastSpend:2,lastIncome:8}
  const groups=workplace({pops:[{...row,size:1,sol:4},{...row,size:3,sol:8},{...row,work:13,size:99,sol:11}]},12)
  assert.equal(groups[0].size,4)
  assert.equal(groups[0].sol,7)
  assert.equal(groups[0].income,4)
  assert.equal(groups[0].fulfillment,null)
  const weighted=workplace({pops:[{...row,size:1,sol:4,fulfillment:0},{...row,size:3,sol:8,fulfillment:1}]},12)
  assert.equal(weighted[0].fulfillment,0.75)
})

test('daily household averages use each day’s population and reset on load',()=>{
  const read=householdWindow()
  const h={skill:'farmer',population:1,lastIncome:0,lastSpend:0}
  const p={regionId:2,prof:'farmer'}
  const w={regions:[{id:2,households:{farmer:h}}],pops:[p],tick:0}
  for(let i=1;i<=8;i++){
    w.tick=i
    h.population=i
    h.lastIncome=i*i
    h.lastSpend=i*2
    p.incomeBreakdown={wages:i*i,tax:i,dividends:i===3?21:0}
    read(w)
  }
  const avg=read(w)['2:farmer']
  assert.deepEqual(avg,{days:7,cash:5,spend:2,sources:{wages:5,tax:1,dividends:1}})
  assert.equal(read({...w})['2:farmer'].days,1)
})

test('regional wages and household receipts use live pops and tolerate incomplete saves',()=>{
  const w=createWorld(42)
  step(w)
  const read=populationReader()
  const region=w.regions[0]
  const before=JSON.stringify(w)
  const {wages,households}=read(w,region.id)
  assert.equal(wages[0].wage,region.wages.unskilled)
  assert.ok(wages.every(row=>Number.isFinite(row.idle) && Number.isFinite(row.target)))
  const pop=w.pops.find(p=>p.regionId===region.id && p.incomeBreakdown?.tax)
  const ledger=households.find(h=>h.id===pop.prof)
  const taxes=w.pops.filter(p=>p.regionId===region.id && p.prof===pop.prof)
    .reduce((sum,p)=>sum+(p.incomeBreakdown?.tax??0),0)
  assert.equal(ledger.sources.tax,taxes)
  assert.equal(ledger.cash,region.households[pop.prof].lastIncome)
  assert.ok(households.some(h=>h.consumed.length))
  for(const h of households)for(const item of h.consumed)
    assert.equal(item.qty,region.households[h.id].consumed[item.id])
  assert.equal(JSON.stringify(w),before)
  delete pop.incomeBreakdown
  assert.equal(read(w,region.id).households.find(h=>h.id===pop.prof).sources,null)
  assert.equal(read(w,w.regions[1].id).id,w.regions[1].id)
})

test('management views do not mutate the world and reflect live commands',()=>{
  const w=createWorld(42)
  const me=playerCompany(w)
  const before=JSON.stringify(w)
  const economy=management(w,'economy')
  assert.equal(economy.home,me.kingdomId)
  for(const realm of economy.realms){
    const locked=w.regions.find(r=>r.kingdomId===realm.id).lockedGoods
    assert.ok(realm.sectors.some(s=>s.id==='subsistence')&&realm.sectors.some(s=>s.id==='primary'))
    assert.ok(realm.goods.length&&realm.goods.every(g=>!locked.includes(g.id)&&Number.isFinite(g.price)))
    assert.ok(realm.wageShare>0&&realm.wageShare<1&&realm.staffing>0&&realm.staffing<=1.0001)
    const levels=w.buildings.filter(b=>w.regions.find(r=>r.id===b.regionId).kingdomId===realm.id&&!['manor','finance'].includes(b.typeId)).reduce((n,b)=>n+b.level,0)
    assert.equal(realm.sectors.reduce((n,s)=>n+s.levels,0),levels)
    assert.equal(realm.sectors.flatMap(s=>s.types).reduce((n,t)=>n+t.levels,0),levels)
  }
  const politics=management(w,'politics')
  assert.equal(politics.home,me.kingdomId)
  assert.equal(politics.realms.length,w.kingdoms.length)
  for(const realm of politics.realms){
    assert.ok(realm.voting)
    assert.equal(realm.groups.length,6)
    assert.ok(realm.groups.every(g=>Math.abs(g.approval)<=politics.cap))
  }
  for(const key of ['research','budget','projects','news','laws','trends'])assert.ok(management(w,key))
  assert.equal(industry(w,4,0).editable,false)
  const admin=w.buildings.find(b=>b.typeId==='admin'&&b.companyId===me.id)
  const read=()=>industry(w,admin.regionId,admin.id)
  assert.equal(read().canToggle,false)
  assert.equal(JSON.stringify(w),before)
  const command=cmd=>assert.equal(applyCommand(w,me.id,cmd),null)
  const opt=read().methods.find(m=>m.id==='admin_professional')
  assert.equal(opt.requires,'인쇄술')
  assert.equal(opt.tech,'printing')
  const paper=()=>catalogue(w,me).find(t=>t.id==='paper_mill')
  assert.deepEqual(paper().options,[{id:'printing',name:'인쇄술'}])
  assert.equal(paper().capacity,undefined)
  assert.deepEqual(catalogue(w,me).find(t=>t.id==='foodplant').options.map(t=>t.id),['milling','food_machinery'])
  assert.ok(technologies.find(t=>t.id==='printing').unlocks.some(s=>s.includes('전문 관료제')))
  command({type:'setResearch',techId:'printing'})
  for(let i=0;i<8;i++)step(w)
  const points=management(w,'research').progress.printing
  assert.ok(points>0)
  command({type:'setResearch',techId:null})
  assert.equal(management(w,'research').progress.printing,points)
  me.research.known.push('printing')
  assert.ok(paper().capacity[admin.regionId])
  assert.equal(paper().options,undefined)
  assert.equal(read().methods.find(m=>m.id===opt.id).requires,null)
  command({type:'setMethod',buildingId:admin.id,methodId:opt.id})
  assert.equal(read().method,opt.id)
  command({type:'setBudget',item:'tax',value:4})
  assert.equal(management(w,'budget').steps.tax,4)
  command({type:'setWelfareLaw',law:'poor'})
  assert.equal(management(w,'laws').welfare.pending.to,'poor')
  command({type:'setWelfareLaw',law:'none'})
  assert.equal(management(w,'laws').welfare.pending,undefined)
  command({type:'build',typeId:'farm',regionId:4,levels:2})
  const jobs=management(w,'projects').jobs
  assert.equal(jobs.length,2)
  command({type:'moveConstruction',constructionId:jobs[0].id,index:1})
  assert.equal(management(w,'projects').jobs[0].id,jobs[1].id)
  assert.ok(management(w,'news').events.some(e=>e.destination?.kind==='region'&&e.destination.id===4))
  assert.deepEqual(management(w,'news',{filter:'unread',read:w.tick,limit:40}).events,[])
  const max=()=>catalogue(w,me).find(t=>t.id==='farm').capacity[4].max
  const available=max()
  assert.ok(catalogue(w,me).find(t=>t.id==='farm').capacity[4].binding)
  command({type:'cancelConstruction',constructionId:jobs[0].id})
  assert.equal(max(),available+1)
  while(w.tick<31)step(w)
  const chart=management(w,'trends')
  assert.deepEqual(chart.ticks,[30])
  for(const k of chart.realms)assert.equal(k.values[0][0],w.metrics[0].kingdoms[k.id].gdp)
})

test('trade window reads defaults, exceptions, bans and resets separately from laws',()=>{
  const w=createWorld(52,{expanded:true}),me=playerCompany(w)
  const partner=w.kingdoms.find(k=>k.id!==me.kingdomId).id
  const goods=side=>management(w,'trade_policy')[side].goods.find(g=>g.id==='grain')
  const send=cmd=>assert.equal(applyCommand(w,me.id,{good:'grain',...cmd}),null)
  const laws=management(w,'laws')
  assert.ok(!('imports' in laws)&&!('exports' in laws))
  const base=goods('imports').rate
  send({type:'setImportRule',origin:0,rule:{blocked:false,percent:24}})
  send({type:'setImportRule',origin:partner,rule:{blocked:true,percent:3}})
  send({type:'setExportRule',destination:partner,rule:{blocked:false,percent:16}})
  assert.equal(goods('imports').rate,0.24)
  assert.equal(goods('imports').partners[partner].blocked,true)
  assert.equal(goods('exports').partners[partner].rate,0.16)
  send({type:'setImportRule',origin:0,rule:null})
  assert.equal(goods('imports').rate,base)
  send({type:'setExportRule',destination:partner,rule:null})
  assert.equal(goods('exports').partners[partner],undefined)
  assert.equal(goods('imports').partners[partner].blocked,true)
})
