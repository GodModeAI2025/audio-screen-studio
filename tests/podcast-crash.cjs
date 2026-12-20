// Real renderer crash, synthetic audio, real data channel and an isolated signal broker.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const {participant,base,setup,admit,waitReady,download,errors}=require('./podcast.cjs');
async function snapshot(page){
  return page.evaluate(async()=>{
    function done(r){return new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})}
    const db=await done(indexedDB.open('aufnahmestudio-podcast'));
    try{
      const p=(await done(db.transaction('projects').objectStore('projects').getAll()))[0];
      const audio=[];
      for(const t of p.tracks){
        const range=IDBKeyRange.bound([p.id,t.id,0],[p.id,t.id,Number.MAX_SAFE_INTEGER]);
        const data=await done(db.transaction('blocks').objectStore('blocks').getAll(range));
        audio.push(Array.from(new Uint8Array(await new Blob(data).arrayBuffer())));
      }
      return {audio,chapters:p.chapters.length,complete:p.complete};
    }finally{db.close()}
  });
}
async function run(browser){
  const host=await participant(browser,381);
  await setup(host,'Host');await host.waitForSelector('#podInvite:visible');
  const guest=await participant(browser,611);
  await setup(guest,'Gast',await host.innerText('#podKey'));await admit(host,guest);
  await waitReady(host,2);
  await host.click('#podStart');
  await host.waitForSelector('#podMark:visible');
  await host.waitForTimeout(1400);await host.click('#podMark');
  await host.waitForFunction(()=>document.querySelector('#podFlags').innerText.includes('Kapitel 1'));
  const check=await snapshot(host);
  assert(check.audio.every(x=>x.length>16000));
  const ctx=host.context();
  const c=await ctx.newCDPSession(host);
  const event=host.waitForEvent('crash',{timeout:10000});
  c.send('Page.crash').catch(()=>{});
  await event;
  const next=await ctx.newPage();
  next.on('pageerror',e=>errors.push(e.message));
  const response=await next.goto(base);
  assert((await response.body()).equals(fs.readFileSync(require('node:path').resolve(__dirname,'../index.html'))));
  assert.equal(await next.evaluate(()=>mics.length),0);
  await next.click('#podMode');await next.waitForSelector('#podProjects button:visible');
  const first=next.locator('#podProjects button').first();
  const state=await snapshot(next);
  assert.equal(state.chapters,1);assert.equal(state.complete,false);
  assert.equal(state.audio.length,2);
  for(const [i,t] of state.audio.entries())assert(Buffer.from(t).subarray(0,check.audio[i].length).equals(Buffer.from(check.audio[i])));
  if(await guest.isVisible('#podLocalStop')){
    await guest.click('#podLocalStop');await guest.click('#podYes');
  }
  await guest.waitForSelector('#podBackup:visible',{timeout:15000});
  const guestCopy=await download(guest,'#podBackup','gastkopie.wav');
  const start=Date.now();
  while((await first.innerText()).includes('prüfen')&&Date.now()-start<37000){
    const old=await first.elementHandle();
    await next.waitForTimeout(710);await old.click();
    await next.waitForFunction(b=>!b.isConnected,old);
  }
  assert.match(await first.innerText(),/Bearbeiten|Fortsetzen|Öffnen/);
  await first.click();await next.waitForSelector('#podIncomplete:visible');
  assert.equal(await next.evaluate(()=>mics.length),0);
  const lengths=[];
  for(const [i,t] of state.audio.entries()){
    const data=await download(next,'#podTracks [data-stem] >> nth='+i,'spur-'+i+'.wav');
    assert.equal(data.subarray(0,4).toString(),'RIFF');
    assert.equal(data.readUInt32LE(24),48000);
    assert(data.subarray(44,44+t.length).equals(Buffer.from(t)),'PCM stimmt nicht mit Sicherung überein.');
    if(i===1)assert(guestCopy.subarray(44,44+t.length).equals(Buffer.from(t)));
    lengths.push(t.length/2);
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({version:browser.version(),event:'Page.crash',frames:lengths,unsealed:true,guestCopyFrames:(guestCopy.length-44)/2,pcmCompared:true,chapter:state.chapters,wait:Date.now()-start,reopenedMic:false}));
}
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try{await run(b)}finally{await b.close()}
})().catch(err=>{console.error(err.message.slice(0,880),err.stack.split('\n').filter(l=>l.includes('crash.cjs')).slice(-2));process.exitCode=1});
