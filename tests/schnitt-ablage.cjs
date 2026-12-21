// An existing recording, independent edits in two tabs, real export and interruption.
const {chromium,webkit}=require('playwright')
const {base,participant,errors,download}=require('./podcast.cjs')
const assert=require('node:assert/strict')
const wk=process.argv.includes('--webkit')
async function run(){
 const browser=wk?await webkit.launch():await chromium.launch()
 let p,q
 try{
    p=await participant(browser,534,base,1180)
    const context=p.context()
    async function open(){
      const r=await context.newPage()
      r.on("pageerror",e=>errors.push(String(e)))
      r.setDefaultTimeout(7500)
      r.on("dialog",d=>d.accept())
      await r.goto(base)
      return r
    }
    const change=async(r,id,v)=>{await r.fill(id,v);await r.press(id,"Tab")}
    const saved=r=>r.waitForFunction(()=>document.querySelector("#cutStatus").textContent.startsWith("Auf diesem Gerät gesichert"))
    const count=await p.locator("[data-rec]").count()
    await p.click("#btnRecAudio");await p.waitForSelector("#btnStopRec:enabled");await p.waitForTimeout(1860)
    await p.click("#btnStopRec")
    await p.waitForFunction(n=>document.querySelectorAll("[data-rec]").length>n,count)
    await change(p,"#recTitleInput","Solokopie 43")
    const original=await download(p,"#btnDlWebm","original.bin")
    await p.click("#soloToCut");await p.waitForSelector("#cutDesk:visible");await saved(p)
    assert.equal(await p.locator("#cutTrack option").count(),1)
    assert.equal(await p.inputValue("#cutName"),"Solokopie 43")
    await p.fill("#ceVolume","-1");await p.press("#ceVolume","Tab");await saved(p)
    q=await open()
    await q.click("#cutMode");await q.getByRole("button",{name:/^Öffnen · Solokopie 43/}).click()
    assert.equal(await q.inputValue("#ceVolume"),"-1")
    await change(p,"#cutName","Fassung A 41");await saved(p)
    await change(q,"#cutName","Fassung B 42")
    await q.waitForFunction(()=>/anderen Tab|Konflikt/.test(document.querySelector("#cutStatus").textContent))
    const project=r=>r.click("#cutShare").then(()=>r.selectOption("#cutFormat","project"))
    await project(q)
    const second=await download(q,"#cutRender","kopie.studio")
    assert.equal(JSON.parse(second.subarray(12,12+second.readUInt32BE(8)).toString()).project.name,"Fassung B 42")
    await q.click("#cutBack");await q.waitForSelector("#cutHome:visible")
    const [chooser]=await Promise.all([q.waitForEvent('filechooser'),q.click("#cutLoad")])
    await chooser.setFiles({name:"kopie.studio",mimeType:"application/octet-stream",buffer:second})
    await q.waitForSelector("#cutDesk:visible");await saved(q)
    await q.close()
    await p.bringToFront()
    await change(p,"#ceVolume","-6");await saved(p)
    if(!wk){
      const cdp=await context.newCDPSession(p)
      const crashed=p.waitForEvent('crash')
      cdp.send('Page.crash').catch(()=>{})
      await crashed
    }
    await p.close({runBeforeUnload:false})
    p=await open()
    await p.click("#cutMode")
    for(const [name,level] of [["Fassung A 41","-6"],["Fassung B 42","-1"]]){
      await p.getByRole("button",{name:new RegExp("^Öffnen · "+name)}).click()
      await p.waitForSelector("#cutDesk:visible")
      assert.equal(await p.inputValue("#cutName"),name)
      assert.equal(await p.inputValue("#ceVolume"),level)
      await p.click("#cutBack")
    }
    await p.click("#cutClose")
    await p.locator("[data-rec]").filter({hasText:"Solokopie 43"}).click()
    assert.ok(original.equals(await download(p,"#btnDlWebm","nachher.bin")))
    assert.deepEqual(errors,[])
    console.log("OK",wk?"Tab geschlossen":"Renderer-Absturz","Solodatei unverändert",original.length,"Bytes. Beide Schnitte wieder geöffnet.")
 }catch(e){if(p&&!p.isClosed())console.error(await p.locator("#cutStatus").textContent().catch(()=>{}));throw e}
 finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
