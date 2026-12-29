// Integration tests for the built app with a deterministic basemap.
// Each named scenario runs independently, so CI reports the failing component.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const {chromium}=await import(process.env.ATLAS_PLAYWRIGHT_MODULE?pathToFileURL(process.env.ATLAS_PLAYWRIGHT_MODULE).href:'playwright')
const scenario=process.argv[2]||'desktop'
const base=process.env.ATLAS_TEST_URL||'http://127.0.0.1:4173'
const executablePath=process.env.ATLAS_CHROME_PATH
const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{}),args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const mobile=scenario==='mobile'
 const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},reducedMotion:mobile||scenario==='navigation'?'reduce':'no-preference'})
 const errors=[]
 page.setDefaultTimeout(45000)
 page.on('pageerror',error=>errors.push(error.message))
 await page.route('**://basemaps.cartocdn.com/**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#101923'}}]})}))
 const button=name=>page.getByRole('button',{name,exact:true})
 const date=()=>page.getByLabel('Replay date (UTC)',{exact:true})
 const slider=()=>page.getByRole('slider',{name:'Replay time',exact:true})
 const clock=()=>page.locator('.daily-clock').textContent().then(s=>{const [h,m]=s.split(':').map(Number);return h*60+m})
 const progress=()=>slider().inputValue().then(Number)
 const visible=locator=>locator.waitFor({state:'visible',timeout:45000})
 async function goto(day,mode='cinematic'){
  await page.goto(base+'/?day='+day+'&mode='+mode,{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:'A day in the life',exact:true}).waitFor({timeout:90000})
  assert.equal(await date().inputValue(),day)
  await visible(page.locator('.map-container canvas').first())
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.map-container canvas')).some(canvas=>{try{return !!canvas.getContext('webgl2')}catch{return false}}),{},{timeout:45000})
 }
 async function checkLayout(){
  const p=await page.locator('.daily-panel').boundingBox(),d=await page.locator('.daily-dock').boundingBox(),h=await page.locator('.daily-heading').boundingBox()
  assert.ok(p&&d&&h,'daily overlays visible')
  const overlap=(a,b)=>a.x+a.width>b.x+1&&b.x+b.width>a.x+1&&a.y+a.height>b.y+1&&b.y+b.height>a.y+1
  assert.ok(!overlap(p,d),'panel and dock must not overlap')
  assert.ok(!overlap(h,d)&&!overlap(h,p),'heading cannot overlap other controls')
  const vp=page.viewportSize()
  for(const box of [p,d,h])assert.ok(box.x>=-1&&box.y>=-1&&box.x+box.width<=vp.width+1&&box.y+box.height<=vp.height+1,'daily controls inside viewport')
 }
 if(scenario==='desktop'){
  await goto('2025-09-06')
  assert.equal(await button('Cinematic').getAttribute('aria-pressed'),'true')
  await visible(button('Pause'))
  await visible(button('Follow route'))
  await page.waitForFunction(()=>Number(document.querySelector('.daily-scrub').value)>.01,{},{timeout:45000})
  await button('Pause').click()
  const paused=await progress()
  await page.waitForTimeout(400)
  assert.equal(await progress(),paused,'paused clock remains stable')
  const timestamp=await clock()
  await button('Chronological').click()
  assert.equal(await button('Chronological').getAttribute('aria-pressed'),'true')
  assert.ok(Math.abs(await clock()-timestamp)<=1,'mode switch preserves recorded time')
  assert.equal(new URL(page.url()).searchParams.get('mode'),'chronological')
  await button('Cinematic').click()
  assert.ok(Math.abs(await clock()-timestamp)<=1,'switching back preserves recorded time')
  await button('Fit day').click()
  await visible(button('Follow route'))
  await button('Follow route').click()
  await visible(button('Following'))
  await checkLayout()
 }else if(scenario==='transport'){
  await goto('2025-08-31')
  await visible(button('Pause'))
  await page.getByLabel('Playback speed',{exact:true}).selectOption('2')
  await button('Restart replay').click()
  await visible(button('Pause'))
  await slider().focus()
  await slider().press('End')
  await visible(button('Play'))
  await page.waitForFunction(()=>Number(document.querySelector('.daily-scrub').value)>.99,{},{timeout:45000})
  await button('Play').click()
  await page.waitForFunction(()=>Number(document.querySelector('.daily-scrub').value)<.8,{},{timeout:45000})
  await button('Pause').click()
  await visible(button('Play'))
 }else if(scenario==='navigation'){
  await goto('2025-09-06')
  await date().fill('2025-10-29')
  await page.waitForURL(url=>url.searchParams.get('day')==='2025-10-29')
  assert.equal(await date().inputValue(),'2025-10-29')
  await button('Next day').click()
  assert.equal(await date().inputValue(),'2025-10-30')
  await button('Previous day').click()
  assert.equal(await date().inputValue(),'2025-10-29')
  await goto('2025-12-24','chronological')
  assert.equal(await button('Chronological').getAttribute('aria-pressed'),'true')
  assert.match(await page.locator('.daily-metrics').innerText(),/0\s+Recorded routes/)
  await button('← Lifetime atlas').click()
  await visible(button('Day in the life'))
  assert.equal(new URL(page.url()).searchParams.has('day'),false)
 }else if(scenario==='mobile'){
  await goto('2025-12-02')
  await visible(button('Play'))
  const toggle=page.getByRole('button',{name:/Show itinerary/})
  await visible(toggle)
  await checkLayout()
  await toggle.click()
  await visible(page.getByRole('button',{name:/Hide itinerary/}))
  await checkLayout()
  await button('Chronological').click()
  await checkLayout()
 }else throw Error('Unknown scenario')
 assert.deepEqual(errors,[],'uncaught browser exceptions')
 console.log('PASS '+scenario)
}finally{await browser.close()}
