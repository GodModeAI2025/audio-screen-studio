import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Line} from '../web/line.js'

test('Kamera aus Vorschau und Verbindungsaufbau wird gleichzeitig nur einmal veröffentlicht',async()=>{
  const line=new Line({})
  const registered=[]
  const pending=Promise.withResolvers()
  line.send={produce(options){
    registered.push(options.track)
    return pending.promise
  }}
  const camera={readyState:'live'}
  const onFrame=line.set('video',camera)
  const onConnect=line.publish('video',camera)
  pending.resolve({id:'c',track:camera})
  await Promise.all([onFrame,onConnect])
  assert.deepEqual(registered,[camera])
  assert.equal(line.pubs.get('video').id,'c')
})

test('Die Bildschirmspur lässt sich auch während des Verbindungsaufbaus beenden',async()=>{
  const line=new Line({})
  const pending=Promise.withResolvers()
  const commands=[]
  let closed=0
  line.send={produce:()=>pending.promise}
  line.rpc=(op,b)=>commands.push([op,b.id])
  const screen={readyState:'live'}
  const adding=line.set('screen',screen)
  await line.set('screen',null)
  pending.resolve({id:'s',track:screen,close(){closed++}})
  await adding
  assert.deepEqual(commands,[['unpublish','s']])
  assert.equal(line.pubs.size,0)
  assert.equal(closed,1)
})
