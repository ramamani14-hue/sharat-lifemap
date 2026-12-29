import { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react'
import FlowMap, { getWorldViewState } from './components/FlowMap'
import Controls from './components/Controls'
import Stats from './components/Stats'
import LifeChapters from './components/LifeChapters'
import DateSearch from './components/DateSearch'
import DayReplay from './components/DayReplay'
import TimeDisplay from './components/TimeDisplay'
import CountryStats from './components/CountryStats'
import ChatBot from './components/ChatBot'
import { dayKey, buildDay, dayCamera, buildCinematic, timeAt, progressAt, latestReplayDate, parseReplayLink, replayFrame, advanceReplay, cinematicDuration } from './components/dayReplayModel'
import './App.css'
import './Atlas.css'

const StableChatBot=memo(ChatBot)

function App() {
  const [data, setData] = useState({ visits: [], trips: [], arcs: [], metadata: null })
  const [loading, setLoading] = useState(true)
  const [timeRange, setTimeRange] = useState([0, 1])
  const [visibleLayers, setVisibleLayers] = useState({
    visits: true,
    arcs: true,
    trips: true,
    hexagon: false
  })
  const [animating, setAnimatingState] = useState(false)
  const [flyToLocation, setFlyToLocation] = useState(null)
  const [dayReplayActive, setDayReplayActive] = useState(false)
  const [dayDate,setDayDate] = useState('')
  const [dayProgress,setDayProgress] = useState(0)
  const [dayPlaying,setDayPlaying] = useState(false)
  const [daySpeed,setDaySpeed] = useState(1)
  const [dayMode,setDayMode] = useState('cinematic')
  const [dayFollow,setDayFollow] = useState(false)
  const [insightsOpen,setInsightsOpen] = useState(false)
  const dayRef = useRef(0)
  const replayTransport = useRef({progress:0,phase:'motion',remainingMs:0})
  const stopDayFollow=useCallback(()=>setDayFollow(false),[])
  const dayModel = useMemo(()=>dayDate?buildDay(dayDate,data.visits,data.trips):null,[dayDate,data.visits,data.trips])
  const cinematic = useMemo(()=>buildCinematic(dayModel),[dayModel])
  const latestDate = useMemo(()=>data.metadata?.maxTimestamp?latestReplayDate(data.trips,data.metadata.maxTimestamp):'', [data.trips,data.metadata])
  const reducedMotion = () => typeof window!=='undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const seekDay = (value,intro=false) => {
    dayRef.current=Math.max(0,Math.min(1,value))
    replayTransport.current={progress:dayRef.current,phase:intro?'intro':'motion',remainingMs:intro?1800:0}
    setDayProgress(dayRef.current)
  }
  const fitReplay = (model=dayModel,mode=dayMode) => replayFrame(model,window.innerWidth,window.innerHeight,mode==='cinematic')||getWorldViewState()
  const updateReplayUrl = (date,mode) => {
    const url=new URL(window.location.href)
    if(date){url.searchParams.set('day',date);url.searchParams.set('mode',mode)}
    else{url.searchParams.delete('day');url.searchParams.delete('mode')}
    window.history.replaceState(window.history.state,'',url)
  }
  const openDay = (key,requestedMode) => {
    if(!key)return
    const mode=requestedMode||(dayReplayActive?dayMode:'cinematic')
    stopAnimation();seekDay(0,mode==='cinematic'&&!reducedMotion());setDayDate(key);setDayMode(mode)
    setDayPlaying(mode==='cinematic'&&!reducedMotion());setDayFollow(false)
    setFlyToLocation(null);setDayReplayActive(true);updateReplayUrl(key,mode)
  }
  const changeDayMode = mode => {
    if(mode===dayMode||!dayModel)return
    const timestamp=dayMode==='cinematic'?timeAt(cinematic.schedule,dayRef.current):dayModel.start+dayRef.current*86400
    seekDay(mode==='cinematic'?progressAt(cinematic.schedule,timestamp):(timestamp-dayModel.start)/86400)
    setDayMode(mode);setDayFollow(false)
    setDayPlaying(false);updateReplayUrl(dayDate,mode)
  }
  const closeDay = () => { setDayPlaying(false);setDayReplayActive(false);setFlyToLocation(getWorldViewState());updateReplayUrl(null) }
  useEffect(()=>{
    if(!dayReplayActive||!dayModel)return
    setFlyToLocation({...fitReplay(),transitionDuration:reducedMotion()?0:1600})
    if(!dayModel.events.length||(dayMode==='cinematic'&&!cinematic?.motionBudget))setDayPlaying(false)
  },[dayReplayActive,dayModel,dayMode])
  useEffect(()=>{
    if(!dayReplayActive||!dayPlaying||!dayModel?.events.length)return
    let frame,prev=null
    const duration=cinematicDuration(dayModel)
    const tick=now=>{
      if(prev!==null){
        const state=advanceReplay(replayTransport.current,now-prev,daySpeed,dayMode,duration)
        replayTransport.current=state
        if(state.progress!==dayRef.current){dayRef.current=state.progress;setDayProgress(state.progress)}
        if(state.phase==='ended'){setDayPlaying(false);return}
      }
      prev=now;frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(frame)
  },[dayReplayActive,dayPlaying,daySpeed,dayModel,dayMode])
  
  // Animation state refs
  const animationStartRange = useRef(null)
  const animationProgress = useRef(0)  // 0 to 1 progress within the range
  
  // Start/resume animation
  const startAnimation = () => {
    if (!animating && data.visits?.length > 0 && data.metadata) {
      // If no start range set, initialize it
      if (!animationStartRange.current) {
        animationStartRange.current = [...timeRange]
        animationProgress.current = 0
        
        // Fly to start location
        const minTime = data.metadata.minTimestamp
        const maxTime = data.metadata.maxTimestamp
        const rangeStart = minTime + (maxTime - minTime) * timeRange[0]
        
        const sortedVisits = [...data.visits]
          .filter(v => v.timestamp >= rangeStart)
          .sort((a, b) => a.timestamp - b.timestamp)
        
        if (sortedVisits.length > 0) {
          const firstVisit = sortedVisits[0]
          setFlyToLocation({
            longitude: firstVisit.coordinates[0],
            latitude: firstVisit.coordinates[1],
            zoom: 12
          })
        }
      }
    }
    setAnimatingState(true)
  }
  
  // Pause animation (keeps progress)
  const pauseAnimation = () => {
    setAnimatingState(false)
  }
  
  // Restart animation from beginning
  const restartAnimation = () => {
    if (animationStartRange.current) {
      animationProgress.current = 0
      setTimeRange([animationStartRange.current[0], animationStartRange.current[0] + 0.01])
      
      // Fly to start
      if (data.visits?.length > 0 && data.metadata) {
        const minTime = data.metadata.minTimestamp
        const maxTime = data.metadata.maxTimestamp
        const rangeStart = minTime + (maxTime - minTime) * animationStartRange.current[0]
        
        const sortedVisits = [...data.visits]
          .filter(v => v.timestamp >= rangeStart)
          .sort((a, b) => a.timestamp - b.timestamp)
        
        if (sortedVisits.length > 0) {
          setFlyToLocation({
            longitude: sortedVisits[0].coordinates[0],
            latitude: sortedVisits[0].coordinates[1],
            zoom: 12
          })
        }
      }
    } else {
      animationStartRange.current = [...timeRange]
      animationProgress.current = 0
    }
    setAnimatingState(true)
  }
  
  // Stop animation completely (resets state)
  const stopAnimation = () => {
    setAnimatingState(false)
    animationStartRange.current = null
    animationProgress.current = 0
  }

  useEffect(() => {
    const loadData = async () => {
      try {
        const [visitsRes, tripsRes, arcsRes, metaRes] = await Promise.all([
          fetch('/data/visits.json'),
          fetch('/data/trips.json'),
          fetch('/data/arcs.json'),
          fetch('/data/metadata.json')
        ])
        
        const [visits, trips, arcs, metadata] = await Promise.all([
          visitsRes.json(),
          tripsRes.json(),
          arcsRes.json(),
          metaRes.json()
        ])
        
        setData({ visits, trips, arcs, metadata })
        // Enter a deep-linked replay in the same render as data loading. Avoid constructing the full lifetime map first.
        const link=parseReplayLink(window.location.search,metadata)
        if(link)openDay(link.date,link.mode)
        setLoading(false)
      } catch (err) {
        console.error('Failed to load data:', err)
        setLoading(false)
      }
    }
    loadData()
  }, [])

  // Handle animation - animate within the selected range with pause/resume
  useEffect(() => {
    if (!animating) return
    
    const startRange = animationStartRange.current
    if (!startRange) return
    
    const rangeSpan = startRange[1] - startRange[0]
    const duration = 60000 // 60 seconds for full animation
    const startProgress = animationProgress.current
    const startTime = Date.now() - (startProgress * duration)
    
    let animationId
    
    const animate = () => {
      const elapsed = Date.now() - startTime
      const progress = Math.min(elapsed / duration, 1)
      
      // Store current progress for pause/resume
      animationProgress.current = progress
      
      // Animate from start to end within the selected range
      const currentEnd = startRange[0] + rangeSpan * progress
      setTimeRange([startRange[0], Math.max(startRange[0] + 0.01, currentEnd)])
      
      // Stop at the end instead of looping
      if (progress < 1) {
        animationId = requestAnimationFrame(animate)
      } else {
        setAnimatingState(false)
      }
    }
    
    animationId = requestAnimationFrame(animate)
    
    return () => {
      if (animationId) cancelAnimationFrame(animationId)
    }
  }, [animating])


  const handleChapterClick = (location) => {
    if (location.timestamp && data.metadata) {
      const progress = (location.timestamp - data.metadata.minTimestamp) / 
                       (data.metadata.maxTimestamp - data.metadata.minTimestamp)
      setTimeRange([0, Math.min(progress + 0.05, 1)])
    }
    setFlyToLocation(location)
  }

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="loading-content">
          <div className="loading-orb">
            <div className="orb-ring"></div>
            <div className="orb-ring"></div>
            <div className="orb-ring"></div>
          </div>
          <h1>An Odyssey</h1>
          <p>Loading the atlas…</p>
        </div>
      </div>
    )
  }

  return (
    <div className={dayReplayActive ? "app day-mode" : "app"}>
      <FlowMap 
        data={data} 
        timeRange={timeRange}
        setTimeRange={setTimeRange}
        visibleLayers={visibleLayers}
        animating={animating}
        flyToLocation={flyToLocation}
        setFlyToLocation={setFlyToLocation}
        dayReplayActive={dayReplayActive}
        dayModel={dayModel}
        dayProgress={dayProgress}
        cinematic={cinematic}
        dayMode={dayMode}
        dayFollow={dayFollow}
        onStopFollow={stopDayFollow}
      />
      
      {!dayReplayActive && <div className="ui-overlay">
        {/* Top Left - Header & Controls */}
        <div className="ui-top-left">
          <header className="header">
            <div className="header-badge">SHARAT</div>
            <h1>An Odyssey</h1>
            <p className="atlas-subtitle">A life in motion</p>
          </header>
          
          <div className="atlas-actions">
            <button className="atlas-button" onClick={()=>setFlyToLocation(getWorldViewState())}>World view</button>
            <button className="atlas-button primary" disabled={!latestDate} onClick={()=>openDay(latestDate)}>Day in the life</button>
          </div>
          <Stats 
            data={data}
            timeRange={timeRange}
          />
        </div>

        {/* Top Right - Search & Chapters & Countries */}
        <div className="ui-top-right">
          <DateSearch 
            visits={data.visits}
            onLocationFound={setFlyToLocation}
            onDayReplay={(_,date)=>openDay(date)}
          />
          
          <button className="atlas-button" aria-expanded={insightsOpen} aria-controls="atlas-insights" onClick={()=>setInsightsOpen(v=>!v)}>{insightsOpen?'Hide chapters & countries':'Chapters & countries'}</button>
          <div id="atlas-insights" className="atlas-insights" hidden={!insightsOpen}>
          <LifeChapters 
            visits={data.visits}
            metadata={data.metadata}
            onChapterClick={handleChapterClick}
          />
          
          <CountryStats 
            data={data}
            timeRange={timeRange}
          />
          </div>
        </div>

        {/* Unified time dock */}
        <div className="ui-bottom-center">
          <TimeDisplay 
            timeRange={timeRange}
            metadata={data.metadata}
          />
          <Controls 
            metadata={data.metadata}
            timeRange={timeRange}
            setTimeRange={setTimeRange}
            visibleLayers={visibleLayers}
            setVisibleLayers={setVisibleLayers}
            animating={animating}
            onPlay={startAnimation}
            onPause={pauseAnimation}
            onRestart={restartAnimation}
            onStop={stopAnimation}
          />
        </div>

      </div>}
      {dayReplayActive && <DayReplay
        model={dayModel} date={dayDate} metadata={data.metadata}
        progress={dayProgress} playing={dayPlaying&&!!dayModel?.events.length} speed={daySpeed}
        mode={dayMode} cinematic={cinematic} onModeChange={changeDayMode}
        following={dayFollow} onFollow={()=>setDayFollow(v=>!v)}
        onDateChange={openDay} onExit={closeDay}
        onSeek={value=>{setDayPlaying(false);seekDay(value)}}
        onTogglePlay={()=>{if(dayPlaying){setDayPlaying(false);return}if(dayRef.current>=1)seekDay(0);setDayPlaying(true)}}
        onSpeed={setDaySpeed} onReset={()=>{seekDay(0);setDayPlaying(dayMode==='cinematic'&&!!dayModel?.events.length)}}
        onFit={()=>{setDayFollow(false);setFlyToLocation({...fitReplay(),transitionDuration:reducedMotion()?0:1200})}}
        onFlyTo={location=>{setDayFollow(false);setFlyToLocation(location)}}
      />}
      <div className="grid-overlay"></div>
      
      {/* AI Chat Assistant */}
      <StableChatBot 
        visits={data.visits}
        metadata={data.metadata}
      />
    </div>
  )
}

export default App
