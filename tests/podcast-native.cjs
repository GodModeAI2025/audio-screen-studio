// Optional isolated Chrome speech-package check, using two German TTS fixtures.
const {chromium}=require('playwright')
const {setup,admit,waitReady,download}=require('./podcast.cjs')
const path=require('node:path'),os=require('node:os'),fs=require('node:fs')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const source=pathToFileURL(path.resolve(__dirname,"../index.html")).href
const [optIn,a,b]=process.argv.slice(2)
assert.ok(optIn==='--install-de'&&a&&b&&process.env.CHROMIUM_PATH,'Siehe docs/TESTS.md')
async function run(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"podcast-speech-"))
  const instances=[]
  const failures=[]
  const broker=new Map()
  try {
    async function device(role,file){
      const dir=path.join(root,role)
      const context=await chromium.launchPersistentContext(dir,{
        executablePath:process.env.CHROMIUM_PATH,chromiumSandbox:true,ignoreDefaultArgs:true,
        args:['--headless','--remote-debugging-pipe','--user-data-dir='+dir,'--no-first-run',
          '--no-default-browser-check','--disable-sync','--disable-extensions',
          '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
      instances.push(context)
      await context.routeWebSocket(/^wss:/,ws=>{
        const src=new URL(ws.url()).searchParams.get("id")
        broker.set(src,ws)
        ws.onMessage(packet=>{
          const {type,dst,payload}=JSON.parse(packet)
          if(type!=="HEARTBEAT")broker.get(dst)?.send(JSON.stringify({type,dst,src,payload}))
        })
        ws.send('{"type":"OPEN"}')
      })
      const page=context.pages()[0]
      page.on("pageerror",err=>failures.push(err.message))
      await page.goto(source)
      await page.click('#podMode')
      await page.check('#podSpeech')
      await page.waitForFunction(()=>!document.getElementById("podInstall").hidden||document.querySelector("#podSpeechInfo").textContent.includes("bereit"))
      if(await page.isVisible('#podInstall')){
        assert.match(await page.innerText('#podInstall'),/Deutsch installieren/)
        await page.click('#podInstall')
      }
      await page.waitForFunction(()=>document.querySelector("#podSpeechInfo").textContent.includes("bereit"),null,{timeout:150000})
      console.log(role,"Deutsch bereit")
      await page.evaluate(async data=>{
        const ctx=new AudioContext({sampleRate:48000})
        const buffer=await ctx.decodeAudioData(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer)
        const out=ctx.createMediaStreamDestination()
        const src=ctx.createBufferSource()
        src.buffer=buffer;src.connect(out)
        Object.defineProperty(navigator,'mediaDevices',{value:{
          getUserMedia:async()=>{await ctx.resume();return out.stream}
        }})
        window.playFixture=()=>{src.start(ctx.currentTime+.4);return buffer.duration}
      },fs.readFileSync(file).toString('base64'))
      return page
    }
    const [host,guest]=await Promise.all([device("Host",a),device("Gast",b)])
    await setup(host,"Studio Eins")
    await host.waitForSelector("#podInvite:visible")
    await setup(guest,"Studio Zwei",await host.innerText("#podKey"))
    await admit(host,guest)
    await waitReady(host,2)
    await host.click("#podStart")
    const lengths=await Promise.all([host,guest].map(async p=>{
      await p.waitForFunction(()=>document.querySelector("#podPhase").textContent==="Aufnahme läuft")
      return p.evaluate(()=>window.playFixture())
    }))
    await host.waitForTimeout((Math.max(...lengths)+1.4)*1000)
    for(const p of [host,guest])console.log(await p.innerText('#podWords'),await p.innerText('#podFlags'))
    await host.click("#podStop")
    await host.waitForSelector('#podEditNow:visible')
    await guest.waitForSelector('#podDelivered:visible')
    await host.click("#podEditNow")
    await host.waitForSelector("#podEditor:visible")
    const text=(await download(host,"#podMd","sprecher.md")).toString()
    console.log(text)
    assert.match(text,/Studio Eins[^\n]*deutsche Spracherkennung/i)
    assert.match(text,/Studio Eins[^\n]*schönen Tag/i)
    assert.match(text,/Studio Zwei[^\n]*Sommerferien/i)
    assert.match(text,/Studio Zwei[^\n]*Berlin/i)
    assert.match(text,/Studio Zwei[^\n]*Einladung/i)
    await guest.click("#podExit")
    await guest.waitForSelector("#podLobby:visible")
    await host.click("#podExit")
    await host.waitForSelector("#podProjects button")
    await host.reload()
    await host.click("#podMode")
    await host.locator("#podProjects button").first().click()
    await host.waitForSelector("#podEditor:visible")
    const reopened=(await download(host,"#podMd","wiederanzeige.md")).toString()
    assert.equal(reopened,text,"Sprecher oder Text nach Neustart verändert")
    await host.click("#podExit")
    await host.waitForSelector("#podLobby:visible")
    assert.deepEqual(failures,[])
    console.log("OK Beide Stimmen vor und nach erneutem Laden")
  } finally{
    broker.clear()
    const failures=[]
    for(const context of instances){
      try{await context.close()}catch(e){failures.push(e)}
    }
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3})
    if(failures.length)throw failures[0]
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
