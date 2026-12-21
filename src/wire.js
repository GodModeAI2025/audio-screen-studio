// Browser transport. Adapted from GodModeAI2025/mosaikbucht 1af3e040 (same publisher)
function roomTransport(slug,tag) {
"use strict";
// Shared connection transport from GodModeAI2025/orbitrennen, revision 498676e5.
const bytes=s=>new TextEncoder().encode(s);
const hex=data=>Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join('');
const nonce=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const prefix=tag;
function relayUrl(input){
  if(!input)return 'https://euc1-1.relay.n0.iroh.link/';
  const u=new URL(input);
  if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.pathname!=="/")throw Error("Bitte gib die HTTPS-Adresse deines Relays ohne Pfad und Zugangsdaten ein.");
  return u.href;
}
const protocol='raum/'+slug+'/1';
const maxFrame=131072;
function newCode(){
  const data=crypto.getRandomValues(new Uint8Array(16));
  return prefix+'-'+Array.from(data,x=>alphabet[x&31]).join('').match(/..../g).join('-');
}
function parseCode(input){
  let raw=String(input).trim();
  if(raw.includes('#')){
    const parts=raw.split('#');
    if(parts.length!==2)return null;
    raw=new URLSearchParams(parts[1]).get('raum')||'';
  }
  const value=raw.toUpperCase().replace(/[-\s]/g,'');
  if(![18,82].includes(value.length)||!value.startsWith(prefix)||!/^[A-HJ-NP-Z2-9]{16}$/.test(value.slice(2,18)))return null;
  const relayId=value.slice(18).toLowerCase();
  if(relayId&&!/^[0-9a-f]{64}$/.test(relayId))return null;
  const key=prefix+'-'+value.slice(2,18).match(/..../g).join('-');
  return {key,relayId,code:key+(relayId?'-'+relayId:'')};
}
function extraServer(url,user,password){
  if(!url&&!user&&!password)return [];
  if(!/^turns?:(?:\[[\da-f:]+\]|[\w.-]+)(?::\d{1,5})?(?:\?transport=(?:tcp|udp))?$/i.test(url)||!user||!password)throw Error('Prüfe TURN-Adresse, Benutzername und Passwort.');
  return [{urls:url,username:user,credential:password}];
}
const relayOK=()=>isSecureContext&&typeof WebAssembly==='object'&&typeof DecompressionStream==='function'&&typeof ReadableStream==='function';
const directOK=()=>typeof RTCPeerConnection==='function'&&typeof WebSocket==='function';
class Wire {
  constructor(opt,events) {
    this.opt=opt;this.events=events;
    this.host=opt.host;this.key=opt.key;this.relay=opt.relay;
    this.links=new Map();this.closed=false;this.retries=0;
    this.wait=new Set();
  }
  later(cb,ms){
    const t=setTimeout(()=>{this.wait.delete(t);if(!this.closed)cb()},ms);
    this.wait.add(t);return t;
  }
  clear(t){clearTimeout(t);this.wait.delete(t)}
  notice(s){if(!this.closed)this.events.status(s)}
  async run(){
    if(!globalThis.crypto?.subtle||!isSecureContext)throw Error('Für einen gemeinsamen Raum brauchst du eine sichere Verbindung über HTTPS.');
    this.signer=await crypto.subtle.importKey('raw',bytes(this.key),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    if(this.closed)return;
    if(this.relay){
      if(!relayOK())throw Error('Kein Relay in diesem Browser. Wähle eine Direktverbindung.');
      await this.useRelay();
    }else{
      if(!directOK())throw Error('WebRTC fehlt. Eröffne einen Raum im Modus „Relay“.');
      this.hostId='t-'+hex(await crypto.subtle.digest('SHA-256',bytes(protocol+'|'+this.key))).slice(0,40);
      this.id=this.host?this.hostId:'g-'+nonce();
      if(!this.closed)this.broker();
    }
  }
  end(){
    if(this.closed)return;
    this.closed=true;
    for(const t of this.wait)clearTimeout(t);
    this.wait.clear();clearInterval(this.beat);
    this.ws?.close();this.ep?.close().catch(()=>{});
    for(const link of [...this.links.values()])link.close();
    if(this.peers)for(const peer of [...this.peers.values()])peer.stop();
  }
  reconnect(){
    if(this.host||this.closed||this.retry)return;
    if(this.retries>=4){
      this.notice('Keine Verbindung. Prüfe den Code und ob der Raum noch offen ist. Bei gesperrtem WebRTC kann der Host einen Relay-Raum eröffnen.');
      this.events.retry();return;
    }
    const after=[1400,2400,4200,6800][this.retries++];
    this.retry=this.later(()=>{this.retry=null;this.dial()},after);
  }
  retryNow(){
    this.clear(this.retry);this.retry=null;this.retries=0;
    if(this.relay){if(this.ep)this.dial();else this.events.retry()}
    else if(this.online)this.dial();
    else if(!this.ws||this.ws.readyState>=2)this.broker();
  }
  // Authenticate the invitation on the encrypted channel before sending a seat or name.
  bind(raw,binding) {
    if(this.closed||(!this.host&&this.links.size)){raw.close();return}
    const id=raw.id;
    let active=true,good=false,chain=Promise.resolve(),last=Date.now(),backlog=0;
    const link={
      peer:raw.peer, get bufferedAmount(){return raw.pending||0},
      get id(){return id},
      send:msg=>{
        if(!active)return false;
        try{
          const text=JSON.stringify(msg);
          if(text.length>maxFrame)throw Error('frame');
          raw.write(text);return true;
        }catch{link.close();return false}
      },
      close:()=>{
        if(!active)return;
        active=false;this.clear(timer);clearInterval(pulse);
        this.links.delete(id);raw.close();
        if(this.closed)return;
        if(good)this.events.down(link);
        if(!this.host&&!this.opt.manualRetry)this.reconnect();
      }
    };
    if(this.links.has(id))this.links.get(id).close();
    this.links.set(id,link);
    const timer=this.later(link.close,13000);
    const pulse=setInterval(()=>{
      if(Date.now()-last>80000)return link.close();
      if(good)link.send({op:'ping'});
    },11000);
    const body=host=>bytes(JSON.stringify([protocol,host?'host':'guest',...binding]));
    raw.dropped=link.close;
    raw.received=data=>{
      if(!active)return;
      if(typeof data!=='string'||data.length>maxFrame||++backlog>120)return link.close();
      chain=chain.then(async()=>{
        if(!active)return;
        const obj=JSON.parse(data);
        if(!obj||typeof obj!=='object'||Array.isArray(obj))return link.close();
        last=Date.now();
        if(!good){
          if(!/^[a-f0-9]{64}$/.test(obj.auth))return link.close();
          const signature=Uint8Array.from(obj.auth.match(/../g),x=>parseInt(x,16));
          if(!await crypto.subtle.verify('HMAC',this.signer,signature,body(!this.host)))return link.close();
          if(!active)return;
          good=true;this.clear(timer);this.retries=0;
          this.events.up(link);
        }else if(obj.op==='ping')link.send({op:'pong'});
        else if(obj.op!=='pong')await this.events.message(link,obj);
      }).catch(link.close).finally(()=>{--backlog});
    };
    crypto.subtle.sign('HMAC',this.signer,body(this.host)).then(v=>link.send({auth:hex(v)}),link.close);
  }
  broker(){
    if(this.closed)return;
    this.clear(this.reopen);
    const ws=new WebSocket('wss://0.peerjs.com/peerjs?key=peerjs&id='+this.id+'&token='+nonce()+'&version=1.5.5');
    this.ws=ws;
    const valid=()=>!this.closed&&this.ws===ws;
    const timer=this.later(()=>{if(valid()&&!this.online)ws.close()},13000);
    const send=message=>{if(valid()&&ws.readyState===1)ws.send(JSON.stringify(message))};
    this.signal=send;
    ws.onopen=()=>{
      if(!valid())return ws.close();
      this.beat=setInterval(()=>send({type:'HEARTBEAT'}),5000);
    };
    let queue=Promise.resolve();
    ws.onmessage=e=>{
      if(!valid()||typeof e.data!=='string'||e.data.length>60000)return;
      let m;try{m=JSON.parse(e.data)}catch{return}
      if(m?.type==='OPEN'){
        this.clear(timer);this.online=true;this.attempt=0;
        if(this.host)this.events.ready(this.key);
        else if(!this.links.size&&!this.retry)this.dial();
      }else if(['ERROR','ID-TAKEN','INVALID-KEY'].includes(m?.type))ws.close();
      else if(this.online){
        queue=queue.then(()=>valid()?this.handle(m):null).catch(()=>{});
      }
    };
    ws.onerror=()=>ws.close();
    ws.onclose=()=>{
      this.clear(timer);if(!valid())return;
      clearInterval(this.beat);this.online=false;
      this.notice('Vermittlung unterbrochen. Bestehende Verbindungen bleiben aktiv. Neuer Versuch folgt.');
      this.attempt=(this.attempt||0)+1;
      this.reopen=this.later(()=>this.broker(),Math.min(16000,this.attempt*2100));
    };
  }
  async handle(msg){
    const {src,type,payload:p}=msg||{};
    if(type==='EXPIRE'&&!this.host&&!this.links.size){
      this.noRoom=true;this.notice('Die Vermittlung findet keinen offenen Raum. Vergleiche den Code und bitte den Host, die Einladung zu prüfen.');
      this.peers?.get(this.hostId)?.stop();return;
    }
    if(!['OFFER','ANSWER','CANDIDATE'].includes(type)||p?.type!=='data'||!(/^[a-f0-9]{32}$/).test(p.connectionId))return;
    if(this.host?!/^g-[a-f0-9]{32}$/.test(src):src!==this.hostId)return;
    let l=this.peers?.get(src);
    const seq=p.connectionId;
    if(type==='OFFER'&&this.host){
      if(l?.seq===seq||l?.opened||(this.peers?.size||0)>=12||p.label!==protocol)return;
      l?.stop();l=this.rtc(src,seq);
      try{
        await l.pc.setRemoteDescription(p.sdp);
        await l.describe('ANSWER',await l.pc.createAnswer());
      }catch{l.stop()}
    }else if(l?.seq===seq){
      if(type==='ANSWER'&&!this.host&&!l.pc.remoteDescription){
        await l.pc.setRemoteDescription(p.sdp);
        for(const candidate of l.waiting)await l.pc.addIceCandidate(candidate).catch(()=>{});
        l.waiting=[];
      }else if(type==='CANDIDATE'&&p.candidate){
        if(l.pc.remoteDescription)await l.pc.addIceCandidate(p.candidate).catch(()=>{});
        else if(l.waiting.length<128)l.waiting.push(p.candidate);
      }
    }
  }
  async dial(){
    if(this.closed||this.host||this.links.size||this.dialing)return;
    if(this.relay)return this.relayDial();
    if(!this.online||this.peers?.size)return;
    this.notice('Direktverbindung wird aufgebaut …');
    let l;
    try{
      this.noRoom=false;l=this.rtc(this.hostId,nonce());
      const dc=l.pc.createDataChannel(protocol,{ordered:true});
      l.attach(dc);
      await l.describe('OFFER',await l.pc.createOffer());
    }catch{if(l)l.stop();else this.reconnect()}
  }
  rtc(id,seq){
    this.peers??=new Map();
    const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'},...this.opt.turn]});
    const l={id,seq,pc,waiting:[],candidates:[]};
    this.peers.set(id,l);
    this.opt.configure?.(pc,l,this.host);
    const known=()=>!this.closed&&this.peers.get(id)===l;
    const limit=this.later(()=>l.stop(),18000);
    const send=(type,extra)=>{
      if(known())this.signal({type,dst:id,payload:{type:'data',connectionId:seq,...extra}});
    };
    l.stop=()=>{
      if(this.peers.get(id)!==l)return;
      this.peers.delete(id);this.clear(limit);
      if(!l.opened&&!this.closed&&!this.host){
        if(!this.noRoom)this.notice('Direktverbindung fehlt. Prüfe den Code. Wenn das Netz WebRTC blockiert, kann der Host den Relay-Modus wählen.');
        this.reconnect();
      }
      pc.close();
      l.channel?.close();l.raw?.dropped?.();
    };
    l.describe=async(type,sdp)=>{
      await pc.setLocalDescription(sdp);
      send(type,{sdp,label:protocol,reliable:true,serialization:'raw'});
      for(const candidate of l.candidates)send('CANDIDATE',{candidate});
      l.candidates=null;
    };
    pc.onicecandidate=({candidate})=>{
      if(!candidate)return;
      if(l.candidates)l.candidates.push(candidate);else send('CANDIDATE',{candidate});
    };
    pc.onconnectionstatechange=()=>{if(['closed','failed'].includes(pc.connectionState))l.stop()};
    l.attach=dc=>{
      if(l.channel||dc.label!==protocol){dc.close();return}
      l.channel=dc;
      dc.binaryType='arraybuffer';
      dc.onerror=dc.onclose=l.stop;
      dc.onopen=()=>{
        if(!known())return l.stop();
        const fp=d=>d?.sdp.match(/^a=fingerprint:sha-256 ([0-9a-f:]+)/im)?.[1]?.toUpperCase();
        const pair=[fp(pc.localDescription),fp(pc.remoteDescription)];
        if(!pair.every(Boolean))return l.stop();
        l.opened=true;this.clear(limit);
        const raw=l.raw={id,peer:pc,get pending(){return dc.bufferedAmount},close:l.stop,write:text=>{
          if(dc.bufferedAmount>4*maxFrame)throw Error('busy');
          dc.send(text);
        }};
        dc.onmessage=({data})=>raw.received(data);
        this.bind(raw,[seq,...(this.host?pair:pair.reverse())]);
      };
    };
    if(this.host)pc.ondatachannel=e=>l.attach(e.channel);
    return l;
  }
  // Optional WebAssembly transport for browser pairs or networks without a usable ICE path.
  async useRelay(){
    const {Endpoint,EndpointAddr}=await RelayLib.load();
    if(this.closed)return;
    const urls=[relayUrl(this.opt.url)];
    const ep=await Endpoint.bind({relayUrls:urls,alpns:this.host?[protocol]:[]});
    if(this.closed){ep.close().catch(()=>{});return}
    this.ep=ep;
    const deadline=this.later(()=>this.notice('Noch keine Relay-Verbindung. Prüfe das Netz oder probiere eine Direktverbindung.'),12500);
    await ep.online();
    this.clear(deadline);if(this.closed)return;
    if(this.host){
      this.events.ready(this.key+'-'+ep.id);
      for await(const conn of ep.incoming()){
        if(this.closed||this.links.size>=10){conn.close();continue}
        const t=this.later(()=>conn.close(),12000);
        conn.acceptBi().then(stream=>{this.clear(t);this.pipe(conn,stream)},()=>conn.close());
      }
    }else{
      this.addr=new EndpointAddr(this.opt.relayId,urls);
      this.dial();
    }
  }
  async relayDial(){
    if(!this.addr)return;
    this.dialing=true;this.notice('Verbindung über das Relay wird aufgebaut …');
    try{
      const conn=await this.ep.connect(this.addr,protocol);
      if(this.closed){conn.close();return}
      this.pipe(conn,await conn.openBi());
    }catch{
      this.notice('Relay nicht erreichbar. Prüfe die Einladung oder nutze eine Direktverbindung.');
      if(this.opt.manualRetry)this.events.retry();else this.reconnect();
    }finally{this.dialing=false}
  }
  pipe(conn,stream){
    const reader=stream.readable.getReader(),writer=stream.writable.getWriter();
    let closed=false,queued=0;
    const end=()=>{if(!closed){closed=true;conn.close();raw.dropped?.()}};
    const raw={id:conn.remoteId,get pending(){return queued},close:end,write:data=>{
      const buf=bytes(data+'\n');
      queued+=buf.byteLength;
      if(queued>maxFrame*8){end();throw Error('Überlastung')}
      writer.write(buf).then(()=>{queued-=buf.byteLength},end);
    }};
    conn.closed.then(end,end);
    this.bind(raw,this.host?[this.ep.id,conn.remoteId]:[conn.remoteId,this.ep.id]);
    (async()=>{
      const decoder=new TextDecoder();
      let text='';
      while(!closed){
        const {done,value}=await reader.read();
        if(done||closed)break;
        text+=decoder.decode(value,{stream:true});
        let pos;
        while((pos=text.indexOf('\n'))>=0&&!closed){
          raw.received(text.slice(0,pos));text=text.slice(pos+1);
        }
        if(text.length>maxFrame)break;
      }
    })().then(end,end);
  }
}

function qrCode(canvas,text){
  const qr=MatrixLib.qrcode(0,"M");
  qr.addData(text); qr.make();
  const n=qr.getModuleCount(), scale=Math.max(3,Math.floor(460/(n+8)));
  canvas.width=canvas.height=(n+8)*scale;
  const g=canvas.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,canvas.width,canvas.height);g.fillStyle="#101314";
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))g.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
}
return {Wire,parseCode,newCode,extraServer,relayOK,directOK,relayUrl,qrCode};
}
