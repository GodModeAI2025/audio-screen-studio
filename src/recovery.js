// A separate data-only room for the original pair. Camera, mic and the original
// invitation are never reopened. Resume requires an explicit action on each device.
let transfer;
const returnBox=$("podReturn");
function transferRow(p,row){
  for(const [id,key]of Object.entries(p.returns||{})){
    const index=p.tracks.findIndex(t=>t.id===id);
    if(index<0||!key||p.transferred||!p.guest&&p.complete)continue;
    const t=p.tracks[index],btn=document.createElement("button");
    btn.textContent=p.guest?"Spuren nachliefern":"Nachholen · "+(index+1)+" · "+t.name;
    btn.setAttribute("aria-label",btn.textContent+" · "+p.title+" · "+stamp(p.created));
    btn.onclick=action(async()=>{
      if(room||transfer)return;
      const task=transfer={p,t,key};
      put("podReturnName",p.title+" · "+t.name);
      put("podReturnTitle",p.guest?"Spuren nachliefern":"Fehlende Spuren empfangen");
      put("podReturnHelp",p.guest?"Der ursprüngliche Host kann den Rest deiner Ton- und Videokopien einschließlich lokal weitergelaufener Abschnitte erhalten. Höre die Kopie vorher ab. Nur auf deinen ausdrücklichen Wunsch startet die Übertragung.":
        "Bitte die Person, in ihrer Gastkopie „Spuren nachliefern“ zu wählen. Vorhandene Teile werden verglichen. Es werden nur fehlende Teile angehängt.");
      put("podReturnStart",p.guest?"Meine Kopien senden":"Empfang öffnen");
      put("podReturnText","");$("podReturnPath").value="direct";$("podReturnAddr").value="";
      $("podReturnAddr").readOnly=!p.guest;$("podReturnPath").disabled=$("podReturnStart").disabled=false;
      visible("podReturnAddrLabel",false);returnBox.showModal();
      task.acquire=await mediaLock("podcast/"+p.id);
      if(transfer!==task){if(task.acquire)task.acquire();return}
      if(task.acquire===false){$("podReturnStart").disabled=true;put("podReturnText","Diese Folge ist gerade in einer anderen Ansicht geöffnet.")}
    });
    row.querySelector(".p-tools").append(btn);
  }
}
$("podReturnPath").onchange=()=>{
  visible("podReturnAddrLabel",$("podReturnPath").value==="relay");
  put("podReturnText",$("podReturnPath").value!=="relay"?"":transfer?.p.guest?"Füge die 64 Zeichen des Hosts ein.":"Öffne zuerst den Empfang und teile dann die angezeigte Adresse privat mit dem Gast.");
};
$("podReturnAddr").onclick=()=>{if($("podReturnAddr").readOnly)$("podReturnAddr").select()};
$("podReturnClose").onclick=()=>returnBox.close();
function stopTransfer(){
  const job=transfer;transfer=null;
  if(!job)return;
  clearTimeout(job.timer);job.wire?.end();
  if(job.acquire)job.acquire();
}
returnBox.onclose=()=>{stopTransfer();$("podReturnAddr").value="";showArchive().catch(trouble)};
addEventListener("pagehide",stopTransfer);
const digestOf=async buf=>b64(await crypto.subtle.digest("SHA-256",buf));
function routeKey(p,t,slot,n){return slot<0?[p.id,t.id,n]:[p.id,t.id,slot,n]}
async function routeBlock(p,t,slot,n){return get(slot<0?"blocks":"shot-parts",routeKey(p,t,slot,n))}
async function enumerateParts(p,t){
  const audio=await stats(p.id,t.id),n=Math.ceil(audio.frames/BLOCK);
  const items=[{slot:-1,length:audio.frames*2,count:n,partial:!!audio.partial,time:audio.time||audio.frames/RATE}];
  for(const m of (await movieList(p.id)).filter(x=>x.track===t.id)){
    const {slot,kind,mime,start,width,height,duration,count,length}=m;
    items.push({slot,kind,mime,start,width,height,duration:duration||0,count,length,partial:!!m.partial||!m.done});
  }
  return items;
}
function tryReturn(job,link,payload){
  if(transfer!==job||job.link!==link||!link.send(payload))throw new UserError("Verbindung unterbrochen. Versuche den Abgleich erneut.");
}
async function requestRest(job,l){
  const {p,t,manifest}=job;
  const item=manifest[job.index];
  if(!item){
    const original=p.tracks.find(x=>x.id===t.id);
    const all=await Promise.all(p.tracks.map(x=>stats(p.id,x.id)));
    const full=all.every(s=>s.frames&&!s.partial);
    p.frames=Math.max(p.frames||0,...all.map(s=>s.frames));
    p.to=Math.max(p.to||0,p.frames);p.complete=!!original&&full&&!(await movieList(p.id)).some(m=>!m.done||m.partial);
    await saveProject(p);
    tryReturn(job,l,{op:"delivered"});
    job.finished=true;put("podReturnText","Alle verfügbaren Teile sind auf diesem Gerät. Prüfe Zeitachse und Teilspuren vor dem Export.");return;
  }
  const m=job.current=item.slot<0?null:(await get("shots",[p.id,t.id,item.slot])||
    newMovie(p.id,t.id,item.slot,item.kind,item.mime,item.start,item.width,item.height));
  const cursor=m||await stats(p.id,t.id);
  job.n=m?m.count:Math.ceil(cursor.frames/BLOCK);job.bytes=m?m.length:cursor.frames*2;
  if(job.n>item.count||job.bytes>item.length)throw new UserError("Die Gastkopie ist kürzer als der gesicherte Stand. Der Bestand bleibt erhalten.");
  const tail=job.n?await digestOf(await routeBlock(p,t,item.slot,job.n-1)):"";
  tryReturn(job,l,{op:"offset",index:job.index,n:job.n,tail});
}
function resumeInfo(job){
  if(transfer!==job)return;
  const item=job.manifest[job.index];
  if(item)put("podReturnText",(item.slot<0?"Ton":motionName(item))+" · "+job.n+" von "+item.count+" Teilen · "+job.manifest.length+" Spuren");
}
async function supply(job,l){
  if(job.busy||!job.manifest||!job.offsetReady)return;
  job.busy=true;
  const {p,t}=job;
  const item=job.manifest[job.index];
  try{
    while(transfer===job&&job.link===l&&job.sent<item.count&&job.sent-job.n<10){
      const n=job.sent;
      const bytes=await routeBlock(p,t,item.slot,n);
      tryReturn(job,l,{op:"chunk",n,index:job.index,value:b64(bytes),sum:await digestOf(bytes)});
      job.sent++;
    }
    if(job.n===item.count){
      job.offsetReady=false;tryReturn(job,l,{op:"seal",index:job.index});
    }
  }finally{job.busy=false}
}
async function acceptRest(job,l,m){
  const {p,t}=job;
  if(m.op==="source"){
    if(!Array.isArray(m.items)||m.items.length<1||m.items.length>241)throw Error();
    const seen=new Set();
    for(const [i,v] of m.items.entries()){
      if(!Number.isInteger(v.slot)||(i===0?v.slot!==-1:v.slot<0||v.slot>=240)||seen.has(v.slot)||
         ![v.count,v.length].every(x=>Number.isSafeInteger(x)&&x>=0)||v.length>2**36||v.count>8000000||
         (i&&(!["camera","screen"].includes(v.kind)||!/^video\/(?:mp4|webm)(?:;[\w\s=.,-]{0,80})?$/i.test(v.mime)||
         ![v.width,v.height,v.start,v.duration].every(a=>Number.isFinite(a)&&a>=0))))throw Error();
      seen.add(v.slot);
    }
    job.manifest=m.items;job.index=0;await requestRest(job,l);return;
  }
  if(m.op==="conflict")throw new UserError("Die vorhandene Spur weicht ab. Die App überschreibt sie nicht. Verwende den manuellen WAV-Import.");
  if(!job.manifest||m.index!==job.index)return;
  const v=job.manifest[job.index];
  if(m.op==="chunk"){
    if(m.n!==job.n||m.n>=v.count||typeof m.value!=="string"||m.value.length>21000)throw Error();
    const bytes=unbase(m.value).buffer;
    if(!bytes.byteLength||await digestOf(bytes)!==m.sum||bytes.byteLength+job.bytes>v.length)throw Error();
    const stored=await get("projects",p.id);if(stored?.rev!==p.rev||activeProject(stored)||transfer!==job)throw new UserError("Die Folge wurde nebenan geändert. Öffne die Übersicht erneut.");
    if(v.slot<0){
      if(bytes.byteLength>BLOCK*2||bytes.byteLength%2||job.bytes!==job.n*BLOCK*2)throw Error();
      await tx(["blocks","seals"],"readwrite",tr=>{
        tr.objectStore("seals").delete([p.id,t.id]);tr.objectStore("blocks").add(bytes,[p.id,t.id,job.n]);
      });
    }else{
      if(bytes.byteLength>PIECE)throw Error();
      job.current.done=false;await commitPieces(job.current,bytes);
    }
    job.bytes+=bytes.byteLength;++job.n;resumeInfo(job);tryReturn(job,l,{op:"ack",index:job.index,n:job.n});
  }else if(m.op==="seal"&&job.bytes===v.length&&v.count===job.n){
    if(job.current){
      job.current.done=true;job.current.partial=!!v.partial;job.current.duration=v.duration;await writeShot(job.current);
    }else{
      const meta=await stats(p.id,t.id);
      await sealTrack(p.id,t.id,{frames:job.bytes/2,blocks:job.n,time:job.bytes/(RATE*2),partial:!!v.partial,lines:meta.lines||[]});
    }
    job.index++;await requestRest(job,l);
  }
}
async function returnMessage(job,l,m){
  if(transfer!==job||l!==job.link||job.finished)return;
  if(!job.p.guest)return acceptRest(job,l,m);
  if(m.op==="offset"&&Number.isInteger(m.index)){
    const item=job.manifest[m.index];
    if(!item||!Number.isInteger(m.n)||m.n<0||m.n>item.count)throw Error();
    if(m.n&&await digestOf(await routeBlock(job.p,job.t,item.slot,m.n-1))!==m.tail){
      tryReturn(job,l,{op:"conflict"});throw new UserError("Am Host liegt eine andere Fassung. Schicke die WAV-Datei nach Prüfung manuell.");
    }
    job.n=job.sent=m.n;job.index=m.index;job.offsetReady=true;
    resumeInfo(job);await supply(job,l);
  }else if(m.op==="ack"&&m.index===job.index&&m.n===job.n+1&&m.n<=job.sent){
    job.n=m.n;resumeInfo(job);await supply(job,l);
  }else if(m.op==="delivered"){
    job.p.transferred=true;await saveProject(job.p);job.finished=true;
    put("podReturnText","Der Host hat die gespeicherten Teile bestätigt. Deine Kopie bleibt hier verfügbar.");
  }
}
$("podReturnStart").onclick=async()=>{
  const job=transfer;if(!job)return;
  const relay=$("podReturnPath").value==="relay",addr=$("podReturnAddr").value.trim();
  const host=!job.p.guest;
  if(relay&&!host&&!/^[a-f0-9]{64}$/.test(addr)){put("podReturnText","Übernimm die 64 Zeichen der Relay-Adresse des Hosts.");return}
  job.wire?.end();
  const report=t=>{if(transfer===job&&!job.finished)put("podReturnText",t)};
  const failure=e=>{
    if(transfer!==job||job.finished)return;
    job.wire?.end();$("podReturnStart").disabled=$("podReturnPath").disabled=false;
    report(e instanceof UserError?e.message:"Nachlieferung unterbrochen. Versuche es erneut oder nutze die lokale Datei.");
  };
  $("podReturnPath").disabled=$("podReturnStart").disabled=true;report("Abgleich vorbereiten …");
  try{
    const wire=job.wire=new paths.Wire({key:"nachlieferung/"+job.key,turn:relay?[]:iceServers(),host,relay,relayId:addr},{
      status:report,retry:failure,
      ready:code=>{
        if(relay)$("podReturnAddr").value=code.slice(-64);
        report("Bereit zum Empfang. Öffne nun die Gastkopie.");
      },
      up:l=>{
        if(transfer!==job||job.link&&job.link!==l){l.close();return}
        job.link=l;job.offsetReady=false;
        if(!host)enumerateParts(job.p,job.t).then(items=>{job.manifest=items;tryReturn(job,l,{op:"source",items})}).catch(failure);
      },
      down:l=>{if(l===job.link){job.link=null;report("Verbindung unterbrochen. Warte auf die ursprüngliche Gegenstelle …")}},
      message:(l,m)=>returnMessage(job,l,m).catch(failure)
    });
    await wire.run();
  }catch(e){failure(e)}
};
