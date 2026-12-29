import {useEffect,useRef,useMemo,useState} from 'react'
import {eventAtTime,dayKey,stepDay,progressAt,timeAt} from './dayReplayModel'
import './DayReplay.css'
const clock=t=>new Date(t*1000).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'UTC',hourCycle:'h23'})
const km=n=>n<1?Math.round(n*1000)+' m':n.toLocaleString('en-US',{maximumFractionDigits:1})+' km'
const duration=n=>{const v=Math.round(n);return v>=60?Math.floor(v/60)+'h '+v%60+'m':v+' min'}
export default function DayReplay({model,date,metadata,progress,playing,speed,onDateChange,onExit,onSeek,onTogglePlay,onSpeed,onReset,onFit,onFlyTo,mode,cinematic,onModeChange,following,onFollow}){
 const compressed=mode==='cinematic'&&!!cinematic
 const now=model?Math.min(model.end-1,compressed?timeAt(cinematic.schedule,progress):model.start+progress*86400):0
 const selected=eventAtTime(model,now),activeRef=useRef(null),eventsRef=useRef(null)
 const [showItinerary,setShowItinerary]=useState(()=>typeof window==='undefined'||window.innerWidth>700)
 useEffect(()=>{const active=activeRef.current,list=eventsRef.current;if(!playing||!active||!list||!showItinerary)return;const a=active.getBoundingClientRect(),b=list.getBoundingClientRect();if(a.top<b.top||a.bottom>b.bottom)list.scrollTop+=a.top<b.top?a.top-b.top:a.bottom-b.bottom},[selected?.id,playing,showItinerary])
 const lanes=useMemo(()=>{if(!model)return {visits:[],routes:[]};const at=t=>compressed?progressAt(cinematic.schedule,t):(t-model.start)/86400;const lane=events=>events.map(e=><span key={e.id} style={{left:at(e.timestamp)*100+'%',width:Math.max(.25,(at(e.end)-at(e.timestamp))*100)+'%'}}/>);return {visits:lane(model.stops),routes:lane(model.routes)}},[model,cinematic,compressed])
 if(!model)return null
 const min=metadata?.minTimestamp?dayKey(metadata.minTimestamp):undefined,max=metadata?.maxTimestamp?dayKey(metadata.maxTimestamp):undefined,prev=stepDay(date,-1),next=stepDay(date,1)
 const hasData=model.events.length>0
 const at=t=>compressed?progressAt(cinematic.schedule,t):(t-model.start)/86400
 const title=new Date(model.start*1000).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'})
 return <div className="daily-overlay">
  <header className="daily-heading">
   <button className="atlas-button" onClick={onExit}>← Lifetime atlas</button>
   <span className="daily-kicker">AN ODYSSEY / DAILY REPLAY</span>
   <h1>A day in the life</h1><p>{title} · UTC</p>
   <div className="daily-mode-switch" role="group" aria-label="Replay mode">
    <button className="atlas-button" aria-pressed={mode==='cinematic'} onClick={()=>onModeChange('cinematic')}>Cinematic</button>
    <button className="atlas-button" aria-pressed={mode==='chronological'} onClick={()=>onModeChange('chronological')}>Chronological</button>
   </div>
   <div className="daily-map-actions"><button className="atlas-button" onClick={onFit}>Fit day</button>{compressed&&<button className="atlas-button" aria-pressed={following} onClick={onFollow}>{following?'Following':'Follow route'}</button>}</div>
  </header>
  <aside className={'daily-panel'+(showItinerary?'':' collapsed')} aria-label="Daily itinerary">
   <div className="daily-date-nav">
    <button aria-label="Previous day" disabled={!!min&&prev<min} onClick={()=>onDateChange(prev)}>‹</button>
    <input type="date" aria-label="Replay date (UTC)" min={min} max={max} value={date} onChange={e=>{const key=e.target.value;if(key&&(!min||key>=min)&&(!max||key<=max))onDateChange(key)}}/>
    <button aria-label="Next day" disabled={!!max&&next>max} onClick={()=>onDateChange(next)}>›</button>
   </div>
   <button className="daily-itinerary-toggle" aria-expanded={showItinerary} onClick={()=>setShowItinerary(v=>!v)}>{showItinerary?'Hide itinerary':'Show itinerary'} · {model.visits.length} visits</button>
   {showItinerary&&<>
   <div className="daily-metrics">
    <div><strong>{model.visits.length}</strong><span>Visits</span></div><div><strong>{model.routes.length}</strong><span>Recorded routes</span></div>
    <div><strong>{duration(model.visitMinutes)}</strong><span>Recorded visit time*</span></div><div><strong>{km(model.visitKm)}</strong><span>Visit-to-visit estimate*</span></div>
   </div>
   <div className="daily-section"><span>ITINERARY</span><span>{model.events.length} records</span></div>
   <div className="daily-events" ref={eventsRef}>
    {!hasData&&<p className="daily-empty">No recorded data for this date. Choose another day.</p>}
    {model.events.map(e=><button key={e.id} ref={e.id===selected?.id?activeRef:null} aria-current={e.id===selected?.id?'true':undefined} className={'daily-event '+e.type+(e.id===selected?.id?' current':'')+(e.timestamp<=now?' elapsed':'')} onClick={()=>{onSeek(at(e.timestamp));onFlyTo({longitude:e.coordinates[0],latitude:e.coordinates[1],zoom:14,pitch:0,bearing:0})}}>
     <time>{clock(e.timestamp)}</time><i aria-hidden="true"/><span><strong>{e.name}</strong><small>{e.type==='visit'?(e.minutes===null?'Duration unavailable':duration(e.minutes)+' recorded'):duration((e.end-e.timestamp)/60)+' · '+km(e.km)+' along recorded points'}</small></span>
    </button>)}
   </div>
   <p className="daily-footnote">*Visit time merges overlaps within the day. Distance is a straight-line sum, not actual distance traveled.</p>
   </>}
  </aside>
  <section className="daily-dock" aria-label={compressed?'Compressed cinematic playback':'24-hour chronological playback'}>
   <div className="daily-dock-top"><div><span className="daily-kicker">{compressed?'CINEMATIC · UTC':'REPLAY TIME · UTC'}</span><div className="daily-clock">{clock(now)}</div></div>
    <div className="daily-current"><span>{selected?.type==='trip'?'RECORDED MOVEMENT':selected?'RECORDED VISIT':'NO ACTIVE RECORD'}</span><strong>{selected?.name||'Between recorded events'}</strong></div>
    <div className="daily-play"><button className="atlas-button primary" disabled={!hasData} onClick={onTogglePlay}>{playing?'Pause':'Play'}</button><button className="atlas-button" aria-label="Restart replay" onClick={onReset}>↺</button><select aria-label="Playback speed" value={speed} onChange={e=>onSpeed(Number(e.target.value))}><option value=".5">0.5×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></div>
   </div>
   <div className="daily-lanes"><span>Visits</span><div className="daily-lane visits">{lanes.visits}</div><span>Routes</span><div className="daily-lane routes">{lanes.routes}</div></div>
   <input className="daily-scrub" type="range" min="0" max="1" step=".0001" aria-label="Replay time" aria-valuetext={clock(now)+' UTC'} value={progress} onChange={e=>onSeek(Number(e.target.value))}/>
   <div className="daily-ticks">{(compressed?['Start','25%','50%','75%','End']:['00:00','06:00','12:00','18:00','24:00']).map(t=><span key={t}>{t}</span>)}</div>
   {compressed&&<p className="daily-playback-note">Stable camera by default · stationary time compressed · routes interpolated</p>}
  </section>
 </div>
}
