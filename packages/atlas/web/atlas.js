const $ = s=>document.querySelector(s)
$('#canvas').addEventListener('contextmenu',event=>event.preventDefault())
const names = new Map()
const localized=(ko,en)=>document.documentElement.lang==='en'?en:ko
try{
  if((localStorage.getItem('estera-atlas.language')??localStorage.getItem('estera-lang'))==='en'){
    document.documentElement.lang='en'
    document.title='Estera · Kingdom Map'
  }
}catch{}
$('#loading').textContent=localized('에스테라 지도를 불러오는 중…','Loading the Estera map…')
window.atlasCityNames=()=>{
  if(!names.size)return
  const en=document.documentElement.lang==='en'
  const namesEn=JSON.parse(window.atlasNames())
  const regions=$('#regions')
  $('#newGame span').textContent=(en?'Seed ':'시드 ')+model.seed
  layer=-1
  const labels=en?['Go to region','Back','Forward']:['지역 선택','이전 위치','다음 위치']
  labels.forEach((label,i)=>regions.options[i].text=label)
  for(const c of model.cities){
    const title=en?(namesEn[c.name]??c.name):c.name+' · '+c.kingdom+' 왕국'
    names.get(c.id).textContent=title
    regions.querySelector('[value="'+c.id+'"]').text=title
  }
}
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
  statusBox.textContent=localized('생성에 실패했습니다. 기존 지도를 유지합니다.','Could not generate a new map. Your current map is unchanged.')
  statusBox.hidden=false
  timer=setTimeout(()=>statusBox.hidden=true,5000)
}
window.atlasRetry=()=>{
  if(worker?.restoreSeed!=null)return atlasFail()
  if(++attempts>6)return atlasFail()
  worker.postMessage({owners:model.cities.map(c=>c.realm).join(),previous:model.seed})
}
window.atlasPaint=(json,fields)=>{
  statusBox.textContent=localized('숲과 도시를 그리는 중…','Drawing forests and cities…')
  worker.postMessage({map:JSON.parse(json),fields})
}
$('#newGame').onclick=()=>generateMap()
window.atlasNewGame=()=>queueMicrotask(()=>generateMap())
window.generateMap=(restoreSeed,count,islands)=>{
  if(worker || !send)return
  economy.freeze()
  clearTimeout(timer)
  $('#newGame').disabled=true
  statusBox.hidden=false
  statusBox.textContent=localized('새 대륙과 왕국을 만드는 중…','Generating terrain and kingdoms…')
  attempts=0
  timer=setTimeout(atlasFail,90000)
  try{
    worker=new Worker('world.js')
    worker.onerror=atlasFail
    worker.onmessage=({data})=>{
      if(data.seed)return send('generate',data.seed,economy.graph(count,islands))
      send('install',JSON.stringify(data.atlas),new Uint8Array(data.regions))
    }
    if(restoreSeed!=null){
      worker.restoreSeed=restoreSeed
      setTimeout(()=>send('generate',restoreSeed,economy.graph(count,islands)),0)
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
  economy.activate(model.seed,send,model.cities)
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
  window.atlasCityNames()
  document.querySelectorAll('nav [data-mode]').forEach(b=>b.onclick=()=>send('mode',+b.dataset.mode))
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
    document.querySelectorAll('nav [data-mode]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.mode)===mode))
    const realms=new Set(model.cities.map(c=>c.kingdom))
    const enNames=JSON.parse(window.atlasNames())
    $('footer').textContent=localized(
      ['드래그 이동 · 휠 확대/축소 · 지역 선택',[...realms].join('　'),'길 굵기는 운송량 · 교역로 클릭으로 상세 보기','빨강 부족 · 파랑 잉여'][mode],
      ['Drag to pan · Scroll to zoom · Click a region',[...realms].map(name=>enNames[name]??name).join('　'),'Wider routes carry more cargo · Click a route for details','Red deficit · Blue surplus'][mode])
  }
  if(current===chosen)return
  current=chosen
  $('#regions').value=chosen>0 ? String(chosen) : ''
  $('footer').hidden=!!chosen
}
const engine=new Engine({executable:'index',canvas:$('#canvas'),canvasResizePolicy:2,focusCanvasOnStart:true})
engine.startGame().catch(err=>$('#loading').textContent=String(err))
