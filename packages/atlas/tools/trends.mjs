import {CLASS_DEFS,POP_CLASSES,GOOD_IDS,GOODS,BUILDING_TYPES,isOwnerBuilding,holdingsOf,playerCompany} from '../../sim/src/index.ts'

const options=[
  {id:'royal',name:'왕국 종합'},
  {id:'royal:construction',name:'건설 현황'},
  {id:'royal:budget',name:'주간 재정'},
  {id:'royal:assets',name:'자산과 소유'},
  {id:'royal:productivity',name:'생활비와 생산성'},
  ...POP_CLASSES.map(id=>({id:'class:'+id,name:'직종 · '+CLASS_DEFS[id].name})),
  ...GOOD_IDS.map(id=>({id:'good:'+id,name:'상품 · '+GOODS[id].name})),
  ...BUILDING_TYPES.filter(b=>!b.auto).map(b=>({id:'building:'+b.id,name:'건물 · '+b.name})),
  ...['unskilled','farmer','skilled','expert'].map(id=>({id:'labor:'+id,name:'노동 · '+CLASS_DEFS[id].name}))
]

const measures={
  construction:[['공사 수','count','projects'],['건축사무소 레벨','levels','officeLevels'],['하루 건설점','points','pointsPerDay'],['남은 건설점','points','queuePoints'],['왕실 건물 레벨','levels','levelsState'],['민간 건물 레벨','levels','levelsPrivate']],
  budget:[['세입','money','revenueWeek'],['행정청·학교 운영비','money','govSpendWeek'],['국채 이자','money','interest'],['민간 공사 수수료','money','feesWeek'],['징수율','percent','taxRatio']],
  assets:[['민간 상회 현금','money','privateCash'],['저택 금고','money','manorCash'],['금융가 금고','money','financeCash'],['저택 자산','money','assetsManor'],['금융가 자산','money','assetsFinance'],['저택 보유 레벨','levels','levelsManor'],['금융가 보유 레벨','levels','levelsFinance']],
  productivity:[['가구 생활비','wage','livingCost5'],['소작농 1인 소득','wage','peasantIncome'],['일꾼 1인당 부가가치','wage','valueAddedPerWorker'],['부가가치 중 임금 비율','percent','wageShare']],
  royal:[['연간 GDP','money'],['인구','people'],['실업 인구 비율','percent'],['기초 졸업자 비율','percent'],['고등 졸업자 비율','percent'],['국고','money'],['국채','money'],['가계 저축','money']],
  good:[['기본가 대비 평균 가격','percent'],['하루 공급','amount'],['하루 수요','amount'],['하루 판매','amount']],
  class:[['인구','people'],['생활수준','decimal'],['부 단계','decimal'],['식량 충족률','percent'],['연 인구 증감률','percent']],
  building:[['총 레벨','levels'],['고용 인원','people'],['일자리','slots'],['하루 손익','money'],['적자 레벨','levels']],
  labor:[['평균 일당','wage'],['고용 인원','people'],['일자리','slots'],['실업 노동 인구','people']]
}

// Send one series group at a time. Goods are continental, occupations are per kingdom.
export function trends(w,selection='royal'){
  const topic=options.find(item=>item.id===selection)?.id??'royal'
  const [kind,id]=topic.split(':')
  const metrics=measures[kind==='royal'&&id?id:kind]
  const labels=metrics.map(([title])=>title)
  const units=metrics.map(([,unit])=>unit)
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
      if(kind==='royal'&&id)return metrics.map(([,unit,field])=>unit==='percent'?m[field]*100:m[field])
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
        [m.gdp,m.pop,m.joblessShare*100,m.basicPct,m.higherPct,m.treasury,m.debt,m.savings]
    })
    if(!rows.every(row=>row?.every(Number.isFinite)))continue
    ticks.push(point.tick)
    realms.forEach((realm,i)=>realm.values.push(rows[i]))
  }
  const result={topic,kind,options,labels,units,ticks,realms}
  if(topic==='royal:assets'){
    result.home=playerCompany(w).kingdomId
    const regions=new Map(w.regions.map(r=>[r.id,r]))
    result.owners=w.buildings.filter(b=>isOwnerBuilding(b.typeId)).map(b=>{
      const r=regions.get(b.regionId)
      const holdings=holdingsOf(w,b)
      const rent=holdings.filter(h=>h.kind==='rent').length
      const levels=holdings.reduce((sum,h)=>h.kind==='rent'?sum:sum+(h.building.owners?.[b.id]??0),0)
      return {id:b.id,type:b.typeId,realm:r.kingdomId,region:r.id,name:r.name,
        count:holdings.length-rent,rent,levels}
    }).sort((a,b)=>b.levels-a.levels||a.id-b.id)
  }
  return result
}
