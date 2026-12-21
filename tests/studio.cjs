// Real browser media and downloads. All sound and video sources are synthetic.
// The normal run uses the in-memory PeerServer adapter, with real WebRTC.
const {setup,admit,waitReady,participant,errors,download,inspectQr,base,output}=require('./podcast.cjs')
const {chromium,webkit}=require("playwright")
const assert=require("node:assert/strict")
const path=require("node:path"),fs=require("node:fs"),{execFileSync}=require("node:child_process")
const args=process.argv.slice(2)
const live=args.includes("--live"),time=Number(process.env.OFFLINE_SECONDS||0)
async function pictures(p,n){
  await p.evaluate(n=>{
    const md=navigator.mediaDevices,old=md.getUserMedia.bind(md)
    const connect=AudioNode.prototype.connect
    window.liveMeters=[]
    AudioNode.prototype.connect=function(destination){
      if(this instanceof GainNode&&destination===this.context.destination){
        const meter=this.context.createAnalyser()
        meter.fftSize=4096
        connect.call(this,meter);liveMeters.push(meter)
      }
      return connect.apply(this,arguments)
    }
    const inputs=[['audioinput','Mikrofon 1','synthetic'],['audioinput','Mikrofon 2','zweites'],['videoinput','Kamera 1','bild1'],['videoinput','Kamera 2','bild2']]
    md.enumerateDevices=async()=>inputs.map(([kind,label,deviceId])=>({kind,label,deviceId}))
    window.pictures=[]
    function stream(type){
      const canvas=document.createElement("canvas"),x=canvas.getContext("2d")
      canvas.width=480;canvas.height=270
      const color=type==="screen"?"#18c030":["#cb2a0a","#1144da","#d8ab15","#713cb8"][n]
      const frame=()=>{
        x.fillStyle=color;x.fillRect(0,0,480,270)
        x.fillStyle="#fff";x.fillRect(60+(performance.now()/6)%290,90,35,45)
      }
      frame()
      const s=canvas.captureStream(20)
      const id=setInterval(()=>s.getVideoTracks()[0].readyState==="live"?frame():clearInterval(id),50)
      window.pictures.push(s)
      return s
    }
    md.getUserMedia=async opts=>opts.video?stream("cam"):old(opts)
    md.getDisplayMedia=async()=>stream("screen")
    const send=WebSocket.prototype.send
    window.dropped=0
    WebSocket.prototype.send=function(data){
      if(window.offline){dropped++;return}
      return send.apply(this,arguments)
    }
  },n)
}
async function inspect(p){
 return p.evaluate(async()=>{
    function read(r){return new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
    const db=await read(indexedDB.open("aufnahmestudio-podcast"))
    try{
      const data=await read(db.transaction("shots").objectStore("shots").getAll())
      const videos=[]
      for(const m of data){
        const range=IDBKeyRange.bound([m.pid,m.track,m.slot],[m.pid,m.track,m.slot,[]])
        const parts=await read(db.transaction("shot-parts").objectStore("shot-parts").getAll(range))
        const b=await new Blob(parts).arrayBuffer()
        const sum=await crypto.subtle.digest("SHA-256",b)
        const sha=Array.from(new Uint8Array(sum),x=>x.toString(16).padStart(2,'0')).join('')
        videos.push({name:m.kind,sha,parts:parts.length,bytes:b.byteLength,done:!!m.done,partial:!!m.partial})
      }
      const blocks=await read(db.transaction("blocks").objectStore("blocks").count())
      return {blocks,videos}
    }finally{db.close()}
 })
}
async function screenshot(p,name){
  await p.screenshot({path:path.join(output,name+".png"),fullPage:true,animations:"disabled",mask:[p.locator("#podInvite"),p.locator("#podCode")]})
}
async function see(p,selector,color){
 const rgba=await p.waitForFunction(([selector,color])=>{
   const media=document.querySelector(selector)?.querySelector("video,img")
   if(!media||!(media.videoWidth||media.naturalWidth))return false
   const c=document.createElement("canvas"),x=c.getContext("2d")
   c.width=60;c.height=34
   x.drawImage(media,0,0,60,34)
   const a=Array.from(x.getImageData(3,3,1,1).data)
   return a[color]>130&&a[(color+1)%3]<105?a:false
 },[selector,color],{timeout:21000})
 console.log("Bild",selector,await rgba.jsonValue());await rgba.dispose()
}
async function hearing(p,expected){
  const hz=await p.waitForFunction(expected=>{
    for(const meter of liveMeters){
      const db=new Float32Array(meter.frequencyBinCount)
      meter.getFloatFrequencyData(db)
      let max=-Infinity,idx=0
      for(let i=0;i<db.length;i++)if(db[i]>max){max=db[i];idx=i}
      const hz=idx*meter.context.sampleRate/meter.fftSize
      if(max>-52&&Math.abs(hz-expected)<20)return {hz,max}
    }
    return false
  },expected,{timeout:13000})
  console.log("Kontrollton am Ausgang",expected,await hz.jsonValue());await hz.dispose()
}
async function proof(p){
 const before=await p.evaluate(()=>[mics.length,pictures.length])
 await p.click("#podProbe")
 await p.waitForFunction(()=>/bestätigt|bereit|erreichbar|verfügbar|nicht erreicht/i.test(document.getElementById("podProbeResult").textContent),null,{timeout:20000})
 const text=await p.innerText("#podProbeResult")
 console.log("Prüfung",text)
 assert.match(text,/bestätigt|steht offen|geöffnet|ist offen|ist (?:über das Relay )?erreichbar/)
 assert.deepEqual(await p.evaluate(()=>[mics.length,pictures.length]),before)
}
async function disconnect(p){
  await p.evaluate(()=>{
    window.offline=true
    for(const c of connections)c.close()
  })
}
async function reconnect(p){
  await p.evaluate(()=>window.offline=false)
  await p.waitForFunction(()=>connections.at(-1)?.connectionState==="connected",null,{timeout:45000})
}
async function tele(p){
  await p.click("#podShowPrompter")
  await p.fill("#podScript","Nur mein Skript 8710\n".repeat(80))
  await p.click("#podFloat")
  assert.equal(await p.getAttribute("#podFloat","aria-pressed"),"true")
  await p.click("#podRoll")
  await p.waitForFunction(()=>document.querySelector("#podScript").scrollTop>2)
  await p.click("#podTop")
  assert.equal(await p.locator("#podScript").evaluate(x=>x.scrollTop),0)
  await p.click("#podHideTele")
}
async function run(){
 const c=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 const mixed=args.includes("--mixed")||args.includes("--webkit-host")
 const w=mixed?await webkit.launch():null
 const wh=args.includes("--webkit-host")
 let h,g
 try{
  h=await participant(wh?w:c,381,base+"#podcast",1280)
  g=await participant(mixed&&!wh?w:c,611,base+"#podcast",390)
  await pictures(h,0);await pictures(g,1)
  await h.fill("#podTitle","Studio 42")
  await h.click("#podVision summary")
  await h.selectOption("#podQuality","480")
  await h.fill("#podShowName","Frühstücksrunde")
  await h.selectOption("#podAccent","meer")
  await h.click("#podPresetSave")
  await h.click("#podCameraCheck")
  await h.waitForFunction(()=>document.getElementById("podTestVideo").videoWidth>0)
  await setup(h,"Stimme A")
  await h.waitForSelector("#podInvite:visible")
  assert.equal(await h.innerText("#podStudioLabel"),"Frühstücksrunde")
  const code=await h.innerText("#podKey")
  await g.click("#podJoinChoice");await g.fill("#podCode",code)
  await proof(g)
  assert.equal(await h.locator('[data-accept]').count(),0)
  await setup(g,"Stimme B",code)
  await h.waitForSelector('[data-accept]',{timeout:26000})
  assert.equal(await g.isVisible("#podScene"),false)
  assert.equal(await g.locator("#podPeople [data-ready=yes]").count(),0)
  await admit(h,g);await waitReady(h,2)
  await see(g,'#podStage [data-own=false]',0)
  await g.click("#podCamSwitch")
  await see(h,'#podStage [data-own=false]',2)
  for(const p of [h,g])await p.waitForSelector("#podStage [data-own=false] video",{timeout:9500})
  await Promise.all([hearing(h,611),hearing(g,381)])
  await h.click("#podDeviceOpen");await h.selectOption("#podMicLive","zweites")
  await h.waitForFunction(()=>mics.length===2&&mics[0].d.stream.getAudioTracks()[0].readyState==="ended")
  await h.click("#podDeviceOpen")
  await h.click("#podStage [data-own=false]")
  assert.equal(await h.inputValue("#podLayout"),"focus")
  await h.selectOption("#podLayout","grid")
  for(const p of [h,g])await p.click("#podShowChat")
  await g.fill("#podChatText","Beispiel <b>902</b>")
  await g.press("#podChatText","Enter")
  await h.waitForFunction(()=>document.getElementById("podMessages").textContent.includes("<b>902</b>"))
  assert.equal(await h.locator("#podMessages b").filter({hasText:"902"}).count(),0)
  assert.match((await download(h,"#podChatSave","Chat.txt")).toString(),/Beispiel <b>902<\/b>/)
  await h.click("#podStart");await g.waitForSelector("#podLocalStop:visible")
  await h.waitForTimeout(3600)
  await g.click("#podScreen");await see(h,"#podStage [data-screen=true]",1)
  await h.waitForTimeout(2200)
  await screenshot(g,"gast-aktiv");await screenshot(h,"studio-aktiv")
  const first=await inspect(h)
  assert.equal(first.videos.length,3,JSON.stringify(first))
  assert.ok(first.videos.every(x=>x.bytes>0&&!x.done))
  await tele(h)
  assert.doesNotMatch(await g.locator("body").innerText(),/Nur mein Skript/)
  if(time>0){
    const t=Date.now()
    const before=await inspect(g)
    await disconnect(g);await h.waitForFunction(()=>document.querySelector("#podPeople").textContent.includes("Getrennt"))
    await g.waitForTimeout(time*1000)
    const after=await inspect(g)
    console.log("Offline",Date.now()-t,"ms. Lokale Blöcke",before.blocks,after.blocks,"Video",before.videos.map(x=>x.bytes),after.videos.map(x=>x.bytes))
    assert.ok(after.blocks>before.blocks)
    assert.ok(after.videos.every((x,i)=>x.bytes>before.videos[i].bytes))
    assert.ok(await g.evaluate(()=>dropped>0))
    await reconnect(g);await see(h,"#podStage [data-screen=true]",1)
    await h.waitForTimeout(3000)
  }
  await g.click("#podScreen")
  await h.waitForSelector("#podStage [data-screen=true]",{state:"detached"})
  await h.waitForTimeout(900)
  await h.click("#podStop")
  await h.waitForSelector("#podEditNow:visible",{timeout:55000})
  await g.waitForSelector("#podDelivered:visible")
  const end=await inspect(h),guest=await inspect(g)
  console.log("Host",JSON.stringify(end),"Gast",JSON.stringify(guest))
  assert.equal(end.videos.length,3);assert.equal(guest.videos.length,2)
  assert.ok(end.videos.every(x=>x.done&&!x.partial))
  assert.ok(guest.videos.every(x=>end.videos.some(y=>y.sha===x.sha&&y.bytes===x.bytes)))
  for(const p of [h,g])assert.equal(await p.evaluate(()=>pictures.every(s=>s.getTracks().every(t=>t.readyState==="ended"))),true)
  await h.click("#podEditNow")
  await h.waitForSelector("#podClips section")
  assert.equal(await h.locator("#podClips section").count(),3)
  await h.locator("#podClips section").first().getByRole("button",{name:/^Ansehen/}).click()
  await h.waitForFunction(()=>document.querySelector("#podClips video")?.videoWidth>0)
  await download(h,"#podZip","studio.zip")
  execFileSync("python3",[path.join(__dirname,"check-studio.py"),path.join(output,"studio.zip"),String(time)],{stdio:"inherit"})
  await h.click("#podToCut")
  await h.waitForSelector("#cutDesk:visible")
  await h.waitForFunction(()=>document.querySelector("#cutTrack").length===2)
  assert.deepEqual((await h.locator("#cutTrack option").allTextContents()).map(s=>s.split(" · ").at(-1)).sort(),["Stimme A","Stimme B"])
  await screenshot(h,"studio-schnitt")
  await h.reload();if(await h.isVisible("#soloStudio"))await h.click("#podMode")
  await h.waitForSelector("#podLobby:visible")
  assert.equal(await h.inputValue("#podShowName"),"Frühstücksrunde")
  assert.deepEqual((await inspect(h)).videos,end.videos)
  assert.deepEqual(errors,[])
  console.log("OK",live?"öffentliche Vermittlung":"lokale Vermittlung",wh?"WebKit Host":mixed?"WebKit Gast":"Chromium")
 }catch(e){
   for(const [name,p] of [["host",h],["guest",g]])if(p&&!p.isClosed()){
    await screenshot(p,"problem-"+name).catch(()=>{})
    console.error(name,await p.evaluate(()=>["podError","podPhase","podConnectionHint","podTransfer","podSceneHint","podRoomInfo","podProbeResult"].map(id=>document.getElementById(id)?.textContent?.slice(0,125))))
   }
   throw e
 }finally{await c.close();await w?.close()}
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})
module.exports={pictures,hearing,inspect,screenshot,see,proof,disconnect,reconnect,tele}
