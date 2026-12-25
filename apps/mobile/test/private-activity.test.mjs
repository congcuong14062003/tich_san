import assert from 'node:assert/strict';
import {test} from 'node:test';
import {privateActivity} from '../src/private-activity.ts';
test('native picker hides private content before leaving the app and reveals it only after authentication',async()=>{
 const events=[];let shielded=false;
 const gate={shield:visible=>{shielded=visible;events.push(visible?'hide':'show');},active:async()=>true,
 authenticate:async()=>{assert.equal(shielded,true);events.push('authenticate');return true;},current:()=>true,
 lock:async()=>assert.fail('Successful authentication keeps the current vault')};
 const result=await privateActivity(gate,async()=>{assert.equal(shielded,true);events.push('picker');return 'selected image';});
 assert.equal(result,'selected image');assert.deepEqual(events,['hide','picker','authenticate','show']);
});
test('cancelled authentication, background return, lost vault and picker failures lock before exposing the app',async()=>{
 for(const reason of ['auth','background','session','picker']){
  let hidden=false,locked=false;
  const gate={shield:v=>{if(!v)assert.equal(locked,true);hidden=v;},active:async()=>reason!=='background',
   authenticate:async()=>reason!=='auth',current:()=>reason!=='session',
   lock:async()=>{assert.equal(hidden,true);locked=true;}};
  await assert.rejects(privateActivity(gate,async()=>{if(reason==='picker')throw new Error('Picker failed');return 'image';}));
  assert.equal(locked,true);assert.equal(hidden,false);
 }
});
