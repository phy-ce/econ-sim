import {BUILDING_BY_ID, GOODS, playerCompany, REGIONS, EXPANDED_REGIONS, TECHS, CLASS_DEFS, IG_NAMES, VOTING_NAMES, createWorld, recordHistory} from '../../sim/src/index.ts'
import {populationReader} from './population.mjs'
import {alertReader} from './alerts.mjs'
import {budgetDetail} from './budget.mjs'
import {trends} from './trends.mjs'
import {unreadNewsCount} from '../../client/src/news.ts'

import {policyStatus} from '../../sim/src/policy.ts'
import {inTransit} from './transit.mjs'
import {recentMarkets,marketView,marketSummary} from './markets.mjs'
import {management,technologies,industry,catalogue,buildForecast} from './management.mjs'
const local=(ko,en)=>document.documentElement.lang==='en'?en:ko
let forecast=null
function updateForecast(){
  if(!forecast||!latest)return
  const {region,type,levels}=forecast
  send('forecast',JSON.stringify({...forecast,result:buildForecast(latest,region,type,levels)}))
}
window.atlasForecast=(region,type,levels)=>{
  forecast=region?{region,type,levels}:null
  queueMicrotask(updateForecast)
}
let industryRegion=0,facility=0
function updateIndustry(){
  if(industryRegion && latest)send('industry',JSON.stringify(industry(latest,industryRegion,facility,state.buildings)))
}
window.atlasIndustry=(id,buildingId)=>{
  industryRegion=id
  facility=buildingId
  queueMicrotask(updateIndustry)
}
let latest, activity, page=''
let people, populationRegion=0
function updatePopulation(){
  if(!populationRegion || !latest)return
  const data=people(latest,populationRegion)
  if(data)send('population',JSON.stringify(data))
}
window.atlasPopulation=id=>{
  populationRegion=id
  queueMicrotask(updatePopulation)
}
let history=[], marketRegion=0, marketGood='', marketScope='local'
function updateMarket(){
  if(!marketRegion || !latest)return
  send('market',JSON.stringify(marketView(latest,history,marketRegion,marketGood,marketScope)))
}
window.atlasMarket=(id,good,scope)=>{
  marketScope=scope
  marketRegion=id
  marketGood=good
  queueMicrotask(updateMarket)
}
let news
let previousUnread=-1
function updateUnread(){
  if(!latest)return
  const count=unreadNewsCount(latest,news?.read??-1)
  if(count===previousUnread)return
  previousUnread=count
  hud.quick_news.setAttribute('aria-label',local('소식 · 미확인 '+count+'건',`News · ${count} unread`))
  send('unread',count)
}
let newsCompany=null
window.atlasNewsCompany=id=>{
  newsCompany=id
  queueMicrotask(updatePage)
}
let budgetKey='', secondary=false
window.atlasBudget=(key,alternate)=>{
  budgetKey=key
  secondary=alternate
  queueMicrotask(updatePage)
}
let alerts, running=false, pauseOnDanger=true
const pauseKey='estera-atlas.pauseOnDanger'
window.atlasReadPosition=key=>{
  try{return localStorage.getItem('estera-atlas.position.'+key)??''}catch{return ''}
}
window.atlasSavePosition=(key,value)=>{
  const name='estera-atlas.position.'+key
  try{
    if(value)localStorage.setItem(name,value)
    else localStorage.removeItem(name)
  }catch{ /* Keep the in-memory layout when browser storage is disabled. */ }
}
try{pauseOnDanger=localStorage.getItem(pauseKey)!=='false'}catch{}
window.atlasDangerPause=value=>{
  pauseOnDanger=value
  try{localStorage.setItem(pauseKey,String(value))}catch{notify('이번 실행에만 설정을 적용했습니다.','Settings will apply only to this session.')}
  queueMicrotask(updatePage)
}
window.atlasNews=(filter,read,limit,query='',category='all')=>{
  news={filter,read,limit,query,category}
  queueMicrotask(updateUnread)
  queueMicrotask(updatePage)
}
let chartTick=null
let chartTopic='royal'
window.atlasTrend=topic=>{
  chartTopic=topic
  chartTick=null
  queueMicrotask(updatePage)
}
function updatePage(){
  if(page==='trends'&&latest){
    const tick=latest.metrics?.at(-1)?.tick??-1
    if(tick===chartTick)return
    chartTick=tick
  }
  if(page && latest){
    const view=page==='trends'?trends(latest,chartTopic):page==='budget' && budgetKey
      ? {detail:budgetDetail(latest,state.realm,budgetKey,secondary)}
      : management(latest,page,newsCompany==null?news:{companyId:newsCompany},activity)
    if(page==='news')view.pauseOnDanger=pauseOnDanger
    send('management',page,JSON.stringify(view))
  }
}
window.atlasPage=key=>{
  chartTopic='royal'
  newsCompany=null
  page=key
  budgetKey=''
  chartTick=null
  queueMicrotask(updatePage)
}
const $=s=>document.querySelector(s)
const goods=Object.entries(GOODS).map(([id,t])=>({id,name:t.name}))
let sim, send, state, noticeTimer, pending, busy=false
const dock=$('#dock')
const controls=dock.querySelector('.controls')
const date=$('#date')
const treasury=$('#treasury')
const hud={
  language:$('#language'),
  help:$('#help'),
  manage:$('#manage'),
  regions:$('#regions'),
  save:$('#save'),restore:$('#restore'),newGame:$('#newGame'),
  plus:$('#plus'),minus:$('#minus'),reset:$('#reset'),zoom:$('output'),
  status:$('#status'),notice:$('#notice')
}
hud.language.onclick=()=>send?.('language')
const namesEn=Object.fromEntries([...EXPANDED_REGIONS,...TECHS,...Object.values(CLASS_DEFS),...Object.values(GOODS),...Object.values(BUILDING_BY_ID)]
  .filter(entry=>entry.name&&entry.nameEn).map(entry=>[entry.name,entry.nameEn]))
for(const {ko,en} of [...Object.values(IG_NAMES),...Object.values(VOTING_NAMES)])namesEn[ko]=en
for(const b of Object.values(BUILDING_BY_ID)){
  for(const method of b.methods)if(method.nameEn)namesEn[method.name]=method.nameEn
}
window.atlasNames=()=>JSON.stringify(namesEn)
for(const t of technologies)t.unlocks.forEach((text,i)=>namesEn[text]=t.unlocksEn[i])
window.atlasLanguage=code=>{
  const key='estera-atlas.language'
  try{
    if(code)localStorage.setItem(key,code)
    else code=localStorage.getItem(key)??localStorage.getItem('estera-lang')
  }catch{}
  const en=code==='en'
  document.documentElement.lang=en?'en':'ko'
  if(!$('#notice').hidden && currentNotice)$('#notice').textContent=local(...currentNotice)
  hud.language.lang=en?'ko':'en'
  hud.language.textContent=en?'한국어':'English'
  document.title=en?'Estera · Kingdom Map':'에스테라 · 왕국 지도'
  for(const [selector,ko,english] of [
    ['#help','도움말','Help'],['#regions','지역으로 이동','Go to region'],['#manage','왕실','Court'],
    ['#save','저장','Save'],['#restore','불러오기','Load'],['#newGame','새 게임','New game'],
    ['#plus','확대','Zoom in'],['#minus','축소','Zoom out'],['#reset','전체 지도','World map'],
    ['[data-mode="0"]','지형','Terrain'],['[data-mode="1"]','영토','Realms'],['[data-mode="2"]','교역','Trade']
  ])$(selector).setAttribute('aria-label',en?english:ko)
  for(const [selector,ko,label] of [
    ['.controls','시간 조작','Time controls'],['#step','하루 진행','Advance one day'],
    ['nav[aria-label]','왕실 바로가기','Court shortcuts'],['#newGame','새 게임','New game']
  ])$(selector).setAttribute('aria-label',en?label:ko)
  for(const button of document.querySelectorAll('[data-rate]')){
    const rate=Number(button.dataset.rate)
    button.textContent=rate?(en?rate+'×':rate+'배속'):(en?'Pause':'정지')
  }
  const pages=['Research','Construction','Budget','Laws','Politics','News','Statistics']
  document.querySelectorAll('[data-page]').forEach((b,i)=>b.setAttribute('aria-label',en?pages[i]:b.textContent))
  $('#save').title=en?'Overwrite the manual save in this browser':'이 브라우저의 지도 저장 슬롯에 덮어쓰기'
  $('#reset').title=en?'World map':'전체 지도'
  previousUnread=-1
  if(latest)updateUnread()
  window.atlasCityNames?.()
  return en?'en':'ko'
}
for(const b of document.querySelectorAll('nav [data-mode]'))hud['mode'+b.dataset.mode]=b
for(const b of document.querySelectorAll('[data-page]')){
  hud['quick_'+b.dataset.page]=b
  b.onclick=()=>{if(!busy&&send)send('shortcut',b.dataset.page)}
}
window.atlasLayout=json=>{
  const layout=JSON.parse(json)
  hud.language.hidden=!layout.language
  for(const [key,[x,y,w,h]] of Object.entries(layout)){
    const element=key==='controls'?controls:hud[key]
    if(key.startsWith('quick_'))element.hidden=!w
    element.style.cssText='left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px'
  }
}
const messages=new MutationObserver(records=>{
  for(const element of new Set(records.map(record=>record.target))){
    send?.('message',element.id,element.hidden?'':element.textContent)
  }
})
for(const element of [hud.notice,hud.status])messages.observe(element,{childList:true,attributeFilter:['hidden']})
let currentNotice
const notify=(text,english=text)=>{
  clearTimeout(noticeTimer)
  currentNotice=[text,english]
  $('#notice').textContent=local(text,english)
  $('#notice').hidden=false
  noticeTimer=setTimeout(()=>$('#notice').hidden=true,4000)
}
function lock(value){
  busy=value
  dock.inert=value
  hud.regions.disabled=value
  $('#newGame').disabled=value
  queueMicrotask(()=>send?.('clockLock',busy))
}

// Legacy saves are read only. Manual and monthly snapshots use distinct IndexedDB keys.
const autoKey='estera-atlas.monthly'
let monthly=false, saveRequests=[]
try{monthly=localStorage.getItem(autoKey)==='true'}catch{}
async function slot(key,json){
  if(key==='legacy')return localStorage.getItem('estera-save-v7')
  if(key!=='manual'&&key!=='monthly')throw Error('Unknown save slot')
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('estera-atlas',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('games')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('games',json?'readwrite':'readonly')
      const store=tx.objectStore('games')
      const op=json?store.put(json,key):store.get(key)
      tx.oncomplete=()=>resolve(op.result)
      tx.onabort=()=>reject(tx.error)
    })
  }finally{db.close()}
}

async function describeSlot(key){
  try{
    const saved=await slot(key)
    if(!saved)return null
    const {tick,seed}=JSON.parse(saved.json??saved)
    return Number.isSafeInteger(tick)&&tick>=0&&Number.isSafeInteger(seed)?{tick,seed}:null
  }catch{return {error:true}}
}

window.atlasSaves=async()=>{
  if(busy)return
  lock(true)
  queueMicrotask(()=>send('speed',0))
  const slots=await Promise.all(['manual','monthly','legacy'].map(describeSlot))
  lock(false)
  queueMicrotask(()=>send('slots',JSON.stringify({slots,monthly})))
}
window.atlasMonthly=enabled=>{
  monthly=enabled
  try{localStorage.setItem(autoKey,String(monthly))}
  catch{notify('자동 저장 설정을 이번 실행에만 적용했습니다.','Autosave settings will apply only to this session.');return}
  notify(monthly?'매달 별도 슬롯에 자동 저장합니다.':'월별 자동 저장을 껐습니다.',monthly?'Monthly autosaves enabled in a separate slot.':'Monthly autosaves disabled.')
}

function requestSave(key){
  // Worker messages arrive in request order, including overlapping manual and monthly saves.
  saveRequests.push(key)
  sim.postMessage({type:'save',includeClock:true})
}

function snapshot(w){
  const me=playerCompany(w)
  const buildings=catalogue(w,me)
  const regions=w.regions.map(r=>({
    id:r.id,realm:r.kingdomId,market:marketSummary(r.market,r),
    pop:w.pops.reduce((n,p)=>p.regionId===r.id?n+p.size:n,0),
    levels:w.buildings.reduce((n,b)=>b.regionId===r.id?n+b.level:n,0),
    jobs:w.constructions.filter(j=>j.regionId===r.id&&j.companyId===me.id).map(j=>({
      id:j.id,name:BUILDING_BY_ID[j.typeId].name,paused:!!j.paused,
      progress:Math.min(1,j.points/j.required)
    }))
  }))
  const {invest}=policyStatus(w,me.kingdomId)
  return {seed:w.seed,tick:w.tick,cash:me.cash,realm:me.kingdomId,name:me.name,regions,invest,goods,buildings,transit:inTransit(w)}
}

function clock(hour){
  send('calendar',state.tick,Math.floor(hour))
}
window.atlasDate=text=>{date.textContent=text}
function receive({data:m}){
  if(m.type==='hour'&&state)clock(m.hour)
  if(m.type==='state'){
    const summary=snapshot(m.world)
    if(monthly&&state&&Math.floor(summary.tick/30)>Math.floor(state.tick/30))requestSave('monthly')
    latest=m.world
    activity=m.constructionActivity
    history=recentMarkets(history,m)
    state=summary
    send('economy',JSON.stringify(summary))
    updateUnread()
    updateMarket()
    updatePopulation()
    updateIndustry()
    updateForecast()
    updatePage()
    clock(m.hour)
    const alert=alerts(m.world.events,running,pauseOnDanger)
    if(alert?.pause){
      send('speed',0)
      const research=alert.event.topic==='researchDone'
      const {text,textEn}=alert.event
      notify('자동 정지 · '+(research?text.split('. ')[0]:'왕실 위험 · 소식에서 확인하세요'),
        'Auto-paused · '+(research?(textEn||'Research complete').split('. ')[0]:'The Crown is in danger. Check News.'))
    }else if(m.errors.length)notify(m.errors[0].text,m.errors[0].textEn)
    else if(alert)notify(alert.event.text,alert.event.textEn)
  }
  if(m.type==='saved'){
    const key=saveRequests.shift()
    if(!key)return
    const write=slot(key,{json:m.json,dayProgress:m.dayProgress})
    if(key==='monthly'){
      write.catch(()=>notify('자동 저장 실패 · 브라우저 저장 공간을 확인하세요.','Autosave failed. Check your browser storage.'))
    }else{
      write.then(()=>notify('이 브라우저에 저장했습니다.','Game saved in this browser.'),()=>notify('저장 공간을 확인해 주세요.','Save failed. Check your browser storage.')).finally(()=>lock(false))
    }
  }
}

function graph(count=EXPANDED_REGIONS.length){
  const expanded=count===EXPANDED_REGIONS.length
  const defs=expanded?EXPANDED_REGIONS:REGIONS
  if(count!==defs.length)throw Error('Unsupported map size')
  const edges=defs.flatMap(r=>r.neighbors.filter(n=>n>r.id).map(n=>[r.id,n]))
  return JSON.stringify({edges,expanded})
}

function activate(seed,callback,count){
  send=callback
  latest=null
  forecast=null
  alerts=alertReader()
  running=false
  people=populationReader()
  populationRegion=0
  history=[]
  marketRegion=0
  news=undefined
  page=''
  industryRegion=0
  queueMicrotask(()=>send('technologies',JSON.stringify(technologies)))
  state=null
  saveRequests=[]
  sim?.terminate()
  sim=pending?.sim??new Worker('simulation.js')
  sim.onmessage=receive
  sim.onerror=()=>{lock(false);notify('경제 엔진을 시작할 수 없습니다.','The simulation could not start.')}
  if(pending){
    const loaded=pending
    pending=null
    // Dispatch after Godot has finished installing the map.
    queueMicrotask(()=>{
      send('speed',0)
      receive(loaded.event)
      notify('저장한 게임을 불러왔습니다.','Game loaded.')
      lock(false)
    })
  }else{
    lock(true)
    const started=e=>{
      if(e.data.type!=='state')return
      sim.removeEventListener('message',started)
      lock(false)
    }
    sim.addEventListener('message',started)
    if(count===EXPANDED_REGIONS.length){
      const world=createWorld(seed,{expanded:true})
      recordHistory(world)
      sim.postMessage({type:'load',world})
    }else sim.postMessage({type:'new',seed})
  }
}
function abort(){
  pending?.sim.terminate()
  pending=null
  lock(false)
}
async function restore(key='manual'){
  lock(true)
  send('speed',0)
  try{
    const saved=await slot(key)
    if(!saved){notify('저장된 게임이 없습니다.','No saved game found.');lock(false);return}
    const world=JSON.parse(saved.json??saved)
    if(!Number.isSafeInteger(world.seed)||!Array.isArray(world.regions))throw Error()
    graph(world.regions.length)
    // Validate in an isolated worker before replacing the current world.
    const candidate=new Worker('simulation.js')
    pending={sim:candidate}
    pending.event=await new Promise((resolve,reject)=>{
      const timeout=setTimeout(reject,15000)
      const done=fn=>value=>{clearTimeout(timeout);fn(value)}
      candidate.onerror=done(reject)
      candidate.onmessage=e=>{
        if(e.data.type==='loadResult'&&!e.data.ok)done(reject)()
        if(e.data.type==='state')done(resolve)(e)
      }
      candidate.postMessage({type:'load',world,manual:true,dayProgress:saved.dayProgress})
    })
    snapshot(pending.event.data.world)
    if(world.seed===state.seed&&world.regions.length===state.regions.length){
      send('reset')
      activate(world.seed,send,world.regions.length)
    }
    else window.generateMap(world.seed,world.regions.length)
  }catch{abort();notify('저장한 게임을 읽을 수 없습니다.','Could not read this save.')}
}

function updateSpeed(value){
  running=value>0
  for(const button of dock.querySelectorAll('[data-rate]'))button.setAttribute('aria-pressed',Number(button.dataset.rate)===value)
}
window.atlasDispatch=json=>{
  const msg=JSON.parse(json)
  if(msg.type==='restore')return void queueMicrotask(()=>restore(msg.slot))
  if(msg.type==='save'){lock(true);return requestSave('manual')}
  if(msg.type==='speed')updateSpeed(Math.round(msg.ticksPerSecond*24/25))
  sim.postMessage(msg)
}
window.atlasDisplay=(speed,balance)=>{
  updateSpeed(speed)
  treasury.textContent=balance
}
dock.onclick=e=>{
  const b=e.target.closest('button')
  if(!b||busy||!send)return
  if(b.dataset.rate!==undefined)send('clockKey',Number(b.dataset.rate))
  if(b.id==='step')send('clockKey',-1)
  if(b.id==='save'||b.id==='restore')send(b.id)
}
window.economy={activate,graph,abort,freeze(){send('speed',0);lock(true)}}
