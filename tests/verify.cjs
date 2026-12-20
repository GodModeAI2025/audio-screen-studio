// Playwright. Isolierte Browserkontexte, ausschließlich synthetische Daten.
const assert=require('node:assert/strict'),pw=require('playwright'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{pathToFileURL}=require('node:url')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'offline-test-')),src=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8'),file=path.join(dir,'index.html'),url=pathToFileURL(file).href
const errors=[],requests=[]
const hooks='renderWorkspace,state'
const cut=src.lastIndexOf('})();',src.indexOf('// Native Schaltflächen')-1)
assert.ok(cut>0)
fs.writeFileSync(file,src.slice(0,cut)+'\nwindow.testApi={'+hooks+'};\n'+src.slice(cut))
async function twoWindows(browser,localFile,source,action){
 for(const web of [false,true]){
  const context=await browser.newContext({viewport:{width:1280,height:940}})
  try{
   const target=web?'https://offline.invalid/example/index.html':localFile
   await context.route(/^https?:/,route=>route.request().url().split('?')[0]===target?route.fulfill({contentType:'text/html',body:source}):route.abort())
   const a=await context.newPage(),b=await context.newPage()
   for(const p of [a,b]){
    p.setDefaultTimeout(5800)
    p.on('dialog',d=>d.accept())
    await p.goto(target);await p.waitForTimeout(325)
   }
   const token='Synchronprobe841'
   const [menu,control]=await action(a,b,token)
   await b.bringToFront()
   await b.waitForFunction(t=>document.body.innerText.includes(t)||[...document.querySelectorAll('input,textarea')].some(e=>e.value===t),token)
   if(control==='#btnExpMd')await b.locator('[data-rec]').filter({hasText:token}).click()
   if(menu)await b.click(menu)
   const [file]=await Promise.all([b.waitForEvent('download'),b.click(control)])
   const data=fs.readFileSync(await file.path(),'utf8')
   assert.ok(data.includes(token),'Empfangener Inhalt fehlt im Export')
   if(control==='#io-exp')assert.doesNotMatch(data,/secretNote|secretIniBonus|SL-Detail/)
   console.log(web?'Gemeinsamer Testursprung OK':'Lokale Datei OK')
  }finally{await context.close()}
 }
}

const fileAction=async(a,b,token)=>{
  await a.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
   const context=new AudioContext(),osc=context.createOscillator(),dest=context.createMediaStreamDestination()
   osc.connect(dest);osc.start();return dest.stream
  }}}))
  const count=await a.locator('[data-rec]').count()
  await a.click('#btnRecAudio');await a.waitForSelector('#discard')
  await a.waitForTimeout(700);await a.click('#btnStopRec')
  await a.waitForFunction(n=>document.querySelectorAll('[data-rec]').length>n,count)
  await a.fill('#recTitleInput',token);await a.press('#recTitleInput','Tab')
  return [null,'#btnExpMd']
}
async function main(engine){
 const browser=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROMIUM_PATH}:{})
 async function page(profile='',context){
  const c=context||await browser.newContext({offline:engine==='chromium'&&profile!=='rtc',timezoneId:'Europe/Berlin'})
  await c.route(/^https?:/,r=>r.abort())
  const p=await c.newPage();p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(String(e)))
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())})
  p.on('dialog',d=>d.dismiss())
  if(['draft','chrome','both'].includes(profile))await p.addInitScript(mode=>{
    // Testdoubles für die beiden Plattformprofile, niemals in der Anwendung
    window.registered=[]
    if(mode!=='chrome')Object.defineProperty(window,'toolManager',{value:{registerTool:t=>registered.push(['draft',t])}})
    if(mode!=='draft')Object.defineProperty(document,'modelContext',{value:{registerTool:t=>registered.push(['chrome',t])}})
  },profile)
  await p.goto(url);await p.waitForTimeout(150)
  assert.ok(await p.evaluate(()=>!!window.testApi),errors.join('\n'))
  return p
 }
 try{
 await twoWindows(browser,url,src,fileAction)
 const p=await page(),click=s=>p.locator(s).click(),fill=(s,v)=>p.locator(s).fill(v),val=s=>p.inputValue(s),txt=s=>p.locator(s).textContent()
 assert.equal(await txt('#discard'),'Aufnahme verwerfen')
 for(const width of [320,390,768,1280]){
  await p.setViewportSize({width,height:860});await p.emulateMedia({colorScheme:width%3?'dark':'light'})
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Breite '+width)
 }
 await p.keyboard.press('Tab');assert.notEqual(await p.evaluate(()=>document.activeElement.tagName),'BODY')
 for(const profile of ['both','draft','chrome']){
  const t=await page(profile),results=await t.evaluate(async()=>{
    let data=[]
    for(const [kind,x] of registered){
      const schema=(kind==='draft'?x.naturalLanguageProperties:x).inputSchema
      data.push([kind,x.name,schema.type,await x.execute({json:'{"demo":1}'})])
    }
    return data
  })
  assert.equal(results.length,0)
  assert.equal(new Set(results.map(r=>r[1])).size,results.length)
  for(const [kind,name,type,result] of results){
   assert.equal(type,'object');assert.equal(kind,profile==='chrome'?'chrome':'draft')
   assert.ok(result&&Object.values(result).every(v=>['number','boolean'].includes(typeof v)),name)
  }
  await t.context().close()
 }
 await p.emulateMedia({colorScheme:'light'})
 assert.ok(await p.isHidden('#playerVideo'));assert.ok(await p.isVisible('#playerAudio'))
 await p.evaluate(()=>{window.streams=[];const synth=()=>{
   const a=new AudioContext(),o=a.createOscillator(),out=a.createMediaStreamDestination();o.connect(out);o.start();streams.push(out.stream);return out.stream}
   Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>synth(),getDisplayMedia:async()=>{const c=document.createElement('canvas'),ctx=c.getContext('2d');setInterval(()=>ctx.fillRect(0,0,10,10),40);const v=c.captureStream(10);streams.push(v);return v}}})
 })
 const chosen=await p.evaluate(()=>MediaRecorder.isTypeSupported('audio/webm')?'webm':MediaRecorder.isTypeSupported('audio/mp4')?'mp4':'')
 await p.selectOption('#container','ogg');await click('#btnRecScreen')
 assert.equal(await p.evaluate(()=>streams.length),0)
 await p.selectOption('#container',chosen)
 await click('#btnRecAudio');await p.waitForSelector('#discard')
 p.removeAllListeners('dialog');p.on('dialog',d=>d.accept(d.type()==='prompt'?'Testkapitel':undefined))
 await click('#discard');await p.waitForSelector('#discard',{state:'hidden'})
 for(const width of [320,390,1366]){
   await p.setViewportSize({width,height:820})
   await p.waitForFunction(()=>{const c=document.querySelector('#vizCanvas');return c.width===Math.round(c.clientWidth*devicePixelRatio)})
   assert.match(await txt('#waveStatus'),/Bereit/)
 }
 assert.equal(await p.evaluate(()=>testApi.state.recordings.length),1)
 await p.selectOption('#container','')
 for(const [button,player] of [['#btnRecAudio','#playerAudio'],['#btnRecScreen','#playerVideo']]){
   const count=await p.evaluate(()=>testApi.state.recordings.length)
   await click(button);await p.waitForSelector('#discard');await p.waitForTimeout(600)
   await click('#btnPauseRec');await p.waitForFunction(()=>document.querySelector('#waveStatus').textContent.includes('pausiert'));await click('#btnPauseRec');await p.waitForTimeout(400)
   if(player==='#playerVideo')await p.evaluate(()=>streams.at(-1).getVideoTracks()[0].dispatchEvent(new Event('ended')))
   else await click('#btnStopRec')
   await p.waitForFunction(n=>testApi.state.recordings.length>n,count)
   assert.ok(await p.evaluate(()=>streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))))
   await p.waitForSelector(player);await p.locator(player).evaluate(el=>el.play());await p.waitForTimeout(160)
   assert.ok(await p.locator(player).evaluate(el=>!el.error&&el.currentTime>0))
 }
 await click('#btnAddChapter')
 await fill('#newSegText','Testtext');await click('#btnAddSeg')
 await p.waitForTimeout(230)
 const previous=await p.evaluate(()=>testApi.state.recordings[0].duration)
 await p.evaluate(()=>navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')})
 await click('#btnRecAudio');assert.ok(await p.isEnabled('#btnRecAudio'))
 await p.check('#includeMic');await click('#btnRecScreen')
 await p.waitForFunction(()=>streams.at(-1).getTracks().every(t=>t.readyState==='ended'))
 await p.reload();await p.waitForFunction(()=>testApi.state.recordings.length>=3)
 for(const [idx,key] of [[1,'Enter'],[0,'Space']]){
  const item=p.locator('[data-rec]').nth(idx)
  assert.match(await item.ariaSnapshot(),/button .*Aufnahme öffnen/)
  const id=await item.getAttribute('data-rec')
  await item.press(key)
  await p.waitForFunction(id=>testApi.state.selectedId===id,id)
  assert.ok(await item.evaluate(el=>el===document.activeElement))
 }
 assert.deepEqual(await p.evaluate(()=>{const r=testApi.state.recordings[0];return [r.duration,r.chapters.at(-1).label,r.transcript.at(-1).text,r.transcript.at(-1).end<=r.duration]}),[previous,'Testkapitel','Testtext',true])
 const mediaDownload=p.waitForEvent('download')
 await p.getByRole('button',{name:'Originalaufnahme herunterladen'}).press('Enter')
 const mediaFile=await mediaDownload
 assert.equal(fs.statSync(await mediaFile.path()).size,await p.evaluate(()=>testApi.state.recordings.find(r=>r.id===testApi.state.selectedId).blob.size))
 for(const id of ['Srt','Vtt','Md']){const d=p.waitForEvent('download');await click('#btnExp'+id);assert.ok((await d).suggestedFilename().endsWith('.'+id.toLowerCase()));const data=fs.readFileSync(await (await d).path(),'utf8');assert.match(data,/Testtext/);if(id==='Md')assert.match(data,/Testkapitel/)}
 const a=await page(),b=await page('',a.context())
 const stamp=async t=>t.evaluate(async()=>{
  const rec=testApi.state.recordings[0]
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',await rec.blob.arrayBuffer()))]
 })
 const blob=await stamp(a)
 const input=async(t,selector,value)=>{await t.fill(selector,value);await t.keyboard.press('Tab')}
 await input(a,'#recTitleInput','Exportprobe');await a.waitForTimeout(300)
 await b.fill('#newSegText','Ergänzung');await b.click('#btnAddSeg');await b.waitForTimeout(300)
 await a.reload();await a.waitForFunction(()=>testApi.state.recordings[0]?.transcript.some(s=>s.text==='Ergänzung'))
 assert.equal(await a.inputValue('#recTitleInput'),'Exportprobe')
 await a.locator('[data-seg-edit]').first().fill('Zeile A')
 await b.locator('[data-seg-edit]').last().fill('Zeile B')
 await Promise.all([a.keyboard.press('Tab'),b.keyboard.press('Tab')]);await a.waitForTimeout(350)
 b.removeAllListeners('dialog');b.on('dialog',d=>d.accept('Zweites Kapitel'))
 await b.click('#btnAddChapter');await b.waitForTimeout(300)
 await a.reload();await b.reload()
 for(const t of [a,b])await t.waitForFunction(()=>{
   const r=testApi.state.recordings[0]
   return r?.transcript.some(s=>s.text==='Zeile A')&&r.transcript.some(s=>s.text==='Zeile B')&&r.chapters.some(c=>c.label==='Zweites Kapitel')
 })
 await a.fill('#recTitleInput','Stand A');await b.fill('#recTitleInput','Stand B')
 await Promise.all([a.keyboard.press('Tab'),b.keyboard.press('Tab')]);await a.waitForTimeout(500)
 await a.reload()
 await a.locator('[data-resolve=title]').filter({hasText:'Stand A'}).click();await a.waitForTimeout(350)
 await b.reload();await b.waitForFunction(()=>testApi.state.recordings[0]?.title==='Stand A')
 assert.equal(await b.locator('[data-resolve=title]').count(),0)
 assert.match(await b.locator('#metadataHistory').textContent(),/Stand B/)
 assert.deepEqual(await stamp(b),blob)
 await a.context().close()
 {
  const screen=await page()
  await screen.setViewportSize({width:320,height:800})
  await screen.evaluate(()=>{
   const rec=testApi.state.recordings[0]
   rec.transcript=[2.1,2.7].map((start,i)=>({start,text:'Beispiel',id:String(i)}))
   testApi.renderWorkspace()
  })
  await screen.waitForFunction(()=>document.querySelector('#playerAudio').readyState>0)
  for(const [i,t] of [2.7,2.1].entries()){
   const target=screen.getByRole('button',{name:'00:02 · Wiedergabe ab Zeile '+(2-i)+' starten',exact:true})
   assert.equal(await target.count(),1)
   await target.press('Enter')
   const actual=await screen.evaluate(()=>{const el=document.querySelector('#playerAudio');el.pause();return el.currentTime})
   assert.ok(Math.abs(actual-t)<0.3,String(actual))
  }
  const remove=screen.getByRole('button',{name:'Ausgewählte Aufnahme löschen',exact:true})
  await remove.click()
  assert.equal(await screen.locator('[data-rec]').count(),1)
  screen.removeAllListeners('dialog')
  screen.on('dialog',d=>d.accept())
  await remove.click()
  await screen.waitForSelector('#workspaceCard',{state:'hidden'})
  assert.equal(await screen.locator('[data-rec]').count(),0)
  assert.ok(await screen.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await screen.context().close()
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
 console.log(engine,'OK')
 }finally{await browser.close()}
}
;(async()=>{try{for(const engine of (process.argv.slice(2).length?process.argv.slice(2):['chromium','webkit']))await main(engine)}finally{fs.rmSync(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1})
