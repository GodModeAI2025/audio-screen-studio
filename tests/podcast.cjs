// Real RTCPeerConnections, rendered synthetic microphones, isolated browser storage.
// No microphone permission, local microphone, or live signalling service in the default run.
const assert = require("node:assert/strict")
const fs = require("node:fs"), path = require("node:path"), os = require("node:os")
const { pathToFileURL } = require("node:url")
const { chromium, webkit } = require("playwright")
const { execFileSync } = require("node:child_process")
const html = path.resolve(__dirname, "../index.html")
const web = "https://studio.invalid/audio-screen-studio/"
const source = fs.readFileSync(html)
const live = process.argv.includes("--live")
const file = process.argv.includes("--file")
const base = process.env.PODCAST_URL || (file ? pathToFileURL(html).href : web)
const output = process.env.PODCAST_OUTPUT || fs.mkdtempSync(path.join(os.tmpdir(),"podcast-"))
fs.mkdirSync(output,{recursive:true})
const sockets = new Map(), errors = []
function signalling(ws) {
  const id = new URL(ws.url()).searchParams.get("id")
  if (sockets.has(id)) { ws.send('{"type":"ID-TAKEN"}'); return }
  sockets.set(id, ws)
  ws.onClose(()=>{if(sockets.get(id)===ws)sockets.delete(id)})
  ws.onMessage(packet=>{
    const {type,dst,payload}=JSON.parse(packet)
    if(type==="HEARTBEAT")return
    assert.ok(["OFFER","ANSWER","CANDIDATE"].includes(type))
    assert.doesNotMatch(packet,/Teststimme|Folge Alpha|speaking|transcript|resume|privateKey|joinCode/i)
    sockets.get(dst)?.send(JSON.stringify({type,dst,src:id,payload}))
  })
  ws.send('{"type":"OPEN"}')
}
function fakeMic(freq) {
  window.mics = []
  const devices = {enumerateDevices:async()=>[{kind:'audioinput',label:"Studio Test",deviceId:"synthetic"}],
    getUserMedia:async opts=>{
      if(!opts.audio || opts.video)throw Error('audio only')
      const a = new AudioContext({sampleRate:48000})
      await a.resume()
      const o=a.createOscillator(),gain=a.createGain(),d=a.createMediaStreamDestination()
      gain.gain.value=.18;o.frequency.value=freq;o.connect(gain);gain.connect(d);o.start()
      window.mics.push({a,d,o})
      return d.stream
    }}
  Object.defineProperty(navigator,'mediaDevices',{value:devices,configurable:true})
  const Real=window.RTCPeerConnection
  window.connections=[]
  window.RTCPeerConnection=class extends Real{
    constructor(opts){super(opts);window.connections.push(this)}
  }
}
async function participant(browser, freq, url=base, width=1200) {
  const c=await browser.newContext({viewport:{width,height:900},hasTouch:width<600,acceptDownloads:true})
  await c.addInitScript(fakeMic,freq)
  if(!live)await c.routeWebSocket(/^wss:/,signalling)
  if(!process.env.PODCAST_URL) await c.route(/^https?:/,r=>r.request().url().split("#")[0]===web?
    r.fulfill({contentType:"text/html",body:source}):live&&/^https:\/\/euc1-1\.relay\.n0\.iroh\.link\/ping(?:\?|$)/.test(r.request().url())?
      r.continue():r.abort())
  const p=await c.newPage()
  p.setDefaultTimeout(10500)
  p.on("pageerror",err=>{errors.push(err.message);console.error(err.message)})
  p.on("dialog",d=>d.accept())
  const response=await p.goto(url)
  if(process.env.PODCAST_URL)assert.ok((await response.body()).equals(source),"Pages differs from the tested code")
  assert.equal(await p.evaluate(()=>mics.length+connections.length),0)
  return p
}
async function download(p,selector,filename) {
  // For a large ZIP use the browser's real FileSystemWritableFileStream
  // with an isolated OPFS target in place of an unattended native dialog.
  const stream=selector==="#podZip"&&process.argv.includes("--stream")
  if(stream)await p.evaluate(()=>{
    window.showSaveFilePicker=async({suggestedName})=>{
      const dir=await navigator.storage.getDirectory()
      window.saved=await dir.getFileHandle(suggestedName,{create:true})
      return window.saved
    }
  })
  if(stream){
    await p.click(selector)
    await p.waitForFunction(()=>document.querySelector("#podSaved").textContent.startsWith("Export erstellt")||!document.querySelector("#podError").hidden,null,{timeout:210000})
    assert.equal(await p.isVisible("#podError"),false,await p.innerText("#podError"))
    assert.ok(await p.evaluate(()=>!!window.saved),"use --full and PODCAST_EXTRA_SECONDS=600 with --stream")
  }
  const [d]=await Promise.all([p.waitForEvent('download',{timeout:120000}),stream?p.evaluate(async()=>{
    const link=document.createElement("a")
    link.href=URL.createObjectURL(await saved.getFile());link.download=saved.name;link.click()
  }):p.click(selector)])
  await d.saveAs(path.join(output,filename||d.suggestedFilename()))
  assert.equal(await d.failure(),null)
  if(selector!=="#podZip")return fs.readFileSync(await d.path())
}
async function setup(p,name,join) {
  if(await p.isVisible("#soloStudio"))await p.click("#podMode")
  await p.fill("#podName",name)
  if(join) {
    await p.click("#podJoinChoice")
    await p.fill("#podCode",join)
  }
  await p.click("#podMic")
  await p.waitForSelector("#podCheckReady:visible")
  assert.equal(await p.isEnabled("#podEnter"),false)
  await p.check("#podConsent")
  await p.click("#podEnter")
}
async function waitReady(host,n) {
  await host.waitForFunction(count=>document.querySelectorAll('#podPeople [data-ready="yes"]').length===count &&
    !document.getElementById('podStart').disabled,n,{timeout:35000})
}
async function admit(host,p) {
  await host.locator('[data-accept]').first().click({timeout:27000})
  await p.waitForSelector("#podMute:visible")
}
async function heads(p) {
  return p.evaluate(()=>Array.from(document.querySelectorAll('#podPeople [data-seat-state]'),s=>s.textContent))
}
async function inspectQr(p,link) {
  const {PNG}=require("pngjs")
  const jsQR=require("jsqr")
  const image=PNG.sync.read(Buffer.from((await p.locator('#podQR').evaluate(c=>c.toDataURL())).split(',')[1],'base64'))
  assert.equal(jsQR(new Uint8ClampedArray(image.data),image.width,image.height)?.data,link)
}
async function spectrum(p,frequencies) {
  return p.evaluate(async freqs=>{
    const pc=connections.find(c=>c.connectionState==="connected")
    const ctx=new AudioContext({sampleRate:48000})
    await ctx.resume()
    const source=ctx.createMediaStreamSource(new MediaStream([pc.getReceivers()[0].track]))
    const meter=ctx.createAnalyser()
    meter.fftSize=4096;meter.smoothingTimeConstant=0
    source.connect(meter)
    const samples=new Float32Array(meter.frequencyBinCount)
    const levels=freqs.map(()=>-130)
    for(let i=0;i<6;i++) {
      await new Promise(resolve=>setTimeout(resolve,130))
      meter.getFloatFrequencyData(samples)
      freqs.forEach((f,j)=>{
        const k=Math.round(f*4096/ctx.sampleRate)
        levels[j]=Math.max(levels[j],...samples.slice(k-1,k+2))
      })
    }
    await ctx.close()
    return levels.map(Math.round)
  },frequencies)
}
async function layout(page,view) {
  for(const [width,scheme] of [[320,"light"],[390,"dark"],[820,"light"],[1360,"dark"]]){
    await page.setViewportSize({width,height:900})
    await page.emulateMedia({colorScheme:scheme,reducedMotion:"reduce"})
    await page.waitForTimeout(150)
    const issues=await page.evaluate(()=>{
      const problem=[]
      if(document.documentElement.scrollWidth>innerWidth)problem.push("page overflows")
      for(const el of document.querySelectorAll('.pod button, .p-switch button, .pod input, .pod select')){
        if(!el.getClientRects().length)continue
        const rect=el.getBoundingClientRect()
        if(rect.width>innerWidth||rect.right>innerWidth+1||rect.left<0)problem.push(el.id||el.textContent)
        if(el.tagName==='BUTTON'&&(el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1))
          problem.push("text "+el.textContent)
      }
      return problem
    })
    await page.screenshot({path:path.join(output,view+"-"+width+".png"),fullPage:true})
    assert.deepEqual(issues,[],view+" "+width+" "+issues.join(","))
  }
}
async function editorChecks(host,n) {
  await host.click("#podPlay")
  await host.waitForFunction(()=>Number(document.querySelector('#podSeek').value)>.1)
  await host.click("#podPlay")
  assert.equal(await host.innerText("#podPlay"),"Mix abspielen")
  const last=host.locator("#podTracks [data-mix]").last()
  await last.locator('[data-silence]').click()
  const wave=await download(host,"#podWav","solo-mute.wav")
  assert.equal(wave.toString("ascii",0,4),"RIFF")
  await last.locator('input[type=range]').press('ArrowLeft')
  await last.locator('input[type=number]').fill("74")
  await last.locator('input[type=number]').press("Tab")
  await host.locator("#podFrom").fill(".05")
  await host.locator("#podFrom").press("Tab")
  await host.locator("#podTo").fill("1.2")
  await host.locator("#podTo").press("Tab")
  const stem=await download(host,'#podTracks [data-stem] >> nth=0',"einzel.wav")
  assert.equal(stem.byteLength,44+2*Math.round(1.15*48000))
  await host.selectOption('#podSpeaker',{index:n})
  await host.fill('#podText',"Test mit Gästen & Stimme")
  await host.press('#podText','Enter')
  await host.locator('#podNotes input[aria-label*=Teststimme]').last().fill("Korrigierter Text")
  await host.locator('#podNotes input[aria-label*=Teststimme]').last().press("Tab")
  const words=await download(host,'#podMd','test.md')
  assert.match(words.toString(),/Korrigierter Text/)
  await host.click("#podExit")
  await host.waitForSelector("#podProjects button")
  await host.reload()
  await host.click("#podMode")
  await host.locator("#podProjects button").first().click()
  await last.waitFor()
  assert.equal(await last.locator('[data-silence]').getAttribute("aria-pressed"),"true")
  assert.equal(await last.locator('input[type=range]').inputValue(),"99")
  assert.equal(await last.locator('input[type=number]').inputValue(),"74")
  assert.equal(Number(await host.inputValue("#podFrom")),.05)
  assert.equal(Number(await host.inputValue("#podTo")),1.2)
  await host.click("#podReset");await host.click("#podYes")
  await host.waitForFunction(()=>!document.querySelector("#podTracks [data-silence][aria-pressed=true]"))
  assert.equal(await last.locator('[data-silence]').getAttribute("aria-pressed"),"false")
  assert.equal(await last.locator('input[type=number]').inputValue(),"0")
  const chapters=JSON.parse((await download(host,"#podJson","kapitel.json")).toString())
  assert.equal(chapters.chapters[0].title,"Kapitel 1")
  const mp3=await download(host,"#podMp3","mix.mp3")
  assert.equal(mp3[0],255)
  console.log("Editor, Wiedergabe, Schnitt, Mute, Text, Einzeldateien und Neuladen OK")
}
async function main(){
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  const wkHost=process.argv.includes('--webkit-host')
  const mixed=process.argv.includes('--mixed')
  const wk=mixed||wkHost?await webkit.launch():null
  const full=process.argv.includes("--full"),cut=process.argv.includes("--reconnect")
  const freqs=[381,611,891,1121].slice(0,full?4:2)
  const guests=[]
  let host
  try{
    host=await participant(wkHost?wk:b,freqs[0],base+"#podcast")
    await host.waitForSelector("#podLobby:visible")
    assert.equal(await host.getAttribute("#podHostChoice","aria-pressed"),"true")
    await host.fill("#podTitle","Folge Alpha")
    if(full)await layout(host,"lobby")
    await setup(host,"Teststimme Eins")
    await host.waitForSelector("#podInvite:visible")
    const link=await host.inputValue("#podLink")
    const code=await host.innerText("#podKey")
    assert.equal(new URL(link).hash.slice(9).replaceAll('-',''),code.replaceAll('-',''))
    await inspectQr(host,link)
    for(let i=1;i<freqs.length;i++) {
      const guest=await participant(i===1&&mixed?wk:b,freqs[i],base+(i===1?new URL(link).hash:""),[390,320,900][i-1])
      guests.push(guest)
      if(i===1)assert.equal(await guest.inputValue("#podCode"),code)
      await setup(guest,"Teststimme "+["Zwei","Drei","Vier"][i-1],i===1?"":i===2?code.toLowerCase().replaceAll("-",""):link)
      await host.waitForSelector('[data-accept]',{timeout:27000})
      assert.ok(await host.isDisabled("#podStart"))
      assert.equal(await guest.isVisible("#podMute"),false)
      await admit(host,guest)
      await waitReady(host,i+1)
    }
    console.log("Mikrofone",freqs.length,await heads(host))
    if(full) {
      await layout(host,"studio")
      const extra=await participant(b,1301)
      await setup(extra,"Zusatz",code)
      await extra.waitForFunction(()=>document.querySelector('#podRoomInfo').textContent.includes('voll'))
      assert.equal(await extra.evaluate(()=>mics.every(x=>x.d.stream.getAudioTracks()[0].readyState==="ended")),true)
      await extra.close()
      assert.equal(await host.locator('[data-accept]').count(),0)
    }
    const spectrums=await Promise.all(guests.map(g=>spectrum(g,freqs)))
    for(const [idx,levels] of spectrums.entries()) {
      console.log("Kopfhörersignal Gast",idx+1,levels)
      assert.ok(levels[idx+1]<-45,"No self-echo expected")
      assert.ok(levels.every((level,i)=>i===idx+1||level>-45),"Every other speaker must be audible")
    }
    await host.click("#podStart")
    for(const g of guests)await g.waitForSelector("#podLocalStop:visible")
    await host.waitForTimeout(3700)
    await host.click("#podMark")
    if(full) {
      const guest=guests.at(-1)
      await guest.click("#podMute")
      await host.waitForFunction(()=>document.querySelector('#podPeople .p-strip:last-child [data-seat-state]').textContent==='Stumm')
      await host.waitForTimeout(900)
      await guest.click("#podMute")
      await host.waitForTimeout(1000)
    }
    if(cut) {
      const guest=guests[0]
      await guest.evaluate(()=>connections.at(-1).close())
      await host.waitForFunction(()=>document.querySelector('#podPeople').textContent.includes('Getrennt'))
      await guest.waitForFunction(()=>connections.length>1&&connections.at(-1).connectionState==="connected",null,{timeout:35000})
      await guest.waitForSelector("#podMute:visible")
      await host.waitForTimeout(1800)
      console.log("Wieder verbunden",await heads(host))
    }
    const pause=Number(process.env.PODCAST_EXTRA_SECONDS || 0)
    if(pause>0){
      const samples=[]
      for(let elapsed=0;elapsed<pause;elapsed+=10) {
        await host.waitForTimeout(Math.min(10,pause-elapsed)*1000)
        const rows=await Promise.all(guests.map(page=>page.locator("#podPeople [data-progress]").first().evaluate(el=>({description:el.textContent,n:Number(el.dataset.confirmed)}))))
        console.log("Übertragung",await host.innerText("#podTime"),rows.map(row=>row.description).join(" / "))
        samples.push(rows.map(row=>row.n))
      }
      for(let n=1;n<samples.length;n++)assert.ok(samples[n].every((v,i)=>v>samples[n-1][i]))
    }
    await host.click("#podStop")
    await host.waitForSelector("#podEditNow:visible",{timeout:30000})
    for(const g of guests) {
      await g.waitForSelector("#podDelivered:visible")
      assert.ok(await g.evaluate(()=>mics.every(x=>x.d.stream.getAudioTracks()[0].readyState==='ended')))
    }
    await download(guests[0],"#podBackup","gast.wav")
    await host.click("#podEditNow")
    await host.waitForSelector("#podTracks [data-mix]")
    if(full)await layout(host,"editor")
    assert.equal(await host.locator("#podTracks [data-mix]").count(),freqs.length)
    assert.equal(await host.isVisible("#podIncomplete"),false)
    await download(host,"#podZip","folge.zip")
    console.log("ZIP",output)
    execFileSync("python3",[path.resolve(__dirname,"check-podcast.py"),path.join(output,"folge.zip"),...freqs.map(String)],{stdio:"inherit"})
    if(full)await editorChecks(host,freqs.length)
    assert.deepEqual(errors,[])
  } catch(e) {
    for(const [i,p] of [host,...guests].entries())if(p&&!p.isClosed()){
      await p.screenshot({fullPage:true,path:path.join(output,"failure-"+i+".png")}).catch(()=>{})
      console.error("Profil",i,await p.locator("#podPhase").textContent(),await p.locator("#podError").textContent(),
        await p.locator("#podConnectionHint").textContent(),await heads(p))
    }
    throw e
  }finally{await wk?.close();await b.close()}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})
module.exports={setup,waitReady,admit,output,participant,errors,download,inspectQr,base,layout}
