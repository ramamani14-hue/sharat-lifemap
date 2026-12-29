export function dayKey(t){return new Date(t*1000).toISOString().slice(0,10)}

export function dayBounds(date){const start=Date.parse(date+'T00:00:00Z')/1000;return Number.isFinite(start)&&dayKey(start)===date?{start,end:start+86400}:null}

export function stepDay(date,n){const b=dayBounds(date);return b?dayKey(b.start+n*86400):date}

export function valid(c){return Array.isArray(c)&&Number.isFinite(c[0])&&Number.isFinite(c[1])&&Math.abs(c[0])<=180&&Math.abs(c[1])<=90}

export function clamp(x,a,b){return Math.min(b,Math.max(a,x))}

export function wrapLng(x){return ((x+180)%360+360)%360-180}

export function lngDelta(a,b){return wrapLng(b-a)}

export function distance(a,b){const r=Math.PI/180,h=Math.sin((b[1]-a[1])*r/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(lngDelta(a[0],b[0])*r/2)**2;return 12742*Math.asin(Math.sqrt(clamp(h,0,1)))}

export function dedupRoutes(routes){
 const sorted=[...routes].sort((a,b)=>a.timestamp-b.timestamp),removed=new Set(),kept=[];
 for(let i=0;i<sorted.length;i++){
  if(removed.has(i))continue;
  const a=sorted[i],ad=a.end-a.timestamp||1;
  for(let j=i+1;j<sorted.length;j++){
   if(removed.has(j))continue;const b=sorted[j];if(b.timestamp>a.end)break;
   const overlap=Math.max(0,Math.min(a.end,b.end)-Math.max(a.timestamp,b.timestamp));
   if(overlap/ad>.5||overlap/(b.end-b.timestamp||1)>.5){
    if(a.path.length>=b.path.length)removed.add(j);else{removed.add(i);break}
   }
  }
  if(!removed.has(i))kept.push(a);
 }
 return kept;
}

export function buildDay(date,visits=[],trips=[]){
 const b=dayBounds(date);if(!b)return null;const {start,end}=b;
 const inDay=t=>Number.isFinite(t)&&t>=start&&t<end;
 const selected=visits.filter(v=>inDay(v.timestamp)&&valid(v.coordinates)).sort((a,b)=>a.timestamp-b.timestamp);
 const stops=selected.map((v,i)=>({id:'v'+i,type:'visit',timestamp:v.timestamp,end:Math.min(end,v.timestamp+Math.max(0,Number(v.durationMinutes)||0)*60),coordinates:v.coordinates,name:v.placeName||v.address?.split(',')[0]||v.semanticType||'Recorded location',minutes:Number.isFinite(v.durationMinutes)?Math.max(0,v.durationMinutes):null}));
 const candidates=[];
 for(const trip of trips){
  if(!Array.isArray(trip.path)||trip.path.length<2)continue;
  const first=trip.path[0]?.timestamp,last=trip.path[trip.path.length-1]?.timestamp;
  // Dataset normally ordered; only skip when both endpoints establish a non-overlap.
  if(Number.isFinite(first)&&Number.isFinite(last)&&first<=last&&(last<start||first>=end))continue;
  const points=trip.path.filter(p=>inDay(p.timestamp)&&valid(p.coordinates)).sort((a,b)=>a.timestamp-b.timestamp).filter((p,i,a)=>!i||p.timestamp>a[i-1].timestamp);
  if(points.length<2)continue;
  const path=points.map(p=>p.coordinates),times=points.map(p=>p.timestamp);
  const activity=String(trip.activityType||'').replace(/_/g,' ').toLowerCase();
  candidates.push({id:'t'+candidates.length,type:'trip',name:!activity||activity==='path'||activity==='unknown'?'Recorded movement':activity,timestamp:times[0],end:times[times.length-1],coordinates:path[0],path,times,timestamps:times.map(t=>(t-start)/86400*10000),km:path.slice(1).reduce((sum,p,i)=>sum+distance(path[i],p),0)});
 }
 const routes=dedupRoutes(candidates);
 let last=start,seconds=0;for(const v of stops){seconds+=Math.max(0,v.end-Math.max(last,v.timestamp));last=Math.max(last,v.end)}
 return {start,end,date,visits:selected,stops,routes,events:[...stops,...routes].sort((a,b)=>a.timestamp-b.timestamp),visitMinutes:Math.round(seconds/60),visitKm:selected.slice(1).reduce((s,v,i)=>s+distance(selected[i].coordinates,v.coordinates),0)};
}

export function eventAtTime(model,t){
 if(!model)return null;
 // If recordings still overlap after deduplication, prefer an active recorded route, then a visit.
 return model.routes.findLast(e=>e.timestamp<=t&&e.end>t)||model.stops.findLast(e=>e.timestamp<=t&&e.end>t)||model.events.findLast(e=>Math.abs(e.timestamp-t)<1)||null
}

export function currentEvent(model,progress){return model?eventAtTime(model,model.start+Math.min(86399,Math.max(0,progress*86400))):null}

export function dayCamera(model){if(!model)return null;const coords=[...model.visits.map(v=>v.coordinates),...model.routes.flatMap(t=>t.path)];if(!coords.length)return null;const anchor=coords[0][0];let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;for(const p of coords){const x=anchor+lngDelta(anchor,p[0]);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);}const latitude=(y0+y1)/2,extent=Math.max(x1-x0,(y1-y0)/Math.max(.15,Math.cos(latitude*Math.PI/180)),.001);return {longitude:wrapLng((x0+x1)/2),latitude,zoom:Math.max(0,Math.min(14,Math.log2(360/extent)-1.5)),pitch:0,bearing:0}}

export function buildSchedule(model){
 if(!model)return null;
 const knots=new Set([model.start,model.end]),segments=[];
 for(const e of model.stops){knots.add(e.timestamp);knots.add(e.end)}
 for(const r of model.routes){
  const weight=clamp(r.km,.05,40);
  r.times.forEach(t=>knots.add(t));
  for(let i=1;i<r.times.length;i++){
   const start=r.times[i-1],end=r.times[i],km=distance(r.path[i-1],r.path[i]);
   if(km>0.001&&r.km>0.001&&end>start)segments.push({start,end,density:weight*km/r.km/(end-start)});
  }
 }
 const times=[...knots].sort((a,b)=>a-b),intervals=[];
 for(let i=1;i<times.length;i++){
  const start=times[i-1],end=times[i];if(end<=start)continue;
  const mid=(start+end)/2,density=segments.reduce((m,r)=>r.start<=mid&&mid<r.end?Math.max(m,r.density):m,0);
  const moving=density>0,visit=model.stops.some(v=>v.timestamp<=mid&&mid<v.end);
  const weight=moving?density*(end-start):Math.min(1,Math.sqrt((end-start)/60))*(visit?1:.22);
  intervals.push({start,end,moving,weight});
 }
 const motion=intervals.reduce((s,x)=>s+(x.moving?x.weight:0),0),idle=intervals.reduce((s,x)=>s+(!x.moving?x.weight:0),0);
 const motionBudget=motion?(idle?.85:1):0,idleBudget=1-motionBudget;
 let p=0;for(const x of intervals){x.p0=p;p+=x.moving?x.weight/motion*motionBudget:idle?x.weight/idle*idleBudget:0;x.p1=p}
 if(intervals.length)intervals[intervals.length-1].p1=1;
 return {start:model.start,end:model.end,intervals,motionBudget};
}

export function progressAt(schedule,t){
 if(!schedule)return 0;if(t<=schedule.start)return 0;if(t>=schedule.end)return 1;
 const x=schedule.intervals.find(x=>t>=x.start&&t<x.end);
 return x?x.p0+(x.p1-x.p0)*(t-x.start)/(x.end-x.start):0;
}

export function timeAt(schedule,p){
 if(!schedule)return 0;if(p<=0)return schedule.start;if(p>=1)return schedule.end;
 const x=schedule.intervals.find(x=>p>=x.p0&&p<x.p1);
 return x?x.start+(x.end-x.start)*(p-x.p0)/(x.p1-x.p0):schedule.end;
}

export function smoothRoute(route,schedule){
 const unwrapped=route.path.map(p=>[p[0],p[1]]);
 for(let i=1;i<unwrapped.length;i++)unwrapped[i][0]=unwrapped[i-1][0]+lngDelta(unwrapped[i-1][0],unwrapped[i][0]);
 const path=[],timestamps=[];
 for(let i=0;i<unwrapped.length-1;i++){
  const p0=unwrapped[Math.max(0,i-1)],p1=unwrapped[i],p2=unwrapped[i+1],p3=unwrapped[Math.min(unwrapped.length-1,i+2)];
  const steps=clamp(Math.ceil(distance(route.path[i],route.path[i+1])/.15),4,16);
  const segment=[];
  for(let j=0;j<=steps;j++){
   const t=j/steps,t2=t*t,t3=t2*t;
   const xy=p1.map((x,k)=>{
    const y=unwrapped.length===2?x+(p2[k]-x)*t:.5*((2*x)+(-p0[k]+p2[k])*t+(2*p0[k]-5*x+4*p2[k]-p3[k])*t2+(-p0[k]+3*x-3*p2[k]+p3[k])*t3);
    return clamp(y,Math.min(x,p2[k]),Math.max(x,p2[k]));
   });
   segment.push([wrapLng(xy[0]),xy[1]]);
  }
  const cumulative=[0];
  for(let j=1;j<segment.length;j++)cumulative.push(cumulative[j-1]+distance(segment[j-1],segment[j]));
  const length=cumulative[cumulative.length-1];
  for(let j=0;j<steps;j++){
   const fraction=length>1e-9?cumulative[j]/length:j/steps;
   const t=.999*fraction+.001*j/steps;
   path.push(segment[j]);
   timestamps.push(progressAt(schedule,route.times[i]+(route.times[i+1]-route.times[i])*t)*10000);
  }
 }
 path.push(route.path[route.path.length-1]);timestamps.push(progressAt(schedule,route.end)*10000);
 return {...route,path,timestamps,sourcePoints:route.path.length};
}

export function buildCinematic(model){if(!model)return null;const schedule=buildSchedule(model);return {schedule,routes:model.routes.map(r=>smoothRoute(r,schedule)),motionBudget:schedule.motionBudget}}

export function routeHead(routes,p){
 const t=clamp(p,0,1)*10000;
 const candidates=routes.filter(r=>r.timestamps[0]<=t&&t<=r.timestamps[r.timestamps.length-1]);
 if(!candidates.length)return null;
 const r=candidates.reduce((a,b)=>(b.sourcePoints||b.path.length)>(a.sourcePoints||a.path.length)?b:a);
 let lo=0,hi=r.timestamps.length-1;while(hi-lo>1){const mid=(lo+hi)>>1;if(r.timestamps[mid]<=t)lo=mid;else hi=mid}
 const a=r.path[lo],b=r.path[hi],f=clamp((t-r.timestamps[lo])/(r.timestamps[hi]-r.timestamps[lo]||1),0,1);
 return {route:r,coordinates:[wrapLng(a[0]+lngDelta(a[0],b[0])*f),a[1]+(b[1]-a[1])*f],opacity:clamp(Math.min(t-r.timestamps[0],r.timestamps[r.timestamps.length-1]-t)/90,0,1)};
}

export function cameraForPoint(point,route){
 if(!point)return null;
 const km=route?.km||0,zoom=km<=35?13.5:clamp(13.5-Math.log2(km/35)*1.35,3.3,13.5);
 return {longitude:point[0],latitude:clamp(point[1],-85,85),zoom,pitch:zoom>10?48:zoom>6?30:0,bearing:0};
}

export function cinematicCamera(model,cinematic,p,initial=false){
 const head=routeHead(cinematic?.routes||[],p);
 if(head)return {...cameraForPoint(head.coordinates,head.route),id:head.route.id};
 const event=eventAtTime(model,Math.min(model.end-1,timeAt(cinematic.schedule,p)));
 if(event?.type==='visit')return {...cameraForPoint(event.coordinates),id:event.id};
 if(initial){
  const first=cinematic.routes[0];if(first)return {...cameraForPoint(first.path[0],first),id:first.id};
  if(model.stops[0])return {...cameraForPoint(model.stops[0].coordinates),id:model.stops[0].id};
 }
 return null;
}

export function latestReplayDate(trips,maxTimestamp){
 const max=dayKey(maxTimestamp);let latest='';
 for(const r of trips){if(!Array.isArray(r.path))continue;for(let i=1;i<r.path.length;i++){
  const a=r.path[i-1],b=r.path[i];if(!Number.isFinite(a.timestamp)||!Number.isFinite(b.timestamp)||!valid(a.coordinates)||!valid(b.coordinates)||b.timestamp<=a.timestamp)continue;
  const d=dayKey(b.timestamp);if(d<=max&&d>latest&&dayKey(a.timestamp)===d&&distance(a.coordinates,b.coordinates)>.02)latest=d;
 }}
 return latest||max;
}

export function parseReplayLink(search,metadata){
 if(!metadata||!Number.isFinite(metadata.minTimestamp)||!Number.isFinite(metadata.maxTimestamp))return null;
 const params=new URLSearchParams(search),date=params.get('day');
 if(!date||!dayBounds(date)||date<dayKey(metadata.minTimestamp)||date>dayKey(metadata.maxTimestamp))return null;
 return {date,mode:params.get('mode')==='chronological'?'chronological':'cinematic'};
}

export function replayFrame(model,width=1440,height=900,cinematic=true){
 if(!model)return null;
 const points=[...model.visits.map(v=>v.coordinates),...model.routes.flatMap(r=>r.path)].filter(valid);
 if(!points.length)return null;
 const mobile=width<=700,compact=width<=850,margin=mobile?12:24,right=mobile?12:compact?309:374;
 const top=Math.min(180,height*.24),bottom=mobile?Math.min(275,height*.39):Math.min(190,height*.25);
 const area={left:margin,right:Math.max(margin+100,width-right),top,bottom:Math.max(top+100,height-bottom)};
 const aw=Math.max(100,area.right-area.left),ah=Math.max(100,area.bottom-area.top);
 const mercY=lat=>{const r=clamp(lat,-85,85)*Math.PI/180;return (1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2};
 const invY=y=>Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI;
 const anchor=points[0][0];let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
 for(const p of points){const x=(anchor+lngDelta(anchor,p[0])+180)/360,y=mercY(p[1]);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
 const local=Math.max((x1-x0)*360,(y1-y0)*360)<.55,pitch=cinematic&&local?25:0;
 const zoom=clamp(Math.log2(Math.min(aw*.74/(512*Math.max(x1-x0,.000001)),ah*.70*Math.cos(pitch*Math.PI/180)/(512*Math.max(y1-y0,.000001)))),0,14);
 const scale=512*2**zoom,dx=(area.left+area.right-width)/2,dy=(area.top+area.bottom-height)/2;
 return {longitude:wrapLng(((x0+x1)/2-dx/scale)*360-180),latitude:clamp(invY((y0+y1)/2-dy/(scale*Math.cos(pitch*Math.PI/180))),-85,85),zoom,pitch,bearing:0};
}

export function advanceReplay(state,dt,speed,mode,duration=15000){
 let {progress,phase,remainingMs}=state;let left=clamp(dt,0,100);
 if(mode!=='cinematic'){
  progress=Math.min(1,progress+left*speed/30000);return {progress,phase:progress>=1?'ended':'motion',remainingMs:0};
 }
 if(phase==='intro'||phase==='hold'){
  const used=Math.min(left,remainingMs);remainingMs-=used;left-=used;
  if(remainingMs>0)return {progress,phase,remainingMs};
  if(phase==='hold')progress=0;
  phase='motion';remainingMs=0;
 }
 if(progress>=1)return {progress:1,phase:'hold',remainingMs:1400};
 const next=progress+left*speed/duration;
 return next>=1?{progress:1,phase:'hold',remainingMs:1400}:{progress:next,phase:'motion',remainingMs:0};
}

export function easeReplayCamera(previous,target,dt=16.667){
 if(!target)return previous;
 const frameMs=clamp(dt,1,100),alpha=1-Math.exp(-frameMs/650);
 const maxLng=360/(512*2**previous.zoom)*5*Math.max(1,frameMs/16.667);
 const maxLat=maxLng*Math.max(.12,Math.cos(previous.latitude*Math.PI/180));
 const gap=distance([previous.longitude,previous.latitude],[target.longitude,target.latitude]);
 const targetZoom=gap>20?Math.min(target.zoom,Math.max(2,13-Math.log2(gap/20)*1.45)):target.zoom;
 return {...previous,longitude:wrapLng(previous.longitude+clamp(lngDelta(previous.longitude,target.longitude)*alpha,-maxLng,maxLng)),latitude:clamp(previous.latitude+clamp((target.latitude-previous.latitude)*alpha,-maxLat,maxLat),-85,85),zoom:previous.zoom+(targetZoom-previous.zoom)*alpha,pitch:previous.pitch+(target.pitch-previous.pitch)*alpha,bearing:0,transitionDuration:0,transitionInterpolator:undefined};
}

export function cinematicDuration(model){
 if(!model)return 15000;
 const total=model.routes.reduce((n,r)=>n+r.km,0);
 return Math.round(clamp(15000+Math.max(0,Math.min(total,45)-5)*400,15000,28000));
}
