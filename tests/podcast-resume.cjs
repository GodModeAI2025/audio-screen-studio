// Terminal checks for interrupted recordings, a disconnected guest and recovery from a local copy.
const {chromium,webkit}=require("playwright")
const {setup,admit,waitReady,participant,errors,download,output}=require("./podcast.cjs")
const assert=require("node:assert/strict")
const path=require("node:path")
const fs=require("node:fs")
async function data(p) {
  return p.evaluate(async()=>{
    function done(r){return new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})}
    const db=await done(indexedDB.open("aufnahmestudio-podcast"))
    const read=async n=>done(db.transaction(n).objectStore(n).getAll())
    const projects=await read("projects")
    const seals=await read("seals")
    const blockKeys=await done(db.transaction("blocks").objectStore("blocks").getAllKeys())
    db.close()
    return {projects,seals,blockKeys}
  })
}
async function two(a,b) {
  const host=await participant(a,381)
  await setup(host,"Person 1");await host.waitForSelector("#podInvite:visible")
  const guest=await participant(b,611)
  await setup(guest,"Person 2",await host.innerText("#podKey"));await admit(host,guest)
  await waitReady(host,2)
  await host.click("#podStart");await guest.waitForSelector("#podLocalStop:visible")
  return {host,guest}
}
async function interruption(a,b) {
  const {host,guest}=await two(a,b)
  await host.waitForTimeout(3600)
  await guest.evaluate(()=>connections.at(-1).close())
  await host.waitForFunction(()=>document.querySelector("#podPeople").textContent.includes("Getrennt"))
  await host.click("#podStop")
  assert.equal(await host.isVisible('#podEditNow'),false)
  await host.waitForSelector('#podEditNow:visible',{timeout:30000})
  await guest.waitForSelector('#podDelivered:visible')
  const h=await data(host),g=await data(guest)
  const p=h.projects[0],source=g.seals[0],target=h.seals.find(s=>s.frames===source.frames)
  console.log("Host-Ziel",p.frames,"Host-Rohdaten",h.seals.map(s=>s.frames),"Gast",source.frames)
  assert.ok(p.complete&&target)
  assert.ok(Math.abs(target.frames-p.frames)<4800,"Übertragung nach Host-Stopp endet an der gemeinsamen Zeitgrenze")
  const keys=h.blockKeys.filter(k=>k[1]===p.tracks[1].id)
  assert.equal(keys.length,target.blocks)
  assert.ok(keys.every((k,n)=>k[2]===n))
  await host.click('#podEditNow');await host.waitForSelector('#podEditor:visible')
  const backup=await download(guest,"#podBackup","abbruch-gast.wav")
  const stem=await download(host,"#podTracks [data-stem] >> nth=1","abbruch-host.wav")
  const end=Math.min(backup.length,stem.length)
  assert.ok(backup.subarray(44,end).equals(stem.subarray(44,end)))
  console.log("Verbindungsabbruch beim Stopp und nachgeholte Übertragung OK")
  await Promise.all([host.context().close(),guest.context().close()])
}
async function manual(a,b) {
  const {host,guest}=await two(a,b)
  await host.waitForTimeout(3600)
  await guest.click("#podLocalStop")
  await guest.waitForSelector('#podDelivered:visible')
  await host.waitForTimeout(600)
  await host.click('#podStop')
  await host.waitForSelector("#podEditNow:visible")
  await guest.click('#podExit')
  await guest.waitForSelector("#podProjects button:visible")
  await guest.reload();await guest.click("#podMode")
  const backup=await download(guest,"#podProjects button >> nth=0","kurz.wav")
  await host.click('#podEditNow')
  await host.waitForSelector('#podIncomplete:visible')
  const file=host.locator('#podTracks input[type=file]')
  await file.setInputFiles({name:"leer.wav",mimeType:"audio/wav",buffer:Buffer.from("unsupported")})
  await host.waitForSelector("#podError:visible")
  const first=(await data(host)).projects[0],length=first.frames
  const corrected=Buffer.alloc(44+2*length)
  backup.copy(corrected)
  corrected.writeUInt32LE(36+length*2,4);corrected.writeUInt32LE(2*length,40)
  corrected.writeInt16LE(611,length*2+42)
  await file.setInputFiles({name:"wiederhergestellt.wav",mimeType:"audio/wav",buffer:corrected})
  await host.waitForSelector('#podIncomplete',{state:'hidden'})
  await host.reload()
  await host.click('#podMode');await host.locator('#podProjects button').first().click()
  const restored=await download(host,"#podTracks [data-stem] >> nth=1","repariert.wav")
  assert.ok(restored.equals(corrected),"Ersetzte WAV bleibt nach Neuladen bytegleich")
  await host.click("#podExit")
  await host.locator("#podProjects button").last().click()
  await host.waitForSelector("#podArchive",{state:"hidden"})
  const empty=await data(host)
  assert.deepEqual(empty,{projects:[],seals:[],blockKeys:[]})
  console.log("Vorzeitiges Ende, Gastkopie, ungültige WAV, manuelle Wiederherstellung und Löschung OK")
  await Promise.all([host.context().close(),guest.context().close()])
}
async function main(){
  const a=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  const b=process.argv.includes('--mixed')?await webkit.launch():a
  try{
    if(!process.argv.includes("--manual"))await interruption(a,b)
    await manual(a,b)
    assert.deepEqual(errors,[])
  }finally{if(b!==a)await b.close();await a.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
