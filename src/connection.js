// Route selection is explicit. Never contact an optional relay from the landing page.
const paths=roomTransport("aufnahmestudio","AS");
const fallbackHost="https://euc1-1.relay.n0.iroh.link/";
let reachJob=null, probeGeneration=0;
const relayPart=code=>(code||"").split("-")[4]||"";
const shortCode=code=>code.split("-").slice(0,4).join("-");
const wantRelay=()=>guestRole ? !!relayPart(parseCode($("podCode").value)) : $("podRoute").value==="relay";
function showRoute(){
  visible("podRouteBox",!guestRole);
  visible("podReach",guestRole);
  const on=wantRelay();
  visible("podRelayInfo",on);
  visible("podNetwork",!on);
  $("podProbe").disabled=!!reachJob||!parseCode($("podCode").value);
  put("podPathInfo",on?"Relay · Nutze den vollständigen Link oder den langen Code. Die Vorschau wird mit reduzierter Bildrate übertragen. Die lokale Aufnahme behält ihre Qualität.":
    "Direkt · Zur Verbindungssuche nutzt ihr PeerJS und Google STUN. Bei „Raum prüfen“ erhält nur die Vermittlung Netzwerkdaten. Mit einem eigenen TURN-Server könnt ihr schwierige Netze überbrücken.");
}
function resetProbe(){
  probeGeneration++;
  if(reachJob)reachJob.cancel();
  put("podProbeResult","");$("podConsent").checked=false;
  showRoute();checkLobby();
}
$("podCode").addEventListener("input",resetProbe);
$("podRoute").onchange=resetProbe;
$("podRelayUrl").oninput=resetProbe;
function getRelayURL(){
  try{return paths.relayUrl($("podRelayUrl").value.trim())}
  catch(e){throw new UserError(e.message)}
}
const proofData=(challenge,code)=>textBytes("studio/probe/2/"+challenge+"/"+code);
const b64=data=>{
  const a=new Uint8Array(data);let raw="";
  for(let i=0;i<a.length;i+=16000)raw+=String.fromCharCode(...a.subarray(i,i+16000));
  return btoa(raw);
};
const unbase=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
function setInvite(r,code){
  const site=location.protocol==="file:"?"https://godmodeai2025.github.io/audio-screen-studio/":location.origin+location.pathname;
  const full=site+"#podcast="+code;
  const url=full.length>305?"https://godmodeai2025.github.io/audio-screen-studio/#podcast="+code:full;
  $("podLink").value=url;
  put("podKey",code);
  $("podKey").classList.toggle("long",!!relayPart(code));
  if(textBytes(url).length<=106)drawInvite($("podQR"),url);
  else paths.qrCode($("podQR"),url);
  visible("podShare",!!navigator.share);
}
// PeerServer expects a real data-channel offer. Do not start ICE gathering or attach media.
async function probeDescription(remote){
  const pc=new RTCPeerConnection({iceTransportPolicy:"relay",iceServers:[]});
  try{
    if(!remote){pc.createDataChannel("studio/probe");return await pc.createOffer()}
    if(remote.type!=="offer"||typeof remote.sdp!=="string"||/^m=(audio|video)|^a=candidate:/im.test(remote.sdp))throw Error();
    await pc.setRemoteDescription(remote);
    return await pc.createAnswer();
  }finally{pc.close()}
}
async function checkReach(code,request=false,query=null){
  if(reachJob)reachJob.cancel();
  const id="guest-"+uid(), token=uid(), challenge=uid();
  const addr=relayPart(code), generation=probeGeneration;
  const url=addr?getRelayURL():"";
  const {hostId,secret}=await identity(shortCode(code));
  if(query ? room?.relayQuery!==query : room||connecting||!guestRole||generation!==probeGeneration||code!==parseCode($("podCode").value))return {message:""};
  return new Promise(resolve=>{
    let ws,wire,done=false,opened=false;
    const finish=(message,relay="",open)=>{
      if(done)return;
      done=true;clearTimeout(timer);ws?.close();wire?.end();
      if(reachJob===job)reachJob=null;
      resolve({message,relay,open});
    };
    const job=reachJob={query,cancel:()=>finish("")};
    const timer=setTimeout(()=>finish(addr?"Das Relay erreicht den Raum nicht. Prüft den ganzen Link und die Relay-Adresse.":opened?"Die Vermittlung ist erreichbar. Der Host hat noch nicht bestätigt. Bitte ihn, das Studio im Vordergrund zu öffnen und den Link erneut zu teilen.":"Die Vermittlung antwortet nicht. Prüfe Internet und Netzfilter oder bitte um einen Relay-Link."),addr?18000:8500);
    if(addr){
      wire=new paths.Wire({key:shortCode(code),host:false,relay:true,relayId:addr,url,manualRetry:true},{
        up:l=>l.send({op:"test"}),down:()=>finish("Der Host hat die Prüfung beendet."),status:()=>{},
        message:(_l,m)=>{if(m.op==="checked")finish(m.open?"Der Host ist über das Relay erreichbar. Du kannst Einlass anfragen.":"Der Raum nimmt gerade keine weiteren Gäste an.")},
        retry:()=>finish("Der Relay-Raum ist nicht erreichbar. Vergleiche den Link und die Relay-Adresse.")
      });
      wire.run().catch(()=>finish("Relay nicht verfügbar. Öffne die Seite über HTTPS in einem aktuellen Browser.")); return;
    }
    try{
      ws=new WebSocket("wss://0.peerjs.com/peerjs?key=peerjs&id="+id+"&token="+token+"&version=1.5.5");
      ws.onmessage=async e=>{
        try{
          if(typeof e.data!=="string"||e.data.length>8192||done)return;
          const m=JSON.parse(e.data),p=m.payload;
          if(m.type==="OPEN"){
            opened=true;
            const sdp=await probeDescription();
            const mac=b64(await crypto.subtle.sign("HMAC",secret,proofData(challenge,request?"relay":"check")));
            if(!done&&ws.readyState===1)ws.send(JSON.stringify({type:"OFFER",dst:hostId,payload:{type:"data",label:"studio/probe",connectionId:challenge,
              sdp,reliable:true,serialization:"raw",metadata:{request,mac}}}));
          }else if(m.type==="EXPIRE"){
            finish("Unter diesem Code ist kein Host angemeldet. Vergleiche den Code und lass den Host den Raum öffnen.");
          }else if(m.type==="ANSWER"&&m.src===hostId&&p?.label==="studio/probe"&&p.connectionId===challenge){
            const addr=/^[0-9a-f]{64}$/.test(p.relay)?p.relay:"";
            if(await crypto.subtle.verify("HMAC",secret,unbase(p.mac),proofData(challenge,String(p.open)+addr))){
              finish(!p.open?"Der Host ist erreichbar, nimmt aber gerade keine weiteren Gäste an.":request?
                (addr?"Der Host bietet einen zweiten Verbindungsweg an.":"Der Host hat deine Relay-Anfrage erhalten. Wir prüfen bis zu einer Minute lang, ob das Relay bereit ist. Du kannst auch direkt erneut verbinden."):
                "Der Host hat den Raum bestätigt. Ob dein Netz Ton und Bild durchlässt, zeigt der Beitritt.",p.open?addr:"",!!p.open);
            }
          }
        }catch{}
      };
      ws.onclose=ws.onerror=()=>finish("Die Vermittlung ist nicht erreichbar. Prüfe die Internetverbindung oder nutze eine Relay-Einladung.");
    }catch{finish("Die Vermittlung ist gesperrt. Bitte um eine Relay-Einladung.")}
  });
}
async function answerProbe(r,src,p){
  if(!r.host||!r.online||!/^guest-[a-f0-9-]{36}$/.test(src)||!/^[-a-f0-9]{36}$/.test(p.connectionId)||typeof p.metadata?.mac!=="string"||p.metadata.mac.length!==44)return;
  if(!await crypto.subtle.verify("HMAC",r.secret,unbase(p.metadata.mac),proofData(p.connectionId,p.metadata.request?"relay":"check")))return;
  const sdp=await probeDescription(p.sdp);
  const open=r.phase==="lobby"&&r.seats.size<3;
  const relay=r.relayAddress||"";
  if(p.metadata.request&&open&&!relay){
    put("podRelayStatus","Ein Gast bittet um einen zweiten Verbindungsweg. Öffne zusätzlich ein Relay, wenn du einverstanden bist.");
    warning("Ein Gast erreicht dich nur über die Vermittlung. Unter „Gäste einladen“ kannst du ein Relay öffnen.");
  }
  const mac=b64(await crypto.subtle.sign("HMAC",r.secret,proofData(p.connectionId,String(open)+relay)));
  if(room===r&&r.online)r.socket.send(JSON.stringify({type:"ANSWER",dst:src,payload:{type:"data",label:"studio/probe",connectionId:p.connectionId,mac,open,relay,sdp}}));
}
$("podProbe").onclick=action(async()=>{
  const code=parseCode($("podCode").value);
  if(!code||room)return;
  $("podProbe").disabled=true;
  put("podProbeResult","Der Raum wird geprüft …");
  try{
    const result=await checkReach(code);
    if(code===parseCode($("podCode").value)&&!room&&result.message)put("podProbeResult",result.message);
  }finally{showRoute()}
});
$("podGuestNew").onclick=action(async()=>{
  if(room&&!room.capture&&!room.host&&await leaveRoom()){
    chooseRole(true);$("podCode").focus();
  }
});
$("podRelayOffer").onclick=action(async()=>{
  const r=room;
  if(!r?.host||r.relayWire||r.phase!=="lobby")return;
  if(!await askBefore("Zusätzliches Relay öffnen?","Bestehende Gäste bleiben verbunden. Der neue Einladungslink führt durch den öffentlichen Testdienst von n0 in Europa. Dieser verarbeitet Netzwerkdaten und leitet verschlüsselte Daten weiter. Für ein eigenes Relay öffne einen neuen Relay-Raum.","Relay öffnen",false))return;
  if(room!==r||r.phase!=="lobby")return;
  r.relayURL=fallbackHost;openRelay(r);
});
// An explicit request starts a bounded availability check. It never switches
// the guest to a relay without a separate confirmation of that transport.
function cancelRelayQuery(r){
  const q=r.relayQuery;
  if(!q)return;
  r.relayQuery=null;
  clearTimeout(q.next);clearTimeout(q.limit);
  if(reachJob?.query===q)reachJob.cancel();
  if(q.confirming&&promptBox.open)promptBox.close("cancel");
  $("podRelayRetry").disabled=false;
}
function relayAvailableFor(r){
  return room===r&&!r.closed&&!r.admitted&&!r.blocked&&!r.capture&&!r.host&&!r.viaRelay&&r.phase!=="waiting";
}
async function requestRelay(r){
  if(!r||!relayAvailableFor(r)||r.relayQuery?.busy)return;
  const q=r.relayQuery||{poll:0,sent:false};
  const active=()=>relayAvailableFor(r)&&r.relayQuery===q;
  r.relayQuery=q;q.busy=true;clearTimeout(q.next);
  const end=note=>{
    if(!active())return;
    cancelRelayQuery(r);r.linkHint=note;updateRoom(r);
  };
  if(!q.message)q.message="Der Host wird nach einem Relay gefragt …";
  $("podRelayRetry").disabled=true;
  updateRoom(r);
  try{
    const result=await checkReach(r.code,!q.sent,q);
    if(!active())return;
    if(!result.relay){
      if(result.open===false||(!q.sent&&!result.open))return end(result.message||"Bitte die Verbindung prüfen.");
      if(!q.sent){
        q.sent=true;q.message=result.message;
        q.limit=setTimeout(()=>end("Noch kein Relay verfügbar. Bitte den Host, unter „Gäste einladen“ ein Relay zu öffnen. Du kannst auch einen neuen Link eingeben."),60000);
      }
      // Only the first request notifies the host. Later checks carry no
      // name, media or repeat request and stop on admission or leaving.
      q.next=setTimeout(action(()=>{if(active())return requestRelay(r)}),[4000,7000,10000,15000,20000][Math.min(4,q.poll++)]);
      updateRoom(r);return;
    }
    clearTimeout(q.limit);
    q.message="Der Host hat das Relay geöffnet. Entscheide, ob du es nutzen möchtest.";
    updateRoom(r);
    q.confirming=true;
    const ok=await askBefore("Über das Relay beitreten?","Der Host bietet den öffentlichen Testdienst von n0 in Europa an. Er erhält Netzwerkdaten und leitet verschlüsselten Ton, Bilder und Spuren weiter. Die Bildrate der Vorschau ist reduziert.","Über Relay beitreten",false);
    q.confirming=false;
    if(!active())return;
    if(!ok)return end("Du hast das Relay nicht aktiviert. Die direkte Verbindung wird weiter versucht.");
    cancelRelayQuery(r);
    for(const l of [...r.links.values()])releaseLink(r,l);
    clearTimeout(r.redial);clearTimeout(r.reopen);clearInterval(r.beat);
    const ws=r.socket;r.socket=null;ws?.close();r.online=false;r.signalHint=r.linkHint="";
    r.viaRelay=true;r.relayURL=fallbackHost;r.code=shortCode(r.code)+"-"+result.relay;
    openRelay(r);updateRoom(r,true);
  }catch(e){
    if(active())end("Der Host antwortet gerade nicht. Erneut verbinden oder neuen Link eingeben.");
    else throw e;
  }finally{if(r.relayQuery===q){q.busy=false;$("podRelayRetry").disabled=false}}
}
$("podRelayRetry").onclick=action(()=>requestRelay(room));
function openRelay(r){
  if(room!==r||r.closed)return;
  const first=!r.relayWire;
  r.relayWire?.end();clearTimeout(r.relayDeadline);
  const active=()=>room===r&&!r.closed&&r.relayWire===wire&&!r.blocked;
  const notice=msg=>{
    if(!active())return;
    if(r.viaRelay){r.signalHint=msg;updateRoom(r)}
    else put("podRelayStatus",msg);
  };
  const again=()=>{
    if(!active()||r.host||r.delivered)return;
    notice("Das Relay erreicht den Host nicht. Prüfe den vollständigen Link und ob die Adresse auf beiden Seiten gleich ist.");
    clearTimeout(r.redial);r.redial=setTimeout(()=>{if(active())wire.retryNow()},5000);
  };
  const wire=r.relayWire=new paths.Wire({key:shortCode(r.code),relay:true,host:r.host,relayId:relayPart(r.code),url:r.relayURL,manualRetry:true},{
    ready:code=>{
      if(!active())return;
      clearTimeout(r.relayDeadline);
      if(r.viaRelay)r.online=true;
      r.relayAddress=relayPart(code);
      setInvite(r,code);notice("");visible("podRelayOffer",false);
      put("podRelayStatus","Relay geöffnet. Der lange Link führt über das Relay. Bestehende Gespräche bleiben verbunden.");
      updateRoom(r,true);
    },
    status:s=>{if(!r.admitted||!r.host&&!r.links.size)notice(s)},
    retry:again,
    up:link=>{
      if(!active())return link.close();
      clearTimeout(r.relayDeadline);
      if(!r.host){
        r.online=true;r.signalHint="";r.linkHint="";
        link.send({op:"hello",id:r.localId});
        relayLink(r,link,r.hostId);
      }
    },
    message:(link,m)=>{
      if(!active())return;
      if(r.host&&!link.pod){
        if(m.op==="test"){link.send({op:"checked",open:r.phase==="lobby"&&r.seats.size<3});return}
        if(m.op!=="hello"||!/^guest-[a-f0-9-]{36}$/.test(m.id)||r.links.has(m.id))return link.close();
        relayLink(r,link,m.id);return;
      }
      const l=link.pod;
      if(!valid(r,l))return;
      if(m.op==="voice"&&l.admitted&&!r.stopping){playRelayVoice(l,m.audio);return}
      if(m.op==="frame"&&typeof m.text==="string")l.dc.onmessage({data:m.text});
      if(m.op==="binary"&&typeof m.data==="string"&&m.data.length<22000)l.dc.onmessage({data:unbase(m.data).buffer});
    },
    down:link=>{if(active()&&valid(r,link.pod))lost(r,link.pod)}
  });
  $("podRelayOffer").disabled=true;
  notice("Relay wird geöffnet …");
  const unavailable=()=>{
    if(!active()||r.admitted&&!r.host)return;
    wire.end();notice("Das Relay antwortet nicht. Prüfe die Adresse und das Netz oder probiere eine Direktverbindung.");
    if(r.host&&!r.viaRelay){r.relayWire=null;$("podRelayOffer").disabled=false}
  };
  r.relayDeadline=setTimeout(unavailable,22000);
  wire.run().catch(unavailable);
}
function relayLink(r,link,id){
  const l=link.pod={id,relay:link,seq:uid(),inbox:Promise.resolve(),out:mic.ctx.createMediaStreamDestination(),pc:{close(){}}};
  r.links.set(id,l);
  const dc={
    get bufferedAmount(){return link.bufferedAmount},
    send(data){
      if(!link.send(typeof data==="string"?{op:"frame",text:data}:{op:"binary",data:b64(data)}))throw Error("relay closed");
    },
    close(){this.readyState="closed";link.close()},
    readyState:"connecting"
  };
  l.timeout=setTimeout(()=>{if(!l.admitted&&!r.waiting.has(id))lost(r,l)},20000);
  bindLink(r,l,dc);
  // Wire has already checked both invitation proofs against the endpoint pair.
  l.authenticated=true;dc.readyState="open";
  if(!r.host)requestSeat(r,l);
}
function requestSeat(r,l){
  cancelRelayQuery(r);
  clearTimeout(l.timeout);
  l.timeout=setTimeout(()=>{if(!l.admitted)lost(r,l)},130000);
  send(l,{kind:"join",name:r.name,resume:r.resume});
  r.linkHint="";r.phase=r.project?r.phase:"waiting";updateRoom(r,true);
}
function startRelayAudio(r,l){
  if(!valid(r,l)||!l.admitted||l.relaySender||r.stopping)return;
  const ctx=mic.ctx;
  l.rx=ctx.createGain();l.monitor=ctx.createGain();l.meter=ctx.createAnalyser();
  // Local master recording remains uncompressed. The live bus is a separate 16 kHz monitor.
  const source=l.relayInput=ctx.createMediaStreamSource(l.out.stream);
  const tx=l.relaySender=new AudioWorkletNode(ctx,"studio-live");
  source.connect(tx);tx.connect(ctx.destination);
  tx.port.onmessage=e=>{
    if(valid(r,l)&&!r.stopping&&l.admitted&&l.dc.bufferedAmount<230000)l.relay.send({op:"voice",audio:b64(e.data)});
  };
}
function playRelayVoice(l,audio){
  if(!l.rx||!mic||typeof audio!=="string"||audio.length!==1708)return;
  try{
    const ctx=mic.ctx,pcm=new Int16Array(unbase(audio).buffer);
    if(pcm.length!==640)return;
    const buf=ctx.createBuffer(1,pcm.length,16000),samples=buf.getChannelData(0);
    for(let i=0;i<pcm.length;i++)samples[i]=pcm[i]/32768;
    const source=ctx.createBufferSource();source.buffer=buf;source.connect(l.rx);
    if(!l.playout||l.playout<ctx.currentTime||l.playout>ctx.currentTime+.4)l.playout=ctx.currentTime+.055;
    source.start(l.playout);l.playout+=buf.duration;
  }catch{}
}
function relayAudioWorklet(){
  class Voice extends AudioWorkletProcessor{
    constructor(){super();this.block=new Int16Array(640);this.i=this.n=this.sum=0}
    process(inputs){
      const ch=inputs[0]?.[0];if(!ch)return true;
      for(let k=0;k<ch.length;k++){
        this.sum+=ch[k]; if(++this.n<3)continue;
        this.block[this.i++]=Math.round(Math.max(-1,Math.min(1,this.sum/3))*32767);this.n=this.sum=0;
        if(this.i===640){this.port.postMessage(this.block.buffer,[this.block.buffer]);this.block=new Int16Array(640);this.i=0}
      }return true;
    }
  }
  registerProcessor("studio-live",Voice);
}
showRoute();
addEventListener("online",()=>{const r=room;if(r&&!r.closed&&!r.delivered&&!r.blocked&&(!r.online||!r.host&&!r.admitted))retryLink(r)});
addEventListener("offline",()=>{if(room&&!room.delivered){room.signalHint="Dieses Gerät ist offline. Die bisher gespeicherten Teile bleiben lokal. Nach Rückkehr des Netzes versucht das Studio es erneut.";updateRoom(room)}});
