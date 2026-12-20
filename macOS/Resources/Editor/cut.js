(()=>{
  const a=document.getElementById('start'),b=document.getElementById('end'),meter=document.querySelector('span'),out=document.querySelector('output');
  const buttons=document.querySelectorAll('button');
  let session='',duration=0,waiting=false;
  function show(){
    const x=a.valueAsNumber,y=b.valueAsNumber;
    const valid=x>=0&&y>x&&y<=duration;
    for(const button of buttons)button.disabled=!valid||waiting;
    out.textContent=waiting?'Export läuft …':valid?(y-x).toLocaleString('de',{maximumFractionDigits:3})+' Sekunden':'Grenzen prüfen';
    meter.style.left=(valid?x*100/duration:0)+'%';
    meter.style.right=(valid?100-y*100/duration:100)+'%';
    return valid;
  }
  function perform(action){
    if(!show()||waiting||!session)return;
    if(action==='export'){waiting=true;show()}
    window.webkit.messageHandlers.edit.postMessage({session,action,start:a.valueAsNumber,end:b.valueAsNumber});
  }
  window.configure=(key,seconds)=>{
    session=key;duration=Math.floor(seconds*1000)/1000;a.max=b.max=String(duration);b.value=String(duration);show();
  };
  window.done=()=>{waiting=false;show()};
  document.querySelector('form').onsubmit=e=>{e.preventDefault();perform('export')};
  document.getElementById('listen').onclick=()=>perform('preview');
  a.oninput=b.oninput=show;show();
})();
