import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildDay,dayBounds,stepDay,currentEvent,dayCamera} from '../src/components/dayReplayModel.js'
const start=Date.parse('2025-01-01T00:00:00Z')/1000
test('UTC boundaries and navigation',()=>{assert.equal(dayBounds('2025-02-30'),null);assert.equal(stepDay('2025-01-01',-1),'2024-12-31');assert.equal(dayBounds('2025-01-01').end-start,86400)})
test('real route times, separate paths and overlapping visits',()=>{
 const m=buildDay('2025-01-01',[{timestamp:start+3600,coordinates:[0,0],durationMinutes:60},{timestamp:start+5400,coordinates:[0,1],durationMinutes:60},{timestamp:start+86400,coordinates:[1,1]}],[{path:[{timestamp:start+3600,coordinates:[0,0]},{timestamp:start+4200,coordinates:[0,.1]}]},{path:[{timestamp:start+7200,coordinates:[0,1]},{timestamp:start+7800,coordinates:[0,1.1]}]}])
 assert.equal(m.visits.length,2);assert.equal(m.routes.length,2);assert.equal(m.visitMinutes,90);assert.equal(m.routes[0].timestamps[0],3600/86400*10000);assert.equal(currentEvent(m,0),null);assert.equal(currentEvent(m,3600/86400).type,'trip');assert.ok(dayCamera(m).zoom>0)
})
test('empty day',()=>{const m=buildDay('2025-01-01',[],[]);assert.equal(m.events.length,0);assert.equal(dayCamera(m),null)})

import {buildCinematic,progressAt,timeAt,routeHead,latestReplayDate} from '../src/components/dayReplayModel.js'
const point=(t,x,y)=>({timestamp:start+t,coordinates:[x,y]})
test('cinematic compresses stationary time, restores smoothing and never joins separate trips',()=>{
 const trips=[{path:[point(36000,0,0),point(36600,.1,.1),point(37200,.2,0)]},{path:[point(36100,0,0),point(37100,.2,0)]},{path:[point(54000,40,20),point(54600,40.1,20)]}]
 const m=buildDay('2025-01-01',[{timestamp:start+100,coordinates:[0,0],durationMinutes:10}],trips),c=buildCinematic(m)
 assert.equal(m.routes.length,2);assert.equal(c.routes.length,2);assert.ok(c.routes[0].path.length>m.routes[0].path.length)
 assert.equal(c.motionBudget,.85);assert.ok(progressAt(c.schedule,start+36000)<.15)
 assert.equal(routeHead(c.routes,progressAt(c.schedule,start+45000)),null)
 for(const t of [start,start+1,start+100,start+36000,start+36500,start+45000,start+54000,start+86400])assert.ok(Math.abs(timeAt(c.schedule,progressAt(c.schedule,t))-t)<.001)
 for(const route of c.routes)assert.ok(route.timestamps.every((p,i)=>!i||p>route.timestamps[i-1]))
 assert.equal(latestReplayDate(trips,start+86400),'2025-01-01')
})
test('antimeridian smoothing takes the short way and never invents movement on empty days',()=>{
 const m=buildDay('2025-01-01',[],[{path:[point(2000,179.9,1),point(3000,-179.9,1)]}]),c=buildCinematic(m)
 const mid=routeHead(c.routes,progressAt(c.schedule,start+2500))
 assert.ok(Math.abs(mid.coordinates[0])>179)
 assert.equal(buildCinematic(buildDay('2025-01-01',[],[])).motionBudget,0)
})
