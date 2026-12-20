// Deliberately leave old localhost TCP connections half-open. Neither endpoint
// receives FIN or RST when the packets stop. A fresh connection works only after
// restore(). This is confined to this test's HTTP and WebSocket traffic.
import {createServer,connect} from 'node:net'
import {once} from 'node:events'

export async function frozenLinks(){
  const local='127.0.0.1',links=new Set()
  let frozen=false,target,discarded=0,newLinks=0
  const server=createServer(client=>{
    const pair={client,paused:frozen}
    links.add(pair)
    const dispose=()=>{links.delete(pair);pair.worker?.destroy();client.destroy()}
    client.on('close',dispose).on('error',dispose)
    if(frozen){
      client.on('data',()=>{discarded++})
      return
    }
    newLinks++
    const worker=pair.worker=connect(target,local)
    worker.on('close',()=>{if(!pair.paused)dispose()}).on('error',()=>{if(!pair.paused)dispose()})
    function relay(from,to){
      from.on('data',bytes=>{
        if(pair.paused){discarded++;return}
        if(!to.write(bytes))from.pause()
      })
      to.on('drain',()=>from.resume())
    }
    relay(worker,client);relay(client,worker)
  })
  server.listen(0,local)
  await once(server,'listening')
  return {
    origin:'http://'+local+':'+server.address().port,
    use(port){target=port},
    pause(){
      frozen=true
      for(const pair of links)pair.paused=true
      newLinks=0
    },
    restore(){frozen=false},
    get stats(){return {discarded,newLinks}},
    async close(){
      for(const {client,worker} of links){client.destroy();worker?.destroy()}
      await new Promise(resolve=>server.close(resolve))
    }
  }
}
