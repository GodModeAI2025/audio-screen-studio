// Real browser actions on a synthetic invitation. No live broker or hardware.
const {chromium,webkit}=require("playwright")
const {participant,base,output,errors}=require("./podcast.cjs")
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs")
const opt=k=>process.argv.includes("--"+k)
const secret="TEST-TEST-TEST-TEST"
const facts=[]
const contrast=(text,paper)=>{
  const lum=c=>c.match(/\d+/g).slice(0,3).map(x=>x/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)
  const [a,b]=[lum(text),lum(paper)].sort((x,y)=>x-y)
  return (b+.05)/(a+.05)
}
async function run(){
 const b=await (opt("webkit")?webkit:chromium).launch()
 try{
  for(const [w,h] of [[320,680],[390,844],[820,920],[1440,940]]){
   const p=await participant(b,440,base+"#podcast="+secret,w)
   await p.setViewportSize({width:w,height:h})
   assert.equal(await p.inputValue("#podCode"),secret)
   assert.equal(await p.getAttribute("#podJoinChoice","aria-pressed"),"true")
   const use=async id=>{if(w<=400)await p.tap(id);else await p.click(id)}
   const measure=async(scope,key,mode,font)=>{
     await p.waitForTimeout(70)
     const result=await p.evaluate(scope=>{
       const region=document.querySelector(scope)
       const sizes=[...region.querySelectorAll('button,summary')].filter(el=>el.offsetWidth>0&&!el.closest('[hidden]')).map(el=>{
         const r=el.getBoundingClientRect()
         return {id:el.id||el.parentNode.id||el.innerText.slice(0,40),w:Math.round(r.width),h:Math.round(r.height),spill:Math.max(el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight)}
       })
       return {viewport:document.documentElement.scrollWidth-innerWidth,region:region.scrollWidth-region.clientWidth,sizes}
     },scope)
     facts.push({w,h,key,mode,font,...result})
     if(font===100&&mode==="dark"&&w<=400)await p.screenshot({path:path.join(output,key+"-"+w+".png"),mask:[p.locator("#podCode")],fullPage:key==="beitritt"})
   }
   for(const mode of ["light","dark"]){
    await p.emulateMedia({colorScheme:mode,reducedMotion:"reduce"})
    for(const font of [100,135]){
      await p.evaluate(n=>document.documentElement.style.fontSize=n+"%",font)
      await measure("#podLobby","beitritt",mode,font)
      await use("#podVision summary");await use("#podNetwork summary")
      await measure("#podLobby","optionen",mode,font)
      await use("#podVision summary");await use("#podNetwork summary")
      await use("#cutMode");await p.waitForSelector("#cutDialog[open]")
      const [fg,bg]=await p.evaluate(()=>{
        const n=document.querySelector("#cutTitle")
        const r=new Range();r.selectNodeContents(n)
        const s=getSelection();s.removeAllRanges();s.addRange(r)
        if(!s.toString().includes("Schnittstudio"))throw Error("Text nicht gewählt.")
        const css=getComputedStyle(n,"::selection");return [css.color,css.backgroundColor]
      })
      const score=contrast(fg,bg)
      await measure("#cutDialog","schnitt",mode,font)
      Object.assign(facts.at(-1),{fg,bg,score})
      await use("#cutClose");await p.locator("#cutDialog").waitFor({state:"hidden"})
      await p.waitForSelector("#podJoinChoice")
    }
   }
   await p.fill("#podCode","XXX");assert.ok(await p.isDisabled("#podProbe"))
   await p.fill("#podCode",base+"#podcast="+secret)
   assert.ok(await p.isEnabled("#podProbe"))
   await use("#podConsent")
   assert.ok(await p.isDisabled("#podEnter"))
   await p.fill("#podCode",secret+"-"+"a".repeat(64))
   assert.ok(!await p.isChecked("#podConsent"))
   assert.ok(await p.isVisible("#podRelayInfo")&&!await p.isVisible("#podNetwork"))
   assert.equal(await p.evaluate(()=>mics.length+connections.length),0)
   await p.context().close()
  }
  assert.deepEqual(errors,[])
  const failed=facts.filter(x=>x.viewport>1||x.region>1||x.score<4.5||x.sizes.some(v=>v.spill>3))
  console.log(facts.length,"Ansichten, Mindestkontrast",Math.min(...facts.filter(x=>x.score).map(x=>x.score)).toFixed(2))
  for(const f of failed.slice(0,8))console.log(f.w,f.key,f.mode,f.font,f.viewport,f.region,f.score,f.sizes.filter(v=>v.spill>3))
  assert.equal(failed.length,0)
 }finally{
  fs.writeFileSync(path.join(output,"ansicht.json"),JSON.stringify(facts,null,2))
  await b.close()
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
