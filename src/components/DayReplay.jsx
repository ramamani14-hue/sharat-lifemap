import {useEffect,useRef} from 'react'
import {currentEvent,dayKey,stepDay} from './dayReplayModel'
import './DayReplay.css'
const clock=t=>new Date(t*1000).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'UTC',hourCycle:'h23'})
const km=n=>n<1?Math.round(n*1000)+' m':n.toLocaleString('en-US',{maximumFractionDigits:1})+' km'
const duration=n=>{const v=Math.round(n);return v>=60?Math.floor(v/60)+'h '+v%60+'m':v+' min'}
export default function DayReplay({model,date,metadata,progress,playing,speed,onDateChange,onExit,onSeek,onTogglePlay,onSpeed,onReset,onFit,onFlyTo}){
 const selected=currentEvent(model,progress),activeRef=useRef(null)
 useEffect(()=>{activeRef.current?.scrollIntoView({block:'nearest',behavior:'auto'})},[selected?.id])
 if(!model)return null
 const min=metadata?.minTimestamp?dayKey(metadata.minTimestamp):undefined,max=metadata?.maxTimestamp?dayKey(metadata.maxTimestamp):undefined,prev=stepDay(date,-1),next=stepDay(date,1)
 const now=model.start+Math.min(86399,progress*86400),hasData=model.events.length>0
 const title=new Date(model.start*1000).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'})
 const lane=events=>events.map(e=><span key={e.id} style={{left:(e.timestamp-model.start)/864+'%',width:Math.max(.25,(e.end-e.timestamp)/864)+'%'}}/>)
 return <div className="daily-overlay">
  <header className="daily-heading">
   <button className="atlas-button" onClick={onExit}>← Lifetime atlas</button>
   <span className="daily-kicker">AN ODYSSEY / DAILY REPLAY</span>
   <h1>A day in the life</h1><p>{title} · UTC</p>
   <button className="atlas-button" onClick={onFit}>Fit day's map</button>
  </header>
  <aside className="daily-panel" aria-label="Daily itinerary">
   <div className="daily-date-nav">
    <button aria-label="Previous day" disabled={!!min&&prev<min} onClick={()=>onDateChange(prev)}>‹</button>
    <input type="date" aria-label="Replay date (UTC)" min={min} max={max} value={date} onChange={e=>{const key=e.target.value;if(key&&(!min||key>=min)&&(!max||key<=max))onDateChange(key)}}/>
    <button aria-label="Next day" disabled={!!max&&next>max} onClick={()=>onDateChange(next)}>›</button>
   </div>
   <div className="daily-metrics">
    <div><strong>{model.visits.length}</strong><span>Visits</span></div><div><strong>{model.routes.length}</strong><span>Recorded routes</span></div>
    <div><strong>{duration(model.visitMinutes)}</strong><span>Recorded visit time*</span></div><div><strong>{km(model.visitKm)}</strong><span>Visit-to-visit estimate*</span></div>
   </div>
   <div className="daily-section"><span>ITINERARY</span><span>{model.events.length} records</span></div>
   <div className="daily-events">
    {!hasData&&<p className="daily-empty">No recorded data for this date. Choose another day.</p>}
    {model.events.map(e=><button key={e.id} ref={e.id===selected?.id?activeRef:null} aria-current={e.id===selected?.id?'true':undefined} className={'daily-event '+e.type+(e.id===selected?.id?' current':'')+(e.timestamp<=now?' elapsed':'')} onClick={()=>{onSeek((e.timestamp-model.start)/86400);onFlyTo({longitude:e.coordinates[0],latitude:e.coordinates[1],zoom:14,pitch:0,bearing:0})}}>
     <time>{clock(e.timestamp)}</time><i aria-hidden="true"/><span><strong>{e.name}</strong><small>{e.type==='visit'?(e.minutes===null?'Duration unavailable':duration(e.minutes)+' recorded'):duration((e.end-e.timestamp)/60)+' · '+km(e.km)+' along recorded points'}</small></span>
    </button>)}
   </div>
   <p className="daily-footnote">*Visit time merges overlaps within the day. Distance is a straight-line sum, not actual distance traveled.</p>
  </aside>
  <section className="daily-dock" aria-label="24-hour playback">
   <div className="daily-dock-top"><div><span className="daily-kicker">REPLAY TIME · UTC</span><div className="daily-clock">{clock(now)}</div></div>
    <div className="daily-current"><span>{selected?.type==='trip'?'RECORDED MOVEMENT':selected?'RECORDED VISIT':'NO ACTIVE RECORD'}</span><strong>{selected?.name||'Between recorded events'}</strong></div>
    <div className="daily-play"><button className="atlas-button primary" disabled={!hasData} onClick={onTogglePlay}>{playing?'Pause':'Play'}</button><button className="atlas-button" aria-label="Restart replay" onClick={onReset}>↺</button><select aria-label="Playback speed" value={speed} onChange={e=>onSpeed(Number(e.target.value))}><option value=".5">0.5×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></div>
   </div>
   <div className="daily-lanes"><span>Visits</span><div className="daily-lane visits">{lane(model.stops)}</div><span>Routes</span><div className="daily-lane routes">{lane(model.routes)}</div></div>
   <input className="daily-scrub" type="range" min="0" max="1" step=".0001" aria-label="Replay time" aria-valuetext={clock(now)+' UTC'} value={progress} onChange={e=>onSeek(Number(e.target.value))}/>
   <div className="daily-ticks"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
  </section>
 </div>
}
