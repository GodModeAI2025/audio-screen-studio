// Separate camera and display recordings, with a durable contiguous prefix per source.
// A segment and its byte counter commit together. The sender advances only after acknowledgement.
const PIECE=12288;
const movieRange=pid=>IDBKeyRange.bound([pid],[pid,[]]);
const movieKey=m=>[m.pid,m.track,m.slot];
const movieList=pid=>tx("shots","readonly",t=>t.objectStore("shots").getAll(movieRange(pid)));
const typeForVideo=()=>window.MediaRecorder&&["video/webm;codecs=vp8","video/mp4;codecs=avc1.42E01E","video/webm","video/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
const writeShot=m=>tx("shots","readwrite",t=>t.objectStore("shots").put(m,movieKey(m)));
const motionName=m=>m.kind==="camera"?"Kamera":"Bildschirm";
function newMovie(pid,track,slot,kind,mime,start,width,height){
  return {pid,track,slot,kind,mime,start,width,height,length:0,count:0,done:false,partial:false};
}
async function commitPieces(m,data){
  if(!data.byteLength)return;
  const next={...m,count:m.count+Math.ceil(data.byteLength/PIECE),length:m.length+data.byteLength};
  await tx(["shots","shot-parts"],"readwrite",t=>{
    const parts=t.objectStore("shot-parts");
    for(let i=0,n=m.count;i<data.byteLength;i+=PIECE)parts.add(data.slice(i,i+PIECE),[...movieKey(m),n++]);
    t.objectStore("shots").put(next,movieKey(m));
  });
  Object.assign(m,next);
}
function prepareMovies(r){
  const job=r.movie={entries:[],live:{},finished:false,errors:false};
  const turn=()=>{
    if(!r.capture||r.movie!==job||r.stopping||r.closed)return;
    const left=r.start-now()-r.offset;
    if(left>1){r.startMotion=setTimeout(turn,left);return}
    for(const k of ["camera","screen"])if(r.localPic[k])startMovie(r,k);
  };
  turn();
}
function movieIssue(r,reason){
  if(r.movie)r.movie.errors=true;
  if(r.capture)r.capture.interrupted=true;
  if(room===r)warning(reason+" Prüfe die vorhandenen Teilspuren.");
}
function startMovie(r,kind){
  const job=r.movie,track=camTrack(r.localPic[kind]);
  if(!job||job.live[kind]||!track||r.stopping||!r.project)return;
  try{
    if(job.entries.length>=240)throw Error();
    const mimeType=typeForVideo();if(!mimeType)throw Error();
    const {width=0,height=0}=track.getSettings();
    const videoBitsPerSecond=height>1080?10000000:height>720?4500000:height>500?2300000:950000;
    const rec=new MediaRecorder(new MediaStream([track]),{mimeType,videoBitsPerSecond});
    const info=newMovie(r.project.id,r.localId,job.entries.length,kind,mimeType,Math.max(0,now()+r.offset-r.start),width,height);
    let resolve;
    const part={info,rec,marks:[],writes:Promise.resolve(),sent:0,confirmed:0,closed:new Promise(ok=>resolve=ok)};
    rec.ondataavailable=ev=>{
      if(!ev.data?.size||part.sealing)return;
      const at=Math.max(0,now()+r.offset-r.start);
      part.writes=part.writes.then(async()=>{
        if(part.failed)return;
        if(!info.count&&/^video\/(mp4|webm)/.test(ev.data.type))info.mime=ev.data.type;
        info.until=at;
        await commitPieces(info,await ev.data.arrayBuffer());
        if(!r.host){
          // A mark covers a whole recorder chunk, including all its transport packets.
          part.marks.push({until:at,count:info.count,length:info.length});
          pumpMovies(r);
        }
      }).catch(e=>{
        part.failed=info.partial=true;movieIssue(r,"Bildspeicher unterbrochen.");
        if(rec.state!=="inactive")rec.stop();
        if(e.name==="QuotaExceededError")action(()=>storageFailure(r,e))();
      });
    };
    rec.onstop=()=>{
      if(part.sealing)return;
      part.sealing=true;clearTimeout(part.deadline);
      if(job.live[kind]===part)delete job.live[kind];
      part.writes.then(async()=>{
        info.done=true;info.duration=part.elapsed??Math.max(0,now()+r.offset-r.start-info.start);
        if(!info.length||part.failed){info.partial=true;movieIssue(r,"Die "+motionName(info)+" wurde nur teilweise gespeichert.")}
        await writeShot(info);
      }).catch(()=>{info.partial=true;movieIssue(r,"Videospur unvollständig.")}).finally(()=>{part.finalized=true;resolve();pumpMovies(r)});
    };
    rec.onerror=()=>{part.failed=info.partial=true;movieIssue(r,"Die Videoaufzeichnung wurde unterbrochen.")};
    rec.start(550);
    job.entries.push(part);job.live[kind]=part;
    part.writes=writeShot(info).catch(()=>{part.failed=info.partial=true;movieIssue(r,"Videospur konnte nicht angelegt werden.")});
  }catch{movieIssue(r,"Für dieses Gerät ist keine lokale Videoaufzeichnung verfügbar. Die Tonspur läuft weiter.")}
}
function stopMovie(r,kind){
  const job=r.movie,part=job?.live[kind];
  if(!part)return;
  delete job.live[kind];
  part.elapsed=Math.max(0,now()+r.offset-r.start-part.info.start);
  if(part.rec.state!=="inactive")part.rec.stop();
  part.deadline=setTimeout(()=>{if(!part.sealing){part.failed=true;part.rec.onstop()}},6500);
}
async function finishMovies(r,discard=false){
  clearTimeout(r.startMotion);
  const job=r.movie;
  for(const kind of ["camera","screen"]){
    stopMovie(r,kind);if(!discard){stopMedia(r.localPic[kind]);r.localPic[kind]=null}
  }
  if(!job)return;
  await Promise.all(job.entries.map(x=>x.closed));
  job.finished=true;if(discard){r.movie=null;return}
  if(!r.host)pumpMovies(r);
}
async function filmPacket(index,n,data){
  const a=new Uint8Array(data.byteLength+41),v=new DataView(a.buffer);
  v.setUint32(0,0xffffffff);a[4]=index;v.setUint32(5,n);a.set(new Uint8Array(data),9);
  a.set(new Uint8Array(await crypto.subtle.digest("SHA-256",a.subarray(0,-32))),a.length-32);
  return a.buffer;
}
async function receiveMovie(r,l,data){
  if(!r.capture||!l.seat||r.storageBlocked||l.seat.final||data.byteLength<42||data.byteLength>PIECE+41)return;
  const a=new Uint8Array(data),v=new DataView(data),slot=a[4],n=v.getUint32(5),m=l.seat.shots?.[slot];
  if(!m||m.done||n>m.count)throw Error("film order");
  if(n===m.count){
    const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",a.subarray(0,-32)));
    if(!valid(r,l))return;
    if(!digest.every((x,i)=>x===a[a.length-32+i]))throw Error("film damage");
    const allowance=Math.max(0,(r.endFrames??r.authorized??0)/RATE)*5000000+16000000;
    if(l.seat.shots.reduce((a,b)=>a+b.length,0)>allowance)throw Error("film too large");
    const task=commitPieces(m,data.slice(9,-32));l.seat.writing=task;
    try{await task}catch(e){await storageFailure(r,e);return}
  }
  if(valid(r,l))send(l,{kind:"film-next",take:r.take,slot,n:m.count});
}
function resumeMovies(r,l){
  if(!r.movie||r.host)return;
  for(const part of r.movie.entries){
    part.link=null;part.ready=false;part.sealed=false;part.sealingSent=false;
  }
  pumpMovies(r);
}
async function movieMessage(r,l,msg){
  if(!r.capture||msg.take!==r.take||r.storageBlocked||!Number.isInteger(msg.slot)||msg.slot<0||msg.slot>=240)return;
  const slot=msg.slot;
  if(!r.host){
    const part=r.movie?.entries[slot];
    if(!part||part.link!==l||!Number.isInteger(msg.n)||msg.n<0||msg.n>part.info.count)return;
    if(msg.kind==="film-next"){
      if(!part.ready){part.ready=true;part.sent=msg.n}
      else if(msg.n>part.sent||msg.n<part.confirmed)return;
      part.confirmed=msg.n;part.sealed=!!msg.sealed&&msg.n===movieWindow(r,part).count;
      pumpMovies(r);pump(r);
    }
    return;
  }
  const seat=l.seat,shots=seat.shots??=[];
  if(seat.final)return;
  let m=shots[slot];
  if(msg.kind==="film-start"&&!m){
    if(slot!==shots.length||!["camera","screen"].includes(msg.source)||!/^video\/(?:mp4|webm)(?:;[\w\s=.,-]{0,80})?$/i.test(msg.mime)||
       ![msg.start,msg.width,msg.height].every(x=>Number.isFinite(x)&&x>=0)||msg.width>16384||msg.height>16384||msg.start>now()-r.start+5000)throw Error("film header");
    m=newMovie(r.project.id,seat.id,slot,msg.source,msg.mime,msg.start,msg.width,msg.height);
    shots.push(m);
    try{await writeShot(m)}catch(e){await storageFailure(r,e);return}
  }
  if(!m)return;
  if(msg.kind==="film-end"&&!m.done){
    if(msg.n!==m.count||msg.bytes!==m.length||!Number.isFinite(msg.duration))throw Error("film length");
    m.done=true;m.partial=!!msg.partial||!m.length;m.duration=Math.max(0,msg.duration);
    try{await writeShot(m)}catch(e){await storageFailure(r,e);return}
  }
  send(l,{kind:"film-next",take:r.take,slot,n:m.count,sealed:m.done});
}
function hostMovieStop(r,frames,rejoined){
  if(!r.movie)return;
  r.movie.stop=frames*1000/RATE;
  // A normal stop is the live stop signal. Never deliver video recorded while
  // offline after the host stopped. A delayed signal is treated like rejoining.
  r.movie.trim ||= rejoined||now()+r.offset-r.start-r.movie.stop>600;
}
function movieWindow(r,part){
  const job=r.movie,m=part.info,limit=(r.authorized||0)*1000/RATE;
  const stopped=job.stop!==undefined;
  const full=part.finalized&&(stopped&&!job.trim||m.start+(m.duration||0)<=limit);
  if(full)return m;
  // Retain only the newest authorized boundary and any unconfirmed ones.
  while(part.marks.length>1&&part.marks[1].until<=limit)part.marks.shift();
  const last=part.marks[0]?.until<=limit?part.marks[0]:null;
  const count=last?.count||0,length=last?.length||0;
  const done=!!(stopped&&part.finalized),partial=count<m.count||m.partial;
  if(done&&partial&&!job.trimmed){
    job.trimmed=true;
    put("podFlags","Stopp während der Unterbrechung. Spätere Bildteile bleiben ausschließlich in deiner lokalen Kopie.");
  }
  return {...m,count,length,done,partial,duration:Math.min(Math.max(0,(last?.until||0)-m.start),Math.max(0,limit-m.start))};
}
function pendingMovie(r){return !!r.movie?.entries.some(part=>!part.sealed)}
async function pumpMovies(r){
  const job=r.movie,l=r.links.get(r.hostId);
  if(!job||r.host||!job.entries.length||!valid(r,l)||!l.admitted||!r.capture||r.delivered||r.blocked||l.filmBusy||(!r.authorized&&job.stop===undefined))return;
  l.filmBusy=true;
  try{
    for(const part of job.entries){
      const m=part.info;
      if(part.link!==l){
        part.link=l;part.ready=false;part.sealingSent=false;
        if(!send(l,{kind:"film-start",take:r.take,slot:m.slot,source:m.kind,mime:m.mime,start:m.start,width:m.width,height:m.height}))return lost(r,l);
      }
    }
    let headroom=24-job.entries.reduce((n,p)=>n+(p.ready?p.sent-p.confirmed:0),0);
    for(let i=0;i<24&&headroom>0;i++){
      let progressed=false;
      for(const p of job.entries){
        if(!p.ready||p.sealed||!valid(r,l))continue;
        const m=movieWindow(r,p);
        if(p.sent<m.count){
          if(l.dc.bufferedAmount>145000||headroom<=0)return;
          const n=p.sent,buf=await get("shot-parts",[...movieKey(m),n]);
          if(!buf)throw new UserError("Das Gerät findet ein Bildpaket nicht mehr. Sichere die vorhandenen Spuren lokal.");
          const data=await filmPacket(m.slot,n,buf);
          if(!valid(r,l)||p.link!==l||r.blocked)return;
          if(!send(l,data))return lost(r,l);
          p.sent++;headroom--;progressed=true;
        }else if(m.done&&p.confirmed===m.count&&!p.sealingSent){
          p.sealingSent=send(l,{kind:"film-end",take:r.take,slot:m.slot,n:m.count,bytes:m.length,partial:m.partial,duration:m.duration});
          if(!p.sealingSent)return lost(r,l);
        }
      }
      if(!progressed)break;
    }
  }catch(e){trouble(e);lost(r,l)}
  finally{l.filmBusy=false}
}
function showTransfer(r){
  if(room!==r||!r.movie)return;
  const all=r.movie.entries,others=[...r.seats.values()].flatMap(seat=>seat.shots||[]);
  const count=all.length+others.length;
  visible("podTransfer",!!count);
  if(!count)return;
  const size=all.reduce((a,b)=>a+b.info.length,0)+others.reduce((a,b)=>a+b.length,0);
  const finished=r.host?all.filter(x=>x.info.done).length+others.filter(x=>x.done).length:all.filter(p=>p.sealed).length;
  const note=r.host?" auf diesem Gerät":" in deiner Kopie";
  put("podTransfer",count+(count===1?" Videospur":" Videospuren")+" · "+(size/1e6).toLocaleString("de-DE",{maximumFractionDigits:2})+" MB"+note+
    (r.stopping?" · "+finished+" von "+count+(r.host?" abgeschlossen":" beim Host bestätigt"):"")+(r.movie.errors?" · Teilaufnahme prüfen":""));
}
async function* movieBytes(m){
  let have=0;
  for(let n=0;n<m.count;n+=64){
    const range=IDBKeyRange.bound([...movieKey(m),n],[...movieKey(m),Math.min(n+63,m.count-1)]);
    const items=await tx("shot-parts","readonly",t=>t.objectStore("shot-parts").getAll(range));
    for(const item of items){have+=item.byteLength;yield new Uint8Array(item)}
  }
  if(have!==m.length)throw new UserError("Videodaten fehlen. Sichere die Originaldatei von der aufnehmenden Person.");
}
function movieFiles(e){
  const extras=[],index=[];
  for(const [i,m] of (e.movies||[]).entries()){
    if(!m.length)continue;
    const who=e.p.tracks.find(t=>t.id===m.track)?.name||"Person";
    const name=String(i+1).padStart(2,"0")+"-"+safeName(who)+"-"+motionName(m)+(m.mime.startsWith("video/mp4")?".mp4":".webm");
    extras.push({name,source:()=>movieBytes(m),type:m.mime,info:m});
    index.push({file:name,person:who,source:m.kind,offsetMs:Math.round(m.start),durationMs:Math.round(m.duration||0),width:m.width,height:m.height,bytes:m.length,complete:!!(m.done&&!m.partial)});
  }
  if(index.length)extras.push({name:"Videospuren.json",source:()=>[textBytes(JSON.stringify({version:1,audioFromMs:Math.round((e.p.from||0)*1000/RATE),tracks:index},null,2))]});
  return extras;
}
function clearPreviews(){
  for(const v of $("podClips").querySelectorAll("video")){v.pause();URL.revokeObjectURL(v.src)}
  $("podClips").replaceChildren();visible("podMotionFiles",false);
}
function renderMovies(e){
  clearPreviews();
  for(const f of movieFiles(e)){
    if(!f.info)continue;
    const m=f.info,section=document.createElement("section"),title=document.createElement("strong"),buttons=document.createElement("div");
    buttons.className="p-tools";
    title.textContent=f.name+" · ab "+clock(m.start/1000)+(m.done&&!m.partial?"":" · Teilaufnahme");
    const view=document.createElement("button"),save=document.createElement("button");
    view.textContent="Ansehen";save.textContent="Original sichern";
    for(const b of [view,save])b.setAttribute("aria-label",b.textContent+" · "+f.name);
    buttons.append(view,save);section.append(title,buttons);$("podClips").append(section);
    view.onclick=action(async()=>{
      view.disabled=true;
      try{
        const parts=[];for await(const chunk of movieBytes(m))parts.push(chunk);
        if(!during(e))return;
        const v=document.createElement("video");v.controls=true;v.playsInline=true;v.muted=true;
        v.setAttribute("aria-label",f.name);v.src=URL.createObjectURL(new Blob(parts,{type:m.mime}));
        v.onerror=()=>{if(during(e))put("podSaved","Vorschau nicht lesbar. Sichere das Original für einen kompatiblen Player.")};
        section.append(v);view.remove();v.focus();await v.play().catch(()=>{});
      }finally{view.disabled=false}
    });
    save.onclick=action(async()=>{
      if(exporting)return;
      setExporting(true,1);
      try{await deliver(f.name,f.type,f.source(),m.length>100000000)}
      finally{setExporting(false)}
    });
  }
  visible("podMotionFiles",!!$("podClips").children.length);
}
async function appendGuestVideo(row,p){
  const movies=(await movieList(p.id)).filter(m=>m.length);
  if(!movies.length)return;
  const button=document.createElement("button");button.textContent="Bilder als ZIP";
  button.setAttribute("aria-label","Videospuren sichern · "+p.title+" · "+stamp(p.created));
  button.onclick=action(async()=>{
    if(exporting)return;
    setExporting(true,1);
    try{await deliver(safeName(p.title)+"-Videospuren.zip","application/zip",archive(movieFiles({movies,p})),movies.reduce((n,m)=>n+m.length,0)>100000000)}
    finally{setExporting(false)}
  });
  row.querySelector(".p-tools").append(button);
}
