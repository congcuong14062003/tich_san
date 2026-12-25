const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { local, config, compose } = require('./staging.cjs');
async function main() {
  await config();
  const file = path.join(local, 'demo-accounts.json');
  let accounts;
  try { accounts = JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    accounts = { password: 'Demo!' + randomBytes(18).toString('base64url'), users: [
      ['free', 'Nguyễn Minh An · Free'], ['free.new', 'Trần Mai Anh · Free mới'],
      ['premium.monthly', 'Lê Hoàng Nam · Premium tháng'], ['premium.yearly', 'Phạm Thu Hà · Premium năm'],
      ['premium.family', 'Đỗ Gia Hân · Premium Gia đình'], ['premium.expired', 'Vũ Minh Châu · Gói hết hạn'],
      ['premium.refunded', 'Bùi Anh Khoa · Đã hoàn tiền'], ['premium.pending', 'Ngô Khánh Linh · Chờ thanh toán'],
    ].map(([key, name]) => ({ key, name, email: 'demo.' + key + '@staging.tichsan.test' })) };
    await fs.writeFile(file, JSON.stringify(accounts, null, 2), { flag: 'wx', mode: 0o600 });
  }
  const bootstrap = path.join(local, 'demo-bootstrap.cjs');
  await fs.writeFile(bootstrap, [
    "const {PrismaClient}=require('/workspace/apps/api/node_modules/@prisma/client');",
    "const {hashPassword}=require('/workspace/apps/api/dist/crypto');",
    "const {subscriptionTerms}=require('/workspace/apps/api/dist/billing/periods');",
    "const {createHash}=require('node:crypto'); const fs=require('node:fs');",
    "const fixture=JSON.parse(fs.readFileSync('/demo-accounts.json','utf8'));",
    "const key=s=>{let h=createHash('sha256').update('tichsan-staging-demo-v1:'+s).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);};",
    "const day=n=>new Date(Date.now()+n*86400000);",
    "(async()=>{const db=new PrismaClient();try{const passwordHash=await hashPassword(fixture.password); const created=[];",
    "for(const input of fixture.users){ const result=await db.$transaction(async tx=>{let user=await tx.user.findUnique({where:{email:input.email}}); if(!user){ user=await tx.user.create({data:{email:input.email,passwordHash,isDemo:true,verifiedAt:day(-120),createdAt:day(-120),profile:{create:{name:input.name}},settings:{create:{}},personalWorkspace:{create:{name:'Cá nhân mẫu',kind:'PERSONAL'}}},include:{personalWorkspace:true}}); await tx.workspaceMember.create({data:{workspaceId:user.personalWorkspace.id,userId:user.id,role:'OWNER'}}); await tx.auditLog.create({data:{actorId:user.id,action:'staging.demo.user.created'}});} return user;}); created.push({key:input.key,userId:result.id,email:input.email});}",
    "let added=0; for(let i=0;i<36;i++){const target=created[2+(i%6)], source=fixture.users.find(x=>x.key===target.key);const code=target.key==='premium.yearly'?'PREMIUM_YEARLY':target.key==='premium.family'?'PREMIUM_FAMILY':'PREMIUM_MONTHLY';const plan=await db.billingPlan.findUniqueOrThrow({where:{code}});const state=['PAID','PENDING','CANCELLED','EXPIRED','REFUNDED','FAILED'][Math.floor(i/6)];let days=state==='PAID'?(target.key==='premium.expired'?-100:-5):state==='REFUNDED'?-40:-(i%5);if(target.key==='premium.pending'&&state==='PAID')days=-100;const paidAt=['PAID','REFUNDED'].includes(state)?day(days):null;const requestKey=key('order:'+i);const existing=await db.payment.findUnique({where:{userId_requestKey:{userId:target.userId,requestKey}}});if(existing)continue;const payment=await db.payment.create({data:{userId:target.userId,isDemo:true,planCode:code,planName:'Mẫu staging · '+plan.name,durationMonths:plan.durationMonths,amountMinor:plan.amountMinor,currency:plan.currency,state,requestKey,providerLinkId:'staging-demo-v1-'+i,paidAt,expiresAt:state==='PENDING'?day(3):day(days+1),createdAt:day(days),refundedAt:state==='REFUNDED'?day(-2):null,refundReference:state==='REFUNDED'?'STAGING-DEMO-REFUND-'+i:null}});added++; if(paidAt){const [{startsAt,endsAt}]=subscriptionTerms([{id:payment.id,orderCode:payment.orderCode,paidAt,durationMonths:plan.durationMonths}]);await db.subscription.create({data:{userId:target.userId,planCode:code,paymentId:payment.id,startsAt,endsAt,revokedAt:state==='REFUNDED'?day(-2):null}});}await db.auditLog.create({data:{actorId:target.userId,action:state==='REFUNDED'?'billing.demo.refunded':'billing.demo.'+state.toLowerCase()}});}",
    "console.log(JSON.stringify({users:created,paymentsAdded:added,paymentStates:6,sampleMarker:'Mẫu staging',externalProviderCalled:false}));}finally{await db.$disconnect();}})().catch(e=>{console.error(e.message);process.exitCode=1;});",
  ].join('\n'), { mode: 0o600 });
  const output = await compose(['run', '--rm', '--no-deps', '--volume', bootstrap + ':/demo-bootstrap.cjs:ro',
    '--volume', file + ':/demo-accounts.json:ro', 'migrate', 'node', '/demo-bootstrap.cjs'], { capture: true });
  const report = JSON.parse(output.trim());
  await fs.writeFile(path.join(local, 'demo-data-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
