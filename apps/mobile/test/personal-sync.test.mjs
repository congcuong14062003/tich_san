import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {synchronize} from '../src/sync.ts';
import {queuePersonal,rebasePersonal} from '../src/personal-sync.ts';
const workspace=randomUUID(),id=randomUUID();
const operation=(kind='TEMPLATE',data={name:'Lunch',amountMinor:'25000'})=>({kind,data,requestId:randomUUID()});
function disk(initial){let saved=JSON.stringify(initial);return()=>({offline:()=>JSON.parse(saved),updateOffline:async change=>{saved=JSON.stringify(change(JSON.parse(saved)));}});}
test('personal queue survives restart and an acknowledgement loss with the same UUID and payload',async()=>{
 const op=operation(),open=disk({queue:[],personalQueue:[queuePersonal(workspace,op)]}),committed=new Map();let calls=0,time=100;
 const api={write:()=>assert.fail(),writePersonal:async(ws,input)=>{assert.equal(ws,workspace);calls++;committed.set(input.requestId,input);if(calls===1)throw new Error('offline after commit');return{status:'APPLIED',result:{id}};},pull:async ws=>({workspaceId:ws})};
 await assert.rejects(synchronize(open(),api,workspace,()=>time),/offline after commit/);
 assert.deepEqual(open().offline().personalQueue[0].operation,op);time=2099;await synchronize(open(),api,workspace,()=>time);assert.equal(calls,1);
 time=2100;await synchronize(open(),api,workspace,()=>time);assert.equal(calls,2);assert.equal(committed.size,1);assert.deepEqual(open().offline().personalQueue,[]);
});
test('personal conflicts require review, preserve the server token and never move a stale recurring period',()=>{
 const row=queuePersonal(workspace,{...operation('BUDGET',{limitMinor:'500000'}),entityId:id,baseVersion:'old'});
 row.issue={type:'CONFLICT',current:{key:'budget:'+id,version:'latest',value:{id,limitMinor:'600000'}}};
 const rebased=rebasePersonal(row,randomUUID());assert.notEqual(rebased.operation.requestId,row.operation.requestId);assert.equal(rebased.operation.baseVersion,'latest');assert.equal(rebased.operation.data.limitMinor,'500000');
 assert.equal(rebasePersonal({...row,issue:{type:'CONFLICT',current:{key:'budget:'+id,version:null,value:null}}},randomUUID()),null);
 const routine={...row,operation:{...row.operation,kind:'RUN_ROUTINE',data:{occurredOn:'2026-12-24'}},issue:{type:'CONFLICT',current:{key:'routine:'+id,version:'latest',value:{nextOn:'2026-12-25T00:00:00.000Z'}}}};
 assert.equal(rebasePersonal(routine,randomUUID()),null);
 const budget={...row,operation:{...row.operation,kind:'REBALANCE',otherVersion:'before',data:{destinationId:id}},issue:row.issue};
 assert.equal(rebasePersonal(budget,randomUUID()).operation.otherVersion,'latest');
});
test('reauthentication and wrong-account snapshots preserve drafts and prevent sending across workspaces',async()=>{
 const row=queuePersonal(workspace,operation()),snapshot={workspaceId:workspace},open=disk({snapshot,queue:[],personalQueue:[row]});
 const expired=Object.assign(new Error('expired'),{status:401});
 await assert.rejects(synchronize(open(),{write:()=>assert.fail(),writePersonal:async()=>{throw expired;},pull:()=>assert.fail()},workspace),expired);
 assert.deepEqual(open().offline().personalQueue,[row]);
 await assert.rejects(synchronize(open(),{write:()=>assert.fail(),writePersonal:()=>assert.fail(),pull:()=>assert.fail()},randomUUID()),/Unexpected snapshot workspace/);
 const wrong=disk({queue:[],personalQueue:[queuePersonal(randomUUID(),row.operation)]});
 await assert.rejects(synchronize(wrong(),{write:()=>assert.fail(),writePersonal:()=>assert.fail(),pull:()=>assert.fail()},workspace),/Unexpected queue workspace/);
});
test('server-side quota failures keep personal drafts; temporary failures back off without changing identity',async()=>{
 const op=operation(),open=disk({queue:[],personalQueue:[queuePersonal(workspace,op)]});
 const api={write:()=>assert.fail(),writePersonal:async()=>{throw Object.assign(new Error('limit'),{status:409,code:'TEMPLATE_LIMIT'});},pull:async()=>({workspaceId:workspace})};
 await synchronize(open(),api,workspace);assert.deepEqual(open().offline().personalQueue[0].issue,{type:'REJECTED',code:'TEMPLATE_LIMIT'});
 let requests=0;await synchronize(open(),{...api,writePersonal:()=>{requests++;assert.fail();}},workspace);assert.equal(requests,0);
 const retry=disk({queue:[],personalQueue:[queuePersonal(workspace,op)]});api.writePersonal=async()=>{throw Object.assign(new Error('rate limited'),{status:429});};
 await assert.rejects(synchronize(retry(),api,workspace,()=>0),/rate limited/);assert.equal(retry().offline().personalQueue[0].retryAt,2000);assert.deepEqual(retry().offline().personalQueue[0].operation,op);
 const exhausted=disk({queue:[],personalQueue:[queuePersonal(workspace,op)]});api.writePersonal=async()=>{throw Object.assign(new Error('daily quota exhausted'),{status:429,code:'SMART_QUOTA'});};
 await synchronize(exhausted(),api,workspace);assert.equal(exhausted().offline().personalQueue[0].issue.code,'SMART_QUOTA');
});
