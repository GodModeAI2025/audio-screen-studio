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
options.transportProbe=(t,role)=>{
  t.on('dtlsstatechange',s=>{if(s==='connected')setTimeout(async()=>{
    if(t.closed)return
    const [stats]=await t.getStats().catch(()=>[])
    if(!stats)return
    console.log(role,t.appData.direction,'RTP',stats.rtpBytesSent,stats.rtpBytesReceived,stats.iceSelectedTuple?.localAddress?.includes(':')?'IPv6':'IPv4')
  },3200).unref()})
}
const refused=[]
options.onRefusal=(op,code)=>{console.log('Studio-Dienst lehnt Kommando ab',op,code);refused.push(op)}
let server=await serve(options)
options.port=Number(new URL(server.url).port)
const root=join(project,'local')
console.log('Testordner:',root)
const browser=await chromium.launch({executablePath:process.env.CHROME})
const page=await browser.newPage({viewport:{width:390,height:844}})
await syntheticDevices(page)
const env={...process.env,STUDIO_TEST_ROOT:root,TEST_SERVICE:server.url,TEST_KEY:options.hostKey}
const early=process.argv.includes('--early'),crash=process.argv.includes('--crash')||early
let child,exit,session=''
function launch(restore){
  const switches=['--studio-test','--studio-call-test']
  if(early)switches.push('--studio-early-test')
  if(crash&&!restore)switches.push('--studio-crash-test')
  child=spawn(join(app,'Contents/MacOS/AufnahmeStudio'),switches,{env:restore?{...env,TEST_RESTORE_KEY:session}:env,stdio:['ignore','inherit','inherit','pipe']})
  child.stdio[3].on('data',d=>{session+=d.toString()})
  exit=new Promise(r=>child.on('exit',(code,signal)=>r({code,signal})))
}
launch(false)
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
  await page.waitForSelector('#room:visible')
  await page.waitForSelector('#stop:visible')
  const receiving=()=>page.waitForFunction(()=>['audio','video'].every(tag=>[...document.querySelectorAll('#grid '+tag)].some(e=>e.currentTime>0.15&&(tag==='audio'||e.videoWidth>0))))
  if(!early){
  await receiving()
  await page.getByText('Start aus dem Mac-Studio',{exact:false}).first().waitFor()
  assert.equal(await page.textContent('#brand'),'Klangbild')
  assert.equal(await page.isVisible('#production'),false)
  assert.equal((await page.textContent('body')).includes('Nur beim Host sichtbares Manuskript.'),false)
  await page.fill('#text','Hallo aus dem Browser')
  await page.click('#send button')
  await page.click('#share')
  await wait('broadcast')
  await delay(2400)
  await page.click('#share')
  const arrived=server.store.list('SELECT DISTINCT member FROM chunks')
  assert.equal(arrived.length,2,'Beide Geräte sollen bereits während der Aufnahme hochladen.')
  }else await wait('early')
  if(crash){
    assert.equal(session.length,43)
    if(!early){
      await server.close();server=null
      await delay(3100)
    }
    const { DatabaseSync }=await import('node:sqlite')
    child.kill('SIGKILL')
    assert.equal((await exit).signal,'SIGKILL')
    const db=new DatabaseSync(join(root,'aufnahmen.sqlite'),{readOnly:true})
    const fragments=db.prepare('SELECT member,track,seq,sha FROM parts WHERE sent=0').all()
    db.close()
    if(early){
      assert.equal(fragments.length,0)
      await delay(3100)
      assert.equal(server.store.one('SELECT count(DISTINCT member) n FROM chunks').n,1)
    }else{
      assert.ok(fragments.length>0)
      server=await serve(options)
    }
    launch(true)
    await wait('success',42000)
    for(const f of fragments)assert.equal(server.store.one('SELECT count(*) n FROM chunks WHERE member=? AND track=? AND seq=? AND sha=?',f.member,f.track,f.seq,f.sha).n,1)
    if(early)console.log('SIGKILL vor dem ersten Host-Abschnitt. Kein Host-Medium als vollständig gemeldet.')
    else console.log('SIGKILL im laufenden Gespräch. Nach dem Neustart',fragments.length,'offene Abschnitte genau einmal empfangen.')
  }else if(seconds>0){
    await server.close();server=null
    const began=performance.now()
    await delay(seconds*1000+25)
    server=await serve(options)
    console.log('Offline ms',Math.round(performance.now()-began))
    await receiving()
  }
  if(!crash){await delay(1750);writeFileSync(join(root,'finish'),'ok')}
  await page.waitForFunction(()=>document.getElementById('saved').textContent==='Empfang bestätigt',null,{timeout:60000})
  await wait('success',80000)
  const result=await Promise.race([exit,delay(8000,'timeout',{ref:false})])
  assert.deepEqual(result,{code:0,signal:null})
  const base=join(root,'Studios'),files=readdirSync(base,{recursive:true})
  const record=files.find(x=>x.endsWith('Spuren.json'))
  const album=JSON.parse(readFileSync(join(base,record),'utf8'))
  assert.equal(album.tracks.length,early?2:5)
  if(early)assert(album.tracks.every(t=>t.name==='Kira'))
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
  assert.equal(server.store.list('SELECT * FROM participants WHERE complete=1 AND interrupted=0').length,crash?1:2)
  if(crash){
    assert.match(album.note,/beendet|unterbrochen/i)
    assert.equal(server.store.list('SELECT * FROM participants WHERE complete=1 AND interrupted=1').length,1)
  }
  assert.deepEqual(refused,[])
  console.log(early?'PASS Unterbrechung vor dem ersten Host-Abschnitt. Beide Gastspuren im Projekt.':crash?'PASS Wiederanlauf, Teilaufnahme erkannt und fünf Spuren im Host-Projekt gesichert':'PASS Mac als Host mit Browsergast, Chat, fünf Spuren wieder geöffnet und in AVFoundation abspielbar')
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
