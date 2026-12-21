// Four synthetic cameras plus one screen, a mute and a change of active camera.
const {setup,admit,waitReady,participant,errors,download,base,output}=require('./podcast.cjs')
const {pictures,inspect,screenshot}=require('./studio.cjs')
const {chromium,webkit}=require('playwright')
const assert=require('node:assert/strict')
const path=require("path"),{execFileSync}=require("child_process")
const names=["Stimme A","Stimme B","Stimme C","Stimme D"]
const palette=[[203,42,10],[17,68,218],[216,171,21],[113,60,184]]
async function view(p,who,skip=-1){
 const eyes=await p.waitForFunction(({names,palette,who,skip})=>{
   const els=Array.from(document.querySelectorAll("#podStage .vs-person"))
   if(els.length!==(skip<0?5:4))return false
   const c=document.createElement("canvas"),x=c.getContext('2d')
   const seen=new Set(),details=[]
   for(const e of els){
    const whoSees=e.dataset.own==="true"?who:names.findIndex(n=>e.innerText.startsWith(n))
    if(whoSees<0)return false
    const media=e.querySelector("video")
    if(!media?.videoWidth)return false
    const screen=e.dataset.screen==="true"
    if(screen?whoSees!==2:whoSees===skip)return false
    const expect=screen?[24,192,48]:palette[whoSees]
    x.drawImage(media,0,0,60,34)
    const rgb=Array.from(x.getImageData(3,3,1,1).data).slice(0,3)
    if(rgb.some((v,i)=>Math.abs(v-expect[i])>58))return false
    const id=screen?"Bildschirm":names[whoSees]
    seen.add(id);details.push([id,...rgb])
   }
   return seen.size===els.length?details:false
 },{names,palette,who,skip},{timeout:19000})
 console.log(names[who],JSON.stringify(await eyes.jsonValue()));await eyes.dispose()
}
async function run(){
 const c=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
 const pages=[],mix=process.argv.includes('--mixed')?await webkit.launch():null
 try{
    const tones=[381,611,891,1121]
    let h,code
    for(const [i,tone]of tones.entries()){
      const p=await participant(mix&&i===1?mix:c,tone,base+'#podcast',[1280,390,820,320][i])
      pages.push(p);await pictures(p,i)
      if(!i){h=p;await h.fill("#podTitle","Vier Stimmen")}
      await setup(p,names[i],code)
      if(!i){await h.waitForSelector("#podInvite:visible");code=await h.innerText("#podKey")}
      else{await admit(h,p);await waitReady(h,i+1)}
      await p.click("#podCamSwitch")
    }
    await pages[2].click("#podScreen")
    await Promise.all(pages.map((p,i)=>view(p,i)))
    await pages[1].click("#podCamSwitch")
    await Promise.all(pages.map((p,i)=>view(p,i,1)))
    await pages[1].click("#podCamSwitch")
    await Promise.all(pages.map((p,i)=>view(p,i)))
    await h.click("#podStart");await pages.at(-1).waitForSelector("#podLocalStop:visible")
    await h.waitForTimeout(4250)
    await screenshot(h,"alle");await screenshot(pages.at(-1),"klein")
    await h.click("#podStop")
    await h.waitForSelector("#podEditNow:visible",{timeout:48000})
    const end=await inspect(h)
    assert.equal(end.videos.length,5)
    assert.ok(end.videos.every(x=>x.done&&!x.partial&&x.bytes>1000))
    for(const p of pages.slice(1)){
       await p.waitForSelector("#podDelivered:visible")
       const data=await inspect(p)
       assert.equal(data.videos.length,p===pages[2]?2:1)
       for(const x of data.videos)assert.equal(end.videos.filter(y=>x.sha===y.sha).length,1)
    }
    await h.click("#podEditNow")
    await download(h,"#podZip","folge.zip")
    execFileSync("python3",["-c",`import zipfile,io,json,wave,sys,runpy
q=runpy.run_path("tests/check-podcast.py")
z=zipfile.ZipFile(sys.argv[1])
assert not z.testzip() and len(json.loads(z.read('Videospuren.json'))['tracks'])==5
stems=sorted(n for n in z.namelist() if n[0].isdigit() and n.endswith(".wav"))
assert len(stems)==4
for i,f in enumerate(stems):
 a=q['wav'](z.read(f))
 levels=q['tones'](a,[381,611,891,1121],48000)
 print(f,len(a),levels)
 assert levels[i]>.11 and all(v<.008 for j,v in enumerate(levels) if i!=j)`,path.join(output,"folge.zip")],{stdio:"inherit"})
    await h.click("#podToCut");await h.waitForSelector("#cutDesk:visible")
    assert.equal(await h.locator("#cutTrack option").count(),4)
    assert.deepEqual(errors,[])
    console.log("OK Fünf Bilder und vier Tonspuren",mix?"gemischt":"Chromium")
 }catch(e){
   for(const [i,p]of pages.entries())console.error(i,await p.locator("#podStage .vs-person").evaluateAll(els=>els.map(e=>[e.innerText,e.querySelector("video")?.videoWidth,e.dataset.own])))
   throw e
 }finally{await c.close();await mix?.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
