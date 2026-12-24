// Use the local atlas server or --pages. Never connect to an existing browser.
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const profile = await mkdtemp(join(tmpdir(), 'estera-atlas-'))
const browser = spawn(process.env.ATLAS_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--enable-unsafe-swiftshader',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', windowsHide: true })
const errors = []
browser.on('error', error => errors.push(error.message))
let socket, serial = 0
const pending = new Map()
async function wait(label, check, limit = 30000) {
  const start = Date.now()
  do {
    if (errors.length) throw Error(errors.join('\n'))
    if (browser.exitCode !== null) throw Error('Browser exited ' + browser.exitCode)
    const result = await check()
    if (result) return result
    await sleep(150)
  } while (Date.now() - start < limit)
  throw Error('Timeout waiting for ' + label)
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++serial
    const timer = setTimeout(() => reject(Error(method + ' timed out')), 45000)
    pending.set(id, message => {
      clearTimeout(timer)
      if (message.error) reject(Error(message.error.message))
      else resolve(message.result)
    })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise:true })
  if (exceptionDetails) throw Error(exceptionDetails.exception?.description || expression)
  return result.value
}
async function click(selector) {
  const point = await evaluate(`(() => {
    const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
    if (!r.width || !r.height) throw Error('Invisible target')
    return { x:r.x+r.width/2, y:r.y+r.height/2 }
  })()`)
  await press(point)
}
async function press(point) {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await send('Input.dispatchMouseEvent', { ...point, type, button:'left', clickCount:1 })
}
async function capture(name,clip) {
  await mkdir(new URL('../.cache/',import.meta.url),{recursive:true})
  await sleep(450)
  const {data}=await send('Page.captureScreenshot',{format:'png',clip})
  await writeFile(new URL('../.cache/'+name+'.png',import.meta.url),Buffer.from(data,'base64'))
  return data
}
async function typeText(text) {
  for(const key of text)for(const type of ['keyDown','keyUp'])
    await send('Input.dispatchKeyEvent',{type,key,text:type==='keyDown'?key:''})
}
const mobile=process.argv.includes('--mobile')
const viewport = width => send('Emulation.setDeviceMetricsOverride', {
  width, height:width===1920?1080:800, mobile:width < 600, deviceScaleFactor:1,
})
const ready = "document.querySelector('#dock')?.inert===false && !!window.atlasFrame && !!model && !!$('#date').textContent"
const snapshot = "[model.seed,$('#date').textContent,$('#treasury').textContent]"
async function regionKey(key, windowsVirtualKeyCode) {
  await evaluate("$('#regions').focus()")
  await keyPress(key,windowsVirtualKeyCode)
}
async function keyPress(key, windowsVirtualKeyCode, code=key) {
  for (const type of ['keyDown','keyUp'])
    await send('Input.dispatchKeyEvent', {type,key,code,windowsVirtualKeyCode})
}
async function dragPanel(x,y,dx,dy) {
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1})
  for(let i=1;i<=8;i++){
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+dx*i/8,y:y+dy*i/8,button:'left',buttons:1})
    await sleep(35)
  }
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+dx,y:y+dy,button:'left',clickCount:1})
}
async function navigate(direction) {
  await evaluate(`(() => {
    const menu = $('#regions')
    const option = menu.querySelector('[value="${direction}"]')
    if (option.disabled) throw Error('Disabled navigation')
    menu.value = option.value
    menu.dispatchEvent(new Event('change'))
  })()`)
}
const emptyHistory = "['back','forward'].every(id=>$('#regions [value='+id+']').disabled)"
async function saveAndRead() {
  // Wait for a fresh notification even if the previous save message is still visible.
  await evaluate(`(() => {
    window.saveDone=false
    const observer=new MutationObserver(()=>{
      if($('#notice').textContent.includes(document.documentElement.lang==='en'?'Game saved in this browser.':'저장했습니다')){
        window.saveDone=true
        observer.disconnect()
      }
    })
    observer.observe($('#notice'),{childList:true})
  })()`)
  await click('#save')
  await wait('save', () => evaluate(ready + ' && window.saveDone'))
  return evaluate(`new Promise((resolve,reject)=>{
    const open=indexedDB.open('estera-atlas')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      const read=db.transaction('games').objectStore('games').get('manual')
      read.onerror=()=>reject(read.error)
      read.onsuccess=()=>{
        try {
          const w=JSON.parse(read.result.json)
          const me=w.companies.find(c=>c.isPlayer)
          const realm=w.kingdoms.find(k=>k.id===me.kingdomId)
          const office=w.buildings.find(b=>b.companyId===me.id && b.typeId==='admin')
          const jobs=w.constructions.filter(j=>j.companyId===me.id).map(j=>[j.targetBuildingId,j.points,j.id,j.paused])
          const resources=w.regions.map(r=>[r.id,r.name,r.land,r.deposits])
          resolve({seed:w.seed,tick:w.tick,cash:me.cash,tax:realm.budget.tax,office:office.id,officeMethod:office.methodId,officeRegion:office.regionId,jobs,research:me.research.current,resources,links:w.regions.map(r=>r.tradeLinks)})
        } catch(error){reject(error)}
      }
      db.close()
    }
  })`)
}
async function checkCityLabels(){
  await send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,mobile:false,deviceScaleFactor:1})
  const labels = "Array.from(document.querySelectorAll('#labels button:not([hidden])'),b=>[b.textContent,...['left','top','right','bottom'].map(k=>b.getBoundingClientRect()[k])])"
  for(const seed of [await evaluate('model.seed'),42,73]){
    if(await evaluate('model.seed')!==seed){
      await evaluate('generateMap('+seed+')')
      await wait('map '+seed,()=>evaluate(ready+' && model.seed==='+seed),95000)
    }
    await evaluate("send('reset')")
    await sleep(500)
    async function inspect(stage){
      const rows=await evaluate(labels)
      assert.ok(rows.length>0 && rows.every(([,l,t,r,b])=>r>l&&b>t),'visible city buttons')
      for(const [i,[name,l,t,r,b]] of rows.entries()){
        for(const [other,x,y,u,v] of rows.slice(0,i)){
          assert.ok(Math.min(r,u)-Math.max(l,x)<0.1 || Math.min(b,v)-Math.max(t,y)<0.1,
            seed+' '+stage+' overlap: '+name+' / '+other)
        }
      }
      console.log('labels',seed,stage,rows.length)
      return JSON.stringify(rows)
    }
    const initial=await inspect('home')
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:600,y:430,button:'right',buttons:2,clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:765,y:384,button:'right',buttons:2})
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:765,y:384,button:'right',clickCount:1})
    await wait('orbit',async()=>JSON.stringify(await evaluate(labels))!==initial)
    await inspect('orbit')
    await evaluate("send('zoom',1.3)")
    await wait('zoom',()=>evaluate("$('output').textContent==='130%'"))
    await inspect('zoom')
  }
}
async function profileTrade(){
  await send('Performance.enable')
  await evaluate(`(()=>{
    const report=window.tradeSample={frames:0,states:0}
    const frame=()=>{report.frames++;requestAnimationFrame(frame)}
    requestAnimationFrame(frame)
    // Godot calls atlasDisplay once per economy state (no language changes here).
    const display=window.atlasDisplay
    window.atlasDisplay=(...args)=>{report.states++;return display(...args)}
    send('mode',2)
    send('royal',JSON.stringify({type:'setResearch',techId:'milling'}))
  })()`)
  await wait('trade view and research',()=>evaluate('layer===2 && tradeSample.states>0'))
  await evaluate("send('speed',10)")
  await sleep(2500)
  // Renderer main thread only. Excludes the simulation worker and GPU.
  const sample=async()=>{
    const counts=await evaluate('({...tradeSample,seed:model.seed,date:document.querySelector("#date").textContent})')
    const {metrics}=await send('Performance.getMetrics')
    const {ThreadTime,Timestamp}=Object.fromEntries(metrics.map(m=>[m.name,m.value]))
    return {...counts,ThreadTime,Timestamp}
  }
  let last=await sample()
  for(let i=0;i<3;i++){
    await sleep(5000)
    const now=await sample()
    const frames=now.frames-last.frames,states=now.states-last.states
    const elapsed=now.Timestamp-last.Timestamp
    assert.notEqual(now.date,last.date)
    assert.ok(frames>0 && states>0 && now.ThreadTime>last.ThreadTime)
    console.log('trade',now.seed,frames,states,'CPU ms/frame',((now.ThreadTime-last.ThreadTime)*1000/frames).toFixed(3),
      'states/s',(states/elapsed).toFixed(2),'fps',(frames/elapsed).toFixed(2))
    last=now
  }
  await evaluate("send('speed',0)")
  assert.deepEqual(errors,[])
}

async function runChecks(){
  const page = await wait('DevTools', async () => {
    try {
      const port = parseInt(await readFile(join(profile, 'DevToolsActivePort'), 'utf8'), 10)
      const response = await fetch('http://127.0.0.1:' + port + '/json/list')
      return (await response.json()).find(p => p.type === 'page' && p.url === 'about:blank')
    } catch { return false }
  })
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await once(socket, 'open', { signal:AbortSignal.timeout(10000) })
  socket.onmessage = event => {
    const { id, method, params, ...reply } = JSON.parse(event.data)
    pending.get(id)?.(reply)
    pending.delete(id)
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text)
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error')
      errors.push(params.args.map(a => a.value ?? a.description).join(' '))
  }
  await send('Runtime.enable')
  await viewport(1920)
  await send('Page.navigate', { url:process.argv.includes('--pages') ? 'https://phy-ce.github.io/econ-sim/' : 'http://127.0.0.1:5207/' })
  await wait('startup', () => evaluate(ready),60000)
  if(process.argv.includes('--trade-profile'))return profileTrade()
  if(process.argv.includes('--city-labels'))return checkCityLabels()
  if(process.argv.includes('--sea'))await capture('pc-sea')
  if(process.argv.includes('--layers')){
    await click('nav [data-mode="2"]')
    await wait('regional',()=>evaluate('layer===2'))
    await capture('pc-regional')
    await press({x:953,y:635})
    await capture('pc-east-market')
    assert.equal(await evaluate('current'),0)
    await keyPress('Escape',27)
    await sleep(350)
    await press({x:790,y:94})
    await capture('pc-imports')
    await keyPress('Escape',27)
    await sleep(350)
    await press({x:681,y:88})
    await capture('pc-national')
    assert.equal(await evaluate("Array.from(document.querySelectorAll('#labels button')).filter(b=>b.getBoundingClientRect().width>0).length"),3)
    await click('nav [data-mode="3"]')
    await wait('supply',()=>evaluate('layer===3'))
    await evaluate("send('pick',5)")
    await capture('pc-supply')
    await evaluate("send('pick',0)")
    await click('nav [data-mode="0"]')
    await click('#step')
    await capture('pc-tree')
    await evaluate("send('shortcut','research')")
  }
  if(process.argv.includes('--terrain')){
    const names=await evaluate('model.cities.map(c=>c.name)')
    assert.equal(new Set(names).size,14)
    for(const name of names) assert.match(name,/^\S+ (평원|산맥|고원|해안|강변|삼림)$/)
    const labels="Array.from(document.querySelectorAll('#labels button'),b=>b.style.cssText)"
    const start=await evaluate(labels)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:130,y:620})
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:130,y:620,button:'right',buttons:2,clickCount:1})
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:265,y:564,button:'right',buttons:2})
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:265,y:564,button:'right',clickCount:1})
    await wait('3D camera rotation',async()=>JSON.stringify(await evaluate(labels))!==JSON.stringify(start))
    await capture('pc-orbit')
    await click('#plus')
    await wait('orbit zoom',()=>evaluate("$('output').textContent==='130%'"))
    const rotated=await evaluate(labels)
    assert.equal(await evaluate("!$('#manage') && $('#war').disabled && document.querySelectorAll('nav [data-mode]').length===3"),true)
    for(const mode of [2,0]){
      await click('nav [data-mode="'+mode+'"]')
      await wait('3D tab '+mode,()=>evaluate('layer==='+mode))
      await capture('pc-orbit-'+mode)
      assert.deepEqual(await evaluate(labels),rotated,'changing layers must preserve projected cities')
    }
    await click('#reset')
    await wait('camera home',async()=>JSON.stringify(await evaluate(labels))===JSON.stringify(start))
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1894,y:134})
    await sleep(350)
    await capture('pc-rail')
    await press({x:1809,y:135})
    await sleep(400)
    await capture('pc-rail-open')
    await keyPress('Escape',27)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:650,y:400})
    await sleep(250)
    await click('nav [data-mode="2"]')
    await capture('pc-trade-base')
    await click('nav [data-mode="0"]')
    await click('#labels button:nth-child(7)')
    await capture('pc-resources')
    await click('#reset')
    assert.deepEqual((await saveAndRead()).resources.map(r=>r[1]),names)
    console.log('PASS terrain rotation, reset and economic region names')
  }
  async function inspectBonus(locale){
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:500,y:414})
    await sleep(950)
    await capture('pc-bonus-'+locale)
  }
  if(process.argv.includes('--bonuses'))await inspectBonus('ko')
  if(process.argv.includes('--language')){
    await click('#language')
    await wait('English UI',()=>evaluate("document.documentElement.lang==='en'"),4000)
    if(process.argv.includes('--bonuses'))await inspectBonus('en')
    await capture('pc-english',{x:702,y:0,width:1207,height:104,scale:1})
    await evaluate('window.beforeLanguageReload=true')
    await send('Page.reload')
    await sleep(700)
    await wait('English after reload',()=>evaluate("!window.beforeLanguageReload && document.documentElement.lang==='en' && "+ready))
    assert.equal(await evaluate("$('#labels button').textContent"),await evaluate('model.cities[0].nameEn'))
    assert.match((await evaluate(snapshot))[1],/^Y1 M1 D1/)
    await click('#labels button:nth-child(4)')
    await sleep(500)
    await capture('pc-en-region',{x:0,y:235,width:365,height:620,scale:1})
    await evaluate("send('pick',6,true)")
    await sleep(450)
    await capture('pc-en-mines',{x:0,y:235,width:350,height:136,scale:1})
    await press({x:1791,y:44})
    await wait('Korean UI',()=>evaluate("document.documentElement.lang==='ko'"),4000)
    assert.equal(await evaluate("localStorage.getItem('estera-lang')"),null)
    assert.equal(await evaluate("$('#labels button').textContent.split(' · ')[0]"),await evaluate('model.cities[0].name'))
    await click('#reset')
    await sleep(300)
  }
  if(process.argv.includes('--position-reload')){
    await click('#labels button:nth-child(4)')
    await sleep(550)
    await dragPanel(155,262,400,0)
    await wait('persist region position',()=>evaluate("!!atlasReadPosition('region')"))
    await evaluate('window.beforePositionReload=true')
    await send('Page.reload')
    await sleep(600)
    await wait('restart with saved layout',()=>evaluate('!window.beforePositionReload && '+ready))
    await click('#labels button:nth-child(4)')
    await sleep(550)
    await press({x:555,y:262})
    await keyPress('Home',36)
    await wait('reset via restored grip',()=>evaluate("!atlasReadPosition('region')"),4000)
    await keyPress('Escape',27)
    await sleep(250)
  }
  if(process.argv.includes('--people')){
    await evaluate(`(()=>{
      const original=window.atlasFrame
      document.addEventListener('mouseup',()=>window.releasedAt=performance.now(),{once:true,capture:true})
      window.atlasFrame=(...args)=>{
        original(...args)
        if(args[1] && window.releasedAt){
          window.selectionMs=performance.now()-window.releasedAt
          window.atlasFrame=original
        }
      }
    })()`)
  }
  await click('#labels button:nth-child(4)')
  await wait('region', () => evaluate('current===model.cities[3].id'))
  if(process.argv.includes('--layout')){
    await evaluate(`(()=>{
      window.frameCalls=0
      window.realFrame=window.atlasFrame
      window.atlasFrame=(...args)=>{window.frameCalls++;realFrame(...args)}
    })()`)
    for(const [x,y] of [[460,545],[640,315],[810,533],[1080,550]]){
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
      await sleep(120)
    }
    assert.equal(await evaluate('frameCalls'),0,'map hover skips layout')
    await evaluate("send('zoom',1.2)")
    await sleep(450)
    assert.equal(await evaluate('frameCalls'),1,'only one zoom layout')
    await evaluate("window.atlasFrame=realFrame;send('zoom',1/1.2)")
    await sleep(400)
  }
  if(process.argv.includes('--trade')){
    await click('nav [data-mode="2"]')
    await wait('trade',()=>evaluate('layer===2'))
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:628,y:752})
    await sleep(800)
    await capture('pc-route')
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:103,y:520})
    await sleep(800)
    await capture('pc-freight')
    await press({x:122,y:349})
    await capture('pc-market-tabs')
    await press({x:201,y:507})
    await capture('pc-transactions')
    await press({x:50,y:323})
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:476,y:901})
    await sleep(800)
    await capture('pc-money')
    await click('nav [data-mode="0"]')
  }
  if(process.argv.includes('--people')){
    console.log('Release to region selection (ms)',await evaluate('window.selectionMs'))
    await press({x:189,y:348})
    await sleep(600)
    await capture('pc-people',{x:0,y:231,width:360,height:635,scale:1})
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:201,y:486})
    await sleep(700)
    await capture('pc-class',{x:0,y:231,width:400,height:635,scale:1})
    await press({x:201,y:486})
    await capture('pc-class-open',{x:0,y:231,width:360,height:635,scale:1})
    if(process.argv.includes('--language')){
      await click('#language')
      await wait('English population',()=>evaluate("document.documentElement.lang==='en'"))
      await capture('pc-en-class',{x:0,y:231,width:360,height:635,scale:1})
      await click('#language')
      await wait('Korean population',()=>evaluate("document.documentElement.lang==='ko'"))
    }
    await press({x:50,y:323})
  }
  if(process.argv.includes('--quotes') || process.argv.includes('--quote-history') || process.argv.includes('--quote-scroll')){
    await press({x:122,y:349})
    await sleep(450)
    await press({x:253,y:486})
    await sleep(450)
    await press({x:229,y:515})
    await sleep(400)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:145,y:582})
    await sleep(850)
    await capture('pc-quotes',{x:0,y:331,width:420,height:590,scale:1})
    if(process.argv.includes('--quote-scroll')){
      const clip={x:10,y:373,width:295,height:450,scale:1}
      // Compare only the scrollbar. Map animation and hovered rows can change.
      const scrollPosition=async name=>{
        const png=await capture(name,{x:275,y:373,width:1,height:425,scale:1})
        // Locate the first solid thumb pixel, ignoring antialiasing at its edges.
        return evaluate(`(async()=>{
          const image=new Image()
          image.src='data:image/png;base64,${png}'
          await image.decode()
          const canvas=document.createElement('canvas')
          canvas.width=1
          canvas.height=image.height
          const ctx=canvas.getContext('2d')
          ctx.drawImage(image,0,0)
          const pixels=ctx.getImageData(0,0,1,image.height).data
          for(let y=0;y<image.height;y++)if(pixels[4*y]>100)return y
          throw Error('Missing quote scrollbar')
        })()`)
      }
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:444,y:491})
      const top=await scrollPosition('pc-scroll-top')
      await dragPanel(275,401,0,105)
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:444,y:491})
      await capture('pc-list-before',clip)
      const scrolled=await scrollPosition('pc-scroll-down')
      assert.ok(scrolled>top,'quote list actually scrolls')
      await press({x:137,y:611})
      await sleep(650)
      await navigate('back')
      await wait('scrolled quote history',()=>evaluate("current===model.cities[3].id && !$('#regions [value=forward]').disabled"),4000)
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:444,y:491})
      await sleep(900)
      await capture('pc-list-after',clip)
      assert.ok(await scrollPosition('pc-scroll-return')===scrolled,'quote scroll offset restored')
      await navigate('forward')
      await sleep(450)
    }
    if(process.argv.includes('--quote-history')){
      await press({x:145,y:582})
      await sleep(600)
      await navigate('back')
      await wait('quote navigation',()=>evaluate("current===model.cities[3].id && !$('#regions [value=forward]').disabled"))
      await sleep(500)
      await capture('pc-quotes-back',{x:0,y:331,width:420,height:590,scale:1})
      await navigate('forward')
      await sleep(450)
    }
    await press({x:50,y:323})
  }
  if(process.argv.includes('--facilities')){
    await press({x:122,y:349})
    await sleep(450)
    await press({x:237,y:355})
    await sleep(500)
    await press({x:145,y:486})
    await sleep(500)
    await press({x:80,y:515})
    await capture('pc-facilities',{x:0,y:291,width:390,height:560,scale:1})
    await press({x:82,y:546})
    await sleep(350)
    await typeText('벨로아')
    await capture('pc-filtered',{x:0,y:291,width:390,height:560,scale:1})
    await keyPress('Escape',27)
    await press({x:135,y:581})
    await wait('filtered grain producer',()=>evaluate("model.cities.some(c=>c.id===current && c.name.startsWith('벨로아'))"),4000)
    await sleep(650)
    await capture('pc-producer',{x:0,y:241,width:390,height:600,scale:1})
    await navigate('back')
    await wait('producer history',()=>evaluate("current===model.cities[3].id && !$('#regions [value=forward]').disabled"),4000)
    await sleep(700)
    await capture('pc-filter-return',{x:0,y:291,width:390,height:560,scale:1})
    if(process.argv.includes('--language')){
      await click('#language')
      await wait('English facilities',()=>evaluate("document.documentElement.lang==='en'"))
      await capture('pc-en-filter',{x:0,y:291,width:390,height:560,scale:1})
      await click('#language')
      await wait('Korean facilities',()=>evaluate("document.documentElement.lang==='ko'"))
    }
    await press({x:50,y:323})
  }
  if(process.argv.includes('--sources')){
    await press({x:122,y:349})
    await sleep(450)
    await press({x:145,y:486})
    await sleep(600)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:209,y:637})
    await sleep(800)
    await capture('pc-sources',{x:0,y:331,width:420,height:600,scale:1})
    await press({x:50,y:323})
  }
  if(process.argv.includes('--capacity')){
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:71,y:624})
    await sleep(760)
    await capture('pc-capacity',{x:0,y:331,width:410,height:600,scale:1})
  }
  if(process.argv.includes('--industry')){
    await press({x:258,y:348})
    await sleep(750)
    await capture('pc-industry',{x:0,y:241,width:370,height:620,scale:1})
    for(const [name,x,y] of [['employment',117,472],['profit',235,562]]){
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
      await sleep(650)
      await capture('pc-'+name,{x:0,y:331,width:420,height:500,scale:1})
    }
    await press({x:50,y:323})
  }
  if(process.argv.includes('--tech-language')){
    await keyPress('r',82,'KeyR')
    await sleep(600)
    await click('#language')
    await wait('English research',()=>evaluate("document.documentElement.lang==='en'"))
    const clip={x:994,y:236,width:860,height:620,scale:1}
    await press({x:1812,y:332}) // Details
    await capture('pc-en-tech',clip)
    await press({x:1791,y:499})
    await sleep(500)
    const researching=await saveAndRead()
    assert.ok(researching.research,'start selected research')
    await press({x:1791,y:499})
    await sleep(500)
    assert.equal((await saveAndRead()).research,null,'stop research without advancing time')
    await press({x:1811,y:451})
    await capture('pc-en-tree',clip)
    await click('#language')
    await wait('Korean research',()=>evaluate("document.documentElement.lang==='ko'"))
    await capture('pc-ko-tree',clip)
    await keyPress('r',82,'KeyR')
    await sleep(400)
  }
  if(process.argv.includes('--economy')){
    const clip={x:1364,y:291,width:520,height:570,scale:1}
    await keyPress('e',69,'KeyE')
    await sleep(700)
    await capture('pc-economy',clip)
    await press({x:1634,y:671})
    await sleep(300)
    await capture('pc-economy-open',clip)
    await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:1634,y:631,deltaX:0,deltaY:900})
    await sleep(500)
    await capture('pc-economy-goods',clip)
    await click('#language')
    await wait('English economy',()=>evaluate("document.documentElement.lang==='en'"))
    await sleep(400)
    await capture('pc-en-economy',clip)
    await click('#language')
    await wait('Korean economy',()=>evaluate("document.documentElement.lang==='ko'"))
  }
  if(process.argv.includes('--politics')){
    await keyPress('p',80,'KeyP')
    await sleep(700)
    const clip={x:1364,y:291,width:520,height:570,scale:1}
    await capture('pc-groups',clip)
    await press({x:1672,y:495})
    await capture('pc-group-detail',clip)
    if(process.argv.includes('--language')){
      await click('#language')
      await wait('English politics',()=>evaluate("document.documentElement.lang==='en'"))
      await capture('pc-en-politics',clip)
      await keyPress('l',76,'KeyL')
      await sleep(650)
      await capture('pc-en-laws',clip)
      await click('#language')
      await wait('Korean laws',()=>evaluate("document.documentElement.lang==='ko'"))
      await keyPress('p',80,'KeyP')
      await sleep(400)
    }
    await keyPress('p',80,'KeyP')
  }
  if(process.argv.includes('--accounts')){
    await keyPress('b',66,'KeyB')
    await sleep(600)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1488,y:515})
    await sleep(750)
    await capture('pc-budget-shares',{x:1314,y:331,width:606,height:520,scale:1})
    await dragPanel(1818,541,0,264)
    await sleep(500)
    for(const [name,x,y] of [['mint',1516,727],['tariff',1734,684]]){
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
      await sleep(700)
      await capture('pc-'+name,{x:1344,y:371,width:576,height:560,scale:1})
      if(process.argv.includes('--language')){
        await click('#language')
        await wait('English account',()=>evaluate("document.documentElement.lang==='en'"))
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y})
        await sleep(750)
        await capture('pc-en-'+name,{x:1344,y:371,width:576,height:560,scale:1})
        await click('#language')
        await wait('Korean account',()=>evaluate("document.documentElement.lang==='ko'"))
      }
    }
    await press({x:1521,y:475})
    await sleep(500)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1554,y:591})
    await sleep(750)
    await capture('pc-tax-law',{x:1344,y:371,width:576,height:560,scale:1})
    await keyPress('b',66,'KeyB')
  }
  if(process.argv.includes('--dock')){
    const news='[data-page="news"]'
    const count=()=>evaluate(`document.querySelector('${news}').getAttribute('aria-label')`)
    assert.match(await count(),/미확인 1건/)
    await click(news)
    await capture('pc-news-open')
    if(process.argv.includes('--language')){
      await click('#language')
      await wait('English news',()=>evaluate("document.documentElement.lang==='en'"))
      await capture('pc-en-news',{x:1404,y:276,width:470,height:570,scale:1})
      await click('#language')
      await wait('Korean news',()=>evaluate("document.documentElement.lang==='ko'"))
    }
    await press({x:1807,y:367})
    await wait('mark read',async()=>/미확인 0건/.test(await count()),4000)
    await capture('pc-read')
    await click('[data-page="research"]')
    await capture('pc-quick-research')
    await click('[data-page="research"]')
    await sleep(350)
  }
  const chooseResearch=()=>evaluate(`send('royal',JSON.stringify({type:'setResearch',techId:'milling'}))`)
  if(process.argv.includes('--workspace')){
    await chooseResearch()
    const speed=rate=>wait('speed '+rate,()=>evaluate(`document.querySelector('[data-rate="${rate}"]').getAttribute('aria-pressed')==='true'`),4000)
    await keyPress('3',51,'Digit3')
    await speed(3)
    await keyPress(' ',32,'Space')
    await speed(0)
    await keyPress(' ',32,'Space')
    await speed(3)
    await keyPress(' ',32,'Space')
    await speed(0)
    await keyPress('r',82,'KeyR')
    await capture('pc-research')
    await dragPanel(1669,246,-225,54)
    await dragPanel(149,246,185,24)
    await capture('pc-moved')
    const positions=()=>evaluate("['region','management'].map(k=>window.atlasReadPosition(k))")
    for(const stored of await positions()){
      const coords=JSON.parse(stored)
      assert.equal(coords.length,2)
      assert.ok(coords.every(x=>Number.isFinite(x)&&x>=0&&x<=1))
    }
    await keyPress('Home',36)
    await press({x:1198,y:261})
    await keyPress('Home',36)
    await capture('pc-reset')
    assert.deepEqual(await positions(),['',''])
    await press({x:1807,y:332})
    await sleep(500)
    await press({x:1669,y:382})
    await keyPress('5',53,'Digit5')
    await keyPress('b',66,'KeyB')
    await speed(0)
    await capture('pc-writing')
    await keyPress('Escape',27)
    await sleep(250)
    assert.equal(await evaluate('current===model.cities[3].id'),true,'Escape in search keeps the region')
    await keyPress('b',66,'KeyB')
    await capture('pc-budget')
    await keyPress('b',66,'KeyB')
    await sleep(300)
  }
  if(process.argv.includes('--hints')){
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:65,y:392})
    await sleep(650)
    await capture('hover')
    if(mobile){
      await viewport(360)
      await sleep(500)
      await send('Emulation.setTouchEmulationEnabled',{enabled:true})
      async function tap(x,y) {
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
        await sleep(100)
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      }
      await tap(330,43)
      await capture('help')
      await tap(246,454)
      await capture('build-hint')
      await tap(246,454)
      await capture('dismissed')
      await send('Emulation.setTouchEmulationEnabled',{enabled:false})
      const save=await saveAndRead()
      assert.equal(save.jobs.length,0)
      await viewport(1920)
      await sleep(450)
    }
  }
  if(process.argv.includes('--panels')){
    await evaluate("send('manage')")
    await capture('panels')
    await sleep(450)
    await capture('tech-graph')
    if(mobile){
      await viewport(360)
      await sleep(500)
      await press({x:155,y:349})
      await capture('mobile-tech-graph')
      await press({x:295,y:239})
      await capture('mobile-tech-detail')
      await viewport(1920)
      await sleep(450)
    }else{
      await press({x:1812,y:332}) // Details
      await sleep(450)
    }
    await press({x:1600,y:281})
    await capture('budget')
    for(const [x,name] of [[1639,'economy'],[1674,'laws'],[1714,'politics'],[1756,'news'],[1600,'budget']]){
      await press({x,y:281})
      await capture(name)
      if(name==='laws'){
        await press({x:1564,y:501})
        await sleep(350)
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1543,y:578})
        await sleep(600)
        await capture('law-reaction')
      }
      if(mobile && name==='politics'){
        await viewport(360)
        await capture('politics-mobile')
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:120,y:423})
        await sleep(600)
        await capture('politics-hint')
        await press({x:120,y:423})
        await capture('politics-expanded')
        await viewport(1920)
        await sleep(450)
      }
      if(mobile && name==='news'){
        await viewport(360)
        await capture('mobile-news')
        await viewport(1920)
        await sleep(450)
      }
    }
    if(mobile){
      await viewport(360)
      await capture('mobile-budget')
      await press({x:275,y:245})
      await capture('mobile-comparison')
      await press({x:156,y:240})
      await sleep(400)
      await press({x:90,y:612})
      await capture('mobile-taxes')
      await evaluate("send('escape')")
      await capture('mobile-region')
      await press({x:179,y:245})
      await capture('mobile-population')
      await press({x:135,y:439})
      await capture('mobile-household')
      await press({x:211,y:412})
      await capture('mobile-consumption')
      await dragPanel(278,384,0,-130)
      await sleep(400)
      await press({x:150,y:257})
      await capture('mobile-wages')
      await press({x:243,y:214})
      await capture('mobile-industry')
      await press({x:144,y:312})
      await capture('mobile-production')
      await press({x:230,y:312})
      await capture('mobile-workers')
      await press({x:108,y:214})
      await capture('mobile-market')
      await press({x:150,y:632})
      await capture('mobile-sources')
      await press({x:206,y:575})
      await capture('mobile-demand')
      await press({x:96,y:292})
      await typeText('공구')
      await sleep(400)
      await press({x:115,y:330})
      await sleep(500)
      // This region has no tool consumers. Open the worldwide list.
      await press({x:230,y:361})
      await sleep(500)
      await press({x:214,y:440})
      await capture('mobile-consumers')
      await press({x:128,y:509})
      await wait('tool consumer building',()=>evaluate('current>0 && current!==model.cities[3].id'),4000)
      await capture('mobile-consumer-building')
      await press({x:233,y:154})
      await capture('mobile-market-back')
      assert.equal(await evaluate("$('#regions [value=forward]').disabled"),false)
      await navigate('forward')
      await capture('mobile-building-forward')
      await navigate('back')
      await wait('return to original market',()=>evaluate('current===model.cities[3].id'),4000)
      await sleep(450)
      await press({x:51,y:214})
      await viewport(1920)
      await sleep(350)
    }else{
      await evaluate("send('escape')")
      await sleep(350)
    }
  }
  if(process.argv.includes('--inspect')){
    await evaluate("send('manage')")
    await capture('management')
    await evaluate(`(() => {
      window.forecasts=[]
      const request=window.atlasForecast
      window.atlasForecast=(...args)=>{forecasts.push(args); request(...args)}
    })()`)
    await press({x:250,y:661})
    await wait('forecast',()=>evaluate('forecasts.length>0'),4000)
    await press({x:264,y:625})
    await wait('two levels',()=>evaluate('forecasts.at(-1)[2]===2'),4000)
    await press({x:1594,y:457})
    await typeText('인쇄')
    await capture('forecast')
    await press({x:135,y:539})
    await typeText('종이')
    await capture('search')
    await press({x:142,y:576})
    await wait('locked construction clears forecast',()=>evaluate('forecasts.at(-1)[0]===0'),4000)
    await press({x:1584,y:496})
    await capture('selected')
    await evaluate("send('escape')")
  }
  await click('nav [data-mode="0"]')
  await wait('territory map', () => evaluate('layer===0'))
  const labels = await evaluate("$('#labels').innerHTML")
  await regionKey('End',35)
  await wait('keyboard region', () => evaluate('current===model.cities.at(-1).id'))
  await click('#plus')
  await wait('zoom', () => evaluate("$('output').textContent==='130%'"))
  await navigate('back')
  await wait('previous position', async () => await evaluate("current===model.cities[3].id && $('output').textContent==='100%' && layer===0")
    && await evaluate("$('#labels').innerHTML") === labels)
  await navigate('forward')
  await wait('next position', () => evaluate("current===model.cities.at(-1).id && $('output').textContent==='130%'"))
  const base=await saveAndRead()
  const tax=base.tax===4 ? 3 : 4
  if(process.argv.includes('--facility')){
    await evaluate(`send('building',${base.officeRegion},${base.office})`)
    await wait('royal office',()=>evaluate(`current===${base.officeRegion}`))
    await sleep(650)
    await press({x:251,y:443})
    await sleep(500)
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:213,y:511})
    await sleep(700)
    await capture('pc-expand',{x:0,y:231,width:420,height:640,scale:1})
    if(process.argv.includes('--language')){
      await click('#language')
      await wait('English facility',()=>evaluate("document.documentElement.lang==='en'"))
      await capture('pc-en-expand',{x:0,y:231,width:420,height:640,scale:1})
      await click('#language')
      await wait('Korean facility',()=>evaluate("document.documentElement.lang==='ko'"))
    }
  }
  for(const cmd of [{type:'setBudget',item:'tax',value:tax},{type:'build',typeId:'admin',regionId:base.officeRegion,methodId:base.officeMethod,levels:2}])
    await evaluate(`send('royal',${JSON.stringify(JSON.stringify(cmd))})`)
  const initial = await evaluate(snapshot)
  if(!process.argv.includes('--workspace')){
    await click('#step')
    await wait('research required',()=>evaluate("$('#notice').textContent.includes('연구')"))
    await capture('pc-research-required')
    await click('[data-rate="3"]')
    await sleep(650)
    assert.equal((await evaluate(snapshot))[1],initial[1])
    assert.equal(await evaluate("document.querySelector('[data-rate=\"0\"]').getAttribute('aria-pressed')"),'true')
    console.log('PASS research required for play and step')
    await chooseResearch()
    // The order reaches the world worker before the clock accepts a step.
    await sleep(1000)
  }
  await click('#step')
  await wait('day advance', async () => (await evaluate(snapshot))[1] !== initial[1])
  const saved = await evaluate(snapshot)
  let record=await saveAndRead()
  assert.deepEqual(record.links,await evaluate('model.cities.map(c=>({destinations:c.neighbors,port:!!c.port,...(c.island?{island:c.island}:{})}))'))
  assert.equal(record.tax,tax)
  assert.equal(record.tick,base.tick+1)
  assert.equal(record.jobs.length,base.jobs.length+2)
  assert.ok(record.jobs.slice(-2).every(([id])=>id===base.office))
  if(process.argv.includes('--project-order')){
    await keyPress('c',67,'KeyC')
    await sleep(550)
    await click('#language')
    await wait('English projects',()=>evaluate("document.documentElement.lang==='en'"))
    await capture('pc-en-projects',{x:1410,y:291,width:468,height:568,scale:1})
    assert.equal(record.jobs.length,2)
    const order=record.jobs.map(j=>j[2]).reverse()
    await press({x:1601,y:484})
    await sleep(500)
    assert.deepEqual((await saveAndRead()).jobs.map(j=>j[2]),order,'project priority follows the down button')
    await press({x:1669,y:484})
    await sleep(500)
    assert.equal((await saveAndRead()).jobs[0][3],true,'pause the new first job')
    await press({x:1669,y:484})
    await sleep(500)
    record=await saveAndRead()
    assert.deepEqual(record.jobs.map(j=>j[2]),order,'priority survives resume')
    assert.equal(record.jobs[0][3],false,'resume first project')
    await click('#language')
    await wait('Korean projects',()=>evaluate("document.documentElement.lang==='ko'"))
    await capture('pc-ko-projects',{x:1410,y:291,width:468,height:568,scale:1})
    await keyPress('c',67,'KeyC')
  }
  if(process.argv.includes('--panels')){
    await keyPress('c',67,'KeyC')
    await sleep(400)
    await capture('projects')
    await press({x:1819,y:432})
    await capture('project-detail')
    if(mobile){
      await viewport(360)
      await capture('mobile-projects')
      await viewport(1920)
      await sleep(450)
    }
    await evaluate("send('escape')")
  }
  await click('#newGame')
  await wait('new map', () => evaluate(ready + ' && model.seed!==' + JSON.stringify(saved[0])), 100000)
  const networkValid="model.routes.length>0 && model.routes.every(({a,b,kind})=>kind==='land'?model.cities[a-1].borders.includes(b):kind==='ocean'?a===0&&b===-1:!!(model.cities[a-1].port && b===1-(model.cities[a-1].island??1)))"
  assert.deepEqual(await evaluate('[model.cities.length,model.maskStep,'+networkValid+']'),[14,16,true])
  if(process.argv.includes('--frontier'))await capture('pc-frontier')
  await wait('new map navigation reset', () => evaluate(emptyHistory))
  await regionKey('End',35)
  await wait('new map selection', () => evaluate('current===model.cities.at(-1).id'))
  await click('#restore')
  await capture('save-menu')
  await keyPress('ArrowDown',40)
  await keyPress('Enter',13)
  await wait('restore map, date and treasury', async () =>
    await evaluate(ready) && JSON.stringify(await evaluate(snapshot)) === JSON.stringify(saved), 100000)
  await wait('restored navigation reset', () => evaluate(emptyHistory))
  assert.equal(await evaluate('model.cities.length'),14)
  if(process.argv.includes('--legacy-map')){
    const seed=await evaluate('model.seed')
    await evaluate(`new Promise((resolve,reject)=>{
      const worker=new Worker('simulation.js')
      worker.onerror=()=>{worker.terminate();reject('classic worker failed')}
      worker.onmessage=({data})=>{
        if(data.type!=='saved')return
        worker.terminate()
        localStorage.setItem('estera-save-v7',data.json)
        resolve(true)
      }
      worker.postMessage({type:'new',seed:model.seed})
      worker.postMessage({type:'stepOnce'})
      worker.postMessage({type:'save'})
    })`)
    for(const [slot,count,mask] of [['legacy',7,30],['manual',14,16]]){
      await evaluate("send('load_slot','"+slot+"')")
      await wait(slot+' map',()=>evaluate(ready+' && model.cities.length==='+count),100000)
      assert.deepEqual(await evaluate('[model.seed,model.maskStep,'+networkValid+']'),[seed,mask,true])
      await capture('pc-map-'+count)
    }
    assert.deepEqual(await evaluate(snapshot),saved)
    console.log('PASS expanded to classic and back with matching seed')
  }
  assert.deepEqual(await saveAndRead(),record)

  const width=mobile?360:1920
  await viewport(width)
  await wait('clock layout', () => evaluate(`$('#step').getBoundingClientRect().right<=${width} && innerWidth===${width}`))
  await sleep(500)
  await click('#step')
  await wait('day advance after restore', async () => (await evaluate(snapshot))[1] !== saved[1])
  if(process.argv.includes('--owners')){
    await click('[data-page="trends"]')
    await sleep(500)
    await evaluate("atlasTrend('royal:assets')")
    await sleep(550)
    await press({x:1773,y:437})
    await capture('pc-owners',{x:1403,y:276,width:454,height:578,scale:1})
    if(process.argv.includes('--language')){
      await click('#language')
      await wait('English holdings',()=>evaluate("document.documentElement.lang==='en'"))
      await capture('pc-en-owners',{x:1403,y:276,width:454,height:578,scale:1})
      await click('#language')
      await wait('Korean holdings',()=>evaluate("document.documentElement.lang==='ko'"))
    }
    await press({x:1599,y:533})
    await capture('pc-owner-facility',{x:0,y:231,width:390,height:630,scale:1})
    if(process.argv.includes('--holders')){
      await press({x:251,y:440})
      await capture('pc-holders',{x:0,y:231,width:410,height:630,scale:1})
      if(process.argv.includes('--language')){
        await click('#language')
        await wait('English holders',()=>evaluate("document.documentElement.lang==='en'"))
        await capture('pc-en-holders',{x:0,y:231,width:410,height:630,scale:1})
        await click('#language')
        await wait('Korean holders',()=>evaluate("document.documentElement.lang==='ko'"))
      }
      await press({x:137,y:652})
      await sleep(650)
      await capture('pc-owner-household',{x:0,y:231,width:400,height:630,scale:1})
      if(process.argv.includes('--portfolio')){
        await press({x:237,y:575})
        await capture('pc-portfolio',{x:0,y:231,width:400,height:630,scale:1})
        await press({x:125,y:756})
        await sleep(550)
        await capture('pc-finance-holders',{x:0,y:231,width:400,height:630,scale:1})
        await navigate('back')
        await sleep(550)
        await capture('pc-portfolio-return',{x:0,y:231,width:400,height:630,scale:1})
      }
      await navigate('back')
      await sleep(600)
      await capture('pc-holders-return',{x:0,y:231,width:400,height:630,scale:1})
    }
  }
  if(process.argv.includes('--charts')){
    const advance=async(days,month)=>{
      await evaluate(`for(let i=0;i<${days};i++)atlasDispatch(JSON.stringify({type:'stepOnce'}))`)
      await wait('month '+month,()=>evaluate(`$('#date').textContent.includes('${month}월 1일')`),60000)
    }
    await advance(28,2)
    await click('[data-page="trends"]')
    await capture('pc-chart-first')
    await advance(30,3)
    for(const topic of ['construction','budget','assets','productivity']){
      await evaluate(`atlasTrend('royal:${topic}')`)
      await capture('pc-chart-'+topic)
    }
  }
  if(process.argv.includes('--saves')){
    await evaluate(`new Promise((resolve,reject)=>{
      const req=indexedDB.open('estera-atlas')
      req.onsuccess=()=>{
        const db=req.result
        const read=db.transaction('games').objectStore('games').get('manual')
        read.onsuccess=()=>{
          try{
            window.originalSave=read.result.json
            localStorage.setItem('estera-save-v7',originalSave)
            resolve(true)
          }catch(e){reject(e)}
        }
        db.close()
      }
    })`)
    await click('#restore')
    await capture(mobile?'mobile-save-menu':'pc-restored-save-menu')
    for(let i=0;i<3;i++)await keyPress('ArrowDown',40)
    await keyPress('Enter',13)
    await wait('monthly enabled',()=>evaluate("localStorage.getItem('estera-atlas.monthly')==='true'"),5000)
    await evaluate("for(let i=0;i<28;i++)atlasDispatch(JSON.stringify({type:'stepOnce'}))")
    await wait('monthly save',()=>evaluate(`new Promise(resolve=>{
      const req=indexedDB.open('estera-atlas')
      req.onsuccess=()=>{
        const db=req.result
        const op=db.transaction('games').objectStore('games').get('monthly')
        op.onsuccess=()=>resolve(op.result && JSON.parse(op.result.json).tick===30)
        db.close()
      }
    })`),60000)
    const month=await evaluate(snapshot)
    await evaluate("send('load_slot','legacy')")
    await wait('legacy restore',async()=>await evaluate(ready)&&JSON.stringify(await evaluate(snapshot))===JSON.stringify(saved))
    await evaluate("send('load_slot','monthly')")
    await wait('monthly restore',async()=>await evaluate(ready)&&JSON.stringify(await evaluate(snapshot))===JSON.stringify(month))
    assert.equal(await evaluate("localStorage.getItem('estera-save-v7')===originalSave"),true)
    await evaluate("send('load_slot','manual')")
    await wait('manual save preserved',async()=>await evaluate(ready)&&JSON.stringify(await evaluate(snapshot))===JSON.stringify(saved))
    await evaluate("localStorage.setItem('estera-save-v7','{}');send('load_slot','legacy')")
    await wait('invalid legacy save rejected',()=>evaluate(ready+" && $('#notice').textContent.includes('읽을 수 없습니다')"))
    assert.deepEqual(await evaluate(snapshot),saved)
    console.log('PASS monthly, legacy, manual save isolation')
  }
  if(process.argv.includes('--monthly-chart')){
    await evaluate("for(let i=0;i<60;i++)atlasDispatch(JSON.stringify({type:'stepOnce'}))")
    await wait('second monthly sample',()=>evaluate("$('#date').textContent.includes('3월 ')"),60000)
    await click('[data-page="trends"]')
    await sleep(650)
    await evaluate("atlasTrend('good:grain')")
    await sleep(500)
    await click('#language')
    await wait('English monthly chart',()=>evaluate("document.documentElement.lang==='en'"))
    await capture('pc-en-monthly',{x:1404,y:276,width:470,height:570,scale:1})
    await click('#language')
    await click('[data-page="trends"]')
  }
  if(process.argv.includes('--inspect')){
    await viewport(1920)
    await evaluate("for(let i=0;i<28;i++)atlasDispatch(JSON.stringify({type:'stepOnce'}))")
    await wait('first month',()=>evaluate("$('#date').textContent.includes('2월 1일')"),60000)
    await evaluate("send('manage')")
    await sleep(500)
    await press({x:1764,y:321})
    await sleep(450)
    await evaluate("atlasTrend('class:farmer')")
    await capture('farmers')
    await evaluate("atlasTrend('good:grain')")
    await capture('grain')
    if(mobile){
      await viewport(360)
      await capture('mobile-trends')
    }
    await evaluate("atlasTrend('building:farm')")
    await capture('farm-levels')
    await evaluate("atlasTrend('labor:farmer')")
    await capture('farmer-wages')
  }
  if(process.argv.includes('--routes')){
    await click('#reset')
    await click('nav [data-mode="2"]')
    await wait('trade layer',()=>evaluate('layer===2 && current===0'))
    await click('#language')
    await wait('English route labels',()=>evaluate("document.documentElement.lang==='en' && $('#labels button').textContent===model.cities[0].nameEn"))
    await press({x:1103,y:140})
    await capture('pc-sea-route')
    assert.equal(await evaluate('current'),0,'sea lane click')
    await keyPress('Escape',27)
    // The loaded Luhen–Serna road runs between their labels.
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:449,y:410})
    await sleep(700)
    await capture('pc-cargo-tooltip')
    await press({x:449,y:410})
    await capture('pc-cargo-en')
    await press({x:114,y:295})
    await capture('pc-product-en')
    assert.equal(await evaluate('current'),0,'clicking the road must not open a region')
    const clip={x:413,y:388,width:60,height:39,scale:1}
    const first=await capture('pc-cargo-paused',clip)
    const second=await capture('pc-cargo-still',clip)
    assert.ok(first===second,'freight arrows must stay still while paused')
    const date=await evaluate("$('#date').textContent")
    await click('[data-rate="1"]')
    await wait('time resumed',async()=>await evaluate("$('#date').textContent")!==date)
    await sleep(450)
    await click('[data-rate="0"]')
    const third=await capture('pc-cargo-resumed',clip)
    assert.ok(second!==third,'freight arrows move after resuming')
    assert.ok(third===await capture('pc-cargo-rest',clip),'arrows stop again after pausing')
    await click('#language')
    await capture('pc-cargo-ko')
    await capture('pc-product-ko',{x:10,y:221,width:380,height:610,scale:1})
    await click('#plus')
    await capture('pc-cargo-zoom')
    await keyPress('Escape',27)
    await capture('pc-cargo-closed')
    console.log('PASS route click and pause, resume, pause')
  }
  if(process.argv.includes('--layers')){
    await click('#reset')
    const before=await saveAndRead()
    await click('nav [data-mode="3"]')
    await wait('supply order',()=>evaluate('layer===3'))
    await evaluate("send('pick',5)")
    await sleep(3000)
    await capture('pc-direct-build')
    const ctrl={key:'Control',code:'ControlLeft',windowsVirtualKeyCode:17}
    await send('Input.dispatchKeyEvent',{type:'rawKeyDown',...ctrl,modifiers:2})
    await press({x:572,y:125,modifiers:2})
    await send('Input.dispatchKeyEvent',{type:'keyUp',...ctrl})
    await sleep(500)
    const after=await saveAndRead()
    assert.equal(after.jobs.length,before.jobs.length+1)
    assert.deepEqual(after.jobs.slice(1),before.jobs)
    console.log('PASS supply map Ctrl-click puts new project first')
  }
  assert.deepEqual(errors,[])
  console.log('PASS navigation, tax, construction, day advance, new game, restore',width,saved)
}
try {
  await runChecks()
  assert.deepEqual(errors,[])
} finally {
  if (socket?.readyState === WebSocket.OPEN) await send('Browser.close').catch(() => {})
  socket?.close()
  if (browser.pid && browser.exitCode === null) {
    try { await once(browser, 'exit', { signal:AbortSignal.timeout(5000) }) }
    catch { browser.kill() }
  }
  await rm(profile, { recursive:true, force:true, maxRetries:5, retryDelay:300 })
}
