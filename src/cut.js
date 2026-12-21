// An independent, revisioned edit decision list. Immutable audio lives outside undo snapshots.
// All sample positions are integers on a common 48 kHz clock.
(()=>{
  const dialog=$("cutDialog"), page=$("cutPage"), F=RATE*3, soundColors=["#c5b7ff","#8cded4","#ffd09e","#dab8ef","#b3d5ff","#ffb5c5"];
  const sec=n=>Number((n/RATE).toFixed(6)),frame=n=>Math.max(0,Math.round(Number(n)*RATE)||0);
  const dec=n=>String(Math.floor(n/RATE*1000)%1000).padStart(3,"0"),time=n=>clock(n/RATE)+"."+dec(n);
  const list=a=>Array.from(a);
  const clone=o=>structuredClone(o);
  let dbp,doc,activeTrack,activeClip,clipboard,cursor=0,from=0,to=0,scale=1,flight,task,cancelled=false,dirty=false,chain=Promise.resolve(),presets={},models={},searches={},lastSearch,artTarget;
  const stash="studio/schnitt/options/2",output=x=>{put("cutStatus",x);$("cutStatus").classList.remove("warn")};
  const err=x=>{put("cutStatus",x);$("cutStatus").classList.add("warn")};
  const warn=e=>err(e instanceof UserError?e.message:e?.name==="QuotaExceededError"?"Speicher voll. Sichere eine Projektdatei und schaffe freien Speicher.":"Vorgang fehlgeschlagen. Prüfe Speicher, Quelldatei und Browserunterstützung.");
  const run=fn=>async e=>{try{await fn(e)}catch(ex){warn(ex)}};
  const on=(id,fn,event="onclick")=>$(id)[event]=run(fn);
  const number=(x,a,b,d=0)=>Number.isFinite(+x)?limit(+x,a,b):d;
  const tickUI=()=>new Promise(ok=>setTimeout(ok,0));
  const live=()=>dialog.open&&!$("cutDesk").hidden&&doc;
  const P=()=>doc.p;
  const track=()=>P().tracks.find(t=>t.id===activeTrack);
  const clip=()=>track()?.clips.find(c=>c.id===activeClip);
  const source=id=>id==="silence"?{name:"Stille",frames:RATE*86400,channels:1,peaks:[],level:0,peak:0,id}:doc.sources.find(x=>x.id===id);
  const duration=p=>Math.max(0,...p.tracks.map(t=>t.clips.reduce((d,c)=>Math.max(d,c.at+c.n),0)));
  const total=()=>duration(P());
  const currentFX=()=>P().master.edit?P().master:track();
  const flag=(id,on)=>$(id).setAttribute("aria-pressed",String(on));
  const block=(id,on)=>$(id).disabled=!!on;
  function database(){
    if(!window.indexedDB)throw new UserError("Schalte lokalen Browserspeicher ein, um Projekte zu sichern.");
    if(dbp)return dbp;
    const task=new Promise((ok,no)=>{
      const req=indexedDB.open("aufnahmestudio-schnitt",1);
      req.onupgradeneeded=()=>{
        for(const kind of ["sessions","pcm","shelf"])req.result.createObjectStore(kind);
      };
      req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();dbp=null};ok(req.result)};
      req.onerror=()=>no(req.error);
    });
    dbp=task.catch(e=>{dbp=null;throw e});return dbp;
  }
  async function io(stores,mode,write){
    const db=await database();
    return new Promise((ok,no)=>{
      const tr=db.transaction(stores,mode);
      tr.onabort=()=>no(tr.error||new UserError("Das Projekt wurde in einem anderen Tab bearbeitet. Sichere deine Fassung als Projektdatei und öffne sie als Kopie."));
      const req=write(n=>tr.objectStore(n),tr);
      tr.oncomplete=()=>ok(req?.result);
    });
  }
  const record=(name,key)=>io(name,"readonly",store=>store(name).get(key));
  const part=(owner,id,n,data)=>io("pcm","readwrite",s=>s("pcm").add(data,[owner,id,n]));
  const pcmRange=(owner,id)=>IDBKeyRange.bound(id?[owner,id]:[owner],id?[owner,id,[]]:[owner,[]]);
  const purge=(owner,id)=>io("pcm","readwrite",s=>s("pcm").delete(pcmRange(owner,id)));
  function prefs(){
    try{localStorage.setItem(stash,JSON.stringify({presets,models,searches}))}
    catch{throw new UserError("Keine Voreinstellung gespeichert. Prüfe den freien Speicher.")}
  }
  try{
    const options=JSON.parse(localStorage.getItem(stash));
    if(options)({presets={},models={},searches={}}=options);
  }catch{}
  function queueSave(){
    const target=doc;target.seq=(target.seq||0)+1;
    const seq=target.seq;
    if(target.conflict){err("Konflikt mit anderem Tab. Sichere jetzt deine Fassung als Projektdatei.");return}
    target.p.updated=Date.now();dirty=true;
    const saved=clone(target);
    output("Änderung wird lokal gesichert …");
    chain=chain.then(async()=>{
      if(target.conflict)return;
      saved.rev=target.rev+1;
      const row={id:saved.id,rev:saved.rev,updated:saved.p.updated,name:saved.p.name,tags:saved.p.tags,
        tracks:saved.p.tracks.map(t=>t.name),fav:saved.p.fav,chapters:saved.p.marks.filter(m=>m.kind==="chapter").length,n:duration(saved.p)};
      await io(["sessions","shelf"],"readwrite",(s,tr)=>{
        const store=s("sessions"),q=store.get(saved.id);
        q.onsuccess=()=>{
          if((q.result?.rev||0)!==target.rev){target.conflict=true;tr.abort();return}
          store.put(saved,saved.id);s("shelf").put(row,row.id);
        };
      });
      target.rev=saved.rev;
      if(doc===target&&target.seq===seq){dirty=false;output("Auf diesem Gerät gesichert · "+new Date().toLocaleTimeString("de-DE"))}
    }).catch(warn);
    return chain;
  }
  function saveChange(fn,full=true){
    if(task||!doc)return;
    if(flight&&!flight.write)halt();
    const before=clone(P());
    try{
      fn(P());
      if(total()>RATE*86400)throw new UserError("Die Zeitleiste darf höchstens 24 Stunden lang sein.");
    }catch(e){doc.p=before;refresh();throw e}
    doc.undo.push(before);if(doc.undo.length>60)doc.undo.shift();
    doc.redo.length=0;queueSave();
    if(full)refresh();else updateMoveButtons();
  }
  function travel(redo){
    if(!doc||task)return;
    const a=redo?doc.redo:doc.undo,b=redo?doc.undo:doc.redo;
    if(!a.length)return;
    halt();b.push(P());doc.p=a.pop();queueSave();refresh();
  }
  const fxDefaults=()=>({db:0,balance:0,gate:-72,compression:0,duck:0,talk:false,dry:100,low:0,delay:0,echo:0,eq:Array(8).fill(0),auto:{db:[],balance:[],compression:[]}});
  const newLane=(name,settings={})=>({...fxDefaults(),muted:false,solo:false,...settings,id:uid(),name,clips:[]});
  const newClip=(s,at=0)=>({id:uid(),name:s.name,src:s.id,at,offset:0,n:s.frames,fadeIn:0,fadeOut:0,volume:0,channel:"all"});
  function emptySession(name,model){
    return {id:uid(),rev:0,p:{name:readable(name).slice(0,96)||"Neue Folge",created:Date.now(),tags:"",fav:false,tracks:[],marks:[],master:fxDefaults(),art:""},sources:[],undo:[],redo:[]};
  }
  async function newDesk(name,model){
    const d=emptySession(name);
    if(model){
      d.p.tracks=model.tracks.map(t=>newLane(t.name,clone(t)));
      d.p.master=clone(model.master);
    }
    openDoc(d);await queueSave();
  }
  function openDoc(d){
    halt();writing=false;automationParam="db";
    for(const id of ["cutLoop","cutRipple","cutLockstep"])$(id).checked=false;
    $("cutRate").value="1";$("cutScope").value="mix";$("cutRange").value="full";
    $("cutChapterForm").reset();$("cutParameters").replaceChildren();
    doc=d;activeTrack=d.p.tracks[0]?.id;activeClip=undefined;cursor=from=to=0;scale=1;clipboard=null;dirty=false;
    visible("cutHome",false);visible("cutDesk",true);visible("cutBack",true);visible("cutShare",true);delivery(false);
    page.scrollTop=0;refresh();output("Lokales Schnittprojekt · "+time(total()));
  }
  async function doneWithProject(){
    halt();await chain;
    if(dirty&&!confirm("Letzte Änderungen sind nicht gespeichert. Projekt ohne diese Änderungen schließen?"))return false;
    doc=null;dirty=false;clipboard=null;return true;
  }
  const rowBtn=(name,fn,label)=>{
    const b=document.createElement("button");b.type="button";b.textContent=name;b.onclick=run(fn);if(label)b.setAttribute("aria-label",name+" · "+label);return b;
  };
  function namedOptions(id,items,blank){
    const chosen=$(id).value;
    $(id).replaceChildren(...(blank?[new Option(blank,"")]:[]),...Object.entries(items).map(([v,item])=>new Option(item.name,v)));
    if(items[chosen])$(id).value=chosen;
  }
  async function library(){
    visible("cutHome",true);visible("cutDesk",false);visible("cutBack",false);visible("cutShare",false);
    page.scrollTop=0;output("Originale bleiben unverändert. Projekte liegen in diesem Browser.");
    namedOptions("cutModel",models,"Vorlage wählen");
    $("cutFilter").querySelectorAll("[data-saved]").forEach(v=>v.remove());
    for(const [id,m]of Object.entries(searches)){
      const opt=new Option(m.name,id);opt.dataset.saved="";$("cutFilter").append(opt);
    }
    $("cutModel").onchange();await shelf();
  }
  async function shelf(){
    const batch=uid();lastSearch=batch;
    const rows=await io("shelf","readonly",s=>s("shelf").getAll());
    if(batch!==lastSearch)return;
    const term=$("cutSearch").value.trim().toLocaleLowerCase("de"),choice=$("cutFilter").value,filter=searches[choice]?.filter||choice;
    visible("cutSmartDelete",!!searches[choice]);
    block("cutSmartSave",!term&&!filter);
    const list=$("cutShelf");list.replaceChildren();
    for(const r of rows.sort((a,b)=>b.updated-a.updated)){
      if(![r.name,r.tags,...r.tracks].join(" ").toLocaleLowerCase("de").includes(term))continue;
      if((filter==="many"&&r.tracks.length<2)||(filter==="fav"&&!r.fav)||(filter==="chapter"&&!r.chapters)||(filter==="recent"&&Date.now()-r.updated>604800000))continue;
      const el=document.createElement("div");el.className="cut-saved cut-line";
      const head=document.createElement("div"),title=document.createElement("strong"),small=document.createElement("div"),buttons=document.createElement("div");
      title.textContent=(r.fav?"★ ":"")+r.name;small.className="cut-note";head.className="cut-grow";
      small.textContent=time(r.n)+" · "+r.tracks.length+(r.tracks.length===1?" Spur":" Spuren")+" · "+stamp(r.updated)+(r.tags?" · "+r.tags:"");
      head.append(title,small);
      const tag=r.name+" · Eintrag "+(list.childElementCount+1);
      buttons.className="cut-row";
      buttons.append(rowBtn("Öffnen",async()=>{
        const d=await record("sessions",r.id);
        if(!d)return shelf();
        openDoc(d);
      },tag),rowBtn("Löschen",async()=>{
        if(!confirm("Schnittprojekt „"+r.name+"“ mit eigenen Tonkopien entfernen? Die Aufnahme im Studio bleibt erhalten."))return;
        await io(["sessions","pcm","shelf"],"readwrite",(s,tr)=>{
          const q=s("shelf").get(r.id);q.onsuccess=()=>{
            if(q.result?.rev!==r.rev)return tr.abort();
            s("sessions").delete(r.id);s("shelf").delete(r.id);s("pcm").delete(pcmRange(r.id));
          };
        });await shelf();
      },tag));
      el.append(head,buttons);list.append(el);
    }
    if(!list.children.length)list.textContent=rows.length?"Keine Projekte für diese Suche.":"Noch keine Schnittprojekte auf diesem Gerät.";
  }
  async function show(){
    if(room||starting||state.recording||finishing||savedDialog.open||exporting)return showToast("Beende zuerst die Aufnahme oder den Export.");
    if(!dialog.open){stopPlaying();getActivePlayer()?.pause();clearMic();dialog.showModal()}
    await library();return true;
  }
  async function leave(){
    if(task){err("Beende den laufenden Vorgang zuerst.");return}
    if(!doc||await doneWithProject())dialog.close();
  }
  on("cutMode",show);on("cutClose",leave);
  on("cutBack",async()=>{if(!task&&await doneWithProject())await library()});
  dialog.oncancel=e=>{e.preventDefault();run(leave)()};
  dialog.onclose=()=>{halt();$("cutPage").classList.remove("drag")};
  on("cutEmpty",()=>newDesk("Neue Folge"));
  on("cutSearch",()=>shelf(),"oninput");
  on("cutFilter",()=>{const v=searches[$("cutFilter").value];if(v)$("cutSearch").value=v.term;return shelf()},"onchange");
  on("cutSmartSave",async()=>{
    const choice=$("cutFilter").value,term=$("cutSearch").value.trim();
    const name=readable(prompt("Name für die gespeicherte Suche",term||$("cutFilter").selectedOptions[0].textContent));
    if(!name)return;
    const id=uid();searches[id]={name,term,filter:searches[choice]?.filter||choice};prefs();
    await library();$("cutFilter").value=id;await shelf();
  });
  on("cutSmartDelete",async()=>{
    const id=$("cutFilter").value;if(!searches[id])return;
    delete searches[id];prefs();$("cutFilter").value="";await library();
  });
  on("cutModel",()=>{block("cutFromModel",!$("cutModel").value);block("cutDeleteModel",!$("cutModel").value)},"onchange");
  on("cutFromModel",()=>{const model=models[$("cutModel").value];return newDesk(model.name+" · "+new Date().toLocaleDateString("de-DE"),model)});
  on("cutDeleteModel",async()=>{if(!confirm("Diese Vorlage entfernen? Projekte bleiben erhalten."))return;delete models[$("cutModel").value];prefs();await library()});
  on("cutTemplate",()=>{
    const name=readable(prompt("Vorlagenname für Spuren und Effekte ohne Ton und Kapitel",P().name));if(!name)return;
    const id=uid();models[id]={name,master:clone(P().master),tracks:P().tracks.map(t=>({...settings(t),name:t.name}))};prefs();output("Vorlage gespeichert.");
  });
  on("cutName",()=>saveChange(p=>{p.name=readable($("cutName").value)||p.name}),"onchange");
  on("cutTags",()=>saveChange(p=>{p.tags=readable($("cutTags").value)}),"onchange");
  on("cutFav",()=>saveChange(p=>p.fav=!p.fav));
  on("cutUndo",()=>travel(false));on("cutRedo",()=>travel(true));
  addEventListener("beforeunload",e=>{if(task||dirty){e.preventDefault();e.returnValue=""}});

  function ensureJob(){if(cancelled||!dialog.open)throw new DOMException("Abbruch","AbortError")}
  async function job(type,fn){
    if(task)return;
    halt();task=type;cancelled=false;
    const inEdit=!!doc;
    for(const id of ["cutClose","cutBack","cutShare"])block(id,true);
    $("cutDesk").inert=type!=="export";$("cutHome").inert=true;
    if(type==="export"){
      visible("cutRenderCancel",true);block("cutRender",true);visible("cutProgress",true);$("cutProgress").value=0;
      for(const node of list($("cutDesk").children).slice(1))node.inert=true;
      for(const item of $("cutDelivery").querySelectorAll("button,select,input"))if(item.id!=="cutRenderCancel")item.disabled=true;
    }
    try{return await fn()}
    catch(e){if(e.name==="AbortError")output("Abgebrochen. Das Projekt bleibt erhalten.");else warn(e)}
    finally{
      task=null;
      for(const id of ["cutClose","cutBack","cutShare"])block(id,false);
      $("cutDesk").inert=$("cutHome").inert=false;
      for(const node of list($("cutDesk").children))node.inert=false;
      if(type==="export"){
        visible("cutRenderCancel",false);visible("cutProgress",false);
        for(const item of $("cutDelivery").querySelectorAll("button,select,input"))item.disabled=false;
        formatUI();
      }
      if(doc&&inEdit)updateMoveButtons();
    }
  }
  async function ingest(d,name,length,channels,read){
    if(!length||!Number.isSafeInteger(length)||length>RATE*86400||channels<1||channels>16)throw new UserError("Diese Quelle hat keine unterstützte Länge oder Kanalzahl.");
    const src={id:uid(),name:readable(name).slice(0,128)||"Quelle",frames:length,channels,peaks:new Uint8Array(Math.ceil(length/960))};
    const grain=960;
    let sum=0,peak=0,count=0;
    try{
      for(let n=0,at=0;at<length;n++,at+=F){
        ensureJob();
        const size=Math.min(length-at,F);
        const pcm=await read(at,size);
        if(pcm.length!==size*channels)throw new UserError("Unvollständige Tonquelle.");
        for(let j=0;j<size;j+=grain){
          let high=0;
          for(let i=j*channels;i<Math.min(j+grain,size)*channels;i++)high=Math.max(high,Math.abs(pcm[i]));
          src.peaks[(at+j)/grain]=Math.round(high/32768*255);
          peak=Math.max(peak,high);
          if(high>480){sum+=high*high;count++}
        }
        await part(d.id,src.id,n,pcm.buffer);
        if(n%8===0)output(src.name+" · "+Math.round((at+size)*100/length)+" %");
      }
      src.level=count?Math.sqrt(sum/count)/32768:0;src.peak=peak/32768;
      d.sources.push(src);return src;
    }catch(e){await purge(d.id,src.id).catch(()=>{});throw e}
  }
  async function pcmData(d,src,start,size){
    if(src.id==="silence")return new Int16Array(size);
    if(!Number.isInteger(start)||start<0||start+size>src.frames)throw new UserError("Ausschnitt liegt außerhalb der Quelle.");
    const parts=await io("pcm","readonly",s=>s("pcm").getAll(IDBKeyRange.bound(
      [d.id,src.id,Math.floor(start/F)],[d.id,src.id,Math.floor((start+size-1)/F)])));
    const out=new Int16Array(size*src.channels);let used=0;
    for(const data of parts){
      const offset=used?0:(start%F)*src.channels,buffer=new Int16Array(data);
      const n=Math.min(out.length-used,buffer.length-offset);
      out.set(buffer.subarray(offset,offset+n),used);used+=n;
    }
    if(used!==out.length)throw new UserError("Es fehlen Audiodaten. Öffne eine vollständige Projektdatei.");
    return out;
  }
  async function loadFile(d,file){
    output("Öffne "+file.name+" …");
    // Process long 16-bit desktop WAVs in windows, so no complete decode is needed.
    const head=new DataView(await file.slice(0,65536).arrayBuffer());
    if(head.byteLength>=44&&head.getUint32(0)===0x52494646&&head.getUint32(8)===0x57415645&&head.getUint32(12)===0x666d7420&&
        head.getUint16(20,true)===1&&head.getUint16(34,true)===16&&head.getUint32(24,true)===RATE&&littleEndian){
      const channels=head.getUint16(22,true);
      for(let i=12;i+8<=head.byteLength;){
        const n=head.getUint32(i+4,true);
        if(head.getUint32(i)===0x64617461){
          if(i+8+n>file.size)throw new UserError("Die WAV-Datei ist unvollständig.");
          return ingest(d,file.name,n/(channels*2),channels,async(at,count)=>new Int16Array(await file.slice(i+8+at*2*channels,i+8+(at+count)*2*channels).arrayBuffer()));
        }
        i+=8+n+(n%2);
      }
    }
    const decoder=new OfflineAudioContext(2,1,RATE);
    let sound;
    try{sound=await decoder.decodeAudioData(await file.arrayBuffer())}
    catch{throw new UserError("„"+file.name+"“ ist hier nicht lesbar. Wähle eine Audiodatei oder ein Video mit unterstützter Tonspur.")}
    const ch=sound.numberOfChannels;
    return ingest(d,file.name,sound.length,ch,(at,n)=>{
      const pcm=new Int16Array(n*ch);
      for(let c=0;c<ch;c++){
        const samples=sound.getChannelData(c);
        for(let j=0;j<n;j++)pcm[j*ch+c]=Math.round(limit(samples[at+j],-1,1)*32767);
      }
      return pcm;
    });
  }
  function importBundle(name,fns,after=()=>{}){
    return job("import",async()=>{
      const initial=doc,newOne=!initial,d=initial||emptySession(name),added=[];
      if(d.p.tracks.length+fns.length>64)throw new UserError("Maximal 64 Spuren je Projekt.");
      const before=clone(d.p),count=d.sources.length;
      try{
        for(const fn of fns){
          const {src,params}=await fn(d);
          const t=newLane(src.name,params);
          t.clips.push(newClip(src));d.p.tracks.push(t);added.push(t);
        }
        after(d.p);
        if(!newOne){d.undo.push(before);if(d.undo.length>60)d.undo.shift();d.redo=[]}
        if(newOne)openDoc(d);
        else{activeTrack=added[0]?.id;activeClip=undefined;scale=1;refresh()}
        await queueSave();
      }catch(e){
        d.p=before;
        const lost=d.sources.splice(count);await Promise.allSettled(lost.map(x=>purge(d.id,x.id)));throw e;
      }
    });
  }
  function filesIn(files){
    if(!files.length)return;
    if(files.length===1&&files[0].name.endsWith(".studio")&&!doc)return restoreArchive(files[0]);
    return importBundle(files[0].name.replace(/\.[^.]+$/,""),files.map(f=>async d=>({src:await loadFile(d,f)})));
  }
  on("cutNew",()=>{$("cutFiles").value="";$("cutFiles").click()});
  on("cutAdd",()=>{$("cutFiles").value="";$("cutFiles").click()});
  on("cutFiles",e=>filesIn(list(e.target.files)),"onchange");
  page.ondragover=e=>{if(e.dataTransfer.types.includes("Files")){e.preventDefault();page.classList.add("drag")}};
  page.ondragleave=e=>{if(!page.contains(e.relatedTarget))page.classList.remove("drag")};
  page.ondrop=run(async e=>{if(!e.dataTransfer.types.includes("Files"))return;e.preventDefault();page.classList.remove("drag");await filesIn(list(e.dataTransfer.files))});
  on("soloToCut",async()=>{
    const rec=state.recordings.find(r=>r.id===state.selectedId);
    if(!rec?.blob||!await show())return;
    await filesIn([new File([rec.blob],rec.title||"Soloaufnahme",{type:rec.blob.type})]);
  });
  on("podToCut",async()=>{
    const e=edit;
    if(!e||!await show())return;
    const p=e.p;
    const tracks=p.tracks.filter(t=>e.meta[t.id].frames);
    if(!tracks.length)return err("Keine gespeicherten Stimmen.");
    await importBundle(p.title,tracks.map(t=>async d=>({
      src:await ingest(d,t.name,p.to-p.from,1,(at,n)=>aligned(e,t,p.from+at,n)),
      params:{db:t.gain?number(20*Math.log10(t.gain/100),-60,18):0,muted:t.muted||!t.gain}
    })),project=>{
      for(const c of p.chapters){
        const at=frame(c.start)-p.from;
        if(at>=0&&at<p.to-p.from)project.marks.push({id:uid(),at,name:c.text,kind:"chapter",url:"",art:""});
      }
    });
  });

  function updateMoveButtons(){
    if(!doc)return;
    const c=clip(),t=track(),picked=to>from&&(t||$("cutLockstep").checked);
    block("cutUndo",!doc.undo.length);block("cutRedo",!doc.redo.length);
    block("cutTrackRemove",!t);block("cutPlay",total()===0);
    block("cutClear",to===from);block("cutSplit",!affected().some(x=>x.clips.some(z=>z.at<cursor&&z.at+z.n>cursor)));
    for(const id of ["cutCopy","cutRemove","cutSnip"])block(id,!(c||picked));
    block("cutMarkAll",!c);block("cutKeep",!picked);
    block("cutPaste",!clipboard||!t);block("cutSilence",!t);
    block("cutClip",!c);block("cutTrack",!t);block("cutOut",scale<=1);block("cutIn",scale>=256);block("cutFit",scale===1);
    block("cutLoop",!picked);if(!picked)$("cutLoop").checked=false;
    if(!$("cutDelivery").hidden)formatUI();
  }
  function affected(){return $("cutLockstep").checked?P().tracks:track()?[track()]:[]}
  const rel=()=>cursor/Math.max(1,total())*100;
  const cutTime=n=>Math.round(number(n,0,total()));
  const marker=()=>to>from?[from,to]:clip()?[clip().at,clip().at+clip().n]:[0,0];
  const pct=(n,totalFrames=total())=>limit(n/Math.max(1,totalFrames)*100,0,100)+"%";
  function seekCut(n,scroll=false){
    cursor=cutTime(n);$("cutScrub").value=cursor;put("cutPosition",time(cursor));
    $("cutHead").style.left=rel()+"%";
    if(scroll){
      const host=$("cutScroll"),x=host.scrollWidth*rel()/100;
      if(x<host.scrollLeft||x>host.scrollLeft+host.clientWidth-2)host.scrollLeft=x-.25*host.clientWidth;
    }
    if(!flight)updateMoveButtons();
  }
  function setPos(n,scroll=false){halt();seekCut(n,scroll)}
  function setRange(a,b){
    from=cutTime(Math.min(a,b));to=cutTime(Math.max(a,b));
    $("cutFrom").value=sec(from);$("cutTo").value=sec(to);
    $("cutSelection").style.left=pct(from);$("cutSelection").style.width=pct(to-from);
    visible("cutSelection",to>from);updateMoveButtons();
  }
  function refresh(keepFields=false){
    if(!doc)return;
    if(!track())activeTrack=P().tracks[0]?.id;
    if(!clip())activeClip=track()?.clips[0]?.id;
    $("cutName").value=P().name;$("cutTags").value=P().tags;
    flag("cutFav",P().fav);
    $("cutTrack").replaceChildren(...P().tracks.map((t,i)=>new Option((i+1)+" · "+t.name,t.id)));
    $("cutTrack").value=activeTrack||"";
    $("cutClip").replaceChildren(...(track()?.clips||[]).map((c,i)=>new Option((i+1)+" · "+c.name+" · "+time(c.at),c.id)));
    $("cutClip").value=activeClip||"";
    $("cutScrub").max=total()||1;block("cutScrub",!total());
    const n=P().tracks.length;
    put("cutLength",time(total())+" · "+n+(n===1?" Spur":" Spuren")+" · "+scale+"×");
    $("cutCanvas").style.width=(scale*100)+"%";
    drawLanes();setRange(from,to);seekCut(cursor);
    if(!keepFields)drawParameters();
    drawMarks();updateMoveButtons();
  }
  function drawLanes(){
    const x=$("cutCanvas"),ruler=$("cutRuler"),host=$("cutTracks");
    ruler.replaceChildren();host.replaceChildren();
    const length=total(),w=x.clientWidth;
    if(!P().tracks.length){host.textContent="Füge eine Datei hinzu oder lege eine leere Spur an.";return}
    const step=[.001,.005,.01,.025,.05,.1,.25,.5,1,2,5,10,20,30,60,120,300,600,1800,3600,10800,43200].find(n=>frame(n)*w/Math.max(1,length)>102)||86400;
    for(let i=0;i<length;i+=frame(step)){
      const mark=document.createElement("span");mark.style.left=pct(i,length);
      mark.textContent=step<1?sec(i)+" s":clock(sec(i));ruler.append(mark);
    }
    for(const m of P().marks){
      const flag=document.createElement("span");flag.className="cm-pin";flag.style.left=pct(m.at,length);flag.textContent=m.name;ruler.append(flag);
    }
    const paints=[];
    P().tracks.forEach((lane,i)=>{
      const row=document.createElement("div");row.className="cm-track";row.dataset.current=String(lane===track());
      const name=document.createElement("strong");
      name.textContent=(i+1)+" · "+lane.name+(lane.muted?" · stumm":"")+(lane.solo?" · solo":"");
      row.append(name);host.append(row);
      row.onclick=e=>{if(e.target===row){activeTrack=lane.id;activeClip=undefined;setPos(pointerFrame(e));refresh()}};
      lane.clips.forEach((c,j)=>{
        const btn=document.createElement("button"),grip=document.createElement("span"),wave=document.createElement("canvas");
        btn.type="button";btn.className="cm-wave";grip.textContent=c.name;
        btn.dataset.clip=c.id;btn.setAttribute("aria-label","Spur "+(i+1)+", Clip "+(j+1)+" · "+c.name+" ab "+time(c.at));
        btn.style.left=pct(c.at,length);btn.style.width=pct(c.n,length);btn.style.setProperty("--wave",soundColors[i%soundColors.length]);
        btn.setAttribute("aria-pressed",String(c.id===activeClip));
        btn.append(grip,wave);row.append(btn);paints.push([wave,c]);
        let drag;
        grip.onpointerdown=e=>{
          if(e.button!==0||task)return;
          drag={id:e.pointerId,x:e.clientX,frame:c.at};grip.setPointerCapture(e.pointerId);
        };
        grip.onpointermove=e=>{
          if(!drag||drag.id!==e.pointerId)return;
          const dx=e.clientX-drag.x;
          if(Math.abs(dx)>4||drag.moved){
            drag.moved=true;drag.value=Math.max(0,drag.frame+Math.round(dx/Math.max(1,w)*length));
            btn.style.left=pct(drag.value,length);
          }
        };
        grip.onpointercancel=()=>{drag=undefined;btn.style.left=pct(c.at,length)};
        grip.onlostpointercapture=()=>{if(drag)grip.onpointercancel()};
        grip.onpointerup=e=>{
          if(!drag?.moved){drag=undefined;return}
          const at=drag.value;drag=undefined;
          activeTrack=lane.id;activeClip=c.id;saveChange(()=>moveClip(c,at));e.preventDefault();
        };
        btn.onclick=e=>{
          if(!btn.isConnected)return;
          activeTrack=lane.id;activeClip=c.id;setPos(e.detail&&e.target!==grip?pointerFrame(e):c.at);
          setRange(0,0);refresh();
          if(!e.detail)$("cutTracks").querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
        };
      });
    });
    for(const [canvas,c] of paints)paintWave(canvas,c);
  }
  function pointerFrame(e){
    const rect=$("cutCanvas").getBoundingClientRect();
    return cutTime((e.clientX-rect.left)*total()/Math.max(1,rect.width));
  }
  function paintWave(canvas,c){
    const s=source(c.src),w=canvas.width=limit(Math.floor(canvas.clientWidth*devicePixelRatio),4,4800),h=canvas.height=106;
    const g=canvas.getContext("2d");g.fillStyle="#221d44";
    const draw=(items,hop,base,factor)=>{
      g.clearRect(0,0,w,h);
      for(let x=0;x<w;x++){
        const a=Math.floor((base+c.n*x/w)/hop),end=Math.ceil((base+c.n*(x+1)/w)/hop);
        let y=0;for(let i=a;i<end;i++)y=Math.max(y,Math.abs(items[i]||0));
        const l=Math.max(1,Math.min(h*.47,y*factor*h*.47));
        g.fillRect(x,h/2-l,1,l*2);
      }
      g.strokeStyle="#100a43";g.lineWidth=2;g.beginPath();g.moveTo(0,h);g.lineTo(c.fadeIn*w/c.n,1);g.lineTo((c.n-c.fadeOut)*w/c.n,1);g.lineTo(w,h);g.stroke();
    };
    draw(s.peaks,960,c.offset,1/255);
    if(c.n<Math.min(RATE*12,w*600))pcmData(doc,s,c.offset,c.n).then(data=>{
      if(!canvas.isConnected)return;
      const mono=new Float32Array(c.n);
      for(let i=0;i<c.n;i++)mono[i]=data[i*s.channels];
      draw(mono,1,0,1/32768);
    }).catch(warn);
  }
  $("cutRuler").onclick=e=>setPos(pointerFrame(e));
  let redrawCut;
  window.addEventListener("resize",()=>{clearTimeout(redrawCut);redrawCut=setTimeout(()=>{if(live())drawLanes()},120)});
  const zoom=factor=>{scale=limit(Math.round(factor),1,256);refresh(true);seekCut(cursor,true)};
  on("cutFit",()=>zoom(1));on("cutIn",()=>zoom(scale*2));on("cutOut",()=>zoom(scale/2));
  on("cutScrub",e=>setPos(+e.target.value,true),"oninput");
  on("cutZero",()=>setPos(0,true));
  on("cutFrom",()=>setRange(frame($("cutFrom").value),Math.max(to,frame($("cutFrom").value))),"onchange");
  on("cutTo",()=>setRange(Math.min(from,frame($("cutTo").value)),frame($("cutTo").value)),"onchange");
  on("cutMarkIn",()=>setRange(cursor,to>cursor?to:total()));on("cutMarkOut",()=>setRange(from<cursor?from:0,cursor));
  on("cutMarkAll",()=>{const c=clip();if(c)setRange(c.at,c.at+c.n)});on("cutClear",()=>setRange(0,0));
  on("cutTrack",e=>{activeTrack=e.target.value;activeClip=undefined;refresh()},"onchange");
  on("cutClip",e=>{activeClip=e.target.value;setPos(clip().at,true);refresh()},"onchange");
  on("cutLockstep",()=>updateMoveButtons(),"onchange");
  on("cutTrackAdd",()=>{if(P().tracks.length>=64)throw new UserError("Maximal 64 Spuren.");
    saveChange(p=>{const t=newLane("Spur "+(p.tracks.length+1));p.tracks.push(t);activeTrack=t.id});
  });
  on("cutTrackRemove",()=>{if(track())saveChange(p=>{p.tracks=p.tracks.filter(t=>t!==track())})});
  function moveClip(c,at){
    const all=P().tracks.flatMap(t=>t.clips).filter(other=>other===c||c.group&&other.group===c.group);
    const delta=Math.max(at-c.at,-Math.min(...all.map(x=>x.at)));
    for(const item of all)item.at+=delta;
    cursor=c.at;
  }
  function piece(c,lo,hi){
    const left=lo-c.at,right=c.at+c.n-hi;
    return {...c,id:uid(),offset:c.offset+left,at:lo,n:hi-lo,fadeIn:Math.max(c.fadeIn-left,0),fadeOut:Math.max(c.fadeOut-right,0)};
  }
  function splitAt(t,at){
    t.clips=t.clips.flatMap(c=>{
      const end=c.at+c.n;
      if(c.at>=at||end<=at)return [c];
      const tail=piece(c,at,end);if(activeClip===c.id)activeClip=tail.id;
      return [{...piece(c,c.at,at),id:c.id},tail];
    });
  }
  function ranges(t,a,b){
    return t.clips.filter(c=>c.at<b&&c.at+c.n>a).map(c=>piece(c,Math.max(a,c.at),Math.min(b,c.at+c.n)));
  }
  function retime(t,a,b,delta,drop){
    const adjust=p=>({...p,at:p.at>=b?p.at+delta:p.at});
    for(const f of Object.keys(t.auto))t.auto[f]=t.auto[f].filter(p=>!drop||p.at<a||p.at>=b).map(adjust);
    if(t===P().master)P().marks=P().marks.filter(p=>!drop||p.at<a||p.at>=b).map(adjust);
  }
  function gap(lanes,at,length){
    for(const t of lanes){
      splitAt(t,at);
      for(const c of t.clips)if(c.at>=at)c.at+=length;
      retime(t,at,at,length,false);
    }
    if(lanes.length===P().tracks.length)retime(P().master,at,at,length,false);
  }
  function removeSpan(lanes,a,b,ripple){
    for(const t of lanes){
      splitAt(t,a);splitAt(t,b);
      t.clips=t.clips.filter(c=>c.at<a||c.at>=b);
      if(ripple)for(const c of t.clips)if(c.at>=b)c.at-=b-a;
      retime(t,a,b,ripple?a-b:0,true);
    }
    if(lanes.length===P().tracks.length)retime(P().master,a,b,ripple?a-b:0,true);
  }
  function copySelection(){
    const [a,b]=marker();
    const tracks=affected().map(t=>ranges(t,a,b).map(c=>({...c,group:"",at:c.at-a})));
    if(!tracks.some(x=>x.length)){err("In der Markierung ist kein Clip.");return false}
    clipboard={length:b-a,tracks,across:$("cutLockstep").checked};updateMoveButtons();output("Kopiert · "+time(b-a));return true;
  }
  function deleteSelection(){
    const [a,b]=marker();if(a>=b)return;
    saveChange(()=>{
      removeSpan(affected(),a,b,$("cutRipple").checked);cursor=a;from=to=0;
    });
  }
  on("cutSplit",()=>saveChange(()=>{for(const t of affected())splitAt(t,cursor)}));
  on("cutCopy",copySelection);on("cutRemove",deleteSelection);
  on("cutSnip",()=>{if(copySelection())deleteSelection()});
  on("cutPaste",()=>{
    if(!clipboard||!track())return;
    if(clipboard.across&&clipboard.tracks.length>P().tracks.length)throw new UserError("Füge zuerst die fehlenden Spuren hinzu.");
    saveChange(()=>{
      const lanes=clipboard.across?P().tracks:[track()];
      gap(lanes,cursor,clipboard.length);
      clipboard.tracks.forEach((bundle,i)=>{for(const c of bundle){
        const copy={...c,id:uid(),at:cursor+c.at};lanes[i].clips.push(copy);if(lanes[i]===track())activeClip=copy.id;
      }});
      from=cursor;to=cursor+clipboard.length;
    });
  });
  on("cutKeep",()=>saveChange(()=>{
    const lanes=affected(),n=total();if(to<n)removeSpan(lanes,to,n,true);
    if(from)removeSpan(lanes,0,from,true);cursor=from=to=0;
  }));
  on("cutSilence",()=>{
    const raw=prompt("Stille in Sekunden ab der aktuellen Position einfügen","1");if(raw===null)return;
    const n=frame(raw.replace(",","."));if(!n||n>RATE*3600)throw new UserError("Wähle mehr als 0 und höchstens 3.600 Sekunden.");
    saveChange(()=>{const lanes=affected();gap(lanes,cursor,n);
      for(const lane of lanes)lane.clips.push({id:uid(),src:"silence",at:cursor,n,offset:0,fadeIn:0,fadeOut:0,channel:"all",volume:0,name:"Stille"});
      from=cursor;to=cursor+n;
    });
  });

  const bands=[63,125,250,500,1000,2000,4000,8000];
  const knobs={db:["Pegel",-60,18,.5," dB"],balance:["Panorama",-100,100,1,""],compression:["Kompressor",0,100,1," %"],
    gate:["Rauschschwelle",-72,-18,1," dB"],low:["Hochpass",0,300,5," Hz"],duck:["Absenken",0,32,.5," dB"],
    delay:["Echoabstand",0,650,5," ms"],echo:["Echoanteil",0,65,1," %"]};
  function settings(t){
    const fk=fxDefaults();for(const k of Object.keys(fk))if(k!=="auto")fk[k]=clone(t[k]);return fk;
  }
  function gainFor(value,target){return value?number(20*Math.log10(target/value),-60,18):0}
  function drawParameters(){
    const t=track(),c=clip(),panel=$("cutParameters");
    const opened=new Set(list(panel.querySelectorAll("details[open]")).map(d=>d.id));
    if(!panel.children.length)opened.add("cutPart");
    const v=c?source(c.src):null;
    const fx=currentFX()||P().master,master=fx===P().master;
    const slots=P().tracks.map((x,i)=>`<option value="${x.id}">${i+1} · ${esc(x.name)}</option>`).join("");
    const input=(key,title,m,min,max,step=.001)=>`<label>${title}<input type="number" id="${key}" min="${min}" max="${max}" step="${step}" value="${m}"></label>`;
    const curve=(name,i)=>{const [label,lo,hi,step,unit]=i===undefined?knobs[name]:[(bands[i]>=1000?bands[i]/1000+" kHz":bands[i]+" Hz"),-12,12,.5," dB"];
      const key=i===undefined?name:"eq"+i,value=i===undefined?fx[name]:fx.eq[i];
      return `<label>${label}<output id="out-${key}">${value}${unit}</output><input type="range" min="${lo}" max="${hi}" step="${step}" value="${value}" data-unit="${unit}" data-fx="${key}" aria-label="${label}"></label>`};
    panel.innerHTML=(t?`<details class="cut-panel" id="cutPart"><summary>Spur und Clip</summary>
      <div class="cut-row">
        <label class="cut-grow">Spurname<input id="ceLaneName" maxlength="96" value="${esc(t.name)}"></label>
        <button id="ceMute" aria-pressed="${t.muted}">Stumm</button>
        <button id="ceSolo" aria-pressed="${t.solo}">Solo</button>
        <button id="ceHigher">Spur nach oben</button><button id="ceLower">Spur nach unten</button>
      </div>
      ${c?`<div class="cut-row">
        <label class="cut-grow">Clipname<input id="ceLabel" maxlength="120" value="${esc(c.name)}"></label>
        ${input("ceAt","Start (s)",sec(c.at),0,86400,"any")}
        ${input("ceSkip","Quelle ab (s)",sec(c.offset),0,sec(v.frames-1),"any")}
        ${input("ceLen","Länge (s)",sec(c.n),.00002,sec(v.frames),"any")}
        ${input("ceFadeIn","Einblenden (s)",sec(c.fadeIn),0,sec(c.n),"any")}
        ${input("ceFadeOut","Ausblenden (s)",sec(c.fadeOut),0,sec(c.n),"any")}
        ${input("ceVolume","Clip (dB)",c.volume,-60,18,.5)}
      </div>
      <div class="cut-row">
        <label>Quellkanäle<select id="ceChannel"><option value="all">Original</option>${v.channels>1?'<option value="mono">Mono</option><option value="flip">Links ↔ rechts</option>':""}
        ${Array.from({length:v.channels},(_,i)=>'<option value="c'+i+'">Kanal '+(i+1)+'</option>').join("")}</select></label>
        <button id="ceSeparate">Kanäle trennen</button>
        <label>Gruppe<input id="ceGroup" maxlength="50" value="${esc(c.group||"")}" placeholder="z. B. Intro"></label>
        <label>Auf Spur<select id="ceTarget">${slots}</select></label>
        <button id="ceCross">Mit nächstem Clip überblenden</button>
      </div>
      <p class="cut-note">Gleiche Gruppennamen verschieben Clips gemeinsam. Die Überblendung zieht den nachfolgenden Clip automatisch heran.</p>
      <div class="cut-row">
        ${input("ceThreshold","Stille unter (dB)",-42,-78,-10,1)}
        ${input("ceGap","Pause ab (s)",.5,.04,20,.01)}
        ${input("ceRest","Restpause (s)",.16,0,20,.01)}
        <button id="ceTrim">Stille freistellen</button><button id="ceTighten">Pausen kürzen</button>
      </div>
      <p class="cut-note">Freistellen lässt Lücken auf der gewählten Spur. Kürzen entfernt Zeit. Wähle dafür „Alle Spuren schneiden“, wenn das Gespräch synchron bleiben soll.</p>`:""}
      </details>`:"")+`<details id="cutMix" class="cut-panel"><summary>Mischpult · ${master?"Gesamtmix":esc(t.name)}</summary>
      <div class="cut-row">
        <label>Bearbeiten<select id="ceMode">${t?'<option value="track">Gewählte Spur</option>':""}<option value="master">Gesamtmix</option></select></label>
        ${!master?`<label class="cut-flag"><input type="checkbox" id="ceTalk" ${fx.talk?"checked":""}>Sprache für Ducking</label><button id="ceLevel">Pegel angleichen</button>`:""}
        <button id="ceReset">Effekte zurücksetzen</button>
      </div>
      <div class="cut-mix">${Object.keys(knobs).filter(k=>!(master&&k==="duck")).map(k=>curve(k)).join("")}</div>
      <p class="cut-note">Markiere Sprachspuren und stelle bei Musik „Absenken“ ein. Die Rauschschwelle dämpft leise Passagen. Bei −72 dB ist sie aus. Echo braucht Abstand und Anteil.</p>
      <h3>8-Band-Equalizer</h3>
      <div class="cut-mix cut-eq">${bands.map((_,i)=>curve("eq",i)).join("")}</div>
      <div class="cut-row">
        <label>Voreinstellung<select id="cePreset"></select></label>
        <button id="ceApply">Übernehmen</button><button id="ceStore">Einstellung speichern</button><button id="ceForget">Einstellung löschen</button>
      </div>
      <h3>Automation</h3>
      <p class="cut-note">Werte zwischen zwei Punkten verändern sich gleichmäßig. „Mitschreiben“ setzt beim Abspielen neue Punkte für Pegel, Panorama und Kompression.</p>
      <div class="cut-row"><label>Parameter<select id="ceParam"><option value="db">Pegel</option><option value="balance">Panorama</option><option value="compression">Kompressor</option></select></label>
        <button id="cePoint">Wert hier setzen</button><button id="ceWrite" aria-pressed="${!!writing}">Mitschreiben</button>
        <button id="ceClear">Kurve löschen</button>
      </div><div id="cePoints"></div>
      </details>`;
    for(const id of opened)if($(id))$(id).open=true;
    if(t){
      on("ceLaneName",()=>saveChange(()=>t.name=readable($("ceLaneName").value)||t.name),"onchange");
      on("ceMute",()=>saveChange(()=>t.muted=!t.muted));on("ceSolo",()=>saveChange(()=>t.solo=!t.solo));
      const index=P().tracks.indexOf(t);
      const shift=by=>saveChange(p=>{p.tracks.splice(index,1);p.tracks.splice(index+by,0,t)});
      block("ceHigher",!index);block("ceLower",index===P().tracks.length-1);
      on("ceHigher",()=>shift(-1));on("ceLower",()=>shift(1));
    }
    if(c){
      $("ceChannel").value=c.channel;$("ceTarget").value=t.id;
      const editClip=(id,change)=>on(id,e=>{
        if(!e.target.checkValidity()){e.target.reportValidity();return}
        saveChange(()=>{
          change(e.target.value);
          c.n=Math.max(1,Math.min(c.n,v.frames-c.offset));
          c.fadeIn=limit(c.fadeIn,0,c.n);c.fadeOut=limit(c.fadeOut,0,c.n);
        });
      },"onchange");
      editClip("ceLabel",a=>c.name=readable(a)||c.name);
      editClip("ceGroup",a=>c.group=readable(a));
      editClip("ceAt",a=>moveClip(c,frame(a)));
      editClip("ceSkip",a=>c.offset=limit(frame(a),0,v.frames-1));
      editClip("ceLen",a=>c.n=frame(a));editClip("ceVolume",a=>c.volume=+a);
      editClip("ceFadeIn",a=>c.fadeIn=frame(a));editClip("ceFadeOut",a=>c.fadeOut=frame(a));
      editClip("ceChannel",a=>c.channel=a);
      editClip("ceTarget",id=>{if(id===activeTrack)return;t.clips=t.clips.filter(x=>x.id!==c.id);activeTrack=id;track().clips.push(c)});
      block("ceSeparate",v.channels<2);block("ceTrim",v.id==="silence");block("ceTighten",v.id==="silence");
      on("ceSeparate",()=>{
        if(v.channels+P().tracks.length-1>64)throw new UserError("Zu viele Kanäle. Wähle einen einzelnen Quellkanal.");
        saveChange(p=>{
          for(let index=0;index<v.channels;index++){
            const copy={...c,id:index?uid():c.id,channel:"c"+index,name:c.name+" · "+(index+1)};
            if(!index)t.clips[t.clips.indexOf(c)]=copy;
            else {const lane=newLane(copy.name,settings(t));lane.clips.push(copy);p.tracks.push(lane)}
          }
        });
      });
      const next=t.clips.filter(x=>x.at>c.at).sort((a,b)=>a.at-b.at)[0];
      block("ceCross",!next);
      on("ceCross",()=>{
        const val=prompt("Überblendung in Sekunden","0,25");if(val===null)return;
        const n=Math.min(frame(val.replace(",",".")),c.n,next.n);if(n<1)throw new UserError("Wähle eine positive Überblendung.");
        saveChange(()=>{c.fadeOut=next.fadeIn=n;next.at=c.at+c.n-n});
      });
      on("ceTrim",()=>detectSilence(false));on("ceTighten",()=>detectSilence(true));
    }
    $("ceMode").value=master?"master":"track";
    on("ceMode",e=>{P().master.edit=e.target.value==="master";drawParameters()},"onchange");
    if(!master){
      on("ceTalk",e=>saveChange(()=>fx.talk=e.target.checked),"onchange");
      on("ceLevel",()=>saveChange(()=>{
        for(const z of t.clips){const s=source(z.src);if(s.peak)z.volume=Number(Math.min(gainFor(s.level,.37),gainFor(s.peak,.89)).toFixed(1))}
        t.db=0;
      }));
    }
    on("ceReset",()=>saveChange(()=>Object.assign(fx,fxDefaults())));
    const standard={
      clear:{name:"Stimme · klar",settings:{...fxDefaults(),low:85,compression:40,gate:-53,eq:[-2,-1,-1,0,1.5,2,1.5,0]}},
      warm:{name:"Stimme · warm",settings:{...fxDefaults(),low:65,compression:25,eq:[0,1.5,1.5,0,0,0,-1,-1]}},
      bed:{name:"Musikbett",settings:{...fxDefaults(),db:-10,duck:14,eq:[-2,0,0,0,-3,-1,0,0]}}
    };
    const updatePresets=()=>{namedOptions("cePreset",{...standard,...presets});block("ceForget",!presets[$("cePreset").value])};
    updatePresets();
    on("cePreset",()=>block("ceForget",!presets[$("cePreset").value]),"onchange");
    on("ceApply",()=>{const v=({...standard,...presets})[$("cePreset").value];if(v)saveChange(()=>Object.assign(fx,clone(v.settings),{talk:master?false:v.settings.talk}))});
    on("ceStore",()=>{const name=readable(prompt("Name für die Effekte"));if(!name)return;const id=uid();presets[id]={name,settings:settings(fx)};prefs();updatePresets();$("cePreset").value=id;block("ceForget",false);output("Effekte gespeichert.")});
    on("ceForget",()=>{delete presets[$("cePreset").value];prefs();updatePresets()});
    function points(){
      const key=$("ceParam").value,curve=fx.auto[key],root=$("cePoints");
      automationParam=key;root.replaceChildren();block("ceClear",!curve.length);
      for(const [i,m] of curve.entries()){
        const row=document.createElement("div");row.className="cut-row";
        const field=document.createElement("input"),at=document.createElement("input");
        const tag=knobs[key][0]+" · Punkt "+(i+1);
        field.type="number";field.min=knobs[key][1];field.max=knobs[key][2];field.step=.1;field.value=m.value;
        field.setAttribute("aria-label",tag);
        at.type="number";at.min=0;at.step="any";at.value=sec(m.at);at.setAttribute("aria-label","Position in Sekunden · "+tag);
        field.onchange=()=>{if(field.reportValidity())saveChange(()=>m.value=+field.value)};
        at.onchange=()=>{if(at.reportValidity())saveChange(()=>{curve.splice(i,1);putPoint(fx,key,cutTime(frame(at.value)),m.value)})};
        row.append(rowBtn(time(m.at),()=>setPos(m.at,true),tag),at,field,rowBtn("Entfernen",()=>saveChange(()=>curve.splice(i,1)),tag));root.append(row);
      }
    }
    $("ceParam").value=automationParam;points();
    on("ceParam",points,"onchange");
    on("ceClear",()=>saveChange(()=>fx.auto[automationParam]=[]));
    on("cePoint",()=>saveChange(()=>putPoint(fx,automationParam,cursor,fx[automationParam])));
    on("ceWrite",()=>{writing=!writing;flag("ceWrite",writing);if(flight)flight.write=writing;output(writing?"Mitschreiben ist aktiv. Bewege beim Abspielen einen Regler.":"Mitschreiben beendet.")});
    for(const slider of panel.querySelectorAll("[data-fx]")){
      const key=slider.dataset.fx,automatic=!!fx.auto[key];
      let baseline;
      slider.oninput=()=>{
        if(!baseline)baseline=clone(P());
        if(key.startsWith("eq"))fx.eq[Number(key.slice(2))]=+slider.value;
        else fx[key]=+slider.value;
        put("out-"+key,slider.value+slider.dataset.unit);
        if(automatic&&writing&&flight){
          automationParam=key;$("ceParam").value=key;
          putPoint(fx,key,cursor,fx[key]);
        }
      };
      slider.onchange=()=>{
        if(!baseline)return;
        doc.undo.push(baseline);doc.redo=[];baseline=null;
        if(doc.undo.length>60)doc.undo.shift();
        queueSave();points();updateMoveButtons();
      };
    }
  }
  let writing=false,automationParam="db";
  function putPoint(fx,key,at,value){
    const a=fx.auto[key],same=a.find(x=>x.at===at);
    if(same)same.value=value;
    else{a.push({at,value});a.sort((x,y)=>x.at-y.at)}
  }
  async function detectSilence(tighten){
    const c=clip(),v=source(c.src),t=track(),threshold=Math.pow(10,+$("ceThreshold").value/20)*32768;
    const span=frame($("ceGap").value),rest=tighten?frame($("ceRest").value):0;
    if(!span||rest>=span)throw new UserError("Die Restpause muss kürzer als die Mindestpause sein.");
    const cuts=[];let start=-1;
    const closeGap=at=>{if(start>=0&&at-start>=span){const half=Math.floor(rest/2);cuts.push([c.at+start+half,c.at+at-rest+half])}start=-1};
    const oldRev=doc,stamp=doc.seq;
    const ok=await job("analyse",async()=>{
      for(let pos=0;pos<c.n;pos+=F){
        const n=Math.min(F,c.n-pos),values=await pcmData(doc,v,c.offset+pos,n);
        for(let i=0;i<n;i+=480){
          const last=Math.min(n,i+480);
          let loud=false;
          for(let j=i*v.channels;j<last*v.channels;j++)if(Math.abs(values[j])>=threshold){loud=true;break}
          if(loud)closeGap(pos+i);else if(start===-1)start=pos+i;
        }
        output("Pausen erkennen · "+Math.floor((pos+n)/c.n*100)+" %");
      }
      closeGap(c.n);return true;
    });
    if(!ok||oldRev!==doc||stamp!==doc.seq)return;
    if(!cuts.length)return output("Keine passende Stille gefunden.");
    if(cuts.length>5000)throw new UserError("Zu viele Schnitte. Erhöhe die Mindestpause.");
    if(!$("cutLockstep").checked&&P().tracks.length>1&&tighten&&!confirm("Nur diese Spur verkürzen? Die Position im Gespräch ändert sich."))return;
    if(cuts.length===1&&cuts[0][1]-cuts[0][0]>=c.n&&!confirm("Der ganze Clip liegt unter der Schwelle. Entfernen?"))return;
    saveChange(()=>{
      for(const [a,b]of cuts.reverse()){
        if(tighten)removeSpan(affected(),a,b,true);
        else {
          const prior=t.clips;
          t.clips=prior.flatMap(z=>{
            if(z.src!==c.src||z.at>=b||z.at+z.n<=a||z.at<c.at||z.at+z.n>c.at+c.n)return [z];
            return [...(z.at<a?[piece(z,z.at,a)]:[]),...(z.at+z.n>b?[piece(z,b,z.at+z.n)]:[])];
          });
        }
      }
      from=to=0;
    });
    await chain;output(cuts.length+(cuts.length===1?" Pause bearbeitet.":" Pausen bearbeitet."));
  }

  // Playback, track bounces and file exports use the same DSP in a disposable worker.
  function audioEngine(){
    const sampleRate=48000,states=new Map();
    const linear=value=>10**(value/20);
    const getState=key=>{if(!states.has(key))states.set(key,{filters:[],env:0,amp:1,gate:1,head:0,duck:1});return states.get(key)};
    function envelope(f,key,at){
      const curve=f.auto[key];let pointer=0;
      if(!curve.length)return ()=>f[key];
      return n=>{
        const i=at+n;
        while(pointer<curve.length&&curve[pointer].at<i)pointer++;
        if(!pointer)return curve[0].value;
        const a=curve[pointer-1],b=curve[pointer];
        return b?a.value+(b.value-a.value)*(i-a.at)/(b.at-a.at):a.value;
      };
    }
    function biquad(samples,memory,frequency,boost,pass){
      const a=10**(boost/40),w=2*Math.PI*frequency/sampleRate,cos=Math.cos(w),alpha=Math.sin(w)/(pass?Math.SQRT2:2);
      const norm=1/(1+alpha/a);
      const b0=(pass?(1+cos)*.5:1+alpha*a)*norm,b1=(pass?-1-cos:-2*cos)*norm,b2=(pass?(1+cos)*.5:1-alpha*a)*norm;
      const a1=-2*cos*norm,a2=(1-alpha/a)*norm;
      for(let channel=0;channel<2;channel++){
        let u=memory[2*channel]||0,v=memory[2*channel+1]||0;
        for(let i=channel;i<samples.length;i+=2){
          const x=samples[i],y=b0*x+u;u=b1*x-a1*y+v;v=b2*x-a2*y;samples[i]=y;
        }
        memory[2*channel]=u;memory[2*channel+1]=v;
      }
    }
    function FX(f,key,data,at,side){
      const st=getState(key);
      const db=envelope(f,"db",at),balance=envelope(f,"balance",at),comp=envelope(f,"compression",at);
      if(f.low)biquad(data,st.filters[8]??=[],f.low,0,true);
      for(const [i,hz]of [63,125,250,500,1000,2000,4000,8000].entries())if(f.eq[i])biquad(data,st.filters[i]??=[],hz,f.eq[i],false);
      const gate=linear(f.gate),floor=linear(-f.duck);
      const delay=Math.round(f.delay*48)*2;
      if(delay&&f.echo&&st.delay?.length!==delay){st.delay=new Float32Array(delay);st.head=0}
      for(let n=0,i=0;i<data.length;i+=2,n++){
        const level=Math.max(Math.abs(data[i]),Math.abs(data[i+1]));
        st.env+=(level-st.env)*(level>st.env?.018:.00033);
        const ratio=comp(n)/100;
        const target=st.env>.125&&ratio?Math.pow(.125/st.env,ratio*.92):1;
        st.amp+=(target-st.amp)*(target<st.amp?.02:.0004);
        const opened=f.gate<=-72||st.env>gate?1:.04;
        st.gate+=(opened-st.gate)*(opened>st.gate?.04:.0005);
        const duck=side&&side[n]>.012?floor:1;
        st.duck+=(duck-st.duck)*(duck<st.duck?.008:.000084);
        const pan=balance(n)/100,gain=linear(db(n))*st.amp*st.gate*st.duck;
        data[i]*=gain*Math.min(1,1-pan);data[i+1]*=gain*Math.min(1,1+pan);
        if(delay&&f.echo){
          for(let j=0;j<2;j++){
            const echo=st.delay[st.head];st.delay[st.head]=data[i+j]+echo*.22;
            data[i+j]+=echo*f.echo/100;st.head=(st.head+1)%delay;
          }
        }
      }
    }
    self.onmessage=({data:{at,n,tracks,master,solo}})=>{
      const output=new Float32Array(n*2),side=new Float32Array(n);
      // First pass for speech so side-chain levels are independent of track order.
      for(const t of tracks.sort((a,b)=>Number(b.f.talk)-Number(a.f.talk))){
        const data=new Float32Array(n*2);
        for(const piece of t.parts){
          const {c,pcm,channels,start,inset}=piece;
          const gain=linear(c.volume);
          const chosen=/^c\d+$/.test(c.channel)?Math.min(channels-1,Number(c.channel.slice(1))):-1;
          for(let i=0,k=0;i<pcm.length;i+=channels,k++){
            const index=inset+k;
            let l=pcm[i],r=channels>1?pcm[i+1]:l;
            if(chosen>=0)l=r=pcm[i+chosen];
            else if(c.channel==="mono"||channels>2){
              let value=0;for(let j=0;j<channels;j++)value+=pcm[i+j];l=r=value/channels;
            }else if(c.channel==="flip"){const tmp=r;r=l;l=tmp}
            let g=gain/32768;
            if(index<c.fadeIn)g*=Math.sin(Math.PI*.5*index/c.fadeIn);
            if(c.n-1-index<c.fadeOut)g*=Math.sin(Math.PI*.5*(c.n-1-index)/c.fadeOut);
            data[(k+start)*2]+=g*l;data[(k+start)*2+1]+=g*r;
          }
        }
        FX(t.f,t.f.id,data,at,!t.f.talk&&t.f.duck?side:null);
        for(let i=0;i<n;i++){
          if(t.f.talk)side[i]=Math.max(side[i],Math.abs(data[2*i]),Math.abs(data[2*i+1]));
          if(!solo||solo===t.f.id){output[2*i]+=data[2*i];output[2*i+1]+=data[2*i+1]}
        }
      }
      if(master)FX(master,"master",output,at,null);
      self.postMessage(output,[output.buffer]);
    };
  }
  function processor(d,solo){
    const url=URL.createObjectURL(new Blob(["(",audioEngine.toString(),")()"],{type:"text/javascript"}));
    const worker=new Worker(url);let active=true,stopJob;
    return {
      end(){if(!active)return;active=false;stopJob?.();worker.terminate();URL.revokeObjectURL(url)},
      async audio(at,n){
        const p=d.p,solos=p.tracks.some(t=>t.solo),tracks=[],transfer=[];
        for(const t of p.tracks){
          if(t.id!==solo&&(t.muted||solos&&!t.solo||solo&&!t.talk))continue;
          const parts=[];
          for(const c of t.clips){
            if(c.at+c.n<=at||c.at>=at+n||c.src==="silence")continue;
            const start=Math.max(c.at,at),stop=Math.min(c.at+c.n,at+n),src=d.sources.find(x=>x.id===c.src);
            if(!src)throw new UserError("Die Spur verweist auf eine fehlende Quelle.");
            const pcm=await pcmData(d,src,start-c.at+c.offset,stop-start);
            if(!active)throw new DOMException("Abbruch","AbortError");
            parts.push({c,pcm,channels:src.channels,start:start-at,inset:start-c.at});transfer.push(pcm.buffer);
          }
          tracks.push({f:{...t,clips:[]},parts});
        }
        if(!active)throw new DOMException("Abbruch","AbortError");
        return new Promise((ok,no)=>{
          stopJob=()=>no(new DOMException("Abbruch","AbortError"));
          worker.onmessage=e=>{stopJob=null;ok(e.data)};
          worker.onerror=()=>no(new UserError("Die Tonverarbeitung wurde unterbrochen."));
          worker.postMessage({at,n,tracks,master:solo?null:p.master,solo},transfer);
        });
      }
    };
  }
  function halt(reset=false){
    const f=flight;if(!f)return;
    flight=null;cancelAnimationFrame(f.ui);clearTimeout(f.timer);
    f.worker.end();f.ctx.close().catch(()=>{});
    visible("cutPlay",true);visible("cutPause",false);
    if(reset)seekCut(f.start);
  }
  async function play(){
    if(flight||!doc||task||!total())return;
    if(P().tracks.every(t=>t.muted||!t.clips.length||!t.solo&&P().tracks.some(u=>u.solo)))throw new UserError("Keine hörbare Spur im Mix. Prüfe Solo und Stumm.");
    const ctx=new AudioContext({sampleRate:RATE,latencyHint:"interactive"}),begin=to>from?from:cursor>=total()?0:cursor,end=to>from?to:total();
    const f=flight={ctx,worker:processor(doc),write:writing,rate:+$("cutRate").value,start:begin,pos:begin,end,steps:[],next:0};
    visible("cutPlay",false);visible("cutPause",true);
    try{await ctx.resume()}catch(e){halt();throw e}
    function draw(){
      if(flight!==f)return;
      const time=ctx.currentTime;
      while(f.steps.length>1&&f.steps[1].at<=time)f.steps.shift();
      const p=f.steps[0];
      if(p)seekCut(limit(p.pos+Math.round((time-p.at)*RATE*p.rate),p.pos,p.pos+p.n),true);
      if(f.last&&time>=f.next){halt();seekCut(end);return}
      f.ui=requestAnimationFrame(draw);
    }
    async function schedule(){
      if(flight!==f)return;
      try{
        while(f.next<ctx.currentTime+.38&&flight===f&&!f.last){
          const n=Math.min(12288,f.end-f.pos);
          if(n<=0)break;
          const pcm=await f.worker.audio(f.pos,n);
          if(flight!==f)return;
          const audio=ctx.createBuffer(2,n,RATE);
          for(let ch=0;ch<2;ch++){
            const out=audio.getChannelData(ch);for(let i=0;i<n;i++)out[i]=limit(pcm[2*i+ch],-1,1);
          }
          const src=ctx.createBufferSource();src.buffer=audio;src.connect(ctx.destination);
          src.playbackRate.value=f.rate;
          const at=Math.max(ctx.currentTime+.02,f.next);
          src.start(at);f.steps.push({pos:f.pos,at,n,rate:f.rate});
          f.pos+=n;f.next=at+n/RATE/f.rate;
          if(f.pos>=f.end){if($("cutLoop").checked)f.pos=f.start;else f.last=true}
        }
        if(!f.last&&flight===f)f.timer=setTimeout(schedule,45);
      }catch(e){if(flight===f){halt();warn(e)}}
    }
    draw();await schedule();
  }
  on("cutPlay",play);on("cutPause",()=>halt());on("cutRate",()=>{if(flight)flight.rate=+$("cutRate").value},"onchange");
  dialog.addEventListener("keydown",e=>{
    if(e.defaultPrevented||task||!doc||e.target.matches("input,textarea,select")||e.altKey)return;
    const cmd=e.metaKey||e.ctrlKey,k=e.key.toLowerCase();
    const key=cmd?({z:e.shiftKey?"cutRedo":"cutUndo",y:"cutRedo",x:"cutSnip",c:"cutCopy",v:"cutPaste"}[k]):
      ({s:"cutSplit",i:"cutMarkIn",o:"cutMarkOut",delete:"cutRemove"," ":!e.target.matches("button,summary")?(flight?"cutPause":"cutPlay"):""}[k]);
    if(key&&!$(key).disabled){e.preventDefault();e.stopPropagation();$(key).click()}
  });
  const imageURL=value=>typeof value==="string"&&value.length<2200000&&/^data:image\/jpeg;base64,[\w+/]+=*$/.test(value)?value:"";
  function cleanLink(s){
    if(!s)return "";
    try{const u=new URL(s);if(["https:","http:"].includes(u.protocol)&&!u.username&&!u.password)return u.href}catch{}
    throw new UserError("Verwende einen Weblink ohne Zugangsdaten.");
  }
  on("cutChapterForm",e=>{
    e.preventDefault();
    const name=readable($("cutChapterName").value),url=cleanLink($("cutChapterLink").value);if(!name)return;
    saveChange(p=>p.marks.push({id:uid(),name,at:cursor,url,kind:$("cutChapterKind").value,art:""}));
    $("cutChapterName").value=$("cutChapterLink").value="";
  },"onsubmit");
  const pickArt=id=>{artTarget=id;$("cutPicture").value="";$("cutPicture").click()};
  on("cutArtwork",()=>pickArt("cover"));on("cutNoArt",()=>saveChange(p=>p.art=""));
  on("cutPicture",async e=>{
    const f=e.target.files?.[0];if(!f)return;
    if(!/^image\/(png|jpeg|webp)$/.test(f.type))throw new UserError("Nimm ein Bild im Format PNG, JPEG oder WebP.");
    const src=await createImageBitmap(f),c=document.createElement("canvas"),dim=Math.min(src.width,src.height);
    c.width=c.height=Math.min(768,dim);
    const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(src,(src.width-dim)/2,(src.height-dim)/2,dim,dim,0,0,c.width,c.height);src.close();
    const art=c.toDataURL("image/jpeg",.88);
    saveChange(p=>{const target=artTarget==="cover"?p:p.marks.find(m=>m.id===artTarget);if(target)target.art=art});
  },"onchange");
  function drawMarks(){
    const root=$("cutMarks"),thumb=$("cutThumb");root.replaceChildren();
    visible("cutNoArt",!!P().art);visible("cutThumb",!!P().art);
    if(P().art)thumb.src=P().art;else thumb.removeAttribute("src");
    for(const [i,m] of [...P().marks].sort((a,b)=>a.at-b.at).entries()){
      const row=document.createElement("div"),title=document.createElement("strong"),buttons=document.createElement("div");
      const tag=(i+1)+" · "+m.name;
      title.textContent=(m.kind==="memo"?"Private Marke":"Kapitel")+" · "+m.name+(m.url?" ↗":"");row.className="cut-line";buttons.className="cut-row";
      if(m.art){const pic=document.createElement("img");pic.src=m.art;pic.alt="Bild für "+tag;row.append(pic)}
      row.append(rowBtn(time(m.at),()=>setPos(m.at,true),tag),title,buttons);
      buttons.append(rowBtn("Bearbeiten",()=>{
        const name=readable(prompt("Titel",m.name));if(!name)return;
        const url=prompt("Link",m.url);if(url===null)return;
        const link=cleanLink(url);saveChange(()=>{m.name=name.slice(0,180);m.url=link});
      },tag),rowBtn("Hierher",()=>saveChange(()=>m.at=cursor),tag));
      if(m.kind!=="memo")buttons.append(rowBtn("Bild wählen",()=>pickArt(m.id),tag));
      if(m.art)buttons.append(rowBtn("Bild entfernen",()=>saveChange(()=>m.art=""),tag));
      buttons.append(rowBtn("Löschen",()=>saveChange(p=>p.marks=p.marks.filter(x=>x!==m)),tag));root.append(row);
    }
  }

  function delivery(on){
    flag("cutShare",on);$("cutShare").setAttribute("aria-expanded",String(on));
    visible("cutDelivery",on);
    if(on){halt();page.scrollTop=0;formatUI();$("cutFormat").focus()}
  }
  on("cutShare",()=>delivery($("cutDelivery").hidden));on("cutDeliveryClose",()=>delivery(false));
  const recorderFormat=video=>window.MediaRecorder&&(video?["video/webm;codecs=vp8,opus","video/mp4","video/webm"]:["audio/mp4;codecs=mp4a.40.2","audio/mp4"]).find(t=>MediaRecorder.isTypeSupported(t));
  function formatUI(){
    if(!doc||task==="export")return;
    const type=$("cutFormat").value,raw=["project","chapters"].includes(type),live=["video","m4a"].includes(type);
    const chosen=$("cutScope").value==="one",one=chosen&&!raw&&type!=="stems";
    const note=type==="project"?"Überträgt auch stumme und ungenutzte Tonquellen sowie private Marken. Nur für dich sichern.":
      type==="chapters"?"Private Marken werden ausgelassen.":
      type==="stems"?"Jede Spur einzeln mit ihren Effekten, unabhängig von Stumm und Solo. Alle starten zur selben Zeit.":
      live?"Diese Ausgabe läuft in Echtzeit. Lass das Studio im Vordergrund. Der Browser bestimmt das Containerformat.":
      one?"Die einzelne Spur wird mit ihren Effekten und ohne den Gesamtmix gesichert.":
      "Ausgabe enthält alle hörbaren Spuren mit ihren Effekten.";
    block("cutScope",raw||type==="stems");block("cutRange",type==="project");
    block("cutQuality",!["m4a","mp3","video"].includes(type));block("cutPeak",raw||type==="stems");
    block("cutChannels",raw);block("cutHz",raw||live);
    const unavailable=!raw&&(!total()||one&&!track())?"Füge zuerst einen Clip hinzu.":
      type!=="project"&&$("cutRange").value==="mark"&&from>=to?"Markiere zuerst einen Bereich oder wähle das ganze Projekt.":
      live&&(!recorderFormat(type==="video")||type==="video"&&!HTMLCanvasElement.prototype.captureStream)?"Dieses Ausgabeformat ist im Browser nicht verfügbar. Verwende WAV oder MP3.":
      type==="mp3"&&!window.DecompressionStream?"Der MP3-Encoder erfordert gzip-Unterstützung.":
      !raw&&!one&&type!=="stems"&&!P().tracks.some(t=>!t.muted&&t.clips.length&&(!P().tracks.some(x=>x.solo)||t.solo))?"Alle Spuren im Mix sind stumm. Prüfe Solo und Stumm.":"";
    block("cutRender",!!unavailable);put("cutOutputHint",unavailable||note);
  }
  for(const id of ["cutFormat","cutScope","cutRange"])on(id,formatUI,"onchange");
  function opts(){
    const type=$("cutFormat").value,selection=$("cutRange").value==="mark";
    return {type,nch:+$("cutChannels").value,hz:["m4a","video"].includes(type)?RATE:+$("cutHz").value,kbps:+$("cutQuality").value,
      start:selection?from:0,end:selection?to:total(),peak:$("cutPeak").checked&&type!=="stems",single:$("cutScope").value==="one"?track()?.id:null};
  }
  function publicMarks(o){
    return P().marks.filter(m=>m.kind==="chapter"&&m.at>=o.start&&m.at<o.end).sort((a,b)=>a.at-b.at)
      .map(m=>({startTime:sec(m.at-o.start),title:m.name,...(m.url?{url:m.url}:{}),...(m.art?{image:m.art}:{})}));
  }
  function tagged(o){
    const as=parts=>{
      const size=parts.reduce((n,p)=>n+p.byteLength,0),data=new Uint8Array(size);
      let at=0;for(const p of parts){data.set(p,at);at+=p.byteLength}return data;
    };
    const number=(n,bits=8)=>new Uint8Array([3,2,1,0].map(i=>n>>>(bits*i)&((1<<bits)-1)));
    const zero=new Uint8Array(1);
    const frame=(tag,...parts)=>{const a=as(parts);return as([textBytes(tag),number(a.length),new Uint8Array(2),a])};
    const title=name=>{
      const v=new Uint8Array(name.length*2+3);v.set([1,255,254]);
      for(let j=0;j<name.length;j++){v[3+j*2]=name.charCodeAt(j)&255;v[4+j*2]=name.charCodeAt(j)>>8}
      return frame("TIT2",v);
    };
    const cover=art=>frame("APIC",zero,textBytes("image/jpeg"),new Uint8Array([0,3,0]),unbase(art.split(",")[1]));
    const lines=[title(P().name)];
    if(P().art)lines.push(cover(P().art));
    const chapters=publicMarks(o).slice(0,255),ids=[];
    chapters.forEach((c,i)=>{
      const id=textBytes("kap"+i+"\0");ids.push(id);
      const end=chapters[i+1]?.startTime??sec(o.end-o.start);
      const data=[id,number(Math.round(c.startTime*1000)),number(Math.round(end*1000)),number(0xffffffff),number(0xffffffff),title(c.title)];
      if(c.url)data.push(frame("WXXX",zero,zero,textBytes(c.url)));
      if(c.image)data.push(cover(c.image));
      lines.push(frame("CHAP",...data));
    });
    if(ids.length)lines.push(frame("CTOC",textBytes("folge\0"),new Uint8Array([3,ids.length]),...ids));
    const bytes=as(lines);
    if(bytes.length>0x0fffffff)throw new UserError("Zu viele Kapitelbilder für MP3.");
    return as([textBytes("ID3"),new Uint8Array([3,0,0]),number(bytes.length,7),bytes]);
  }
  function headerWave(frames,o){
    if(frames*o.nch*2>0xffffffff-36)throw new UserError("Die WAV-Datei wird zu groß. Kürze den Ausschnitt oder wähle CAF.");
    const header=wavHeader(frames*o.nch),v=new DataView(header.buffer);
    v.setUint16(22,o.nch,true);v.setUint32(24,o.hz,true);v.setUint32(28,o.hz*2*o.nch,true);v.setUint16(32,o.nch*2,true);
    return header;
  }
  function headerCaf(frames,o){
    const bytes=new Uint8Array(68),v=new DataView(bytes.buffer);
    bytes.set(textBytes("caff"));v.setUint16(4,1);bytes.set(textBytes("desc"),8);v.setUint32(16,32);
    v.setFloat64(20,o.hz);bytes.set(textBytes("lpcm"),28);v.setUint32(32,2);v.setUint32(36,o.nch*2);
    v.setUint32(40,1);v.setUint32(44,o.nch);v.setUint32(48,16);bytes.set(textBytes("data"),52);
    v.setBigUint64(56,BigInt(frames*2*o.nch+4));return bytes;
  }
  async function* blocks(o){
    const proc=processor(doc,o.single);
    try{
      for(let at=o.start;at<o.end;at+=RATE){
        ensureJob();const n=Math.min(RATE,o.end-at);yield await proc.audio(at,n);
      }
    }finally{proc.end()}
  }
  async function* integerPCM(o){
    let peak=0,done=0;
    const frames=o.end-o.start;
    if(o.peak){
      output("Pegel prüfen …");
      for await(const data of blocks(o)){
        for(let i=0;i<data.length;i+=2)peak=Math.max(peak,o.nch===1?Math.abs(data[i]+data[i+1])/2:Math.max(Math.abs(data[i]),Math.abs(data[i+1])));
        done+=data.length/2;$("cutProgress").value=done/frames/2;
      }
    }
    const factor=o.peak&&peak>0?Math.min(16,.89125/peak):1;
    done=0;output("Ton berechnen …");
    for await(const data of blocks(o)){
      const n=data.length/2,units=Math.round(n*o.hz/RATE),pcm=new Int16Array(units*o.nch);
      for(let j=0;j<units;j++){
        const at=j*RATE/o.hz,k=Math.floor(at),next=Math.min(n-1,k+1),f=at-k;
        const left=(data[k*2]*(1-f)+data[next*2]*f)*factor,right=(data[k*2+1]*(1-f)+data[next*2+1]*f)*factor;
        if(o.nch===2){pcm[2*j]=Math.round(limit(left,-1,1)*32767);pcm[2*j+1]=Math.round(limit(right,-1,1)*32767)}
        else pcm[j]=Math.round(limit((left+right)*.5,-1,1)*32767);
      }
      done+=n;$("cutProgress").value=o.peak?.5+done/frames/2:done/frames;
      yield pcm;
    }
  }
  function stereoEncoder(){
    let encoder;
    self.onmessage=({data:{nch,hz,rate,pcm}})=>{
      encoder??=new lamejs.Mp3Encoder(nch,hz,rate);
      const data=pcm?new Int16Array(pcm):null;
      let raw;
      if(!data)raw=encoder.flush();
      else if(nch===1)raw=encoder.encodeBuffer(data);
      else{
        const l=new Int16Array(data.length/2),r=new Int16Array(l.length);
        for(let i=0;i<l.length;i++){l[i]=data[i*2];r[i]=data[i*2+1]}
        raw=encoder.encodeBuffer(l,r);
      }
      const result=new Uint8Array(raw);postMessage(result,[result.buffer]);
    };
  }
  async function* filePCM(o){
    const frames=Math.round((o.end-o.start)*o.hz/RATE);
    if(o.type!=="mp3"){
      yield o.type==="caf"?headerCaf(frames,o):headerWave(frames,o);
      for await(const pcm of integerPCM(o))yield pcmBytes(pcm);
      return;
    }
    if(publicMarks(o).length>255)throw new UserError("Ein MP3-Inhaltsverzeichnis unterstützt hier 255 Kapitel. Sichere die Kapitel auch als JSON.");
    yield tagged(o);
    const source=await new Response(new Blob([unbase($("podEncoder").textContent)]).stream().pipeThrough(new DecompressionStream("gzip"))).blob();
    const url=URL.createObjectURL(new Blob([source,"\n;(",stereoEncoder.toString(),")()"],{type:"text/javascript"}));
    const worker=new Worker(url);
    try{
      const encode=pcm=>new Promise((yes,no)=>{
        const id=setTimeout(()=>no(new UserError("MP3-Zeitlimit erreicht.")),30000);
        worker.onmessage=e=>{clearTimeout(id);yes(e.data)};
        worker.onerror=()=>{clearTimeout(id);no(new UserError("MP3 konnte nicht erstellt werden."))};
        worker.postMessage({nch:o.nch,hz:o.hz,rate:o.kbps,pcm:pcm?.buffer},pcm?[pcm.buffer]:[]);
      });
      for await(const chunk of integerPCM(o))yield await encode(chunk);
      yield await encode();
    }finally{worker.terminate();URL.revokeObjectURL(url)}
  }

  async function recordingOutput(o){
    const movie=o.type==="video",mimeType=recorderFormat(movie);
    const ctx=new AudioContext({sampleRate:RATE});
    const dest=ctx.createMediaStreamDestination();dest.channelCount=o.nch;
    let rec,c,frames=[],picture,paintTimer;
    try{
      await ctx.resume();
      const art=publicMarks(o);
      const covers=new Map();
      if(movie){
        c=document.createElement("canvas");c.width=1280;c.height=720;
        const g=c.getContext("2d");
        for(const value of new Set([P().art,...art.map(x=>x.image)].filter(Boolean))){
          const img=new Image();img.src=value;await img.decode();covers.set(value,img);
        }
        picture=seconds=>{
          const mark=art.filter(m=>m.startTime<=seconds).at(-1);
          const wash=g.createLinearGradient(0,0,c.width,c.height);wash.addColorStop(0,"#17132f");wash.addColorStop(1,"#433576");
          g.fillStyle=wash;g.fillRect(0,0,c.width,c.height);
          const img=covers.get(mark?.image||P().art);
          if(img)g.drawImage(img,72,108,500,500);
          const x=img?624:90;
          g.fillStyle="#c8bdf7";g.font="500 30px system-ui";g.fillText("PODCAST",x,198);
          g.fillStyle="#fff";g.font="700 60px system-ui";g.fillText(P().name,x,302,1190-x);
          if(mark){g.fillStyle="#eee8ff";g.font="500 38px system-ui";g.fillText(mark.title,x,400,1190-x)}
          g.font="400 30px monospace";g.fillStyle="#a5efde";g.fillText(clock(seconds),x,520);
          g.fillRect(0,708,1280*seconds*RATE/(o.end-o.start),12);
        };
        picture(0);dest.stream.addTrack(c.captureStream(10).getVideoTracks()[0]);
      }
      rec=new MediaRecorder(dest.stream,{mimeType,audioBitsPerSecond:o.kbps*1000});
      let stopped,failed;
      const complete=new Promise(y=>{stopped=y});
      rec.onstop=stopped;rec.onerror=()=>{failed=true;stopped()};
      rec.ondataavailable=e=>{if(e.data.size)frames.push(e.data)};
      let next=0,base=0;
      const wait=async t=>{
        while(ctx.currentTime<t){
          ensureJob();if(failed||ctx.state!=="running")throw new UserError("Der Browser hat die Aufnahme angehalten. Versuche den Export im Vordergrund erneut.");
          await new Promise(ok=>setTimeout(ok,35));
        }
      };
      for await(const pcm of integerPCM(o)){
        await wait(next-1.6);
        const b=ctx.createBuffer(o.nch,pcm.length/o.nch,RATE);
        for(let i=0;i<o.nch;i++){const out=b.getChannelData(i);for(let n=0;n<out.length;n++)out[n]=pcm[n*o.nch+i]/32768}
        const src=ctx.createBufferSource();src.buffer=b;src.connect(dest);
        if(!next){
          rec.start(500);base=next=ctx.currentTime+.06;
          if(movie)paintTimer=setInterval(()=>picture(Math.max(0,ctx.currentTime-base)),100);
        }
        if(next<ctx.currentTime-.05)throw new UserError("Das Gerät konnte nicht in Echtzeit rendern. Nutze WAV oder MP3.");
        src.start(next);next+=b.duration;
      }
      await wait(next+.1);rec.stop();await complete;
      if(failed||!frames.length)throw new UserError("Der Browser konnte dieses Format nicht erzeugen.");
      const ext=movie?(mimeType.startsWith("video/mp4")?".mp4":".webm"):".m4a";
      downloadFile(safeName(P().name)+ext,new Blob(frames,{type:mimeType}));
    }finally{
      clearInterval(paintTimer);if(rec?.state==="recording")rec.stop();
      dest.stream.getTracks().forEach(t=>t.stop());await ctx.close();
    }
  }
  async function* bundle(){
    const head=textBytes(JSON.stringify({version:1,rate:RATE,project:P(),sources:doc.sources.map(({id,name,channels,frames})=>({id,name,channels,frames}))}));
    if(head.length>32000000)throw new UserError("Die Projektbeschreibung ist zu groß. Entferne einige Kapitelbilder vor der Sicherung.");
    const header=new Uint8Array(12);header.set(textBytes("STUDIO01"));new DataView(header.buffer).setUint32(8,head.length);
    yield header;yield head;
    const bytes=doc.sources.reduce((a,b)=>a+b.channels*b.frames*2,0);
    let at=0;
    for(const src of doc.sources){
      for(let pos=0;pos<src.frames;pos+=F){
        ensureJob();const pcm=pcmBytes(await pcmData(doc,src,pos,Math.min(F,src.frames-pos)));
        yield pcm;
        yield new Uint8Array(await crypto.subtle.digest("SHA-256",pcm));
        at+=pcm.length;$("cutProgress").value=at/bytes;
      }
    }
  }
  function cleanProject(data,srcMap){
    const bad=()=>{throw new UserError("Die Projektdatei enthält ungültige Verweise oder Werte.")};
    const integer=(n,max=RATE*86400)=>Number.isSafeInteger(n)&&n>=0&&n<=max?n:bad();
    function cleanFx(input){
      const fx=fxDefaults();
      for(const [k,[,lo,hi]] of Object.entries(knobs))fx[k]=number(input[k],lo,hi,fx[k]);
      for(const k of Object.keys(fx.auto)){
        const arr=input.auto?.[k]||[];if(!Array.isArray(arr)||arr.length>50000)bad();
        fx.auto[k]=arr.map(x=>({at:integer(x.at),value:number(x.value,knobs[k][1],knobs[k][2])})).sort((a,b)=>a.at-b.at);
      }
      fx.talk=!!input.talk;
      fx.eq=fx.eq.map((v,i)=>number(input.eq?.[i],-12,12));
      return fx;
    }
    const p=emptySession(data.name).p;p.tags=readable(data.tags).slice(0,220);p.fav=!!data.fav;
    p.master=cleanFx(data.master);p.art=imageURL(data.art);
    if(!Array.isArray(data.marks)||data.marks.length>10000||!Array.isArray(data.tracks)||data.tracks.length>64)bad();
    p.marks=data.marks.map(m=>({id:uid(),name:readable(m.name).slice(0,180),at:integer(m.at),art:imageURL(m.art),kind:m.kind==="memo"?"memo":"chapter",url:cleanLink(m.url)}));
    p.tracks=data.tracks.map(t=>{
      if(!Array.isArray(t.clips)||t.clips.length>30000)bad();
      const lane=newLane(readable(t.name).slice(0,96),cleanFx(t));
      lane.muted=!!t.muted;lane.solo=!!t.solo;
      lane.clips=t.clips.map(c=>{
        const src=c.src==="silence"?source("silence"):srcMap.get(c.src);if(!src)bad();
        const n=integer(c.n,src.frames),offset=integer(c.offset,src.frames-n);if(n<1)bad();
        const channel=typeof c.channel==="string"&&/^(all|mono|flip|c\d{1,2})$/.test(c.channel)?c.channel:"all";
        return {...newClip(src),at:integer(c.at),name:readable(c.name).slice(0,128),n,offset,channel,group:readable(c.group).slice(0,50),
          fadeIn:integer(c.fadeIn,n),fadeOut:integer(c.fadeOut,n),volume:number(c.volume,-60,18)};
      });
      return lane;
    });
    return p;
  }
  function restoreArchive(file){
    return job("import",async()=>{
      const fail=()=>{throw new UserError("Projektdatei unvollständig oder nicht lesbar. Keine vorhandene Datei wurde überschrieben.")};
      if(file.size<12)fail();
      const front=await file.slice(0,12).arrayBuffer(),length=new DataView(front).getUint32(8);
      if(new TextDecoder().decode(front.slice(0,8))!=="STUDIO01"||length>32000000||length+12>file.size)fail();
      let data;
      try{data=JSON.parse(await file.slice(12,12+length).text())}catch{fail()}
      if(data?.version!==1||data.rate!==RATE||!Array.isArray(data.sources)||data.sources.length>256)fail();
      const d=emptySession("Wiederherstellung"),remap=new Map();
      let cursor=12+length;
      try{
        for(const s of data.sources){
          if(!Number.isInteger(s.channels)||remap.has(s.id)||s.id==="silence"||!Number.isInteger(s.frames))fail();
          const source=await ingest(d,s.name,s.frames,s.channels,async(_pos,n)=>{
            const bytes=n*s.channels*2;
            if(cursor+bytes+32>file.size)fail();
            const bin=await file.slice(cursor,cursor+bytes).arrayBuffer();cursor+=bytes;
            const sum=new Uint8Array(await file.slice(cursor,cursor+32).arrayBuffer());cursor+=32;
            const check=new Uint8Array(await crypto.subtle.digest("SHA-256",bin));
            if(!check.every((v,i)=>sum[i]===v))fail();
            if(littleEndian)return new Int16Array(bin);
            const view=new DataView(bin);return Int16Array.from({length:bytes/2},(_,i)=>view.getInt16(i*2,true));
          });
          remap.set(s.id,source);
        }
        if(cursor!==file.size)fail();
        d.p=cleanProject(data.project,remap);
        openDoc(d);await queueSave();
      }catch(e){if(doc!==d)await purge(d.id).catch(()=>{});throw e}
    });
  }
  on("cutLoad",()=>{$("cutArchive").value="";$("cutArchive").click()});
  on("cutArchive",e=>e.target.files?.[0]&&restoreArchive(e.target.files[0]),"onchange");
  on("cutRenderCancel",()=>{cancelled=true;if(exporting)exporting.cancel=true});
  on("cutRender",()=>job("export",async()=>{
    const opt=opts(),name=safeName(P().name);
    output("Ausgabe vorbereiten …");
    setExporting(true);
    try{
      const n=(opt.end-opt.start)*2*opt.nch;
      const title=opt.single?safeName(track()?.name||"Spur")+"-"+name:name;
      switch(opt.type){
        case "m4a":case "video":await recordingOutput(opt);break;
        case "chapters":{
          const chapters=publicMarks(opt).map(({image,...m})=>m);
          downloadFile(name+".json",JSON.stringify({version:"1.2.0",chapters},null,2),"application/json");break;
        }
        case "project":{
          const bytes=doc.sources.reduce((a,b)=>a+b.frames*b.channels*2,0);
          await deliver(name+".studio","application/octet-stream",bundle(),bytes>256000000);break;
        }
        case "stems":{
          const files=P().tracks.map((t,i)=>({name:String(i+1).padStart(2,"0")+"-"+safeName(t.name)+".wav",source:()=>filePCM({...opt,type:"wav",single:t.id,peak:false})}));
          await deliver(name+"-Einzelspuren.zip","application/zip",archive(files),n*files.length>256000000);break;
        }
        default:await deliver(title+"."+opt.type,({wav:"audio/wav",mp3:"audio/mpeg",caf:"audio/x-caf"})[opt.type],filePCM(opt),n>256000000);
      }
      output("Ausgabe erstellt · "+name);
    }finally{setExporting(false)}
  }));
})();
