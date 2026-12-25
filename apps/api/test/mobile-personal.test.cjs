const assert=require('node:assert/strict');
const {test,before,after}=require('node:test');
const {randomUUID,randomBytes}=require('node:crypto');
assert.ok(process.env.TICHSAN_TEST_DATABASE_URL,'Use an isolated test database');
process.env.DATABASE_URL=process.env.TICHSAN_TEST_DATABASE_URL;
process.env.NODE_ENV='test';process.env.APP_ORIGIN='http://localhost:3000';process.env.AUTH_ENCRYPTION_KEY=randomBytes(32).toString('hex');
const {createApp}=require('../dist/app'),{Database}=require('../dist/database'),{hashPassword,digest}=require('../dist/crypto');
let app,db,base,passwordHash,synchronize,rebasePersonal,queuePersonal;
const password='Mobile personal isolated test 2026',ids=[],payments=[];
before(async()=>{({synchronize}=await import('../../mobile/src/sync.ts'));({rebasePersonal,queuePersonal}=await import('../../mobile/src/personal-sync.ts'));
 app=await createApp();await app.listen(0,'127.0.0.1');base=await app.getUrl()+'/api/v1';db=app.get(Database);passwordHash=await hashPassword(password);});
after(async()=>{try{await db.user.deleteMany({where:{id:{in:ids}}});await db.payment.deleteMany({where:{id:{in:payments}}});}finally{app.getHttpServer().closeAllConnections();await app.close();}});
async function call(path,{method='GET',body,cookie,token,status=200}={}){
 const res=await fetch(base+path,{method,headers:{...(cookie?{Origin:process.env.APP_ORIGIN,Cookie:cookie}:{}),...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 assert.equal(res.status,status,path+' '+await res.clone().text());return res.status===204?null:res.json();
}
async function account(){
 const user=await db.user.create({data:{email:randomUUID()+'@example.test',passwordHash,verifiedAt:new Date(),profile:{create:{name:'Mobile personal fixture'}},settings:{create:{}},personalWorkspace:{create:{name:'Personal',kind:'PERSONAL'}}},include:{personalWorkspace:true}});
 ids.push(user.id);const workspace=user.personalWorkspace.id;await db.workspaceMember.create({data:{workspaceId:workspace,userId:user.id,role:'OWNER'}});
 const response=await fetch(base+'/auth/login',{method:'POST',headers:{Origin:process.env.APP_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({email:user.email,password})});assert.equal(response.status,204);
 const cookie=response.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
 const credentials=await call('/auth/mobile/login',{method:'POST',body:{email:user.email,password}});
 const wallet=await call('/workspaces/'+workspace+'/wallets',{method:'POST',cookie,body:{name:'Bank',kind:'BANK',currency:'VND',openingMinor:'10000000'},status:201});
 return {...user,workspace,cookie,token:credentials.access,wallet};
}
const root=u=>'/workspaces/'+u.workspace;
const pull=u=>call(root(u)+'/sync',{token:u.token});
const web=(u,path,body,method='POST',status=201)=>call(root(u)+'/personal'+path,{cookie:u.cookie,method,body,status});
const push=(u,op,status=200)=>call(root(u)+'/sync/personal',{method:'POST',token:u.token,body:op,status});
const make=(kind,data,entityId,baseVersion,otherVersion)=>({kind,data,requestId:randomUUID(),...(entityId?{entityId}:{}),...(baseVersion?{baseVersion}:{}),...(otherVersion?{otherVersion}:{})});
const categoryData=name=>({name,kind:'EXPENSE',incomeKind:'ACTIVE',essential:true,jar:'NEC',archived:false});
function disk(initial){let saved=JSON.stringify(initial);return ()=>({offline:()=>JSON.parse(saved),updateOffline:async change=>{saved=JSON.stringify(change(JSON.parse(saved)));}});}
async function reset(){await db.rateLimit.deleteMany({where:{key:digest('ip:127.0.0.1')}});}

test('mobile configuration sync reads web changes, persists conflicts and applies only after explicit rebase',async()=>{
 await reset();const u=await account(),other=await account();
 const category=await web(u,'/categories',categoryData('Food'));
 const snapshot=await pull(u);assert.equal(snapshot.personal.categories[0].id,category.id);assert.ok(snapshot.personal.overviews.length);
 const budgetData={name:'Food monthly',currency:'VND',month:snapshot.personal.overviews[0].month,categoryId:category.id,limitMinor:'500000',archived:false};
 const create=make('BUDGET',budgetData);const first=await push(u,create);await push(u,create);assert.equal(await db.budget.count({where:{workspaceId:u.workspace}}),1);
 const id=first.result.id;
 await web(u,'/budgets',{...budgetData,name:'USD without a wallet',currency:'USD',limitMinor:'5000'});
 const offline=await pull(u),version=offline.personal.versions['budget:'+id];assert.ok(offline.personal.currencies.includes('USD'));assert.equal(offline.personal.overviews.find(o=>o.currency==='USD').budgets[0].limitMinor,'5000');
 const local=make('BUDGET',{...budgetData,limitMinor:'750000'},id,version);
 await web(u,'/budgets/'+id,{...budgetData,limitMinor:'600000'},'PATCH',200);
 const open=disk({snapshot:offline,queue:[],personalQueue:[queuePersonal(u.workspace,local)]});
 const api={write:()=>assert.fail(),writePersonal:(_,op)=>push(u,op),pull:()=>pull(u)};
 await synchronize(open(),api,u.workspace);const row=open().offline().personalQueue[0];assert.equal(row.issue.type,'CONFLICT');assert.equal(row.issue.current.value.limitMinor,'600000');
 assert.equal((await db.budget.findUnique({where:{id}})).limitMinor,600000n);
 await synchronize(open(),api,u.workspace);assert.equal(open().offline().personalQueue.length,1);
 const replacement=rebasePersonal(row,randomUUID());assert.notEqual(replacement.operation.requestId,local.requestId);
 await open().updateOffline(d=>({...d,personalQueue:[replacement]}));await synchronize(open(),api,u.workspace);
 assert.equal(open().offline().personalQueue.length,0);assert.equal((await web(u,'/overview',undefined,'GET',200)).budgets.find(b=>b.id===id).limitMinor,'750000');
 await call(root(u)+'/sync',{token:other.token,status:404});await call(root(u)+'/sync/personal',{token:other.token,method:'POST',body:create,status:404});
 await call(root(u)+'/sync/personal',{cookie:u.cookie,method:'POST',body:create,status:403});
 const foreign=await push(other,make('CATEGORY',categoryData('Changed'),category.id,snapshot.personal.versions['category:'+category.id]));assert.equal(foreign.status,'CONFLICT');assert.equal(foreign.current.value,null);
 await push(u,{...make('CATEGORY',categoryData('Invalid')),data:{...categoryData('Invalid'),roleKey:'SUPER_ADMIN'}},400);
 assert.doesNotMatch(JSON.stringify(offline.personal),/requestHash|passwordHash|totpSecret|content"|Bearer/);
});

test('lost acknowledgement, process restart and parallel retries create exactly one money operation and one schedule period',async()=>{
 await reset();const u=await account();
 const template=await web(u,'/templates',{name:'Lunch',kind:'EXPENSE',walletId:u.wallet.id,amountMinor:'45000',businessCostBps:null,categoryId:null,archived:false});
 let snapshot=await pull(u),time=100,attempts=0;
 const op=make('RUN_TEMPLATE',{occurredOn:snapshot.day},template.id,snapshot.personal.versions['template:'+template.id]);
 const open=disk({snapshot,queue:[],personalQueue:[queuePersonal(u.workspace,op)]});
 const api={write:()=>assert.fail(),writePersonal:async(_,data)=>{const result=await push(u,data);if(++attempts===1)throw new Error('Acknowledgement lost after commit');return result;},pull:()=>pull(u)};
 await assert.rejects(synchronize(open(),api,u.workspace,()=>time),/Acknowledgement lost/);
 assert.equal(open().offline().personalQueue[0].attempts,1);time=2100;
 await synchronize(open(),api,u.workspace,()=>time);
 assert.equal(open().offline().personalQueue.length,0);assert.equal((await db.wallet.findUnique({where:{id:u.wallet.id}})).balanceMinor,9955000n);
 assert.equal(await db.ledgerTransaction.count({where:{workspaceId:u.workspace,kind:'EXPENSE'}}),1);
 await Promise.all([push(u,op),push(u,op)]);
 await push(u,{...op,data:{occurredOn:'2026-01-01'}},409);
 const routine=await web(u,'/routines',{name:'Daily',kind:'EXPENSE',walletId:u.wallet.id,amountMinor:'25000',categoryId:null,destinationWalletId:null,frequency:'DAILY',startsOn:snapshot.day,autoExecute:false,active:true});
 snapshot=await pull(u);
 const run=make('RUN_ROUTINE',{occurredOn:snapshot.day},routine.id,snapshot.personal.versions['routine:'+routine.id]);
 await Promise.all([push(u,run),push(u,run)]);
 assert.equal(await db.routineRun.count({where:{routineId:routine.id}}),1);
 const stale=await push(u,{...run,requestId:randomUUID()});assert.equal(stale.status,'CONFLICT');
 assert.equal(rebasePersonal({...queuePersonal(u.workspace,run),issue:{type:'CONFLICT',current:stale.current}},randomUUID()),null);
 assert.equal((await db.wallet.findUnique({where:{id:u.wallet.id}})).balanceMinor,9930000n);
 assert.equal(await db.mobilePersonalMutation.count({where:{workspaceId:u.workspace}}),2);
});

test('reconciliation protects newer balances; preferences protect web edits and a removed account erases sync receipts',async()=>{
 await reset();const u=await account();let snapshot=await pull(u);
 const op=make('RECONCILE',{walletId:u.wallet.id,actualMinor:'11000000',reason:'Counted balance',occurredOn:snapshot.day},undefined,snapshot.personal.versions['wallet:'+u.wallet.id]);
 await call(root(u)+'/transactions',{method:'POST',cookie:u.cookie,body:{kind:'INCOME',walletId:u.wallet.id,amountMinor:'100000',occurredOn:snapshot.day,requestId:randomUUID()},status:201});
 const conflict=await push(u,op);assert.equal(conflict.status,'CONFLICT');assert.equal(conflict.current.value.balanceMinor,'10100000');
 assert.equal((await db.wallet.findUnique({where:{id:u.wallet.id}})).balanceMinor,10100000n);
 const rebased=rebasePersonal({...queuePersonal(u.workspace,op),issue:{type:'CONFLICT',current:conflict.current}},randomUUID());
 await push(u,rebased.operation);await push(u,rebased.operation);
 assert.equal((await db.wallet.findUnique({where:{id:u.wallet.id}})).balanceMinor,11000000n);
 const income=await db.ledgerTransaction.aggregate({where:{workspaceId:u.workspace,kind:'INCOME',voidedAt:null},_sum:{amountMinor:true}});assert.equal(income._sum.amountMinor,100000n);
 snapshot=await pull(u);const prefs=snapshot.personal.overviews[0].prefs;
 const local=make('PREFERENCES',{financialDay:5,defaultWalletId:u.wallet.id,jars:prefs.jars},undefined,snapshot.personal.versions.preferences);
 await web(u,'/preferences',{financialDay:10,defaultWalletId:u.wallet.id,jars:prefs.jars},'PATCH',200);
 assert.equal((await push(u,local)).status,'CONFLICT');
 await push(u,make('CHECKIN',{day:'2026-01-01'}),409);
 const bad=make('BUDGET',{name:'Invalid',currency:'VND',month:snapshot.personal.overviews[0].month,categoryId:null,limitMinor:'bad',archived:false});
 await push(u,bad,400);assert.equal(await db.mobilePersonalMutation.count({where:{workspaceId:u.workspace,requestId:bad.requestId}}),0);
 assert.ok(await db.mobilePersonalMutation.count({where:{workspaceId:u.workspace}}));
 await db.user.delete({where:{id:u.id}});assert.equal(await db.mobilePersonalMutation.count({where:{workspaceId:u.workspace}}),0);
});

test('offline drafts preserve Free limits and reject expired Premium without losing the queue',async()=>{
 await reset();const u=await account(),snapshot=await pull(u),month=snapshot.personal.overviews[0].month;
 for(let i=0;i<3;i++){const c=await web(u,'/categories',categoryData('Budget '+i));await push(u,make('BUDGET',{name:'B'+i,currency:'VND',month,categoryId:c.id,limitMinor:'1000',archived:false}));}
 const op=make('BUDGET',{name:'Fourth',currency:'VND',month,categoryId:null,limitMinor:'1000',archived:false});
 const open=disk({snapshot,queue:[],personalQueue:[queuePersonal(u.workspace,op)]});
 const api={write:()=>assert.fail(),writePersonal:(_,data)=>push(u,data,409).then(()=>assert.fail('Expected quota error')),pull:()=>pull(u)};
 api.writePersonal=async(_,data)=>{const res=await fetch(base+root(u)+'/sync/personal',{method:'POST',headers:{Authorization:'Bearer '+u.token,'Content-Type':'application/json'},body:JSON.stringify(data)});const body=await res.json();if(!res.ok)throw Object.assign(new Error(body.message),{status:res.status,code:body.code});return body;};
 await synchronize(open(),api,u.workspace);assert.equal(open().offline().personalQueue[0].issue.code,'BUDGET_LIMIT');
 const denied=make('ROUTINE',{name:'Premium automatic',kind:'EXPENSE',walletId:u.wallet.id,destinationWalletId:null,categoryId:null,amountMinor:'1000',frequency:'DAILY',startsOn:snapshot.day,autoExecute:true,active:true});
 const payment=await db.payment.create({data:{userId:u.id,planCode:'PREMIUM_MONTHLY',planName:'Test',durationMonths:1,amountMinor:49000n,currency:'VND',state:'PAID',paidAt:new Date(),expiresAt:new Date(Date.now()+86400000),requestKey:randomUUID(),isDemo:true}});
 payments.push(payment.id);const subscription=await db.subscription.create({data:{userId:u.id,planCode:'PREMIUM_MONTHLY',paymentId:payment.id,startsAt:new Date(Date.now()-86400000),endsAt:new Date(Date.now()+86400000)}});
 const automatic=disk({snapshot:await pull(u),queue:[],personalQueue:[queuePersonal(u.workspace,denied)]});
 await db.subscription.update({where:{id:subscription.id},data:{endsAt:new Date(Date.now()-1000)}});
 await synchronize(automatic(),api,u.workspace);assert.equal(automatic().offline().personalQueue[0].issue.code,'PREMIUM_REQUIRED');assert.equal(await db.routine.count({where:{workspaceId:u.workspace}}),0);

});

test('native receipt API accepts private images and exposes only metadata in the offline snapshot',async()=>{
 await reset();const u=await account(),snapshot=await pull(u);
 const op=make('COMMAND',{text:'ăn trưa 45k',walletId:u.wallet.id,categoryId:null,occurredOn:snapshot.day});
 const done=await push(u,op),id=done.result.transactionIds[0];
 const form=new FormData();form.append('file',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF3sAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'receipt.png');
 const path=root(u)+'/transactions/'+id+'/receipt';
 let response=await fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+u.token},body:form});assert.equal(response.status,200);
 const after=await pull(u);assert.equal(after.personal.receipts[0].transactionId,id);assert.ok(!('content' in after.personal.receipts[0]));
 response=await fetch(base+path,{headers:{Authorization:'Bearer '+u.token}});assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
 await call(path,{method:'DELETE',token:u.token,status:204});
 assert.equal((await db.wallet.findUnique({where:{id:u.wallet.id}})).balanceMinor,9955000n);
});
