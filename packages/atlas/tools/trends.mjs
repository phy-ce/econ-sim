import {CLASS_DEFS,POP_CLASSES,GOOD_IDS,GOODS,BUILDING_TYPES} from '../../sim/src/index.ts'

const options=[
  {id:'royal',name:'왕국 종합'},
  ...POP_CLASSES.map(id=>({id:'class:'+id,name:'직종 · '+CLASS_DEFS[id].name})),
  ...GOOD_IDS.map(id=>({id:'good:'+id,name:'상품 · '+GOODS[id].name})),
  ...BUILDING_TYPES.filter(b=>!b.auto).map(b=>({id:'building:'+b.id,name:'건물 · '+b.name})),
  ...['unskilled','farmer','skilled','expert'].map(id=>({id:'labor:'+id,name:'노동 · '+CLASS_DEFS[id].name}))
]

const measures={
  royal:[['연간 GDP','money'],['인구','people'],['실업 인구 비율','percent'],['문해력','percent'],['국고','money'],['국채','money'],['가계 저축','money']],
  good:[['기본가 대비 평균 가격','percent'],['하루 공급','amount'],['하루 수요','amount'],['하루 판매','amount']],
  class:[['인구','people'],['생활수준','decimal'],['부 단계','decimal'],['식량 충족률','percent'],['연 인구 증감률','percent']],
  building:[['총 레벨','levels'],['고용 인원','people'],['일자리','slots'],['하루 손익','money'],['적자 레벨','levels']],
  labor:[['평균 일당','wage'],['고용 인원','people'],['일자리','slots'],['실업 노동 인구','people']]
}

// Send one series group at a time. Goods are continental, occupations are per kingdom.
export function trends(w,selection='royal'){
  const topic=options.find(item=>item.id===selection)?.id??'royal'
  const [kind,id]=topic.split(':')
  const labels=measures[kind].map(([title])=>title)
  const units=measures[kind].map(([,unit])=>unit)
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
      if(kind==='building'){
        if(!m.levelsBy||!m.typeBy)return null
        const type=m.typeBy[id]
        if(!type && !m.levelsBy[id])return [0,0,0,0,0]
        return [m.levelsBy[id],type?.employed,type?.slots,type?.profit,type?.lossLevels]
      }
      if(kind==='labor'){
        const labor=m.labor?.[id]
        return labor?[labor.wage,labor.employed,labor.slots,labor.jobless]:null
      }
      return kind==='class'?[m.popBy?.[id],m.solBy?.[id],m.wealthBy?.[id],m.foodBy?.[id]*100,m.growthBy?.[id]]:
        [m.gdp,m.pop,m.joblessShare*100,m.literacy*100,m.treasury,m.debt,m.savings]
    })
    if(!rows.every(row=>row?.every(Number.isFinite)))continue
    ticks.push(point.tick)
    realms.forEach((realm,i)=>realm.values.push(rows[i]))
  }
  return {topic,kind,options,labels,units,ticks,realms}
}
