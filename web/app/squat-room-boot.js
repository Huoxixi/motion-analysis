import * as THREE from '/model-lib/three/build/three.module.min.js';
import {roomReading,sampleSpatial} from './squat-room-data.js';
import {packetFromRecord} from './motion-review-desk.js';
import {startRoom} from './squat-room.js';

async function start(){
  const binary=await fetch('/assets/squat-room.bin');
  if(!binary.ok)throw Error('mesh');
  const raw=await binary.arrayBuffer();
  async function sample(){
    const response=await fetch('/assets/motion-sample.json');
    if(!response.ok)throw Error('sample');
    const record=await response.json();
    return sampleSpatial(roomReading(await packetFromRecord(record),1,record),record);
  }
  startRoom(THREE,raw,sample);
}
start().catch(()=>{
  if(parent!==window)parent.postMessage({type:'squat-room-failed'},location.origin);
  document.getElementById('badge').textContent='三维视图未能加载，请返回查看原有报告。';
});
