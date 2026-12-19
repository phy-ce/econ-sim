import {CLASS_DEFS,POP_CLASSES,GOOD_IDS,GOODS} from '../../sim/src/index.ts'

const options=[
  {id:'royal',name:'왕국 종합'},
  ...POP_CLASSES.map(id=>({id:'class:'+id,name:'직종 · '+CLASS_DEFS[id].name})),
  ...GOOD_IDS.map(id=>({id:'good:'+id,name:'상품 · '+GOODS[id].name}))
]

// Send one series group at a time. Goods are continental, occupations are per kingdom.
export function trends(w,selection='royal'){
  const topic=options.find(item=>item.id===selection)?.id??'royal'
  const [kind,id]=topic.split(':')
  const labels=kind==='good' ? ['기본가 대비 평균 가격','하루 공급','하루 수요','하루 판매'] :
    kind==='class' ? ['인구','생활수준','부 단계','식량 충족률','연 인구 증감률'] :
    ['연간 GDP','인구','실업 인구 비율','문해력','국고','국채','가계 저축']
  const units=kind==='good'?['percent','amount','amount','amount']:
    kind==='class'?['people','decimal','decimal','percent','percent']:
    ['money','people','percent','percent','money','money','money']
  const realms=kind==='good'?[{id:0,name:'대륙 전체',values:[]}]:
    w.kingdoms.map(k=>({id:k.id,name:k.name+' 왕국',values:[]}))
  const ticks=[]
  for(const point of w.metrics??[]){
    const rows=realms.map(realm=>{
      if(kind==='good'){
        const g=point.goods?.[id]
        return g?[g.ratio*100,g.supply,g.demand,g.sold]:null
      }
      const m=point.kingdoms?.[realm.id]
      if(!m)return null
      return kind==='class'?[m.popBy?.[id],m.solBy?.[id],m.wealthBy?.[id],m.foodBy?.[id]*100,m.growthBy?.[id]]:
        [m.gdp,m.pop,m.joblessShare*100,m.literacy*100,m.treasury,m.debt,m.savings]
    })
    if(!rows.every(row=>row?.every(Number.isFinite)))continue
    ticks.push(point.tick)
    realms.forEach((realm,i)=>realm.values.push(rows[i]))
  }
  return {topic,kind,options,labels,units,ticks,realms}
}
