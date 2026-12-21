// Compare the actual stored data across a renderer crash and a resumed transfer.
const {setup,admit,waitReady,participant,errors,download,base}=require("./podcast.cjs")
const {pictures,inspect,screenshot,see}=require("./studio.cjs")
const {chromium,webkit}=require("playwright"),assert=require("node:assert/strict")
const sum=v=>require("crypto").createHash("sha256").update(v).digest("hex")
async function read(p){
 return p.evaluate(async()=>{
  const read=req=>new Promise((yes,no)=>{req.onsuccess=()=>yes(req.result);req.onerror=()=>no(req.error)})
  const db=await read(indexedDB.open("aufnahmestudio-podcast"))
  const pr=(await read(db.transaction("projects").objectStore("projects").getAll()))[0],parts=[]
  for(const t of pr.tracks){
    const data=await read(db.transaction("blocks").objectStore("blocks").getAll(IDBKeyRange.bound([pr.id,t.id,0],[pr.id,t.id,Number.MAX_SAFE_INTEGER])))
    const buf=await new Blob(data).arrayBuffer()
    parts.push({bytes:buf.byteLength,n:data.length,sha:Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buf)),x=>x.toString(16).padStart(2,"0")).join("")})
  }
  db.close()
  return {parts,delivered:!!pr.transferred,chapters:pr.chapters.length,complete:!!pr.complete}
 })
}
async function archive(p){
 if(await p.isVisible("#soloStudio"))await p.click("#podMode")
 const btn=p.locator("#podProjects button").first()
 await btn.waitFor()
 const t=Date.now()
 while((await btn.innerText()).includes("prüfen")&&Date.now()-t<37000){
    await p.waitForTimeout(600)
    await btn.click()
 }
 await p.waitForTimeout(240)
 assert.equal(await p.evaluate(()=>mics.length),0)
}
async function run(){
 const c=await chromium.launch()
 const w=process.argv.includes("--mixed")?await webkit.launch():null
 const h=await participant(c,391),g=await participant(w||c,702)
 let a
 try{
  await setup(h,"Stimme A");await h.waitForSelector("#podInvite:visible")
  await pictures(g,1);await setup(g,"Stimme B",await h.innerText("#podKey"));await admit(h,g);await waitReady(h,2)
  await g.click("#podCamSwitch");await see(h,"#podStage [data-own=false]",2)
  await h.click("#podStart");await h.waitForSelector("#podMark:visible")
  await h.waitForTimeout(2250);await h.click("#podMark")
  const snap=await read(h)
  assert.ok(snap.parts.every(t=>t.bytes>40000))
  const ctx=h.context(),cdp=await ctx.newCDPSession(h)
  const crash=h.waitForEvent("crash",{timeout:9000});cdp.send("Page.crash").catch(()=>{});await crash
  await g.waitForTimeout(2200)
  await g.click("#podLocalStop");await g.click("#podYes")
  await g.waitForSelector("#podBackup:visible",{timeout:20000})
  const copy=await download(g,"#podBackup","gast.wav")
  const video=await inspect(g)
  assert.ok(video.videos.length===1&&video.videos[0].done)
  await g.reload()
  a=await ctx.newPage();a.setDefaultTimeout(15500);a.on("pageerror",err=>errors.push(err.message))
  await a.goto(base)
  await Promise.all([a,g].map(archive))
  const before=await read(a),guest=await read(g)
  console.log("Vorher",JSON.stringify({before,guest}))
  assert.equal(guest.parts[0].sha,sum(copy.subarray(44)))
  assert.ok(before.parts[1].bytes<guest.parts[0].bytes)
  assert.equal(sum(copy.subarray(44,44+before.parts[1].bytes)),before.parts[1].sha)
  assert.equal(before.chapters,1);assert.equal(before.complete,false)
  const hostRow=a.getByRole("button",{name:/^Nachholen/})
  const guestRow=g.getByRole("button",{name:/^Spuren nachliefern/})
  await hostRow.click();await a.click("#podReturnStart")
  await a.waitForFunction(()=>document.querySelector("#podReturnText").textContent.includes("Bereit zum Empfang"))
  await guestRow.click()
  await g.click("#podReturnClose")
  assert.deepEqual(await read(a),before)
  await guestRow.click();await g.click("#podReturnStart")
  await g.waitForFunction(()=>document.querySelector("#podReturnText").textContent.includes("bestätigt"),null,{timeout:35000})
  assert.match(await a.innerText("#podReturnText"),/Alle verfügbaren Teile/)
  const after=await read(a),uploaded=await inspect(a)
  assert.deepEqual(after.parts[0],before.parts[0])
  assert.deepEqual(after.parts[1],guest.parts[0])
  assert.equal(uploaded.videos[0].sha,video.videos[0].sha)
  assert.ok((await read(g)).delivered)
  assert.equal(after.chapters,1)
  await a.click("#podReturnClose");await g.click("#podReturnClose")
  await g.waitForSelector("#podReturn",{state:"hidden"})
  await g.reload();await archive(g)
  assert.equal(await guestRow.count(),0)
  await a.reload();await archive(a)
  assert.deepEqual(await read(a),after)
  assert.deepEqual(errors,[])
  console.log("Nachher",JSON.stringify({after,uploaded}))
  console.log("OK · Page.crash, Warten, Abbruch, Datenabgleich, Sicherung und Wiederöffnung ohne Gerätezugriff")
 }catch(e){
   for(const p of [a,g])if(p)console.error(await p.evaluate(()=>["podError","podReturnText","podProjects","podRoomInfo"].map(id=>document.getElementById(id)?.textContent?.trim().slice(0,200))).catch(()=>{}))
   throw e
 }finally{await c.close();await w?.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
