import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dayKey,buildDay,buildCinematic,progressAt,timeAt,cinematicCamera,valid,parseReplayLink,replayFrame,cinematicDuration,easeReplayCamera} from '../src/components/dayReplayModel.js'
const load=name=>JSON.parse(readFileSync(new URL('../public/data/'+name,import.meta.url),'utf8'))
test('all archive days have valid routes, reversible playback clocks and valid cameras',()=>{
 const visits=load('visits.json'),trips=load('trips.json'),days=new Map()
 function get(date){if(!days.has(date))days.set(date,{visits:[],trips:[]});return days.get(date)}
 for(const v of visits)if(Number.isFinite(v.timestamp))get(dayKey(v.timestamp)).visits.push(v)
 for(const trip of trips){
  const dates=new Set(trip.path.filter(p=>Number.isFinite(p.timestamp)).map(p=>dayKey(p.timestamp)))
  for(const date of dates)get(date).trips.push(trip)
 }
 assert.ok(days.size>3000,'historical archive loaded')
 for(const [date,data] of days){
  const model=buildDay(date,data.visits,data.trips),cinematic=buildCinematic(model),schedule=cinematic.schedule
  assert.equal(cinematic.routes.length,model.routes.length,date+' route count')
  for(const route of cinematic.routes){
   assert.equal(route.path.length,route.timestamps.length,date+' path/timestamp count')
   assert.ok(route.path.every(valid),date+' valid coordinates')
   assert.ok(route.timestamps.every((t,i,a)=>Number.isFinite(t)&&(!i||t>a[i-1])),date+' monotonic route timestamps')
  }
  assert.ok(schedule.intervals.every((x,i,a)=>Number.isFinite(x.p1)&&x.p1>x.p0&&(!i||Math.abs(x.p0-a[i-1].p1)<1e-9)),date+' monotonic schedule')
  for(const p of [0,.001,.01,.1,.25,.5,.75,.9,.99,.999,1]){
   const timestamp=timeAt(schedule,p)
   assert.ok(Number.isFinite(timestamp)&&Math.abs(progressAt(schedule,timestamp)-p)<1e-6,date+' reversible clock')
   const camera=cinematicCamera(model,cinematic,p,true)
   if(camera)assert.ok(valid([camera.longitude,camera.latitude])&&Number.isFinite(camera.zoom),date+' valid camera')
  }
 }
 console.log('Verified '+days.size+' archive dates, '+visits.length+' visits and '+trips.length+' trips.')
})
test('review dates use the expected default and safe query parameter validation',()=>{
 const meta=load('metadata.json')
 assert.deepEqual(parseReplayLink('?day=2025-08-31',meta),{date:'2025-08-31',mode:'cinematic'})
 assert.deepEqual(parseReplayLink('?day=2025-10-29&mode=chronological',meta),{date:'2025-10-29',mode:'chronological'})
 assert.equal(parseReplayLink('?day=2025-02-30',meta),null)
 assert.equal(parseReplayLink('?day=1900-01-01',meta),null)
 assert.equal(parseReplayLink('?day=2027-01-01',meta),null)
})

test('September 6 regression: stable framing, bounded optional follow and disconnected routes',()=>{
 const model=buildDay('2025-09-06',load('visits.json'),load('trips.json')),c=buildCinematic(model)
 assert.equal(model.routes.length,5);assert.equal(c.routes.length,5)
 const frame=replayFrame(model,1440,900,true)
 assert.ok(valid([frame.longitude,frame.latitude]))
 assert.ok(cinematicDuration(model)>15000)
 let camera={...frame}
 for(let i=0;i<=900;i++){
  const target=cinematicCamera(model,c,i/900,i===0)
  if(!target)continue
  const next=easeReplayCamera(camera,target,16.667)
  const delta=((next.longitude-camera.longitude+540)%360)-180
  assert.ok(Math.abs(delta)*512*2**camera.zoom/360<=5.0001,'no longitude teleport')
  camera=next
 }
})
