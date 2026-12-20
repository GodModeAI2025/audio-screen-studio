// WebKit can suspend AudioContexts during a blocking prompt. Exercise both answers
// with actual audio running and verify the resulting host signal after removal.
const {chromium,webkit}=require("playwright")
const assert=require("node:assert/strict")
const {participant,setup,admit,waitReady,download,errors,base}=require("./podcast.cjs")
async function healthy(p){
  await p.waitForTimeout(320)
  assert.equal(await p.isVisible("#podResume"),false)
  assert.equal(await p.evaluate(()=>mics.at(-1).a.state),"running")
  assert.equal(await p.isVisible("#podConfirm"),false)
}
async function checkDialog(p,question){
  await p.waitForSelector("#podConfirm[open]")
  assert.equal(await p.innerText("#podQuestion"),question)
  assert.equal(await p.evaluate(()=>document.activeElement?.id),"podNo")
  assert.ok(await p.evaluate(()=>[podConfirm,podYes,podNo].every(el=>{
    const b=el.getBoundingClientRect()
    return b.width>=44&&b.height>=44&&b.left>=0&&b.top>=0&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1
  })))
  if(process.argv.includes("--axe")){
    await p.addScriptTag({content:require("node:fs").readFileSync(require.resolve("axe-core/axe.min.js"),"utf8")})
    const errors=await p.evaluate(async()=>{
      const check=await axe.run(document.getElementById("podConfirm"),{
        runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}
      })
      return check.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])
    })
    assert.deepEqual(errors,[])
  }
}
async function main(){
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}),w=await webkit.launch()
  try{
    for(const [browser,guestBrowser] of [[w,b],[b,w]]){
      const h=await participant(browser,381,base+"#podcast",390),g=await participant(guestBrowser,611,base,320)
      await h.click("#btnPrivacy");await h.waitForSelector("#privacyDialog[open]")
      await h.locator("#privacyDialog button").first().click()
      if(process.argv.includes("--live")){
        await h.evaluate(()=>{
          const WS=window.WebSocket
          window.WebSocket=class extends WS{constructor(...a){super(...a);window.brokerWs=this}}
        })
      }
      await setup(h,"Test 1")
      await h.waitForSelector("#podInvite:visible")
      const code=await h.innerText("#podKey")
      if(process.argv.includes("--live")){
        await h.evaluate(()=>brokerWs.close())
        await h.click("#podReconnect")
        await h.waitForSelector("#podInvite:visible")
        assert.equal(await h.innerText("#podKey"),code)
      }
      await setup(g,"Test 2",code);await admit(h,g);await waitReady(h,2)
      await h.click("#podExit")
      await checkDialog(h,"Raum für alle schließen?")
      await h.click("#podNo");await healthy(h);await waitReady(h,2)
      const remove=h.getByRole("button",{name:/^Entfernen ·/})
      await remove.press("Enter")
      await checkDialog(h,"Gast entfernen?")
      await h.keyboard.press("Escape")
      await healthy(h);await waitReady(h,2)
      assert.ok(await remove.evaluate(b=>document.activeElement===b))
      await remove.click()
      await h.click("#podYes")
      await g.waitForFunction(()=>document.querySelector("#podRoomInfo").textContent.includes("Teilnahme beendet"))
      await healthy(h)
      await h.waitForSelector("#podStart:enabled",{timeout:3000})
      assert.equal(await h.locator("#podPeople [data-ready=yes]").count(),1)
      await h.click("#podStart");await h.waitForSelector("#podMark:visible");await h.waitForTimeout(1400)
      await h.click("#podStop");await h.click("#podEditNow");await h.waitForSelector("#podTracks [data-mix]")
      assert.equal(await h.locator("#podTracks [data-mix]").count(),1)
      // Cancel before the short WAV can finish writing.
      await h.evaluate(()=>document.querySelector("#podZip").addEventListener("click",()=>document.getElementById("podCancel").click(),{once:true}))
      await h.click("#podZip")
      await h.waitForFunction(()=>document.getElementById("podSaved").textContent.includes("Export abgebrochen"))
      assert.ok(await h.isEnabled("#podZip"))
      await h.locator("#podSeek").press("Home");await h.locator("#podSeek").press("ArrowRight");await h.click("#podOut")
      assert.ok(Number(await h.inputValue("#podTo"))<1)
      await h.click("#podReset");await h.click("#podYes")
      const result=await download(h,"#podWav","solo-"+browser.browserType().name()+".wav")
      assert.ok(result.length>48000)
      const peak=new Int16Array(result.buffer,result.byteOffset+44,10000).reduce((a,v)=>Math.max(a,Math.abs(v)),0)
      assert.ok(peak>4500&&peak<7000)
      console.log(browser.browserType().name(),"Abbruch, Fokus, Entfernen, Solofolge, Exportabbruch, Endmarke, Rücknahme und WAV OK",peak)
      await h.context().close();await g.context().close()
    }
    assert.deepEqual(errors,[])
  }finally{await b.close();await w.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1})
