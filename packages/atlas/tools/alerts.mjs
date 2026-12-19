import {eventKey,isPlayerResearchDone} from '../../client/src/news.ts'
import {dangerPause} from '../../client/src/dangerPause.ts'

// Start a fresh event baseline after every new game or load.
export function alertReader(){
  let seen
  const episodes=new Map()
  return (events,running,pauseOnDanger)=>{
    const keys=new Set(events.map(eventKey))
    let research, danger, warning, stop
    if(seen)for(const event of events){
      if(seen.has(eventKey(event)))continue
      if(isPlayerResearchDone(event))research=event
      if(event.kind==='danger' && (event.companyId===100 || event.companyId===null)){
        danger=event
        if(event.companyId===100 && dangerPause(episodes,event,running && pauseOnDanger))stop=event
      }else if(event.kind==='warn' && event.companyId===100)warning=event
    }
    seen=keys
    const event=research??stop??danger??warning
    return event ? {event,pause:!!(research || stop)} : null
  }
}
