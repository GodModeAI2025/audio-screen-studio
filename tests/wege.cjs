// Isolate a working signal path from a deliberately blocked media path.
// --live and --relay are opt-in network checks, with synthetic sources and random private invitations.
const {setup,admit,waitReady,participant,errors,download,inspectQr,base,output}=require('./podcast.cjs')
const {pictures,hearing,screenshot,see,proof}=require("./studio.cjs")
const {chromium,webkit}=require("playwright"),assert=require("node:assert/strict")
const path=require("path"),fs=require("fs"),{execFileSync}=require("node:child_process")
const args=process.argv.slice(2),live=args.includes("--live"),relay=args.includes("--relay"),extra=args.includes("--fallback")
if((relay||extra)&&!live)throw Error("Für den externen Testdienst bitte --live bewusst angeben.")
async function run(){
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 const both=args.includes("--both-webkit")
 const w=both||args.includes("--mixed")?await webkit.launch():null
 let g,h
 try{
  h=await participant(both?w:b,381,base+"#podcast",1280)
  g=await participant(w||b,611,base+"#podcast",args.includes("--small")?320:390)
  if(args.includes("--small"))await g.emulateMedia({colorScheme:"dark"})
  const relayRequests=[]
  g.on("websocket",s=>{if(new URL(s.url()).hostname.endsWith("iroh.link"))relayRequests.push("socket")})
  g.on("request",r=>{if(new URL(r.url()).hostname.endsWith("iroh.link"))relayRequests.push("request")})
  await pictures(h,0);await pictures(g,1)
  await h.fill("#podTitle","Folge Alpha")
  if(relay)await h.selectOption("#podRoute","relay")
  await setup(h,"Teststimme Eins")
  await h.waitForSelector("#podInvite:visible",{timeout:26000})
  const code=await h.innerText("#podKey")
  assert.equal(code.length,relay?84:19)
  await inspectQr(h,await h.inputValue("#podLink"))
  await g.click("#podJoinChoice")
  if(!live){
    await g.fill("#podCode","X")
    assert.equal(await g.isDisabled("#podProbe"),true)
    await g.fill("#podCode",code.split('').reverse().join(''))
    await g.click("#podProbe")
    await g.waitForFunction(()=>document.getElementById("podProbeResult").textContent.includes("noch nicht bestätigt"),null,{timeout:13000})
    assert.equal(await g.evaluate(()=>mics.length+pictures.length),0)
  }
  await g.fill("#podCode",await h.inputValue("#podLink"))
  await proof(g)
  if(extra||!live)await g.evaluate(()=>{
    const Real=window.RTCPeerConnection
    window.restoreRTC=()=>window.RTCPeerConnection=Real
    window.RTCPeerConnection=class extends Real{constructor(){super({iceServers:[],iceTransportPolicy:'relay'})}}
  })
  await setup(g,"Teststimme Zwei",code)
  if(extra||!live){
    await g.waitForSelector("#podRelayRetry:visible",{timeout:27000})
    assert.equal(await g.locator("#podPeople [data-ready=yes]").count(),0)
    assert.equal(await g.isVisible("#podMute"),false)
    console.log("Kein falsches Bereit",await g.innerText("#podPeople [data-seat-state]"),await g.innerText("#podConnectionHint"))
    await screenshot(g,"netz")
    await g.click("#podRelayRetry")
    await h.waitForFunction(()=>document.getElementById("podRelayStatus").textContent.includes("bittet"))
    await g.waitForFunction(()=>document.getElementById("podConnectionHint").textContent.includes("erhalten"))
    assert.equal(await h.locator('[data-accept]').count(),0)
    assert.equal(await g.isVisible("#podOffline.pending"),true)
    assert.equal(await g.innerText("#podRelayRetry"),"Relay jetzt prüfen")
    assert.deepEqual(relayRequests,[])
    await screenshot(g,"wartet-auf-relay")
    if(extra){
      if(args.includes("--leave")){
        await g.click("#podGuestNew")
        await g.waitForSelector("#podCode:visible")
        assert.equal(await g.inputValue("#podCode"),"")
        assert.equal(await g.innerText("#podProbeResult"),"")
        assert.equal(await g.isChecked("#podConsent"),false)
        assert.ok(await g.evaluate(()=>mics.length&&mics.every(({d})=>d.stream.getTracks().every(t=>t.readyState==="ended"))))
      }
      await h.click("#podRelayOffer")
      await h.click("#podConfirm #podYes.btn-primary")
      await h.waitForFunction(()=>document.querySelector("#podKey").textContent.length===84,null,{timeout:24000})
      await inspectQr(h,await h.inputValue("#podLink"))
      if(args.includes("--leave")){
        await g.waitForTimeout(5100)
        assert.deepEqual(relayRequests,[])
        assert.equal(await h.locator("[data-accept]").count(),0)
        assert.equal(await g.isVisible("#podConfirm"),false)
        assert.equal(await g.isDisabled("#podProbe"),true)
        assert.equal(await g.isVisible("#podCode"),true)
        assert.deepEqual(errors,[])
        console.log("OK Verlassen vor dem Relay-Angebot, Mikrofon aus, kein Zugriff")
        return
      }
      if(args.includes("--manual")&&!await g.isVisible("#podConfirm"))await g.click("#podRelayRetry")
      await g.waitForSelector("#podConfirm:visible",{timeout:45000})
      assert.deepEqual(relayRequests,[])
      assert.equal(await h.locator("[data-accept]").count(),0)
      await screenshot(g,"relay-angebot")
      if(args.includes("--cancel")){
        await g.click("#podNo");await g.waitForSelector("#podConfirm",{state:"hidden"})
        await g.waitForTimeout(5000);assert.deepEqual(relayRequests,[])
        assert.equal(await g.innerText("#podRelayRetry"),"Relay anfordern")
        assert.equal(await h.locator("[data-accept]").count(),0)
        await g.click("#podRelayRetry")
        await g.waitForSelector("#podConfirm:visible",{timeout:20000})
        assert.deepEqual(relayRequests,[])
      }
      await g.click("#podConfirm #podYes.btn-primary")
    }else{
      if(args.includes("--timeout")){
        await g.waitForFunction(()=>document.querySelector("#podConnectionHint").textContent.includes("Noch kein Relay"),null,{timeout:71000})
        assert.equal(await g.innerText("#podRelayRetry"),"Relay anfordern")
        assert.deepEqual(relayRequests,[])
        console.log("Kontrollierte Wartezeit abgelaufen, kein Zugriff auf das Relay")
      }
      await g.evaluate(()=>restoreRTC())
      await g.click("#podReconnect")
    }
  }
  await admit(h,g);await waitReady(h,2)
  if(extra||relay)assert.ok(relayRequests.length>0)
  else assert.deepEqual(relayRequests,[])
  assert.equal(await g.isVisible("#podOffline"),false)
  assert.equal(await g.isVisible("#podConfirm"),false)
  await h.click("#podCamSwitch");await see(g,'#podStage [data-own=false]',0)
  await h.click("#podCamSwitch")
  await g.waitForSelector("#podStage [data-own=false]",{state:"detached"})
  if(relay||extra){
    assert.equal(await g.evaluate(()=>connections.filter(c=>c.connectionState==="connected").length),0)
    await Promise.all([hearing(h,611),hearing(g,381)])
  }
  await h.click("#podStart");await g.waitForSelector("#podLocalStop:visible",{timeout:25000})
  await h.waitForTimeout(4340);await h.click("#podMark")
  await h.click("#podStop")
  await h.waitForSelector("#podEditNow:visible",{timeout:46000});await g.waitForSelector("#podDelivered:visible")
  await h.click("#podEditNow")
  await download(h,"#podZip","folge.zip")
  execFileSync("python3",[path.join(__dirname,"check-podcast.py"),path.join(output,"folge.zip"),"381","611"],{stdio:"inherit"})
  assert.deepEqual(errors,[])
  console.log("OK",live?"Netz":"isolierter Test",extra?"Wechsel von blockierter Direktverbindung zu Relay":relay?"Relay":"Direktverbindung")
 }catch(e){
   for(const [name,p] of [["host",h],["guest",g]])if(p&&!p.isClosed()){
    await screenshot(p,"problem-"+name).catch(()=>{})
    console.error(name,await p.evaluate(()=>["podError","podPhase","podConnectionHint","podTransfer","podSceneHint","podRoomInfo","podProbeResult","podRelayStatus"].map(id=>document.getElementById(id)?.textContent?.slice(0,125))))
   }
   throw e
 }finally{await b.close();await w?.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
