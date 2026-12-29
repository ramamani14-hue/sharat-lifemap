export function dayKey(t){return new Date(t*1000).toISOString().slice(0,10)}

export function dayBounds(date){const start=Date.parse(date+'T00:00:00Z')/1000;return Number.isFinite(start)&&dayKey(start)===date?{start,end:start+86400}:null}

export function stepDay(date,n){const b=dayBounds(date);return b?dayKey(b.start+n*86400):date}

export function valid(c){return Array.isArray(c)&&Number.isFinite(c[0])&&Number.isFinite(c[1])&&Math.abs(c[0])<=180&&Math.abs(c[1])<=90}

export function distance(a,b){const r=Math.PI/180,h=Math.sin((b[1]-a[1])*r/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((b[0]-a[0])*r/2)**2;return 12742*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))))}

export function buildDay(date,visits=[],trips=[]){
 const b=dayBounds(date);if(!b)return null;const {start,end}=b;
 const inDay=t=>Number.isFinite(t)&&t>=start&&t<end;
 const selected=visits.filter(v=>inDay(v.timestamp)&&valid(v.coordinates)).sort((a,b)=>a.timestamp-b.timestamp);
 const stops=selected.map((v,i)=>({id:'v'+i,type:'visit',timestamp:v.timestamp,end:Math.min(end,v.timestamp+Math.max(0,Number(v.durationMinutes)||0)*60),coordinates:v.coordinates,name:v.placeName||v.address?.split(',')[0]||v.semanticType||'Recorded location',minutes:Number.isFinite(v.durationMinutes)?Math.max(0,v.durationMinutes):null}));
 const routes=[];
 for(const trip of trips){if(!Array.isArray(trip.path))continue;const points=trip.path.filter(p=>inDay(p.timestamp)&&valid(p.coordinates)).sort((a,b)=>a.timestamp-b.timestamp).filter((p,i,a)=>!i||p.timestamp>a[i-1].timestamp);if(points.length<2)continue;
 const path=points.map(p=>p.coordinates);routes.push({id:'t'+routes.length,type:'trip',name:trip.activityType?String(trip.activityType).replace(/_/g,' ').toLowerCase():'Recorded movement',timestamp:points[0].timestamp,end:points.at(-1).timestamp,coordinates:path[0],path,timestamps:points.map(p=>(p.timestamp-start)/86400*10000),km:path.slice(1).reduce((s,p,i)=>s+distance(path[i],p),0)});}
 let last=start,seconds=0;for(const v of stops){seconds+=Math.max(0,v.end-Math.max(last,v.timestamp));last=Math.max(last,v.end)}
 return {start,end,date,visits:selected,stops,routes,events:[...stops,...routes].sort((a,b)=>a.timestamp-b.timestamp),visitMinutes:Math.round(seconds/60),visitKm:selected.slice(1).reduce((s,v,i)=>s+distance(selected[i].coordinates,v.coordinates),0)};
}

export function currentEvent(model,progress){if(!model)return null;const t=model.start+Math.min(86399,Math.max(0,progress*86400));return model.events.findLast(e=>e.timestamp<=t&&e.end>t)||model.events.findLast(e=>Math.abs(e.timestamp-t)<1)||null}

export function dayCamera(model){if(!model)return null;const coords=[...model.visits.map(v=>v.coordinates),...model.routes.flatMap(t=>t.path)];if(!coords.length)return null;const anchor=coords[0][0];let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;for(const p of coords){const x=anchor+((p[0]-anchor+540)%360)-180;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);}const latitude=(y0+y1)/2,extent=Math.max(x1-x0,(y1-y0)/Math.max(.15,Math.cos(latitude*Math.PI/180)),.001);return {longitude:((x0+x1)/2+540)%360-180,latitude,zoom:Math.max(0,Math.min(14,Math.log2(360/extent)-1.5)),pitch:0,bearing:0}}
