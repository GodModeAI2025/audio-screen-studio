export function grid(target,listen){
  const media=new Map(),silent=new Set();
  listen.onclick=async()=>{
    for(const node of [...silent]){
      try{await node.play();silent.delete(node)}catch{}
    }
    listen.hidden=!silent.size;
  };
  return (info,track)=>{
    const key=info.member+(info.track==='screen'?'-screen':'');
    const old=media.get(info.id);
    if(old){
      const fig=old.parentElement;
      old.pause();old.srcObject=null;silent.delete(old);old.remove();
      media.delete(info.id);
      if(!fig.querySelector('audio,video'))fig.remove();
      listen.hidden=!silent.size;
    }
    if(!track)return;
    let item=target.querySelector('[data-id="'+CSS.escape(key)+'"]');
    if(!item){
      item=document.createElement('figure');
      item.dataset.id=key;
      if(info.track==='screen')item.className='shared';
      const first=document.createElement('strong');
      first.textContent=[...info.name][0].toLocaleUpperCase();first.setAttribute('aria-hidden','true');
      const name=document.createElement('figcaption');
      name.textContent=info.name+(info.track==='screen'?' · Bildschirm':'');
      item.append(first,name);target.append(item);
    }
    const node=document.createElement(track.kind);
    node.playsInline=true;node.autoplay=true;
    node.muted=track.kind==='video';
    node.srcObject=new MediaStream([track]);
    node.dataset.track=info.track;
    item.insertBefore(node,item.lastChild);media.set(info.id,node);
    node.play().catch(()=>{if(node.isConnected){silent.add(node);listen.hidden=false}});
  };
}
