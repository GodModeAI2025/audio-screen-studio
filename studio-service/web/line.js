import { Device } from 'mediasoup-client';

// The call and the local recorder deliberately have different lifetimes.
// A new SFU transport never stops an input track or starts a duplicate recorder.
export class Line {
  constructor({origin,token,state,remote,status,handlerName}){
    this.origin=origin;this.handlerName=handlerName;
    this.token=token;
    this.state=state;
    this.remote=remote;
    this.status=status;
    this.inputs=new Map();
    this.wait=new Map();
    this.viewers=new Map();
    this.pubs=new Map();
    this.publishing=new Map();
    this.serial=0;
    this.attempts=0;
    this.finished=false;
    this.connected=false;
  }
  open(){
    if(this.finished)return;
    const url=new URL('/v1/signal',this.origin);
    url.protocol=url.protocol==='https:'?'wss:':'ws:';
    const socket=new WebSocket(url);
    this.socket=socket;
    this.status('connecting','Verbindung wird aufgebaut …');
    socket.onopen=()=>this.rpc('auth',{token:this.token}).catch(()=>socket.close());
    socket.onmessage=({data})=>{
      if(socket!==this.socket)return;
      const msg=JSON.parse(data);
      if(msg.id){
        const p=this.wait.get(msg.id);
        if(!p)return;
        this.wait.delete(msg.id);
        clearTimeout(p.timer);
        if(msg.error)p.reject(new Error(msg.error));
        else p.resolve(msg.result);
        return;
      }
      switch(msg.event){
      case 'state':
        this.snapshot=msg.data;
        this.connected=true;
        this.state(msg.data);
        if(msg.data.waiting)this.status('waiting','Die Leitung lässt dich ein.');
        else {
          if(!this.boot)this.boot=this.start(socket).catch(e=>this.fail(socket,e));
          this.checkMedia(socket);
        }
        break;
      case 'added': if(this.recv)this.consume(msg.data,socket).catch(e=>this.fail(socket,e));break;
      case 'removed': this.remove(msg.data.id);break;
      }
    };
    socket.onclose=ev=>{
      if(socket!==this.socket)return;
      this.reset();
      if(this.finished)return;
      if([4003,4009].includes(ev.code)){
        this.finished=true;
        this.status('ended',ev.code===4009?'Dieses Studio ist bereits in einem anderen Fenster geöffnet.':'Der Studiozugang wurde beendet.');
      }else{
        this.status('offline','Verbindung unterbrochen. Lokale Aufnahme bleibt aktiv, sofern gestartet.');
        this.timer=setTimeout(()=>this.open(),Math.min(6000,400*2**Math.min(4,this.attempts++)));
      }
    };
  }
  checkMedia(socket){
    if(socket!==this.socket||!this.connected||this.finished)return;
    const me=this.snapshot?.people?.find(p=>p.id===this.snapshot.me);
    const ok=!!me?.mediaReady;
    if(ok===this.flowing)return;
    this.flowing=ok;
    clearTimeout(this.mediaTimeout);
    if(ok){
      this.attempts=0;
      this.status('ready','Im Studio.');
    }else{
      this.status('connecting','Ton und Bild werden verbunden …');
      this.mediaTimeout=setTimeout(()=>{
        if(!this.flowing&&socket===this.socket&&this.connected&&!this.finished){
          this.status('offline','Kein Medienempfang. Prüfe das Netz und den Medienport. Neuer Versuch …');
          socket.close();
        }
      },15000);
    }
  }
  fail(socket,err){
    if(socket===this.socket && !this.finished){
      this.status('error',err.message||'Die Medienverbindung ist gestört.');
      socket.close();
    }
  }
  reset(){
    clearTimeout(this.mediaTimeout);
    this.flowing=undefined;
    this.connected=false;
    for(const p of this.wait.values()){clearTimeout(p.timer);p.reject(new Error('Verbindung getrennt.'))}
    this.wait.clear();
    this.send?.close();this.recv?.close();
    this.send=this.recv=this.boot=null;
    this.pubs.clear();this.publishing.clear();
    for(const key of this.viewers.keys())this.remove(key);
  }
  stop(){
    this.finished=true;clearTimeout(this.timer);
    this.socket?.close();this.reset();this.inputs.clear();
  }
  rpc(op,data={}){
    return new Promise((resolve,reject)=>{
      if(this.socket?.readyState!==1)return reject(Error('Verbindung fehlt.'));
      const id=++this.serial;
      const timer=setTimeout(()=>{this.wait.delete(id);reject(Error('Zeitüberschreitung beim Verbindungsaufbau.'))},10000);
      this.wait.set(id,{resolve,reject,timer});
      this.socket.send(JSON.stringify({id,op,data}));
    });
  }
  act(op,params={}){return this.rpc('act',{op,...params})}
  async start(socket){
    const device=new Device({handlerName:this.handlerName});
    const caps=await this.rpc('capabilities');
    await device.load({routerRtpCapabilities:caps});
    if(socket!==this.socket||!this.connected)return;
    const get=async direction=>{
      const a=await this.rpc('transport',{direction});
      const t=direction==='send'?device.createSendTransport(a):device.createRecvTransport(a);
      t.on('connect',({dtlsParameters},ok,bad)=>this.rpc('connect',{id:t.id,dtlsParameters}).then(ok,bad));
      t.on('connectionstatechange',s=>{
        if(s==='failed')this.fail(socket,Error('Die direkte Medienverbindung ist ausgefallen.'));
      });
      if(direction==='send'){
        t.on('produce',({kind,rtpParameters,appData},ok,bad)=>this.rpc('produce',{id:t.id,kind,rtpParameters,track:appData.track}).then(ok,bad));
      }
      return t;
    };
    this.caps=device.rtpCapabilities;
    this.send=await get('send');
    this.recv=await get('recv');
    const remote=await this.rpc('list');
    for(const event of remote)await this.consume(event,socket);
    for(const [name,track] of this.inputs)await this.publish(name,track);
    this.checkMedia(socket);
  }
  async set(name,track){
    const old=this.pubs.get(name);
    if(!track){
      this.inputs.delete(name);
      this.pubs.delete(name);
      if(old){old.close();await this.rpc('unpublish',{id:old.id})}
      return;
    }
    this.inputs.set(name,track);
    if(old)await old.replaceTrack({track});
    else if(this.send)await this.publish(name,track);
  }
  async publish(name,track){
    if(this.pubs.has(name)||track.readyState==='ended'||!this.send)return;
    const inFlight=this.publishing.get(name);
    if(inFlight)return inFlight;
    const send=this.send;
    const request=this.attach(send,name,track);
    this.publishing.set(name,request);
    try{await request}
    catch(error){if(this.send===send)throw error}
    finally{if(this.publishing.get(name)===request)this.publishing.delete(name)}
  }
  async attach(send,name,track){
    const producer=await send.produce({track,appData:{track:name},stopTracks:false,...(name==='audio'?{}:{encodings:[{maxBitrate:name==='screen'?1800000:1200000}]})});
    // A feed can be stopped or replaced while mediasoup negotiates it.
    while(this.send===send){
      const current=this.inputs.get(name);
      if(!current||current.readyState==='ended'){producer.close();await this.rpc('unpublish',{id:producer.id});return}
      if(current===track){this.pubs.set(name,producer);return}
      await producer.replaceTrack({track:current});
      track=current;
    }
    producer.close();
  }
  async consume(info,socket){
    if(this.viewers.has(info.id)||!this.recv)return;
    this.viewers.set(info.id,{info});
    try{
      const data=await this.rpc('consume',{id:this.recv.id,producerId:info.id,rtpCapabilities:this.caps});
      if(socket!==this.socket||!this.viewers.has(info.id))return;
      const c=await this.recv.consume(data);
      if(!this.viewers.has(info.id)){c.close();return}
      this.viewers.set(info.id,{info,c});
      this.remote(info,c.track);
      await this.rpc('resume',{id:c.id});
    }catch(error){if(this.viewers.has(info.id)){this.remove(info.id);throw error}}
  }
  remove(id){
    const v=this.viewers.get(id);
    if(v){v.c?.close();this.remote(v.info,null);this.viewers.delete(id)}
  }
}
