// Mounted only by the staging runner into the production API image.
require('/workspace/apps/api/dist/app');
const { NestFactory } = require('/workspace/apps/api/node_modules/@nestjs/core');
const { AppModule } = require('/workspace/apps/api/dist/app');
const { Database } = require('/workspace/apps/api/dist/database');
const { FinanceScope } = require('/workspace/apps/api/dist/finance/scope');
const { FinanceResources } = require('/workspace/apps/api/dist/finance/resources');
const { Ledger } = require('/workspace/apps/api/dist/finance/ledger');
const { PersonalFinance } = require('/workspace/apps/api/dist/personal/service');
const { Trackers } = require('/workspace/apps/api/dist/planning/trackers');
const { Portfolios } = require('/workspace/apps/api/dist/planning/portfolios');
const { BillingAdmin } = require('/workspace/apps/api/dist/billing/admin');
const { Entitlements } = require('/workspace/apps/api/dist/billing/entitlements');
const { stableId } = require('/workspace/apps/api/dist/personal/math');
const { currentDay, dateKey } = require('/workspace/apps/api/dist/finance/money');
(async () => {
 const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
 try {
  const db=app.get(Database),scope=app.get(FinanceScope),resources=app.get(FinanceResources),ledger=app.get(Ledger);
  const personal=app.get(PersonalFinance),trackers=app.get(Trackers),portfolios=app.get(Portfolios),rights=app.get(Entitlements);
  const users=await db.user.findMany({where:{isDemo:true,email:{endsWith:'@staging.tichsan.test'}},include:{personalWorkspace:true}});
  const result=[];
  for(const user of users) {
   if(!user.personalWorkspace)continue;
   const workspace=user.personalWorkspace.id,requestId=stableId('staging-finance-demo-v1:'+user.id);
   const seeded=await scope.write(user.id,workspace,tx=>personal.action(tx,workspace,'STAGING_DEMO',{requestId},async()=>{
    const today=currentDay(),month=dateKey(today).slice(0,7),from=month+'-01',due=dateKey(new Date(today.getTime()+2*86400000));
    const uid=key=>stableId(user.id+':finance-demo:'+key);
    const cash=await resources.createWallet(tx,workspace,{name:'Tiền mặt · Mẫu',kind:'CASH',currency:'VND',openingMinor:'2000000',openedOn:from});
    const bank=await resources.createWallet(tx,workspace,{name:'Ngân hàng · Mẫu',kind:'BANK',currency:'VND',openingMinor:'30000000',openedOn:from});
    await resources.createWallet(tx,workspace,{name:'Thẻ tín dụng · Mẫu',kind:'CREDIT',currency:'VND',openingMinor:'-5000000',openedOn:from,creditLimitMinor:'20000000',creditMode:'CARD',statementDay:20,dueDay:5});
    const category=async(name,kind,incomeKind='ACTIVE',essential=false,jar='NEC')=>personal.saveCategory(tx,workspace,{name,kind,incomeKind,essential,jar});
    const food=await category('Ăn uống','EXPENSE','ACTIVE',true),play=await category('Giải trí','EXPENSE','ACTIVE',false,'PLAY');
    const rent=await category('Nhà ở','EXPENSE','ACTIVE',true),salary=await category('Lương','INCOME');
    const passive=await category('Cho thuê nhà','INCOME','PASSIVE'),business=await category('Doanh thu','INCOME','BUSINESS');
    await personal.preferences(tx,workspace,{financialDay:1,defaultWalletId:bank.id,jars:[5500,1000,1000,1000,1000,500]});
    const movement=async(key,kind,walletId,amountMinor,categoryId,on)=>ledger.movement(tx,workspace,{kind,walletId,amountMinor,categoryId,occurredOn:on??dateKey(today),requestId:uid(key),note:'Dữ liệu mẫu staging'});
    await movement('salary','INCOME',bank.id,'25000000',salary.id,from);
    await movement('rent-income','INCOME',bank.id,'5000000',passive.id);
    for(let i=0;i<16;i++)await movement('food-'+i,'EXPENSE',cash.id,'45000',food.id,dateKey(new Date(today.getTime()-Math.min(i,today.getUTCDate()-1)*86400000)));
    await movement('cinema','EXPENSE',bank.id,'350000',play.id);
    await personal.saveBudget(tx,workspace,{name:'Tổng kỳ · Mẫu',currency:'VND',month,limitMinor:'10000000'});
    await personal.saveBudget(tx,workspace,{name:'Ăn uống · Mẫu',currency:'VND',month,limitMinor:'500000',categoryId:food.id});
    await personal.saveBudget(tx,workspace,{name:'Giải trí · Mẫu',currency:'VND',month,limitMinor:'2000000',categoryId:play.id});
    await personal.saveTemplate(tx,workspace,{name:'Cà phê 35k · Mẫu',kind:'EXPENSE',walletId:cash.id,categoryId:food.id,amountMinor:'35000'});
    await personal.saveTemplate(tx,workspace,{name:'Gửi xe 5k · Mẫu',kind:'EXPENSE',walletId:cash.id,categoryId:food.id,amountMinor:'5000'});
    await personal.saveTemplate(tx,workspace,{name:'Doanh thu và giá vốn · Mẫu',kind:'INCOME',walletId:bank.id,categoryId:business.id,amountMinor:'5000000',businessCostBps:6000});
    await personal.saveRoutine(tx,workspace,{name:'Tiền thuê nhà · Mẫu',kind:'EXPENSE',walletId:bank.id,categoryId:rent.id,amountMinor:'4000000',frequency:'MONTHLY',startsOn:due,autoExecute:false});
    await resources.createDebt(tx,workspace,{name:'Khoản vay sắp đến hạn · Mẫu',kind:'PERSONAL',currency:'VND',principalMinor:'20000000',annualRateBps:800,dueOn:due});
    await trackers.createGoal(tx,workspace,{name:'Quỹ dự phòng · Mẫu',kind:'EMERGENCY',currency:'VND',initialMinor:'5000000',targetMinor:'100000000',monthlyMinor:'2000000',dueOn:dateKey(new Date(today.getTime()+365*86400000))});
    const plan=await rights.forUser(tx,user.id);
    if(plan.planCode!=='FREE') {
     await personal.saveBudget(tx,workspace,{name:'Nhà ở · Mẫu',currency:'VND',month,limitMinor:'6000000',categoryId:rent.id});
     const investmentWallet=await resources.createWallet(tx,workspace,{name:'Ví đầu tư · Mẫu',kind:'INVESTMENT',currency:'VND',openingMinor:'3000000',openedOn:from});
     const portfolio=await portfolios.create(tx,workspace,{name:'Danh mục cổ phiếu · Mẫu',walletId:investmentWallet.id,costMethod:'FIFO'});
     const holding=await portfolios.createHolding(tx,workspace,portfolio.id,{name:'FPT · định giá mẫu',ticker:'FPT',kind:'STOCK'});
     await portfolios.trade(tx,workspace,portfolio.id,{holdingId:holding.id,kind:'BUY',quantity:'10',grossMinor:'1000000',feesMinor:'0',taxMinor:'0',occurredOn:dateKey(today),requestId:uid('fpt-buy')});
     await portfolios.price(tx,workspace,portfolio.id,holding.id,{priceMinor:'110000',valuedOn:dateKey(today)});
    }
    return {transactionIds:[],canUndo:false};
   }));
   result.push({email:user.email,seedActionId:seeded.actionId});
  }
  const sampleUser=users.find(user=>user.email==='demo.premium.monthly@staging.tichsan.test');
  const operator=await db.user.findUnique({where:{email:'admin@staging.tichsan.test'}});
  if(sampleUser&&operator)await app.get(BillingAdmin).grant(operator.id,{userId:sampleUser.id,planCode:'PREMIUM_MONTHLY',days:14,reason:'Mẫu staging · kỳ Premium nối tiếp',requestId:stableId('staging-demo-extension-v1:'+sampleUser.id)});
  console.log(JSON.stringify({users:result.length,seeded:result,marker:'Mẫu staging',externalProviderCalled:false}));
 } finally { await app.close(); }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
