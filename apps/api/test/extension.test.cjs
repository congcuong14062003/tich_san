const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { randomBytes, randomUUID } = require('node:crypto');
const { TOTP } = require('otpauth');
assert.ok(process.env.TICHSAN_TEST_DATABASE_URL);
process.env.DATABASE_URL = process.env.TICHSAN_TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
process.env.APP_ORIGIN = 'http://localhost:3000';
process.env.AUTH_ENCRYPTION_KEY = randomBytes(32).toString('hex');
const { createApp } = require('../dist/app');
const { Database } = require('../dist/database');
const { hashPassword, encryptSecret, newTotpSecret, digest } = require('../dist/crypto');
const { PersonalScheduler } = require('../dist/personal/scheduler');
const { moneyExpression, parseCommand, nextOccurrence, scheduledAmount } = require('../dist/personal/math');
let app, db, base, passwordHash;
const password = 'isolated extension account password 42';
const ids = [], payments = [];
before(async () => {
 app = await createApp(); await app.listen(0,'127.0.0.1'); base = await app.getUrl() + '/api/v1'; db=app.get(Database); passwordHash=await hashPassword(password);
});
after(async () => {
 try { await db.user.deleteMany({where:{id:{in:ids}}}); await db.payment.deleteMany({where:{id:{in:payments}}}); }
 finally { app.getHttpServer().closeAllConnections(); await app.close(); }
});
async function account(roleKey='USER',mfa=false,isDemo=false) {
 const user=await db.user.create({data:{email:randomUUID()+'@example.test',passwordHash,roleKey,isDemo,verifiedAt:new Date(),
 profile:{create:{name:'Extension fixture'}},settings:{create:{}},personalWorkspace:{create:{kind:'PERSONAL',name:'Test'}}},include:{personalWorkspace:true}});
 ids.push(user.id); await db.workspaceMember.create({data:{userId:user.id,workspaceId:user.personalWorkspace.id,role:'OWNER'}});
 let code;
 if(mfa){const secret=newTotpSecret();await db.user.update({where:{id:user.id},data:{totpSecret:encryptSecret(secret,Buffer.from(process.env.AUTH_ENCRYPTION_KEY,'hex'),user.id)}});code=new TOTP({secret}).generate();}
 const web=await call('/auth/login',{method:'POST',body:{email:user.email,password,...(code?{code}:{})},expected:204});
 const cookie=web.headers.getSetCookie().map(row=>row.split(';')[0]).join('; ');
 let token;
 if(!mfa)token=(await (await call('/auth/mobile/login',{method:'POST',body:{email:user.email,password},native:true})).json()).access;
 return {...user,workspace:user.personalWorkspace.id,cookie,token};
}
async function call(path,{method='GET',body,cookie,token,expected=200,native=false}={}) {
 const response=await fetch(base+path,{method,headers:{...(!(native || (token && !cookie))?{Origin:process.env.APP_ORIGIN}:{}),...(cookie?{Cookie:cookie}:{}),...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 assert.equal(response.status,expected,path+' '+await response.clone().text());return response;
}
const json=async(path,options)=>(await call(path,options)).json();
const root=user=>'/workspaces/'+user.workspace+'/personal';
const post=(user,path,body,expected=200)=>json(root(user)+path,{method:'POST',body,token:user.token,native:true,expected});
async function reset(){await db.rateLimit.deleteMany({where:{key:digest('ip:127.0.0.1')}});}
async function wallet(user,name='Cash',openingMinor='10000000',kind='CASH',extra={}) {
 return json('/workspaces/'+user.workspace+'/wallets',{method:'POST',cookie:user.cookie,body:{name,kind,currency:'VND',openingMinor,...extra},expected:201});
}
async function settlement(user,paidAt=new Date(),isDemo=true) {
 const payment=await db.payment.create({data:{userId:user.id,planCode:'PREMIUM_MONTHLY',planName:'Fixture',durationMonths:1,amountMinor:49000n,currency:'VND',requestKey:randomUUID(),state:'PAID',paidAt,expiresAt:new Date(paidAt.getTime()+86400000),isDemo}});
 payments.push(payment.id);return payment;
}

test('Vietnamese money, commands, month-end anchors and complete recurring obligations',()=>{
 assert.equal(moneyExpression('30k + 15k'),45000n);
 assert.equal(moneyExpression('1,5tr - 250k'),1250000n);
 assert.throws(()=>moneyExpression('1;process.exit()'));
 assert.throws(()=>moneyExpression('0.1vnd'));
 assert.throws(()=>moneyExpression('1k+'));
 assert.throws(()=>moneyExpression('1k--2k'));
 assert.throws(()=>parseCommand('ăn trưa .5tr'));
 assert.equal(parseCommand('ăn trưa 45k').intent,'EXPENSE');
 assert.equal(parseCommand('lương về 25tr').amountMinor,'25000000');
 assert.equal(parseCommand('số dư còn 0vnd').amountMinor,'0');
 assert.equal(parseCommand('ăn lẩu 1200k chia 4 người').people,4);
 assert.equal(parseCommand('mua 100 cổ FPT giá 13tr').ticker,'FPT');
 assert.equal(parseCommand('GD TK: -1,200,000VND, SD: 5,000,000VND').amountMinor,'1200000');
 assert.equal(parseCommand('chi 1.200.000vnd').amountMinor,'1200000');
 assert.equal(parseCommand('doanh thu 10tr chi phí 60%').intent,'BUSINESS');
 assert.equal(parseCommand('doanh thu 10tr chi phí 60%').costBps,6000);
 const jan=new Date('2026-01-31T00:00:00Z'),feb=nextOccurrence(jan,'MONTHLY',jan);
 assert.equal(feb.toISOString().slice(0,10),'2026-02-28');
 assert.equal(nextOccurrence(feb,'MONTHLY',jan).toISOString().slice(0,10),'2026-03-31');
 assert.equal(scheduledAmount({nextOn:new Date('2026-01-01Z'),startsOn:new Date('2026-01-01Z'),frequency:'DAILY',remainingRuns:null,amountMinor:100n,finalAmountMinor:null},new Date('2026-01-31Z')),3100n);
});
test('admin management enforces MFA/RBAC, data isolation labels, grant idempotence, expiry and revocation',async()=>{
 await reset();
 const owner=await account('USER',false,true),basic=await account(),admin=await account('ADMIN',true),withoutMfa=await account('ADMIN');
 await call('/admin/billing/users',{cookie:basic.cookie,expected:403});
 await call('/admin/billing/subscriptions',{cookie:withoutMfa.cookie,expected:403});
 const paid=await settlement(owner);
 await db.subscription.create({data:{userId:owner.id,planCode:'PREMIUM_MONTHLY',paymentId:paid.id,startsAt:new Date(Date.now()-1000),endsAt:new Date(Date.now()+30*86400000)}});
 const demoUsers=await json('/admin/billing/users?dataSet=DEMO',{cookie:admin.cookie});
 assert.ok(demoUsers.items.some(row=>row.id===owner.id));assert.ok(demoUsers.items.every(row=>row.isDemo));
 assert.doesNotMatch(JSON.stringify(demoUsers),/passwordHash|totpSecret|accessDigest/);
 const live=await json('/admin/billing/payments?dataSet=LIVE',{cookie:admin.cookie});assert.ok(!live.items.some(row=>row.id===paid.id));
 const filtered=await json('/admin/billing/payments?search='+encodeURIComponent(owner.email),{cookie:admin.cookie});assert.equal(filtered.items.length,1);assert.equal(filtered.items[0].user.email,owner.email);
 const payload={userId:basic.id,planCode:'PREMIUM_MONTHLY',days:7,reason:'Support fixture entitlement',requestId:randomUUID()};
 const request=()=>json('/admin/billing/subscriptions',{method:'POST',cookie:admin.cookie,body:payload});
 const [first,duplicate]=await Promise.all([request(),request()]);
 assert.equal(first.id,duplicate.id);assert.equal(first.source,'ADMIN');assert.equal(first.paymentId,null);
 assert.equal(await db.subscription.count({where:{adminRequestKey:payload.requestId}}),1);
 assert.equal((await json('/billing/entitlements',{token:basic.token})).entitlement.planCode,'PREMIUM_MONTHLY');
 await call('/admin/billing/subscriptions',{method:'POST',cookie:admin.cookie,body:{...payload,days:8},expected:409});
 const queued=await json('/admin/billing/subscriptions',{method:'POST',cookie:admin.cookie,body:{...payload,userId:owner.id,requestId:randomUUID()}});
 assert.equal(queued.status,'SCHEDULED');
 await call('/admin/billing/subscriptions/'+first.id+'/revoke',{method:'POST',cookie:admin.cookie,body:{reason:'Revoke fixture'}});
 assert.equal((await json('/billing/entitlements',{token:basic.token})).entitlement.planCode,'FREE');
 const expiry=await json('/admin/billing/subscriptions',{method:'POST',cookie:admin.cookie,body:{...payload,requestId:randomUUID()}});
 await db.subscription.update({where:{id:expiry.id},data:{startsAt:new Date(Date.now()-10000),endsAt:new Date(Date.now()-1000)}});
 assert.equal((await json('/billing/entitlements',{token:basic.token})).entitlement.planCode,'FREE');
 const monthEnd=await settlement(basic,new Date('2020-01-31T23:59:00+07:00'));
 await settlement(basic,new Date('2020-02-01T00:00:00+07:00'));
 const report=await json('/admin/billing/stats?month=2020-01&dataSet=DEMO',{cookie:admin.cookie});
 assert.equal(report.grossMinor,monthEnd.amountMinor.toString());
 const audit=await json('/admin/billing/activity',{cookie:admin.cookie});assert.ok(audit.some(row=>row.action==='billing.subscription.revoked'));
});
test('budgets, templates, reconciliation, split bills and receivable collections conserve money and reject cross-tenant access',async()=>{
 await reset();const owner=await account(),other=await account();
 const cash=await wallet(owner,'Cash','1000000'),bank=await wallet(owner,'Bank','10000000');
 const category=name=>post(owner,'/categories',{name,kind:'EXPENSE',incomeKind:'ACTIVE',essential:true,jar:'NEC'},201);
 const food=await category('Food'),fun=await category('Fun'),month=new Date(Date.now()+7*3600000).toISOString().slice(0,7),today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
 const budget=(name,categoryId,limitMinor)=>post(owner,'/budgets',{name,month,currency:'VND',categoryId,limitMinor},201);
 const a=await budget('Food',food.id,'30000'),b=await budget('Fun',fun.id,'30000');await budget('Overall',null,'100000');
 await post(owner,'/budgets',{name:'Fourth',month,currency:'USD',categoryId:null,limitMinor:'10000'},409);
 await json('/workspaces/'+owner.workspace+'/transactions',{method:'POST',cookie:owner.cookie,body:{kind:'EXPENSE',walletId:cash.id,categoryId:food.id,amountMinor:'40000',occurredOn:today,requestId:randomUUID()},expected:201});
 let overview=await json(root(owner)+'/overview',{token:owner.token});assert.equal(overview.budgets.find(row=>row.id===a.id).spentMinor,'40000');assert.equal(overview.suggestions[0].sourceId,b.id);
 await post(owner,'/budgets/rebalance',{sourceId:b.id,destinationId:a.id,amountMinor:'10000',requestId:randomUUID()});
 overview=await json(root(owner)+'/overview',{token:owner.token});
 assert.equal(overview.budgets.find(row=>row.id===a.id).limitMinor,'40000');assert.equal(overview.budgets.find(row=>row.id===b.id).limitMinor,'20000');
 const template=await post(owner,'/templates',{name:'Coffee',kind:'EXPENSE',walletId:cash.id,categoryId:food.id,amountMinor:'35000'},201);
 const input={occurredOn:today,requestId:randomUUID()},once=()=>post(owner,'/templates/'+template.id+'/run',input);
 const [x,y]=await Promise.all([once(),once()]);assert.equal(x.actionId,y.actionId);
 const balance=async id=>(await db.wallet.findUnique({where:{id}})).balanceMinor;
 assert.equal(await balance(cash.id),925000n);
 await call(root(other)+'/actions/'+x.actionId+'/undo',{method:'POST',token:other.token,native:true,expected:404});
 await post(owner,'/actions/'+x.actionId+'/undo',{});assert.equal(await balance(cash.id),960000n);
 const before=await json('/workspaces/'+owner.workspace+'/dashboard',{token:owner.token});
 await post(owner,'/reconcile',{walletId:cash.id,actualMinor:'500000',reason:'Fixture counted balance',occurredOn:today,requestId:randomUUID()});
 const after=await json('/workspaces/'+owner.workspace+'/dashboard',{token:owner.token});assert.equal(after.groups[0].expensesMinor,before.groups[0].expensesMinor);
 await call(root(other)+'/categories/'+food.id,{method:'PATCH',token:other.token,native:true,body:{name:'Denied',kind:'EXPENSE',incomeKind:'ACTIVE',essential:false,jar:'NEC'},expected:404});
 await reset();
 const nw=async()=>BigInt((await json('/workspaces/'+owner.workspace+'/dashboard',{token:owner.token})).groups.find(row=>row.currency==='VND').netWorthMinor);
 const beforeNw=await nw();
 const splitInput={text:'ăn lẩu 1200k chia 4 người',walletId:bank.id,categoryId:food.id,occurredOn:today,requestId:randomUUID()};
 const split=await post(owner,'/commands',splitInput);
 assert.equal(await nw(),beforeNw-300000n);assert.ok(split.assetId);
 assert.equal((await post(owner,'/commands',splitInput)).actionId,split.actionId);
 const splitNw=await nw();
 await post(owner,'/receivables/'+split.assetId+'/collect',{amountMinor:'300000',walletId:bank.id,occurredOn:today,requestId:randomUUID()});
 assert.equal(await nw(),splitNw);
 await post(owner,'/actions/'+split.actionId+'/undo',{},409);
 const exported=await json('/account/export',{cookie:owner.cookie});assert.ok(exported.finance.categories.length);assert.ok(exported.finance.budgets.length);
 await call('/account/delete',{method:'POST',cookie:owner.cookie,body:{password},expected:204});
 assert.equal(await db.flowCategory.count({where:{workspaceId:owner.workspace}}),0);
 assert.equal(await db.financeAction.count({where:{workspaceId:owner.workspace}}),0);
});
test('recurrence uses monthly anchors and atomic receipts; installments and investment commands avoid double counting',async()=>{
 await reset();const owner=await account(),admin=await account('ADMIN',true);
 const bank=await wallet(owner,'Bank','20000000'),credit=await wallet(owner,'Credit','0','CREDIT',{creditLimitMinor:'2000000',dueDay:5,statementDay:20,creditMode:'BNPL'});
 const routine={name:'Monthly',kind:'EXPENSE',walletId:bank.id,categoryId:null,amountMinor:'1000',frequency:'MONTHLY',startsOn:'2026-01-31',autoExecute:false};
 await post(owner,'/routines',{...routine,autoExecute:true},403);
 const monthly=await post(owner,'/routines',routine,201);
 const run=date=>post(owner,'/routines/'+monthly.id+'/run',{occurredOn:date,requestId:randomUUID()});
 const first=await run('2026-01-31');assert.equal((await run('2026-01-31')).transactionId,first.transactionId);
 await run('2026-02-28');assert.equal((await db.routine.findUnique({where:{id:monthly.id}})).nextOn.toISOString().slice(0,10),'2026-03-31');
 const grant=await json('/admin/billing/subscriptions',{method:'POST',cookie:admin.cookie,body:{userId:owner.id,planCode:'PREMIUM_MONTHLY',days:5,reason:'Premium recurrence fixture',requestId:randomUUID()}});
 const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
 const auto=await post(owner,'/routines',{...routine,name:'Automatic',frequency:'DAILY',startsOn:today,autoExecute:true},201);
 const initial=(await db.wallet.findUnique({where:{id:bank.id}})).balanceMinor;
 await Promise.all([app.get(PersonalScheduler).tick(),app.get(PersonalScheduler).tick()]);
 assert.equal((await db.wallet.findUnique({where:{id:bank.id}})).balanceMinor,initial-1000n);
 const blocked=await post(owner,'/routines',{...routine,name:'Expired Premium schedule',frequency:'DAILY',startsOn:today,autoExecute:true},201);
 await db.subscription.update({where:{id:grant.id},data:{startsAt:new Date(Date.now()-10000),endsAt:new Date(Date.now()-1000)}});
 await app.get(PersonalScheduler).tick();
 assert.equal((await db.wallet.findUnique({where:{id:bank.id}})).balanceMinor,initial-1000n);
 assert.ok((await db.routine.findUnique({where:{id:blocked.id}})).lastError);
 await json('/admin/billing/subscriptions',{method:'POST',cookie:admin.cookie,body:{userId:owner.id,planCode:'PREMIUM_MONTHLY',days:5,reason:'Restore Premium fixture',requestId:randomUUID()}});
 await reset();
 const purchase=await post(owner,'/commands',{text:'quẹt thẻ mua tủ lạnh 1000001vnd trả góp 3 tháng',walletId:credit.id,repaymentWalletId:bank.id,occurredOn:'2026-01-31',requestId:randomUUID()});
 assert.equal((await db.wallet.findUnique({where:{id:credit.id}})).balanceMinor,-1000001n);
 for(const occurredOn of ['2026-02-28','2026-03-31','2026-04-30'])await post(owner,'/routines/'+purchase.routineId+'/run',{occurredOn,requestId:randomUUID()});
 assert.equal((await db.wallet.findUnique({where:{id:credit.id}})).balanceMinor,0n);
 assert.equal((await db.routine.findUnique({where:{id:purchase.routineId}})).remainingRuns,0);
 const investInput={text:'mua 100 cổ FPT giá 1tr',walletId:bank.id,occurredOn:today,requestId:randomUUID()};
 const investment=await post(owner,'/commands',investInput);assert.ok(investment.portfolioId);
 await post(owner,'/commands',investInput);
 const holdings=await db.portfolioHolding.findMany({where:{workspaceId:owner.workspace}});assert.equal(holdings.length,1);assert.equal(holdings[0].basisMinor,1000000n);
 assert.equal(await db.portfolioPrice.count({where:{workspaceId:owner.workspace}}),0);
 const bundleBefore=(await db.wallet.findUnique({where:{id:bank.id}})).balanceMinor;
 const bundleInput={text:'doanh thu 10tr chi phí 60%',walletId:bank.id,occurredOn:today,requestId:randomUUID()};
 await post(owner,'/commands',bundleInput);await post(owner,'/commands',bundleInput);
 assert.equal((await db.wallet.findUnique({where:{id:bank.id}})).balanceMinor,bundleBefore+4000000n);
 const unbalanced=await db.$queryRawUnsafe("SELECT transaction_id FROM transaction_entries WHERE workspace_id='"+owner.workspace+"' GROUP BY transaction_id HAVING sum(amount_minor)<>0");
 assert.deepEqual(unbalanced,[]);
});

test('receipt images stay private, respect size/type limits and leave the ledger unchanged', async()=>{
 await reset(); const owner=await account(),other=await account(),cash=await wallet(owner);
 const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
 const movement=await json('/workspaces/'+owner.workspace+'/transactions',{method:'POST',cookie:owner.cookie,expected:201,body:{kind:'EXPENSE',walletId:cash.id,amountMinor:'1000',occurredOn:today,requestId:randomUUID()}});
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF3sAAAAASUVORK5CYII=','base64');
 const path='/workspaces/'+owner.workspace+'/transactions/'+movement.id+'/receipt';
 async function upload(bytes,type,expected) {
  const form=new FormData();form.set('file',new File([bytes],'receipt.png',{type}));
  const response=await fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+owner.token},body:form});
  assert.equal(response.status,expected,await response.clone().text());return response;
 }
 const saved=await(await upload(png,'image/png',200)).json();assert.equal(saved.byteLength,png.length);
 const file=await call(path,{token:owner.token});assert.deepEqual(Buffer.from(await file.arrayBuffer()),png);
 await call(path,{token:other.token,expected:404});
 await upload(Buffer.from('<svg onload="alert(1)"></svg>'),'image/png',415);
 await upload(Buffer.concat([png,Buffer.alloc(1024*1024)]),'image/png',413);
 assert.equal((await db.wallet.findUnique({where:{id:cash.id}})).balanceMinor,9999000n);
 await call(path,{method:'DELETE',token:owner.token,native:true,expected:204});
 await call(path,{token:owner.token,expected:404});
});
test('Free smart-entry and template quotas apply server-side and repeated operations do not spend quota twice',async()=>{
 await reset();const owner=await account(),cash=await wallet(owner),today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
 const command={text:'ăn trưa 1k',walletId:cash.id,occurredOn:today,requestId:randomUUID()};
 const first=await post(owner,'/commands',command);
 for(let index=0;index<4;index++)await post(owner,'/commands',{...command,requestId:randomUUID()});
 await post(owner,'/commands',{...command,requestId:randomUUID()},429);
 assert.equal((await post(owner,'/commands',command)).actionId,first.actionId);
 assert.equal((await db.wallet.findUnique({where:{id:cash.id}})).balanceMinor,9995000n);
 const template={name:'Template',kind:'EXPENSE',walletId:cash.id,amountMinor:'1000'};
 for(let i=0;i<3;i++)await post(owner,'/templates',{...template,name:'Template '+i},201);
 await post(owner,'/templates',{...template,name:'Fourth'},409);
});
