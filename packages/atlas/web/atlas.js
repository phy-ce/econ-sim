const $ = s=>document.querySelector(s)
const names = new Map()
let worker, attempts, timer
const statusBox=$('#status')
function finish(){
  clearTimeout(timer)
  worker?.terminate()
  worker=null
  $('#newGame').disabled=false
  statusBox.hidden=true
}
window.atlasFail=()=>{
  finish()
  economy.abort()
  statusBox.textContent='생성에 실패했습니다. 기존 지도를 유지합니다.'
  statusBox.hidden=false
  timer=setTimeout(()=>statusBox.hidden=true,5000)
}
window.atlasRetry=()=>{
  if(worker?.restoreSeed!=null)return atlasFail()
  if(++attempts>6)return atlasFail()
  worker.postMessage({owners:model.cities.map(c=>c.realm).join(),previous:model.seed})
}
window.atlasPaint=(json,fields)=>{
  statusBox.textContent='숲과 도시를 그리는 중…'
  worker.postMessage({map:JSON.parse(json),fields})
}
$('#newGame').onclick=()=>generateMap()
window.atlasNewGame=()=>queueMicrotask(()=>generateMap())
window.generateMap=restoreSeed=>{
  if(worker || !send)return
  economy.freeze()
  clearTimeout(timer)
  $('#newGame').disabled=true
  statusBox.hidden=false
  statusBox.textContent='새 대륙과 왕국을 만드는 중…'
  attempts=0
  timer=setTimeout(atlasFail,90000)
  try{
    worker=new Worker('world.js')
    worker.onerror=atlasFail
    worker.onmessage=({data})=>{
      if(data.seed)return send('generate',data.seed)
      send('install',JSON.stringify(data.atlas),new Uint8Array(data.pixels),new Uint8Array(data.regions),data.width,data.height)
    }
    if(restoreSeed!=null){
      worker.restoreSeed=restoreSeed
      setTimeout(()=>send('generate',restoreSeed),0)
    }else atlasRetry()
  }catch{atlasFail()}
}
let model, send, current=-1, layer=-1
window.atlasNavigation=(back,forward)=>{
  $('#regions [value="back"]').disabled=!back
  $('#regions [value="forward"]').disabled=!forward
}
window.atlasInit=(data,callback)=>{
  model=JSON.parse(data)
  finish()
  names.clear()
  $('#labels').replaceChildren()
  current=layer=-1
  $('#newGame span').textContent='시드 '+model.seed
  send=callback
  economy.activate(model.seed,send)
  const regions=$('#regions')
  regions.replaceChildren(new Option('지역 선택',''),new Option('이전 위치','back'),new Option('다음 위치','forward'))
  window.atlasNavigation(false,false)
  regions.onchange=()=>{
    if(regions.value==='back'||regions.value==='forward')send('navigate',regions.value==='forward')
    else if(regions.value)send('pick',Number(regions.value),true)
    regions.value=current>0 ? String(current) : ''
  }
  for(const c of model.cities){
    regions.add(new Option(c.name+' · '+c.kingdom+' 왕국',String(c.id)))
    const b=document.createElement('button')
    b.textContent=c.name+' · '+c.kingdom+' 왕국'
    b.onclick=()=>send('pick',current===c.id?0:c.id)
    names.set(c.id,b)
    $('#labels').append(b)
  }
  document.querySelectorAll('nav [data-mode]').forEach(b=>b.onclick=()=>send('mode',+b.dataset.mode))
  $('#manage').onclick=()=>send('manage')
  $('#help').onclick=()=>send('help')
  $('#plus').onclick=()=>send('zoom',1.3)
  $('#minus').onclick=()=>send('zoom',1/1.3)
  $('#reset').onclick=()=>send('reset')
  $('#loading').hidden=true
  $('main').hidden=false
}
// In the canvas, Godot handles Escape after any open popup consumes it.
window.addEventListener('keydown',e=>{
  // Godot's text input also receives Escape. Only bridge our own HTML controls.
  if(e.key==='Escape' && !e.repeat && $('main').contains(e.target) && send)send('escape')
})
window.atlasFrame=(layout,chosen,mode,factor)=>{
  for(const [id,x,y,w,h] of JSON.parse(layout)){
    const b=names.get(id)
    b.hidden=!w
    b.style.cssText='left:'+x+'%;top:'+y+'%;width:'+w+'%;height:'+h+'%'
    b.setAttribute('aria-pressed',chosen===id)
  }
  $('output').textContent=Math.round(factor*100)+'%'
  if(mode!==layer){
    layer=mode
    document.querySelectorAll('nav [data-mode]').forEach((b,i)=>b.setAttribute('aria-pressed',i===mode))
    const realms=new Set(model.cities.map(c=>c.kingdom))
    $('footer').textContent=['드래그 이동　·　휠 확대/축소　·　지역 선택',[...realms.values()].join('　　 '),'화살표는 운송 방향과 물량 크기　·　지역을 선택하면 상품별 수량 표시'][mode]
  }
  if(current===chosen)return
  current=chosen
  $('#regions').value=chosen>0 ? String(chosen) : ''
  $('footer').hidden=!!chosen
}
const engine=new Engine({executable:'index',canvas:$('#canvas'),canvasResizePolicy:2,focusCanvasOnStart:true})
engine.startGame().catch(err=>$('#loading').textContent=String(err))
