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
