// Optional WebKit to WebKit relay check. Only loopback, disposable credentials.
const {webkit,chromium}=require("playwright")
const studio=require("./podcast.cjs")
const {randomUUID,randomInt}=require("node:crypto")
const assert=require("node:assert/strict")
const path=require("node:path")
const {execFileSync}=require("node:child_process")
const port=randomInt(39900,44000), password=randomUUID()
const relay=new (require("node-turn"))({
  listeningPort:port,listeningIps:["127.0.0.1"],relayIps:["127.0.0.1"],
  authMech:"long-term",credentials:{test:password},debug:()=>{}
})
async function run(){
  const b=process.argv.includes('--chrome')?
    await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined}):await webkit.launch()
  relay.start()
  try{
    async function device(f,code){
      const p=await studio.participant(b,f)
      await p.click("#podMode")
      if(!code)await p.fill("#podTitle","Folge Alpha")
      await p.locator('#podNetwork summary').click()
      await p.fill("#podTurn","turn:127.0.0.1:"+port)
      await p.fill("#podUser","test")
      await p.fill("#podPass",password)
      await p.evaluate(()=>{
        window.candidateTypes=[]
        const Base=window.RTCPeerConnection
        window.RTCPeerConnection=class extends Base{
          constructor(options){
            super({...options,iceTransportPolicy:'relay'})
            this.addEventListener("icecandidate",e=>{
              if(e.candidate?.type)candidateTypes.push(e.candidate.type)
            })
          }
        }
      })
      await studio.setup(p,"Teststimme "+f,code)
      return p
    }
    const a=await device(381)
    await a.waitForSelector("#podInvite:visible")
    const link=await a.inputValue("#podLink")
    assert.equal(link.includes(password),false)
    const g=await device(611,await a.innerText("#podKey"))
    await studio.admit(a,g)
    await studio.waitReady(a,2)
    for(const p of [a,g]){
      assert.equal(await p.inputValue("#podPass"),"")
      const types=await p.evaluate(()=>Array.from(new Set(candidateTypes)))
      assert.deepEqual(types,["relay"])
    }
    await a.click("#podStart")
    await g.waitForSelector("#podLocalStop:visible")
    await a.waitForTimeout(4250)
    await a.click("#podMark")
    await a.click("#podStop")
    await a.waitForSelector("#podEditNow:visible")
    await g.waitForSelector("#podDelivered:visible")
    await a.click("#podEditNow")
    await studio.download(a,"#podZip","relayed.zip")
    execFileSync("python3",[path.resolve(__dirname,"check-podcast.py"),path.join(studio.output,"relayed.zip"),"381","611"],{stdio:"inherit"})
    assert.deepEqual(studio.errors,[])
    console.log("Zwei Profile über TURN, Ausgabe geprüft")
  }finally{await b.close();relay.stop()}
}
// The temporary relay keeps timers for expired allocations.
run().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)})
