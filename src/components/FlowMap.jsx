import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { Map as MapGL } from 'react-map-gl/maplibre'
import DeckGL from '@deck.gl/react'
import { ScatterplotLayer, ArcLayer, PathLayer, GeoJsonLayer } from '@deck.gl/layers'
import { TripsLayer } from '@deck.gl/geo-layers'
import { ColumnLayer } from '@deck.gl/layers'

// Map visit country names to GeoJSON names
const COUNTRY_NAME_MAP = {
  'USA': 'United States of America',
  'UK': 'United Kingdom',
  'Czechia': 'Czech Republic',
  'Tanzania': 'United Republic of Tanzania',
}

// Pre-aggregate points into grid cells with top location tracking
function aggregateToGrid(points, cellSize = 0.02) {
  const grid = new Map()
  
  for (const point of points) {
    const [lng, lat] = point.coordinates
    // Round to grid cell
    const cellLng = Math.floor(lng / cellSize) * cellSize + cellSize / 2
    const cellLat = Math.floor(lat / cellSize) * cellSize + cellSize / 2
    const key = `${cellLng.toFixed(4)},${cellLat.toFixed(4)}`
    
    if (grid.has(key)) {
      const cell = grid.get(key)
      cell.count++
      
      // Track location counts within this cell
      const placeName = point.placeName || point.address?.split(',')[0] || 'Unknown'
      cell.locations[placeName] = (cell.locations[placeName] || 0) + 1
    } else {
      const placeName = point.placeName || point.address?.split(',')[0] || 'Unknown'
      grid.set(key, {
        position: [cellLng, cellLat],
        count: 1,
        locations: { [placeName]: 1 }
      })
    }
  }
  
  // Find top location for each cell
  const cells = Array.from(grid.values())
  for (const cell of cells) {
    let topLocation = 'Unknown'
    let topCount = 0
    for (const [name, count] of Object.entries(cell.locations)) {
      if (count > topCount && name !== 'Unknown') {
        topLocation = name
        topCount = count
      }
    }
    cell.topLocation = topLocation
    cell.topLocationCount = topCount
    cell.uniquePlaces = Object.keys(cell.locations).length
  }
  
  return cells
}
import { FlyToInterpolator } from '@deck.gl/core'
import 'maplibre-gl/dist/maplibre-gl.css'
import { eventAtTime, timeAt, routeHead, cinematicCamera, distance, lngDelta, wrapLng } from './dayReplayModel'

// Dark map style
const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'

// Cyberpunk color gradient: Electric Blue → Neon Purple → Hot Pink → Electric Orange
const getTimeColor = (timestamp,minTime,maxTime) => {
  const p=Math.max(0,Math.min(1,(timestamp-minTime)/Math.max(1,maxTime-minTime))),stops=[[113,156,200],[131,216,229],[234,197,138]],i=Math.min(1,Math.floor(p*2)),t=p*2-i
  return [...stops[i].map((v,j)=>Math.round(v+(stops[i+1][j]-v)*t)),205]
}

const INITIAL_VIEW_STATE = {longitude:0,latitude:18,zoom:1.2,pitch:0,bearing:0}
export function getWorldViewState(){
  const w=typeof window!=='undefined'?window.innerWidth:1200,h=typeof window!=='undefined'?window.innerHeight:800
  return {...INITIAL_VIEW_STATE,zoom:Math.max(0,Math.min(1.35,Math.log2(Math.min(w,h*1.7)/512)))}
}

function FlowMap({ 
  data, 
  timeRange, 
  setTimeRange, 
  visibleLayers, 
  animating,
  flyToLocation,
  setFlyToLocation,
  dayReplayActive,
  dayModel,
  dayProgress=0,
  cinematic,
  dayMode='cinematic',
  dayFollow=false,
  onStopFollow
}) {
  const [viewState, setViewState] = useState(getWorldViewState)
  const [tripsTime, setTripsTime] = useState(0)
  const [countriesGeoJson, setCountriesGeoJson] = useState(null)
  const tripsAnimationRef = useRef(null)
  const followRef = useRef(null)

  const { visits = [], metadata } = data || {}
  const minTime = metadata?.minTimestamp || 0
  const maxTime = metadata?.maxTimestamp || Date.now() / 1000

  // Load countries GeoJSON
  useEffect(() => {
    fetch('/data/countries.geojson')
      .then(res => res.json())
      .then(setCountriesGeoJson)
      .catch(console.error)
  }, [])

  // Filter data by time range
  const timeFilteredVisits = useMemo(() => {
    if (!visits || !visits.length) return []
    const rangeStart = minTime + (maxTime - minTime) * timeRange[0]
    const rangeEnd = minTime + (maxTime - minTime) * timeRange[1]
    return visits.filter(v => v.timestamp >= rangeStart && v.timestamp <= rangeEnd)
  }, [visits, timeRange, minTime, maxTime])

  // Filter actual trips data by time range and format for TripsLayer
  const { trips = [] } = data || {}
  
  const timeFilteredTrips = useMemo(() => {
    if (!trips || trips.length === 0) return []
    
    if(dayReplayActive)return []
    const rangeStart=minTime+(maxTime-minTime)*timeRange[0],rangeEnd=minTime+(maxTime-minTime)*timeRange[1]
    // Filter by time range first
    const timeFiltered = trips.filter(trip => {
      if (!trip.path || trip.path.length < 2) return false
      const tripStart = trip.path[0].timestamp
      const tripEnd = trip.path[trip.path.length - 1].timestamp
      return tripEnd >= rangeStart && tripStart <= rangeEnd
    })
    
    // De-duplicate overlapping trips: if two trips overlap >50%, keep the one with more points
    const sorted = [...timeFiltered].sort((a, b) => a.path[0].timestamp - b.path[0].timestamp)
    const kept = []
    const removed = new Set()
    
    for (let i = 0; i < sorted.length; i++) {
      if (removed.has(i)) continue
      
      const tripA = sorted[i]
      const aStart = tripA.path[0].timestamp
      const aEnd = tripA.path[tripA.path.length - 1].timestamp
      const aDuration = aEnd - aStart || 1
      
      // Check for overlaps with subsequent trips
      for (let j = i + 1; j < sorted.length; j++) {
        if (removed.has(j)) continue
        
        const tripB = sorted[j]
        const bStart = tripB.path[0].timestamp
        const bEnd = tripB.path[tripB.path.length - 1].timestamp
        const bDuration = bEnd - bStart || 1
        
        // If B starts after A ends, no more overlaps possible
        if (bStart > aEnd) break
        
        // Calculate overlap
        const overlapStart = Math.max(aStart, bStart)
        const overlapEnd = Math.min(aEnd, bEnd)
        const overlapDuration = Math.max(0, overlapEnd - overlapStart)
        
        // Check if overlap is >50% of either trip
        const overlapRatioA = overlapDuration / aDuration
        const overlapRatioB = overlapDuration / bDuration
        
        if (overlapRatioA > 0.5 || overlapRatioB > 0.5) {
          // Keep the one with more points, remove the other
          if (tripA.path.length >= tripB.path.length) {
            removed.add(j)
          } else {
            removed.add(i)
            break // Stop checking, tripA is removed
          }
        }
      }
      
      if (!removed.has(i)) {
        kept.push(tripA)
      }
    }
    
    return kept
  }, [trips,timeRange,minTime,maxTime,dayReplayActive])
  
  // Format trips for TripsLayer animation with interpolation and speed scaling
  const animatedTrips = useMemo(() => {
    if (!timeFilteredTrips || timeFilteredTrips.length === 0) return []
    
    // Helper to calculate distance in km between two coordinates
    const haversineDistance = (coord1, coord2) => {
      const R = 6371 // Earth radius in km
      const dLat = (coord2[1] - coord1[1]) * Math.PI / 180
      const dLon = (coord2[0] - coord1[0]) * Math.PI / 180
      const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
                Math.cos(coord1[1] * Math.PI / 180) * Math.cos(coord2[1] * Math.PI / 180) *
                Math.sin(dLon/2) * Math.sin(dLon/2)
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a))
      return R * c
    }
    
    // Catmull-Rom spline interpolation for smooth curves through points
    const catmullRomSpline = (p0, p1, p2, p3, numPoints = 8) => {
      const points = []
      for (let i = 0; i <= numPoints; i++) {
        const t = i / numPoints
        const t2 = t * t
        const t3 = t2 * t
        
        // Catmull-Rom basis functions
        const x = 0.5 * (
          (2 * p1[0]) +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
        )
        const y = 0.5 * (
          (2 * p1[1]) +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
        )
        points.push([x, y])
      }
      return points
    }
    
    // Smooth an entire path using Catmull-Rom splines
    const smoothPath = (pathCoords) => {
      if (pathCoords.length < 3) return pathCoords
      
      const smoothed = []
      for (let i = 0; i < pathCoords.length - 1; i++) {
        // Get 4 control points for the spline (with mirroring at edges)
        const p0 = i === 0 ? pathCoords[0] : pathCoords[i - 1]
        const p1 = pathCoords[i]
        const p2 = pathCoords[i + 1]
        const p3 = i + 2 >= pathCoords.length ? pathCoords[pathCoords.length - 1] : pathCoords[i + 2]
        
        // Calculate segment distance to determine interpolation density
        // More points = smoother curves
        const segDist = haversineDistance(p1, p2)
        const numPoints = Math.min(20, Math.max(8, Math.ceil(segDist / 0.2))) // Increased for smoother curves
        
        const splinePoints = catmullRomSpline(p0, p1, p2, p3, numPoints)
        
        // Add all points except the last (to avoid duplicates)
        for (let j = 0; j < splinePoints.length - 1; j++) {
          smoothed.push(splinePoints[j])
        }
      }
      // Add the final point
      smoothed.push(pathCoords[pathCoords.length - 1])
      
      return smoothed
    }
    
    // Interpolate points along a segment (fallback for simple cases)
    const interpolateSegment = (start, end) => {
      const distance = haversineDistance(start, end)
      const numPoints = Math.min(4, Math.max(2, Math.ceil(distance / 2)))
      
      const points = []
      for (let i = 0; i < numPoints; i++) {
        const t = i / (numPoints - 1)
        points.push([
          start[0] + t * (end[0] - start[0]),
          start[1] + t * (end[1] - start[1])
        ])
      }
      return points
    }
    
    // Regular animation: use actual timestamps
    let globalMinTime = Infinity
    let globalMaxTime = -Infinity
    
    for (const trip of timeFilteredTrips) {
      for (const point of trip.path) {
        if (point.timestamp < globalMinTime) globalMinTime = point.timestamp
        if (point.timestamp > globalMaxTime) globalMaxTime = point.timestamp
      }
    }
    
    const timeSpan = globalMaxTime - globalMinTime || 1
    
    return timeFilteredTrips.map(trip => {
      const avgTimestamp = trip.path.reduce((sum, p) => sum + p.timestamp, 0) / trip.path.length
      const timeProgress = (avgTimestamp - globalMinTime) / timeSpan
      
      // Interpolate sparse segments
      const interpolatedPath = []
      for (let i = 0; i < trip.path.length; i++) {
        if (i === 0) {
          interpolatedPath.push(trip.path[i])
        } else {
          const prevPoint = trip.path[i - 1]
          const currPoint = trip.path[i]
          const distance = haversineDistance(prevPoint.coordinates, currPoint.coordinates)
          
          if (distance > 2) {
            const interpPoints = interpolateSegment(prevPoint.coordinates, currPoint.coordinates)
            for (let j = 1; j < interpPoints.length; j++) {
              interpolatedPath.push({ coordinates: interpPoints[j], timestamp: 0 })
            }
          } else {
            interpolatedPath.push(currPoint)
          }
        }
      }
      
      const tripStartProgress = (trip.path[0].timestamp - globalMinTime) / timeSpan
      const tripEndProgress = (trip.path[trip.path.length - 1].timestamp - globalMinTime) / timeSpan
      const tripTimeWindow = Math.max((tripEndProgress - tripStartProgress) * 10000, 100)
      
      const numSegments = interpolatedPath.length - 1
      const timestamps = interpolatedPath.map((point, i) => {
        if (numSegments === 0) return tripStartProgress * 10000
        const progress = i / numSegments
        return tripStartProgress * 10000 + progress * tripTimeWindow
      })
      
      return {
        path: interpolatedPath.map(p => p.coordinates),
        timestamps,
        activityType: trip.activityType,
        timeProgress
      }
    })
  }, [timeFilteredTrips, dayReplayActive])
  
  // Static path data for non-animated display
  const staticPaths = useMemo(() => {
    return timeFilteredTrips.map(trip => ({
      path: trip.path.map(p => p.coordinates),
      activityType: trip.activityType
    }))
  }, [timeFilteredTrips])

  // Pre-aggregated grid data - computed once, very fast to render
  const gridData = useMemo(() => {
    if (!timeFilteredVisits || timeFilteredVisits.length === 0) return { cells: [], maxCount: 1 }
    
    const cells = aggregateToGrid(timeFilteredVisits, 0.015) // ~1.5km cells
    const maxCount = Math.max(...cells.map(c => c.count), 1)
    
    return { cells, maxCount }
  }, [timeFilteredVisits])

  // Build arcs
  const timeFilteredArcs = useMemo(() => {
    if (!timeFilteredVisits || timeFilteredVisits.length < 2) return []
    
    const sorted = [...timeFilteredVisits].sort((a, b) => a.timestamp - b.timestamp)
    const arcCounts = new Map()
    
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]
      const curr = sorted[i]
      
      const timeDiff = curr.timestamp - prev.timestamp
      if (timeDiff > 86400 * 2) continue
      
      const dist = Math.sqrt(
        Math.pow(curr.coordinates[0] - prev.coordinates[0], 2) +
        Math.pow(curr.coordinates[1] - prev.coordinates[1], 2)
      )
      if (dist < 0.001) continue
      
      const key = `${prev.coordinates[0].toFixed(3)},${prev.coordinates[1].toFixed(3)}|${curr.coordinates[0].toFixed(3)},${curr.coordinates[1].toFixed(3)}`
      
      if (arcCounts.has(key)) {
        arcCounts.get(key).count++
      } else {
        arcCounts.set(key, {
          source: prev.coordinates,
          target: curr.coordinates,
          count: 1,
          timestamp: curr.timestamp
        })
      }
    }
    
    return Array.from(arcCounts.values()).sort((a, b) => a.count - b.count)
  }, [timeFilteredVisits])

  // Lifetime animation only; daily replay uses the shared clock.
  useEffect(() => {
    const shouldAnimate = animating && !dayReplayActive && animatedTrips.length > 0
    
    if (!shouldAnimate) {
      if (tripsAnimationRef.current) {
        cancelAnimationFrame(tripsAnimationRef.current)
        tripsAnimationRef.current = null
      }
      return
    }
    
    // Day replay: 15 seconds, regular: 10 seconds
    const loopLength = 10000
    const animationDuration = dayReplayActive ? 15000 : 10000 // ms for full loop
    const pauseDuration = dayReplayActive ? 2000 : 500 // Pause before starting and between loops
    
    let startTime = null
    let isPaused = true
    let pauseStartTime = Date.now()
    
    const animate = () => {
      const now = Date.now()
      
      // Handle pause at start and between loops
      if (isPaused) {
        if (now - pauseStartTime >= pauseDuration) {
          isPaused = false
          startTime = now
        }
        tripsAnimationRef.current = requestAnimationFrame(animate)
        return
      }
      
      const elapsed = now - startTime
      const progress = elapsed / animationDuration
      
      if (progress >= 1) {
        // Loop completed - pause before restarting
        isPaused = true
        pauseStartTime = now
        setTripsTime(0) // Reset to start
        tripsAnimationRef.current = requestAnimationFrame(animate)
        return
      }
      
      const loopTime = progress * loopLength
      setTripsTime(loopTime)
      tripsAnimationRef.current = requestAnimationFrame(animate)
    }
    
    tripsAnimationRef.current = requestAnimationFrame(animate)
    
    return () => {
      if (tripsAnimationRef.current) {
        cancelAnimationFrame(tripsAnimationRef.current)
      }
    }
  }, [animating,dayReplayActive,animatedTrips.length])

  // Follow recorded route geometry only. At disconnected segments or loop boundaries, cut rather
  // than simulate travel between them. Manual map interaction disables follow.
  useEffect(()=>{
    if(!dayReplayActive||dayMode!=='cinematic'||!dayFollow||!dayModel||!cinematic){followRef.current=null;return}
    const prior=followRef.current,initial=!prior||prior.date!==dayModel.date,looped=!!prior&&dayProgress<prior.progress-.2
    const target=cinematicCamera(dayModel,cinematic,dayProgress,initial||looped)
    followRef.current={date:dayModel.date,progress:dayProgress,id:target?.id||prior?.id}
    if(!target)return
    setViewState(prev=>{
      const jump=initial||looped||(prior?.id!==target.id&&distance([prev.longitude,prev.latitude],[target.longitude,target.latitude])>2)
      const {id,...camera}=target
      const ratio=jump?1:.22
      const longitude=wrapLng(prev.longitude+lngDelta(prev.longitude,camera.longitude)*ratio),latitude=prev.latitude+(camera.latitude-prev.latitude)*ratio,zoom=prev.zoom+(camera.zoom-prev.zoom)*ratio,pitch=prev.pitch+(camera.pitch-prev.pitch)*ratio
      return {...prev,longitude,latitude,zoom,pitch,bearing:0,transitionDuration:0,transitionInterpolator:undefined}
    })
  },[dayReplayActive,dayMode,dayFollow,dayModel,cinematic,dayProgress])

  // Fly to location
  useEffect(() => {
    if (flyToLocation) {
      setViewState(prev => ({
        ...prev,
        longitude: flyToLocation.longitude,
        latitude: flyToLocation.latitude,
        zoom: flyToLocation.zoom ?? 13,
        pitch: flyToLocation.pitch ?? 38,
        bearing: flyToLocation.bearing ?? 0,
        transitionDuration: 2000,
        transitionInterpolator: new FlyToInterpolator()
      }))
      setFlyToLocation(null)
    }
  }, [flyToLocation, setFlyToLocation])

  // Click to explore
  const handleClick = useCallback((info) => {
    if (info.object) {
      const coords = info.object.coordinates || info.object.source
      if (coords) {
        setViewState(prev => ({
          ...prev,
          longitude: coords[0],
          latitude: coords[1],
          zoom: Math.min(prev.zoom + 3, 17),
          transitionDuration: 1000,
          transitionInterpolator: new FlyToInterpolator()
        }))
      }
    }
  }, [])

  const getVisitColor = useCallback((d) => {
    return getTimeColor(d.timestamp, minTime, maxTime)
  }, [minTime, maxTime])

  const getVisitRadius = useCallback((d) => {
    const durationFactor = Math.min(d.durationMinutes / 60, 12) / 12
    return 30 + durationFactor * 120
  }, [])

  const getArcColor = useCallback((d) => {
    return getTimeColor(d.timestamp, minTime, maxTime)
  }, [minTime, maxTime])

  const getArcHeight = useCallback((d) => {
    return 0.2 + Math.log2(d.count + 1) * 0.2
  }, [])

  // Calculate visited countries with days spent
  const visitedCountries = useMemo(() => {
    const rangeStart = minTime + (maxTime - minTime) * timeRange[0]
    const rangeEnd = minTime + (maxTime - minTime) * timeRange[1]
    
    const countryDays = {}
    
    for (const visit of visits) {
      if (visit.timestamp < rangeStart || visit.timestamp > rangeEnd) continue
      
      const addr = visit.address || ''
      const parts = addr.split(',').map(p => p.trim())
      let country = parts[parts.length - 1]
      
      // Clean up edge cases
      if (!country || country.match(/^\d/) || country.length > 30) continue
      
      // Map to GeoJSON names
      country = COUNTRY_NAME_MAP[country] || country
      
      if (!countryDays[country]) {
        countryDays[country] = new Set()
      }
      const day = new Date(visit.timestamp * 1000).toDateString()
      countryDays[country].add(day)
    }
    
    const result = {}
    for (const [country, days] of Object.entries(countryDays)) {
      result[country] = days.size
    }
    return result
  }, [visits, timeRange, minTime, maxTime])

  const layers = useMemo(() => {
    const result = []
    if(dayReplayActive){
      if(!dayModel)return result
      const isCinematic=dayMode==='cinematic'&&!!cinematic
      const now=isCinematic?Math.min(dayModel.end-1,timeAt(cinematic.schedule,dayProgress)):dayModel.start+Math.min(86399,dayProgress*86400)
      const selected=eventAtTime(dayModel,now),t=dayProgress*10000,routes=isCinematic?cinematic.routes:dayModel.routes
      const head=isCinematic?routeHead(routes,dayProgress):null
      const markers=routes.length?[{position:routes[0].path[0],kind:'start'},{position:routes[routes.length-1].path.at(-1),kind:'end'}]:[]
      const trail=(id,color,width,length)=>new TripsLayer({id,data:routes,getPath:d=>d.path,getTimestamps:d=>d.timestamps,getColor:color,widthMinPixels:width,widthMaxPixels:width,trailLength:length,currentTime:t,shadowEnabled:false,capRounded:true,jointRounded:true,wrapLongitude:true})
      result.push(new PathLayer({id:'day-context',data:routes,getPath:d=>d.path,getColor:[113,156,200,85],getWidth:2,widthUnits:'pixels',capRounded:true,jointRounded:true,wrapLongitude:true}))
      if(isCinematic){
        result.push(trail('day-tail-outer',[82,154,221,30],14,4400),trail('day-tail-mid',[103,199,226,100],8,3000),trail('day-tail-inner',[159,235,242,180],4,1900),trail('day-tail-core',[239,252,255,255],2.3,1050))
      }else{
        result.push(trail('day-glow',[131,216,229,65],6,10000),trail('day-progress',[185,236,239,235],2.5,10000))
      }
      result.push(
        new ScatterplotLayer({id:'day-visits',data:dayModel.visits,getPosition:d=>d.coordinates,getRadius:5,radiusUnits:'pixels',getFillColor:d=>d.timestamp<=now?[234,197,138,245]:[143,165,183,190],getLineColor:[8,14,22,255],stroked:true,lineWidthMinPixels:1,pickable:true,onClick:handleClick,updateTriggers:{getFillColor:[now]}}),
        new ScatterplotLayer({id:'day-active',data:selected?.type==='visit'?[selected]:[],getPosition:d=>d.coordinates,getRadius:11,radiusUnits:'pixels',filled:false,stroked:true,getLineColor:[234,197,138,235],lineWidthMinPixels:2})
      )
      if(isCinematic){
        result.push(new ScatterplotLayer({id:'day-endpoints',data:markers,getPosition:d=>d.position,getRadius:7,radiusUnits:'pixels',getFillColor:d=>d.kind==='start'?[131,216,229,235]:[234,197,138,235],getLineColor:[10,18,26,255],stroked:true,lineWidthMinPixels:2}))
        if(head)result.push(
          new ScatterplotLayer({id:'day-head-halo',data:[head],getPosition:d=>d.coordinates,getRadius:13,radiusUnits:'pixels',getFillColor:[131,216,229,48]}),
          new ScatterplotLayer({id:'day-head-core',data:[head],getPosition:d=>d.coordinates,getRadius:4,radiusUnits:'pixels',getFillColor:[250,255,255,255],getLineColor:[131,216,229,255],stroked:true,lineWidthMinPixels:1.5})
        )
      }
      return result
    }

    // Country polygons layer - glowing effect
    if (countriesGeoJson) {
      const maxDays = Math.max(...Object.values(visitedCountries), 1)
      
      // Calculate zoom-based transparency for country fills
      // At zoom 4-6: full visibility, zoom 10+: nearly invisible
      const zoomAlphaFactor = Math.max(0, Math.min(1, (10 - viewState.zoom) / 5))
      
      result.push(
        new GeoJsonLayer({
          id: 'countries',
          data: countriesGeoJson,
          stroked: true,
          filled: true,
          getFillColor: f => {
            const countryName = f.properties.name
            const days = visitedCountries[countryName] || 0
            if (days === 0) return [0, 0, 0, 0]
            
            // Pure cyan glow - intensity increases with days
            // Use log scale for better distribution
            const t = Math.min(Math.log(days + 1) / Math.log(maxDays + 1), 1)
            // Base alpha reduced by zoom factor
            const baseAlpha = 10 + t * 40
            const zoomAdjustedAlpha = Math.round(baseAlpha * zoomAlphaFactor)
            return [
              0,                              // R: 0 (pure cyan)
              Math.round(180 + t * 32),       // G: 180 -> 212
              255,                            // B: 255
              zoomAdjustedAlpha               // Alpha fades as you zoom in
            ]
          },
          getLineColor: f => {
            const days = visitedCountries[f.properties.name] || 0
            if (days === 0) return [0, 0, 0, 0]
            const t = Math.min(Math.log(days + 1) / Math.log(maxDays + 1), 1)
            // Border stays more visible but still fades somewhat
            const borderAlphaFactor = Math.max(0.3, zoomAlphaFactor)
            return [131,216,229,Math.round((45+t*65)*borderAlphaFactor)]
          },
          getLineWidth: f => {
            const days = visitedCountries[f.properties.name] || 0
            if (days === 0) return 0
            const t = Math.min(Math.log(days + 1) / Math.log(maxDays + 1), 1)
            return .7+t*1.1
          },
          lineWidthMinPixels: 2,
          lineWidthMaxPixels: 8,
          updateTriggers: {
            getFillColor: [visitedCountries, viewState.zoom],
            getLineColor: [visitedCountries, viewState.zoom],
            getLineWidth: [visitedCountries]
          }
        })
      )
    }

    // Trips Layer - animated when playing or day replay, static otherwise
    if (visibleLayers.trips) {
      if (animating && animatedTrips.length > 0) {
        
        // Core - bright trail (always on top of other trails)
        result.push(
          new TripsLayer({
            id: 'animated-trips',
            data: animatedTrips,
            getPath: d => d.path,
            getTimestamps: d => d.timestamps,
            getColor: [131,216,229,230],
            opacity: 1,
            widthMinPixels: 1.5,
            widthMaxPixels: 3,
            trailLength: 600,
            currentTime: tripsTime,
            shadowEnabled: false,
            capRounded: true,
            jointRounded: true
          })
        )
        
      } else if (staticPaths.length > 0 && visibleLayers.trips) {
        // Static path display
        result.push(
          new PathLayer({
            id: 'static-trips',
            data: staticPaths,
            getPath: d => d.path,
            getColor: [0, 212, 255, 150],
            getWidth: 3,
            widthMinPixels: 2,
            widthMaxPixels: 6,
            widthUnits: 'pixels',
            capRounded: true,
            jointRounded: true
          })
        )
      }
    }

    // 3D Arcs
    if (visibleLayers.arcs && timeFilteredArcs.length) {
      result.push(
        new ArcLayer({
          id: 'arcs-3d',
          data: timeFilteredArcs,
          getSourcePosition: d => d.source,
          getTargetPosition: d => d.target,
          getSourceColor: getArcColor,
          getTargetColor: getArcColor,
          getWidth: d=>Math.min(.6+Math.log2(d.count+1)*.45,2.2),
          opacity:.5,
          getHeight: getArcHeight,
          greatCircle: true,
          pickable: true,
          onClick: handleClick
        })
      )
    }


    // 3D Column density layer - pre-aggregated for maximum performance
    if (visibleLayers.hexagon && gridData.cells.length) {
      const { cells, maxCount } = gridData
      
      // Dynamic radius based on zoom level (smaller at higher zoom)
      const baseRadius = 600
      const zoomFactor = Math.pow(2, 11 - viewState.zoom)
      const dynamicRadius = Math.max(100, Math.min(2000, baseRadius * zoomFactor))
      
      result.push(
        new ColumnLayer({
          id: 'density-columns',
          data: cells,
          diskResolution: 6,         // Hexagonal shape
          radius: dynamicRadius,
          extruded: true,
          pickable: true,            // Enable hover
          elevationScale: 200 * zoomFactor,
          getPosition: d => d.position,
          getElevation: d => Math.min(Math.log2(d.count + 1) * 8, 60),
          getFillColor: d => {
            const t = Math.min(d.count / Math.max(maxCount * 0.3, 1), 1)
            // Teal → Cyan → Yellow → Orange → Red
            if (t < 0.25) {
              return [1, 152 + t * 300, 189 + t * 68, 200]
            } else if (t < 0.5) {
              const t2 = (t - 0.25) / 0.25
              return [73 + t2 * 180, 227 + t2 * 10, 206 - t2 * 29, 220]
            } else if (t < 0.75) {
              const t2 = (t - 0.5) / 0.25
              return [254, 237 - t2 * 64, 177 - t2 * 93, 240]
            } else {
              const t2 = (t - 0.75) / 0.25
              return [254 - t2 * 45, 173 - t2 * 118, 84 - t2 * 6, 255]
            }
          },
          material: {
            ambient: 0.6,
            diffuse: 0.6,
            shininess: 40,
            specularColor: [60, 180, 220]
          },
          updateTriggers: {
            radius: viewState.zoom,
            elevationScale: viewState.zoom
          }
        })
      )
    }

    // Visit points
    if (visibleLayers.visits && timeFilteredVisits.length) {
      // Outer glow
      result.push(
        new ScatterplotLayer({
          id: 'visits-glow',
          data: timeFilteredVisits,
          getPosition: d => d.coordinates,
          getFillColor: d => {
            const color = getVisitColor(d)
            return [color[0],color[1],color[2],12]
          },
          getRadius: d => getVisitRadius(d) * 3,
          radiusMinPixels: 3,
          radiusMaxPixels: 24,
          pickable: false
        })
      )
      
      // Main points
      result.push(
        new ScatterplotLayer({
          id: 'visits',
          data: timeFilteredVisits,
          getPosition: d => d.coordinates,
          getFillColor: getVisitColor,
          getRadius: getVisitRadius,
          radiusMinPixels: 1.5,
          radiusMaxPixels: 9,
          pickable: true,
          onClick: handleClick,
          stroked: true,
          getLineColor: [255, 255, 255, 40],
          lineWidthMinPixels: 1
        })
      )
    }

    return result
  }, [
    timeFilteredVisits, 
    timeFilteredArcs, 
    animatedTrips,
    staticPaths,
    gridData,
    visibleLayers, 
    viewState.zoom,
    tripsTime,
    animating,
    dayReplayActive,
    dayModel,
    dayProgress,
    dayMode,
    cinematic,
    countriesGeoJson,
    visitedCountries,
    getVisitColor, 
    getVisitRadius, 
    getArcColor, 
    getArcHeight,
    handleClick
  ])

  return (
    <div className="map-container">
      <DeckGL
        viewState={viewState}
        onViewStateChange={({ viewState, interactionState }) => {
          if(dayReplayActive&&dayFollow&&(interactionState?.isDragging||interactionState?.isPanning||interactionState?.isZooming||interactionState?.isRotating))onStopFollow?.()
          setViewState(viewState)
        }}
        controller={true}
        layers={layers}
        getTooltip={({ object }) => object && {
          html: object.semanticType 
            ? `<div class="map-tooltip">
                ${object.placeName ? `<div class="tooltip-name">${object.placeName}</div>` : ''}
                ${object.primaryType ? `<div class="tooltip-type-badge">${object.primaryType.replace(/_/g, ' ')}</div>` : ''}
                ${!object.placeName && object.address ? `<div class="tooltip-address">${object.address.split(',').slice(0, 2).join(',')}</div>` : ''}
                <div class="tooltip-meta">${object.semanticType}${object.city ? ` · ${object.city}` : ''}</div>
                <div class="tooltip-date">${new Date(object.timestamp * 1000).toLocaleDateString('en-US', { 
                  weekday: 'short', 
                  month: 'short', 
                  day: 'numeric',
                  year: 'numeric'
                })}</div>
                <div class="tooltip-duration">${Math.round(object.durationMinutes)} min</div>
              </div>`
            : object.topLocation 
            ? `<div class="map-tooltip">
                <div class="tooltip-name">${object.topLocation}</div>
                <div class="tooltip-type-badge">top location</div>
                <div class="tooltip-stats">
                  <span class="tooltip-stat">${object.count} visits</span>
                  <span class="tooltip-divider">·</span>
                  <span class="tooltip-stat">${object.uniquePlaces} places</span>
                </div>
                ${object.topLocationCount > 1 ? `<div class="tooltip-detail">${object.topLocationCount}× visited here</div>` : ''}
              </div>`
            : object.count 
            ? `<div class="map-tooltip"><div class="tooltip-count">${object.count}× traveled</div></div>`
            : null,
          style: {
            backgroundColor: 'rgba(8, 12, 20, 0.95)',
            color: '#e0f2ff',
            padding: '12px 16px',
            borderRadius: '8px',
            fontSize: '13px',
            fontFamily: "'Inter', sans-serif",
            border: '1px solid rgba(0, 212, 255, 0.3)',
            boxShadow: '0 8px 32px rgba(0, 0, 0, 0.5), 0 0 20px rgba(0, 212, 255, 0.1)',
          }
        }}
      >
        <MapGL mapStyle={MAP_STYLE} />
      </DeckGL>
    </div>
  )
}

export default FlowMap
