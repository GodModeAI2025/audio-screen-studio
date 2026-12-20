// Launch the real Debug application against a temporary service. Synthetic
// tracks only. The invite is passed through a private, short-lived file.
import {spawn,execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {serve} from '../../studio-service/main.mjs'
import {secret,digest} from '../../studio-service/store.mjs'
import {syntheticDevices} from '../../studio-service/test/media.mjs'

const require=createRequire(import.meta.url),{chromium}=require('playwright')
const app=resolve(process.argv[2]),seconds=Number(process.argv[3]||0)
assert.ok(existsSync(join(app,'Contents/MacOS/AufnahmeStudio.debug.dylib')))
const project=mkdtempSync(join(process.argv[4]||tmpdir(),'studio-native-'))
const options={hostKey:secret(),dir:join(project,'service'),flags:['editor','planner','screen']}
let server=await serve(options)
options.port=Number(new URL(server.url).port)
const root=join(project,'local')
console.log('Testordner:',root)
const browser=await chromium.launch({executablePath:process.env.CHROME})
const page=await browser.newPage({viewport:{width:390,height:844}})
await syntheticDevices(page)
const env={...process.env,STUDIO_TEST_ROOT:root,TEST_SERVICE:server.url,TEST_KEY:options.hostKey}
const child=spawn(join(app,'Contents/MacOS/AufnahmeStudio'),['--studio-test','--studio-call-test'],{env,stdio:['ignore','inherit','inherit']})
const exit=new Promise(r=>child.on('exit',(code,signal)=>r({code,signal})))
async function wait(name,timeout=25000){
  for(let i=0;i<timeout/50;i++){
    if(existsSync(join(root,name)))return
    if(child.exitCode!==null||child.signalCode)break
    await delay(50)
  }
  throw Error('Ausstehend '+name+' '+(existsSync(join(root,'failure'))?readFileSync(join(root,'failure'),'utf8'):''))
}
page.setDefaultTimeout(18000)
try{
  await wait('invite.url')
  const link=readFileSync(join(root,'invite.url'),'utf8')
  rmSync(join(root,'invite.url'))
  assert.equal(new URL(link).origin,server.url)
  try{await page.goto(link)}catch{throw Error('Fehler beim Öffnen der Einladung.')}
  await page.fill('#name','Kira')
  await page.click('#check')
  await page.check('#consent')
  await page.click('#join')
  await page.waitForSelector('#stop:visible')
  const receiving=()=>page.waitForFunction(()=>['audio','video'].every(tag=>[...document.querySelectorAll('#grid '+tag)].some(e=>e.currentTime>0.15&&(tag==='audio'||e.videoWidth>0))))
  await receiving()
  await page.getByText('Start aus dem Mac-Studio',{exact:false}).first().waitFor()
  await page.fill('#text','Hallo aus dem Browser')
  await page.click('#send button')
  await page.click('#share')
  await wait('broadcast')
  await delay(2400)
  await page.click('#share')
  const arrived=server.store.list('SELECT DISTINCT member FROM chunks')
  assert.equal(arrived.length,2,'Beide Geräte sollen bereits während der Aufnahme hochladen.')
  if(seconds>0){
    await server.close();server=null
    const began=performance.now()
    await delay(seconds*1000+25)
    server=await serve(options)
    console.log('Offline ms',Math.round(performance.now()-began))
    await receiving()
  }
  await delay(1750)
  writeFileSync(join(root,'finish'),'ok')
  await page.waitForFunction(()=>document.getElementById('saved').textContent==='Empfang bestätigt',null,{timeout:60000})
  await wait('success',80000)
  const result=await Promise.race([exit,delay(8000,'timeout',{ref:false})])
  assert.deepEqual(result,{code:0,signal:null})
  const base=join(root,'Studios'),files=readdirSync(base,{recursive:true})
  const record=files.find(x=>x.endsWith('Spuren.json'))
  const album=JSON.parse(readFileSync(join(base,record),'utf8'))
  assert.equal(album.tracks.length,5)
  for(const t of album.tracks){
    const path=join(base,record,'..',t.file)
    const chunks=server.store.list('SELECT * FROM chunks WHERE member=? AND track=? ORDER BY seq',t.member,t.lane)
    for(const c of chunks)assert.equal(c.sha,digest(c.data))
    if(t.name==='Kira')assert.equal(digest(readFileSync(path)),digest(Buffer.concat(chunks.map(x=>x.data))))
    const frames=Number(execFileSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=nb_read_frames','-of','csv=p=0',path]))
    assert.ok(frames>0)
    if(t.lane!=='screen')assert.ok(t.durationUs>seconds*1e6)
    console.log(t.name,t.lane,chunks.length,'Abschnitte',frames,'dekodierte Frames',t.durationUs/1e6,'s')
  }
  assert.equal(server.store.list('SELECT * FROM participants WHERE complete=1 AND interrupted=0').length,2)
  console.log('PASS Mac als Host mit Browsergast, Chat, fünf Spuren wieder geöffnet und in AVFoundation abspielbar')
} catch(error){
  if(page.url().startsWith("http"))console.log(await page.evaluate(()=>({
    status:document.querySelector('#status')?.textContent,
    error:document.querySelector('#error')?.textContent,
    media:[...document.querySelectorAll('#grid audio,#grid video')].map(e=>[e.dataset.track,e.currentTime,e.readyState])
  })))
  throw error
}finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM')
  await browser.close()
  if(server)await server.close()
  rmSync(options.dir,{recursive:true,force:true})
  rmSync(join(root,'invite.url'),{force:true})
}
