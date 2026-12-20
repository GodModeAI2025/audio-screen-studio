// Deliberate user/IO failures in isolated profiles. No physical microphone or public room.
const assert=require("node:assert/strict")
const {chromium}=require("playwright")
const {setup,admit,waitReady,participant,errors,download,base}=require("./podcast.cjs")

async function blocked(browser){
  const p=await participant(browser,381,base+"#podcast=wrong")
  await p.waitForSelector("#podError:visible")
  assert.equal(await p.isEnabled("#podEnter"),false)
  await p.click("#podHostChoice")
  await p.fill("#podName","Probe")
  await p.evaluate(()=>{
    window.fakeSource=navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("Test","NotAllowedError")}
  })
  await p.click("#podMic")
  await p.waitForFunction(()=>document.querySelector("#podError").textContent.includes("Erlaube"))
  assert.equal(await p.isEnabled("#podEnter"),false)
  await p.evaluate(()=>{navigator.mediaDevices.getUserMedia=window.fakeSource})
  await p.click("#podMic")
  await p.waitForSelector("#podCheckReady:visible")
  await p.check("#podConsent")
  await p.locator("#podNetwork summary").click()
  await p.fill("#podTurn","turn:localhost:70500")
  await p.fill("#podUser","Probe")
  await p.fill("#podPass","Test")
  await p.click("#podEnter")
  await p.waitForFunction(()=>document.querySelector("#podError").textContent.includes("TURN"))
  assert.equal(await p.evaluate(()=>connections.length),0)
  await p.fill("#podTurn","")
  await p.click("#podEnter")
  await p.waitForSelector("#podInvite:visible")
  await p.click("#podExit")
  await p.waitForSelector("#podLobby:visible")
  assert.ok(await p.evaluate(()=>mics.every(x=>x.d.stream.getAudioTracks()[0].readyState==="ended")))
  await p.context().close()
  console.log("Defekter Link, verweigertes Mikrofon, ungültiges TURN-Ziel und Abbruch OK")
}
async function quota(browser,mode) {
  const h=await participant(browser,381),g=await participant(browser,611)
  await h.evaluate(()=>{
    Object.defineProperty(navigator.storage,"estimate",{value:async()=>({quota:50_000_000,usage:0})})
  })
  await setup(h,"Test 1"); await h.waitForSelector("#podInvite:visible")
  assert.match(await h.innerText("#podBudget"),/8 Minuten bei 1 lokaler Spur/)
  await setup(g,"Test 2",await h.innerText("#podKey")); await admit(h,g)
  await waitReady(h,2)
  assert.match(await h.innerText("#podBudget"),/4 Minuten bei 2 lokalen Spuren/)
  if(mode==="early"){
    await g.evaluate(()=>{
      const add=IDBObjectStore.prototype.add
      IDBObjectStore.prototype.add=function(...args){
        if(this.name==="projects"){
          IDBObjectStore.prototype.add=add
          throw new DOMException("Test","QuotaExceededError")
        }
        return add.apply(this,args)
      }
    })
    await h.click("#podStart")
    await h.waitForSelector("#podError:visible")
    assert.match(await h.innerText("#podError"),/Test 2 konnte die Spur nicht anlegen/)
    await waitReady(h,2)
  }
  const target=mode==="host"?h:g
  await target.evaluate(mode=>{
    const add=IDBObjectStore.prototype.add,put=IDBObjectStore.prototype.put
    const fail=()=>{throw new DOMException("Test","QuotaExceededError")}
    let remaining=mode==="early"?0:5
    IDBObjectStore.prototype.add=function(...args){
      if(this.name==="blocks"&&remaining--<=0)return fail()
      return add.apply(this,args)
    }
    IDBObjectStore.prototype.put=function(...args){
      if(mode==="full"&&this.name==="seals")return fail()
      return put.apply(this,args)
    }
  },mode)
  await h.click("#podStart")
  await target.waitForSelector("#podError:visible",{timeout:8500})
  assert.match(await target.innerText("#podError"),/Speicher/)
  if(mode!=="host"){
    await h.waitForTimeout(720)
    await h.click("#podStop")
  }
  await h.waitForSelector("#podEditNow:visible",{timeout:7200})
  assert.match(await h.innerText("#podPhase"),/Unterbrechung/i)
  assert.ok(await target.evaluate(()=>mics.every(x=>x.d.stream.getAudioTracks()[0].readyState==="ended")))
  if(mode==="early")assert.equal(await g.isVisible("#podDelivered"),false)
  await h.click("#podEditNow");await h.waitForSelector("#podIncomplete:visible")
  assert.equal(await h.locator("#podTracks [data-mix]").count(),2)
  assert.ok((await download(h,"#podWav","Teil-"+mode+".wav")).byteLength>1000)
  await Promise.all([h.context().close(),g.context().close()])
  console.log("Speicherausfall",mode,"mit markierter Teilaufnahme OK")
}
async function main(){
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  try{
    await blocked(b)
    for(const mode of ["early","full","host"])await quota(b,mode)
    assert.deepEqual(errors,[])
  }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
