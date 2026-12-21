// Real MediaRecorder. Sources are an oscillator and a canvas, never the device or user desktop.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const file=path.resolve(__dirname,'../index.html'),bytes=fs.readFileSync(file);
const live=process.argv.includes('--pages');
const url=live?'https://godmodeai2025.github.io/audio-screen-studio/':pathToFileURL(file).href;
const engine=process.argv.includes('--webkit')?webkit:chromium;
const errors=[];
function fake(){
  window.inputsRequested=0;
  const capture=async video=>{
    window.inputsRequested++;
    const audio=new AudioContext(),node=new OscillatorNode(audio,{frequency:550}),dest=audio.createMediaStreamDestination();
    node.connect(dest);node.start();await audio.resume();
    const out=dest.stream;
    if(video){
      const canvas=document.createElement('canvas'),p=canvas.getContext('2d');
      canvas.width=480;canvas.height=270;
      const paint=()=>{
        p.fillStyle='#28066f';p.fillRect(0,0,480,270);
        p.fillStyle='#fff4c3';p.fillRect((performance.now()/6)%400,90,80,54);
        requestAnimationFrame(paint);
      };
      paint();out.addTrack(canvas.captureStream(24).getVideoTracks()[0]);
    }
    window.captureSources={node,dest,audio};
    return out;
  };
  // The studio subscribes to device changes. A prototype copy is not an EventTarget.
  const media=new EventTarget();
  Object.defineProperties(media,{getUserMedia:{value:()=>capture(false)},getDisplayMedia:{value:()=>capture(true)}});
  Object.defineProperty(navigator,'mediaDevices',{value:media,configurable:true});
  window.captureStub=media;
}
async function inspect(pg){
  return pg.evaluate(async()=>{
    function read(r){return new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
    const db=await read(indexedDB.open('aufnahmestudio-zwischenstand'));
    const takes=await read(db.transaction('takes').objectStore('takes').getAll());
    const parts=await read(db.transaction('parts').objectStore('parts').getAll());
    db.close();
    const sum=await crypto.subtle.digest('SHA-256',await new Blob(parts).arrayBuffer());
    const sha=Array.from(new Uint8Array(sum),c=>c.toString(16).padStart(2,'0')).join('');
    return {takes:takes.length,parts:parts.length,size:takes[0]?.size,mime:takes[0]?.mimeType,sha};
  });
}
async function scenario(browser,kind,finish){
  const c=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
  await c.addInitScript(fake);
  async function tab(){
    const p=await c.newPage();p.setDefaultTimeout(10500);
    p.on('pageerror',err=>errors.push(err.message));p.on('dialog',d=>d.accept());
    const response=await p.goto(url);
    assert((await response.body()).equals(bytes));
    await p.waitForFunction(()=>+document.getElementById('libCount').textContent>=1);
    assert.equal(await p.evaluate(()=>inputsRequested),0);
    return p;
  }
  try{
    const p=await tab();
    assert(await p.evaluate(()=>!!window.captureStub&&window.captureStub===navigator.mediaDevices&&Object.hasOwn(navigator.mediaDevices,'getUserMedia')&&Object.hasOwn(navigator.mediaDevices,'getDisplayMedia')));
    await p.click(kind==='screen'?'#btnRecScreen':'#btnRecAudio');
    await p.waitForSelector('#btnStopRec:enabled');
    await p.waitForFunction(()=>document.querySelector('#saveState').textContent.includes('abschnittsweise'));
    await p.waitForTimeout(1850);
    if(finish==='normal'||finish==='drop'){
      await p.click(finish==='normal'?'#btnStopRec':'#discard');
      await p.waitForSelector('#btnRecAudio:enabled');
      if(finish==='normal')await p.waitForFunction(()=>+document.querySelector('#libCount').textContent===2);
      const state=await inspect(p);
      assert.equal(state.parts+state.takes,0);
      assert.equal(+await p.innerText('#libCount'),finish==='normal'?2:1);
      return {kind,finish,removed:true};
    }
    const parallel=await tab();
    await parallel.waitForTimeout(425);
    assert(!await parallel.isVisible('#interrupted'));
    await parallel.close();
    if(finish==='erase')await p.click('#btnPauseRec');
    const before=await inspect(p);
    assert.equal(before.takes,1);assert(before.parts>0);
    if(engine===chromium){
      const controller=await c.newCDPSession(p);
      const event=p.waitForEvent('crash');
      controller.send('Page.crash').catch(()=>{});
      await event;
    }else await p.close();
    const next=await tab();
    await next.waitForSelector('#interrupted:visible');
    const checkpoint=await inspect(next);
    assert(checkpoint.parts>=before.parts);
    assert.equal(checkpoint.takes,1);
    assert.equal(await next.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(finish==='erase'){
      await next.click('[data-take=erase]');await next.waitForSelector('#interrupted',{state:'hidden'});
      const state=await inspect(next);assert.equal(state.parts+state.takes,0);
      assert.equal(+await next.innerText('#libCount'),1);
      return {kind,finish,removed:true};
    }
    const download=async selector=>{
      const [d]=await Promise.all([next.waitForEvent('download'),next.click(selector)]);
      const data=fs.readFileSync(await d.path());
      assert.equal(data.length,checkpoint.size);
      assert.equal(createHash('sha256').update(data).digest('hex'),checkpoint.sha);
      if(process.env.RECOVERY_OUTPUT)fs.writeFileSync(path.join(process.env.RECOVERY_OUTPUT,engine.name()+'-'+kind+'-'+d.suggestedFilename().split('.').pop()),data);
    };
    await download('[data-take=original]');
    await next.click('[data-take=recover]');
    await next.waitForFunction(()=>document.querySelector('#recTitleInput').value.startsWith('Teilaufnahme'));
    await next.waitForSelector('#interrupted',{state:'hidden'});
    const state=await inspect(next);
    assert.equal(state.parts+state.takes,0);
    await download('#btnDlWebm');
    await next.reload();
    await next.waitForFunction(()=>document.querySelector('#recTitleInput').value.startsWith('Teilaufnahme'));
    if(checkpoint.mime.includes('webm')){
      const [d]=await Promise.all([next.waitForEvent('download'),next.click('#btnFinalizeWebM')]);
      const binary=fs.readFileSync(await d.path());
      assert(binary.length>0&&binary.length<=checkpoint.size);
      const pos=binary.indexOf(Buffer.from([0x18,0x53,0x80,0x67]));
      assert(pos>=0);
      assert.equal(Number(binary.readBigUInt64BE(pos+4)-(1n<<56n)),binary.length-pos-12);
      if(process.env.RECOVERY_OUTPUT)fs.writeFileSync(path.join(process.env.RECOVERY_OUTPUT,engine.name()+'-'+kind+'-closed.webm'),binary);
    }
    const player=kind==='screen'?'#playerVideo':'#playerAudio';
    await next.locator(player).evaluate(el=>{el.muted=true;return el.play()});
    await next.waitForFunction(id=>document.querySelector(id).currentTime>.55,player);
    const played=await next.locator(player).evaluate(el=>({time:el.currentTime,width:el.videoWidth}));
    if(kind==='screen')assert(played.width>0);
    assert.equal(+await next.innerText('#libCount'),2);
    assert.equal(await next.evaluate(()=>inputsRequested),0);
    await download('#btnDlWebm');
    return {kind,finish,checkpoint,parallelHidden:true,removed:true,played,byteEqual:true,reopenedMic:false};
  }finally{await c.close()}
}
(async()=>{
  const b=await engine.launch({executablePath:engine===chromium?process.env.CHROMIUM_PATH:undefined});
  try{
    for(const [kind,action] of [['audio','restore'],['screen','restore'],['audio','erase'],['audio','normal'],['audio','drop']]){
      console.log(JSON.stringify({version:b.version(),source:live?'Pages':'file',event:engine===chromium?'Page.crash':'Tab closed',...await scenario(b,kind,action)}));
    }
    assert.deepEqual(errors,[]);
  }finally{await b.close()}
})().catch(err=>{console.error(err.stack?.slice(0,740),errors);process.exitCode=1});
