// Camera and screen tracks stay separate from the audio graph and the prompter.
let previewStream,previewGeneration=0,rollFrame,deviceEpoch=0;
const camTrack=s=>s?.getVideoTracks?.()[0];
const stopMedia=s=>s?.getTracks?.().forEach(t=>{t.onended=null;t.stop()});
const sceneNote=text=>put("podSceneHint",text);
const colorChoices=["violett","meer","abend","graphit"];
const scenePreset="studio/preset/2";
const viewKey=()=>["voice","grid","focus"].includes($("podPresetView").value)?$("podPresetView").value:"grid";
let preferred;
try{preferred=JSON.parse(localStorage.getItem(scenePreset))}catch{}
function savePreset(){
  const data={quality:$("podQuality").value,layout:viewKey(),color:$("podAccent").value,show:readable($("podShowName").value).slice(0,64),
    audio:$("podDevices").value,video:$("podCamera").value};
  try{localStorage.setItem(scenePreset,JSON.stringify(data));preferred=data;put("podPresetHint","Auswahl auf diesem Gerät gespeichert.");$("podPresetClear").disabled=false}
  catch{put("podPresetHint","Voreinstellung konnte hier nicht gespeichert werden.")}
}
$("podPresetSave").onclick=savePreset;
$("podPresetClear").disabled=!preferred;
$("podPresetClear").onclick=()=>{
  try{localStorage.removeItem(scenePreset)}catch{put("podPresetHint","Der Speicher ist gesperrt.");return}
  preferred=null;$("podPresetClear").disabled=true;
  put("podPresetHint","Gespeicherte Auswahl entfernt. Die aktuelle Ansicht bleibt bis zum Schließen erhalten.");
};
if(preferred){
  for(const [k,id] of [["quality","podQuality"],["layout","podPresetView"],["color","podAccent"]]){
    if([...$(id).options].some(o=>o.value===preferred[k]))$(id).value=preferred[k];
  }
  $("podShowName").value=readable(preferred.show).slice(0,64);
  put("podPresetHint","Voreinstellung geladen. Nicht verfügbare Geräte verwenden den Systemstandard.");
}
async function scanDevices(){
  if(!navigator.mediaDevices?.enumerateDevices)return;
  const epoch=++deviceEpoch;
  let all;try{all=await navigator.mediaDevices.enumerateDevices()}catch{return}
  if(epoch!==deviceEpoch)return;
  for(const [id,type,saved] of [["podCamera","videoinput",preferred?.video],["podDevices","audioinput",preferred?.audio],["podMicLive","audioinput"],["podCamLive","videoinput"]]){
    const select=$(id),current=select.value||(!select.dataset.picked&&saved)||"";
    const choices=all.filter(d=>d.kind===type&&d.deviceId&&d.deviceId!=="default");
    select.replaceChildren(new Option("Systemstandard",""),...choices.map((d,i)=>new Option(d.label||(type==="audioinput"?"Mikrofon ":"Kamera ")+(i+1),d.deviceId)));
    if(choices.some(d=>d.deviceId===current))select.value=current;
  }
}
try{navigator.mediaDevices?.addEventListener?.("devicechange",()=>{if(mic||previewStream)scanDevices()})}
catch{ /* Some embedded browsers only support refreshing the list when opening it. */ }
for(const id of ["podDevices","podCamera","podMicLive","podCamLive"])$(id).addEventListener("input",()=>{$(id).dataset.picked="1"});
function stopPreview(){
  ++previewGeneration;
  stopMedia(previewStream);previewStream=null;$("podTestVideo").srcObject=null;visible("podTestVideo",false);
  put("podCameraCheck","Kamera testen");
  put("podCameraInfo","Kamera aus. Schalte sie für eine Vorschau ein. Während der Aufnahme wird jede aktive Kamera separat gespeichert.");
}
async function acquireCamera(device){
  const height=+$("podQuality").value;
  return navigator.mediaDevices.getUserMedia({audio:false,video:{
    height:{ideal:height},width:{ideal:Math.round(height*16/9)},frameRate:{ideal:30,max:30},
    ...(device?{deviceId:{exact:device}}:{facingMode:{ideal:"user"}})
  }});
}
async function previewCamera(){
  if(room||connecting)return;
  const gen=++previewGeneration;
  $("podCameraCheck").disabled=true;
  try{
    const next=await acquireCamera($("podCamera").value);
    if(room||gen!==previewGeneration||$("podStudio").hidden){stopMedia(next);return}
    const track=camTrack(next);
    if(!track){stopMedia(next);throw Error()}
    stopMedia(previewStream);previewStream=next;
    track.onended=()=>{if(previewStream===next)stopPreview()};
    $("podTestVideo").srcObject=next;visible("podTestVideo",true);$("podTestVideo").play().catch(()=>{});
    const {width,height}=track.getSettings();
    put("podCameraInfo",(width&&height?width+" × "+height+" · ":"")+"Vorschau lokal. Ab Einlass teilen, bei Aufnahme als eigene Videospur sichern.");
    put("podCameraCheck","Kamera ausschalten");await scanDevices();
  }catch{put("podCameraInfo","Kamera nicht verfügbar. Prüfe die Freigabe und das Gerät."+(previewStream?" Die vorherige Kamera bleibt eingeschaltet.":" Du kannst auch nur mit Ton beitreten."))}
  finally{$("podCameraCheck").disabled=false}
}
$("podCameraCheck").onclick=()=>previewStream?stopPreview():previewCamera();
$("podVision").ontoggle=()=>{if($("podVision").open)scanDevices()};
$("podCamera").onchange=$("podQuality").onchange=()=>{if(previewStream)previewCamera()};
async function swapMic(){
  const m=mic,r=room;
  if(!m||!r||r.stopping||!r.admitted)return;
  const select=$("podMicLive"),device=select.value;
  select.disabled=true;
  try{
    const next=await navigator.mediaDevices.getUserMedia({video:false,audio:{
      ...(device?{deviceId:{exact:device}}:{}),channelCount:{ideal:1},sampleRate:{ideal:RATE},echoCancellation:true,autoGainControl:false,noiseSuppression:false
    }});
    if(mic!==m||room!==r||r.stopping){stopMedia(next);return}
    const track=next.getAudioTracks()[0];
    if(!track){stopMedia(next);throw Error()}
    track.enabled=!r.muted;
    const source=m.ctx.createMediaStreamSource(next);
    const old=m.stream;
    m.source.disconnect();m.stream=next;m.source=source;source.connect(m.node);
    stopMedia(old);$("podDevices").value=device;
    track.onended=()=>inputLost(m,"Mikrofon getrennt.");
    track.onmute=()=>warning("Das Mikrofon liefert gerade keinen Ton.");
    track.onunmute=()=>warning("");
    await m.ctx.resume();warning("Mikrofon gewechselt. Prüfe den Pegel.");
  }catch{
    select.value=$("podDevices").value;
    warning("Dieses Mikrofon lässt sich nicht verwenden. Prüfe das angeschlossene Gerät und dessen Freigabe.");
  }finally{select.disabled=false}
}
function showDevices(open){
  visible("podDevicesLive",open);$("podDeviceOpen").setAttribute("aria-expanded",String(open));
  if(open)scanDevices();
}
$("podDeviceOpen").onclick=()=>showDevices($("podDevicesLive").hidden);
$("podMicLive").onchange=swapMic;
$("podCamLive").onchange=()=>{if(room?.localPic.camera)togglePicture("camera",true);else $("podCamera").value=$("podCamLive").value};
$("podCamSwitch").onclick=()=>togglePicture("camera");
$("podScreen").onclick=()=>togglePicture("screen");
async function togglePicture(kind,replace=false){
  const r=room,screen=kind==="screen";
  if(!r||!r.admitted||r.stopping||r.busyPicture)return;
  const current=r.localPic[kind];
  if(current&&!replace){await changePicture(r,kind,null);return}
  r.busyPicture=true;updateStage(r);
  try{
    const next=screen?await navigator.mediaDevices.getDisplayMedia({audio:false,video:{frameRate:{ideal:24}},selfBrowserSurface:"exclude",surfaceSwitching:"include"}):
      await acquireCamera($("podCamLive").value);
    if(room!==r||r.stopping||!r.admitted||!camTrack(next)){stopMedia(next);return}
    if(screen){
      camTrack(next).contentHint="detail";
      const what=camTrack(next).getSettings().displaySurface;
      if(what==="monitor"&&!$("podTele").hidden){
        stopMedia(next);sceneNote("Der Sprechtext ist sichtbar. Wähle nur das zu teilende Fenster oder schließe den Sprechtext zuerst.");return;
      }
    }
    await changePicture(r,kind,next);
    if(!screen){$("podCamera").value=$("podCamLive").value;await scanDevices()}
  }catch(e){sceneNote((screen?"Bildschirmfreigabe":"Kamera")+" konnte nicht gestartet werden. "+(e.name==="NotAllowedError"?"Die Freigabe wurde nicht erteilt.":"Prüfe Gerät und Browser."))}
  finally{r.busyPicture=false;if(room===r)updateStage(r)}
}
const picKey=(id,kind)=>id+"|"+kind;
const hasPicture=r=>!!(r.pics?.size||r.movie?.entries?.length);
function setPicture(r,id,kind,name,track,jpeg=""){
  const key=picKey(id,kind);
  let entry=r.pics.get(key);
  if(!track&&!jpeg){
    if(entry){entry.node.remove();if(entry.media.tagName==="VIDEO")entry.media.srcObject=null;r.pics.delete(key)}
    if(r.pin===key)r.pin=null;
    layoutStage(r);return;
  }
  if(!entry||!!entry.track!==!!track){
    if(entry)setPicture(r,id,kind,name,null);
    const node=document.createElement("button"),label=document.createElement("span");
    node.type="button";node.className="vs-person";node.dataset.own=String(id===r.localId);
    node.dataset.screen=String(kind==="screen");
    const media=document.createElement(track?"video":"img");
    if(track){media.muted=true;media.autoplay=true;media.playsInline=true}
    else media.alt="";
    media.setAttribute("aria-hidden","true");node.append(media,label);$("podStage").append(node);
    entry={node,media,label,id,kind,key,name};r.pics.set(key,entry);
    node.onclick=()=>{
      if(r.pin===key&&$("podLayout").value==="focus"){r.pin=null;$("podLayout").value="grid"}
      else {r.pin=key;$("podLayout").value="focus"}
      layoutStage(r);
    };
  }
  const who=(id===r.localId?"Du":name)+(kind==="screen"?" · Bildschirm":" · Kamera");
  entry.label.textContent=who;entry.name=name;
  if(track&&entry.track!==track){
    entry.track=track;
    entry.media.srcObject=new MediaStream([track]);
    entry.media.play().catch(()=>{});
  }else if(jpeg){
    entry.jpeg=jpeg;entry.media.src=jpeg;entry.fresh=now();
  }
  layoutStage(r);
}
function layoutStage(r){
  const view=$("podLayout").value;
  visible("podStage",r.pics.size>0&&view!=="voice");
  const head=view==="focus"?(r.pin||r.pics.keys().next().value):null;
  for(const [key,p] of r.pics){
    const pinned=key===head;
    p.node.dataset.large=String(pinned);p.node.style.order=pinned?"-2":p.kind==="screen"?"-1":"";
    p.node.setAttribute("aria-label",p.label.textContent+(pinned?" · zum Mosaik":" · groß anzeigen"));
  }
}
$("podLayout").onchange=()=>{if(room){room.pin=null;layoutStage(room)}};
async function changePicture(r,kind,next){
  if(room!==r){stopMedia(next);return}
  const old=r.localPic[kind];
  if(old){stopMovie(r,kind);stopMedia(old)}
  r.localPic[kind]=next;
  const track=camTrack(next);
  if(track)track.onended=()=>{if(room===r&&r.localPic[kind]===next)changePicture(r,kind,null)};
  setPicture(r,r.localId,kind,r.name,track);
  if(track&&r.capture&&!r.stopping&&now()+r.offset>=r.start)startMovie(r,kind);
  if(!r.stopping){
    sceneNote(track?(kind==="camera"?"Die Kamera ist im Raum sichtbar.":"Der Bildschirm ist im Raum sichtbar. Teile ein anderes Fenster als das Studio.")+" Eine laufende Aufnahme sichert diese Spur separat.":"Freigabe beendet.");
    publishPictures(r);updateStage(r);
  }
}
function enterStage(r){
  r.pics=new Map();r.localPic={};r.chat=[];r.unread=0;
  $("podStage").replaceChildren();$("podMessages").replaceChildren();
  $("podChatText").value="";$("podChatSave").disabled=true;$("podLayout").value=viewKey();
  $("podMicLive").value=$("podDevices").value;$("podCamLive").value=$("podCamera").value;
  $("podScene").dataset.tone=$("podAccent").value;
  put("podStudioLabel",readable($("podShowName").value).slice(0,64)||"Studio");
  showDevices(false);setTele(false);setChat(false);sceneNote("");
  const pre=previewStream;previewStream=null;stopPreview();
  if(pre)changePicture(r,"camera",pre);
  r.previewTicker=setInterval(()=>sendPreviews(r),340);
  r.meterTimer=setInterval(()=>showTransfer(r),900);
}
function updateStage(r){
  if(!r.pics)return;
  visible("podScene",!!(r.admitted&&!r.blocked&&!r.stopping));
  put("podCamSwitch",r.localPic.camera?"Kamera ausschalten":"Kamera einschalten");
  put("podScreen",r.localPic.screen?"Freigabe beenden":"Bildschirm teilen");
  $("podCamSwitch").disabled=$("podCamLive").disabled=!!r.busyPicture;
  $("podScreen").disabled=!navigator.mediaDevices?.getDisplayMedia||!!r.busyPicture;
  if(!navigator.mediaDevices?.getDisplayMedia&&!r.screenWarned){sceneNote("Dieser Browser unterstützt keine Bildschirmfreigabe. Du kannst Kameras und geteilte Bildschirme ansehen.");r.screenWarned=true}
  if(!r.admitted||r.stopping)stopRolling();
  if(!r.admitted&&!r.host&&!r.capture&&(r.blocked||r.closed)){
    for(const kind of ["camera","screen"])stopMedia(r.localPic[kind]);
  }
}
function closeStage(r){
  if(!r.pics)return;
  clearInterval(r.previewTicker);clearInterval(r.meterTimer);clearTimeout(r.startMotion);
  stopRolling();$("podScript").value="";
  for(const type of ["camera","screen"]){stopMovie(r,type);stopMedia(r.localPic[type])}
  for(const e of [...r.pics.values()])setPicture(r,e.id,e.kind,"",null);
  visible("podTransfer",false);visible("podScene",false);
  $("podMessages").replaceChildren();$("podChatText").value="";r.chat=[];
}
function setTele(on){
  if(on&&camTrack(room?.localPic.screen)?.getSettings().displaySurface==="monitor"){sceneNote("Beende die Freigabe des gesamten Bildschirms, bevor du den privaten Sprechtext öffnest.");return}
  visible("podTele",on);$("podShowPrompter").setAttribute("aria-expanded",String(on));
  if(!on){stopRolling();$("podTele").classList.remove("float");$("podFloat").setAttribute("aria-pressed","false")}
  else $("podScript").focus();
}
function stopRolling(){cancelAnimationFrame(rollFrame);rollFrame=null;put("podRoll","Laufen lassen")}
$("podShowPrompter").onclick=()=>setTele($("podTele").hidden);
$("podHideTele").onclick=()=>{setTele(false);$("podShowPrompter").focus()};
$("podFloat").onclick=()=>{$("podFloat").setAttribute("aria-pressed",String($("podTele").classList.toggle("float")))};
$("podSize").oninput=()=>{$("podScript").style.fontSize=+$("podSize").value/16+"rem"};
$("podTop").onclick=()=>{stopRolling();$("podScript").scrollTop=0};
$("podRoll").onclick=()=>{
  if(rollFrame)return stopRolling();
  const t=$("podScript");
  if(t.scrollHeight<=t.clientHeight+1){sceneNote("Der ganze Sprechtext ist schon sichtbar.");return}
  if(t.scrollTop>=t.scrollHeight-t.clientHeight-1)t.scrollTop=0;
  let last=now(),at=t.scrollTop;
  const move=time=>{
    at+=(time-last)*Number($("podSpeed").value)/1000;last=time;t.scrollTop=at;
    if(t.scrollTop>=t.scrollHeight-t.clientHeight-1)stopRolling();else rollFrame=requestAnimationFrame(move);
  };
  put("podRoll","Anhalten");rollFrame=requestAnimationFrame(move);
};
$("podScript").onwheel=$("podScript").onpointerdown=stopRolling;
function setChat(on){
  visible("podChat",on);$("podShowChat").setAttribute("aria-expanded",String(on));
  if(on){room.unread=0;$("podChatText").focus();$("podMessages").scrollTop=$("podMessages").scrollHeight}
  put("podShowChat","Chat");
}
$("podShowChat").onclick=()=>setChat($("podChat").hidden);
function logChat(r,name,text){
  const value=readable(text).slice(0,1000);if(!value)return;
  const row={name:contact(name),text:value,time:new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})};
  if(r.host)announce(r,{kind:"chat",name:row.name,text:row.text});
  r.chat.push(row);
  const el=document.createElement("li"),who=document.createElement("strong");
  who.textContent=row.name+" · "+row.time;el.append(who,row.text);
  const list=$("podMessages");list.append(el);if(r.chat.length>250){list.firstElementChild.remove();r.chat.shift()}
  list.scrollTop=list.scrollHeight;$("podChatSave").disabled=false;
  if($("podChat").hidden)put("podShowChat","Chat ("+(++r.unread)+")");
}
$("podChatForm").onsubmit=e=>{
  e.preventDefault();
  const r=room,t=$("podChatText"),text=readable(t.value);
  if(!text||!r?.admitted||r.stopping)return;
  if(r.host)logChat(r,r.name,text);
  else if(!send(r.links.get(r.hostId),{kind:"chat",text}))return sceneNote("Nachricht nicht zugestellt. Prüfe die Verbindung.");
  t.value="";
};
$("podChatSave").onclick=()=>downloadFile("Studio-Chat.txt",room.chat.map(x=>x.time+" "+x.name+"\n"+x.text).join("\n\n"),"text/plain;charset=utf-8");

// Reserve two uplinks and up to six downlinks. A guest receives every other camera
// and screen, never a loopback of its own feed. No track is sent before admission.
function configurePictures(r,l){
  if(l.relay||!l.pc.addTransceiver)return;
  if(!r.host)for(let i=0;i<6;i++)l.pc.addTransceiver("video",{direction:i<2?"sendrecv":"recvonly"});
  l.video=l.pc.getTransceivers().filter(x=>x.receiver.track.kind==="video");
  if(r.host)l.video.forEach((v,i)=>{v.direction=i<2?"sendrecv":"sendonly"});
}
// The initial WebRTC connection carries audio and an ordered data channel.
// Only admitted peers exchange the larger, multi-camera SDP over that channel.
async function requestPictures(r,l){
  if(l.verifyingVideo||l.video?.length)return;
  l.verifyingVideo=true;
  try{
    configurePictures(r,l);
    const offer=await l.pc.createOffer();
    await l.pc.setLocalDescription(offer);
    if(valid(r,l)&&!send(l,{kind:"picture-setup",description:offer}))throw Error();
  }catch{await pictureFallback(r,l)}
}
async function pictureFallback(r,l){
  l.verifyingVideo=false;l.video=[];
  if(valid(r,l)&&l.pc.signalingState!=="stable")try{await l.pc.setLocalDescription({type:"rollback"})}catch{}
  if(valid(r,l)){sceneNote("Für dieses Gerät werden Vorschaubilder statt Livevideo verwendet. Die Aufnahme bleibt lokal in Originalqualität.");publishPictures(r,l)}
}
async function acceptPictures(r,l,desc){
  if(l.relay||r.stopping||r.host&&l.pictureOfferReceived||!r.host&&!l.verifyingVideo)return;
  if(r.host)l.pictureOfferReceived=true;
  try{
    if(desc?.type!==(r.host?"offer":"answer")||typeof desc.sdp!=="string"||
      (desc.sdp.match(/^m=video /gm)||[]).length!==6||(desc.sdp.match(/^m=audio /gm)||[]).length!==1)throw Error();
    await l.pc.setRemoteDescription(desc);
    if(!valid(r,l))return;
    if(r.host){
      configurePictures(r,l);
      const answer=await l.pc.createAnswer();
      await l.pc.setLocalDescription(answer);
      if(!send(l,{kind:"picture-setup",description:answer}))throw Error();
    }
    l.verifyingVideo=false;publishPictures(r,l);
  }catch{
    if(r.host)send(l,{kind:"picture-setup",description:null});
    await pictureFallback(r,l);
  }
}
function publishPictures(r,only){
  if(!r.admitted||r.closed||r.stopping||!r.pics)return;
  for(const l of r.links.values()){
    if(!l.admitted||l.verifyingVideo||only&&only!==l)continue;
    const entries=[...r.pics.values()].filter(e=>e.id!==l.id&&(r.host||e.id===r.localId));
    if(r.host){
      // Keep downlink assignments stable when a camera temporarily disappears.
      l.slots??=[r.localId];
      l.slots=l.slots.map((id,i)=>i===0||r.seats.has(id)?id:null);
      for(const seat of r.seats.values()){
        if(seat.id===l.id||l.slots.includes(seat.id))continue;
        const at=l.slots.indexOf(null);if(at>=0)l.slots[at]=seat.id;else l.slots.push(seat.id);
      }
    }else l.slots=[r.localId];
    const list=[];
    for(const entry of entries){
      const idx=l.slots.indexOf(entry.id)*2+(entry.kind==="screen"?1:0);
      if(idx<0||idx>=6)continue;
      list.push({pos:idx,name:entry.name,kind:entry.kind,key:entry.key,entry,jpeg:!entry.track||!l.video?.[idx]});
    }
    l.output=list;
    // Serialize replaceTrack operations so rapid device changes cannot restore stale feeds.
    l.videoQueue=(l.videoQueue||Promise.resolve()).then(async()=>{
      if(!valid(r,l)||l.output!==list||r.stopping)return;
      const offers=l.video||[];
      await Promise.all(offers.slice(0,r.host?6:2).map(async (tr,index)=>{
        const item=list.find(e=>e.pos===index);
        const track=item?.entry.track||null;
        if(tr.sender.track===track)return;
        try{
          await tr.sender.replaceTrack(track);
          if(track){
            const params=tr.sender.getParameters();
            if(params.encodings?.length){
              params.encodings[0].maxBitrate=item.kind==="screen"?1300000:750000;
              params.encodings[0].maxFramerate=item.kind==="screen"?15:24;
              await tr.sender.setParameters(params).catch(()=>{});
            }
          }
        }catch{if(item)item.jpeg=true;await tr.sender.replaceTrack(null).catch(()=>{})}
      }));
      if(valid(r,l)&&l.output===list&&!r.stopping)send(l,{kind:"pictures",entries:list.map(({pos,name,jpeg})=>({pos,name,jpeg}))});
    }).catch(()=>sceneNote("Ein Livebild ist nicht verfügbar. Prüfe die Kamerafreigabe."));
  }
}
function receivePictures(r,l,entries){
  if(!l.admitted||!Array.isArray(entries)||entries.length>(r.host?2:6)||r.stopping)return;
  const before=l.input||new Map(),next=new Map();
  for(const p of entries){
    if(!Number.isInteger(p?.pos)||p.pos<0||p.pos>=(r.host?2:6)||next.has(p.pos))continue;
    const id=r.host?l.id:"down-"+Math.floor(p.pos/2);
    const kind=p.pos%2===0?"camera":"screen";
    const name=r.host?l.seat.name:contact(p.name);
    const track=!p.jpeg&&l.video?.[p.pos]?.receiver.track;
    next.set(p.pos,{id,name,kind,jpeg:!track});
    if(track)setPicture(r,id,kind,name,track);
    else if(!before.get(p.pos)?.jpeg)setPicture(r,id,kind,name,null);
  }
  for(const [pos,item]of before)if(!next.has(pos))setPicture(r,item.id,item.kind,item.name,null);
  l.input=next;if(r.host)publishPictures(r);
}
function closePictureLink(r,l){
  if(!r.pics)return;
  for(const p of l.input?.values()||[])setPicture(r,p.id,p.kind,p.name,null);
  l.input=null;l.output=[];
  if(!r.closed&&r.host&&l.admitted)publishPictures(r);
}
function sendPreviews(r){
  if(!r.admitted||r.stopping||r.closed)return;
  const rendered=new Map();
  for(const l of r.links.values()){
    if(!l.admitted||!l.output?.length||l.dc.bufferedAmount>85000)continue;
    for(const item of l.output){
      if(!item.jpeg)continue;
      const p=item.entry;
      if(p.track&&p.media.readyState<2)continue;
      let url=rendered.get(p)||p.jpeg;
      if(!url){
        if(!p.media.videoWidth)continue;
        const c=p.snap??=document.createElement("canvas");
        const scale=Math.min(1,(p.kind==="screen"?720:320)/Math.max(p.media.videoWidth,p.media.videoHeight));
        c.width=Math.max(1,Math.round(p.media.videoWidth*scale));c.height=Math.max(1,Math.round(p.media.videoHeight*scale));
        c.getContext("2d").drawImage(p.media,0,0,c.width,c.height);
        url=c.toDataURL("image/jpeg",.53);
        if(url.length>48000)url=c.toDataURL("image/jpeg",.2);
        if(url.length>48000)continue;
        rendered.set(p,url);
      }
      if(item.last!==url&&l.dc.bufferedAmount<85000&&send(l,{kind:"snapshot",pos:item.pos,url}))item.last=url;
    }
  }
}
async function studioMessage(r,l,m){
  if(m.kind==="picture-setup"){await acceptPictures(r,l,m.description);return true}
  if(m.kind==="chat"){
    if(!r.stopping&&typeof m.text==="string")logChat(r,r.host?l.seat.name:m.name,m.text);
    return true;
  }
  if(m.kind==="pictures"){receivePictures(r,l,m.entries);return true}
  if(m.kind==="snapshot"){
    const p=l.input?.get(m.pos);
    if(p?.jpeg&&!r.stopping&&typeof m.url==="string"&&m.url.length<=48000&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(m.url)){
      const fresh=!r.pics.has(picKey(p.id,p.kind));
      setPicture(r,p.id,p.kind,p.name,null,m.url);
      if(r.host&&fresh)publishPictures(r);
    }
    return true;
  }
  if(m.kind.startsWith("film-")){await movieMessage(r,l,m);return true}
  return false;
}
