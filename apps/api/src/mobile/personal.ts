import { BadRequestException, Body, Controller, HttpCode, Injectable, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { IsIn, IsObject, IsOptional, IsUUID, Matches, validateSync } from 'class-validator';
import { Prisma, type Currency } from '@prisma/client';

import { Sessions, type SignedIn } from '../session';
import { FinanceScope } from '../finance/scope';
import { currentDay, dateKey, financeError, jsonMoney } from '../finance/money';
import { digest } from '../crypto';
import { PersonalFinance } from '../personal/service';
import { AlertReadDto, BudgetDto, CategoryDto, CollectDto, CommandDto, PreferencesDto, RebalanceDto, ReconcileDto, RoutineDto, RunDto, TemplateDto } from '../personal/dto';
import { MobilePush } from './push';
import { NativeSession } from './guards';
type Tx = Prisma.TransactionClient;
const kinds = ['CATEGORY','BUDGET','TEMPLATE','ROUTINE','PREFERENCES','RUN_TEMPLATE','RUN_ROUTINE','RECONCILE','COMMAND','REBALANCE','COLLECT','UNDO','ALERTS','CHECKIN'] as const;
type PersonalKind = typeof kinds[number];
class PersonalWriteDto {
 @IsUUID('4') requestId!: string;
 @IsIn(kinds) kind!: PersonalKind;
 @IsOptional() @IsUUID() entityId?: string;
 @IsOptional() @Matches(/^[a-f0-9]{64}$/) baseVersion?: string;
 @IsOptional() @Matches(/^[a-f0-9]{64}$/) otherVersion?: string;
 @IsObject() data!: Record<string, unknown>;
}
const canonical = (value: unknown): string => {
 if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
 if (value && typeof value === 'object') return '{'+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 return JSON.stringify(value);
};
const fields: Record<string,string[]> = {
 category:['id','name','kind','incomeKind','essential','jar','archived'],
 budget:['id','name','month','currency','categoryId','limitMinor','archived'],
 template:['id','name','kind','walletId','categoryId','currency','amountMinor','businessCostBps','archived'],
 routine:['id','name','kind','walletId','destinationWalletId','categoryId','currency','amountMinor','frequency','startsOn','nextOn','autoExecute','active','remainingRuns','finalAmountMinor'],
 preferences:['financialDay','defaultWalletId','jars'], wallet:['id','balanceMinor','currency','archivedAt'],
 asset:['id','currency','currentValueMinor','archivedAt'], action:['id','undoneAt','result'],
};
function view(type: string, row: object | null) {
 if (!row) return null;
 const json = jsonMoney(row) as Record<string,unknown>;
 return Object.fromEntries(fields[type].map(key=>[key,json[key] ?? null]));
}
const version = (value: unknown) => digest(canonical(value));
function validated<T extends object>(dto: ClassConstructor<T>, data: object): T {
 const input=plainToInstance(dto,data);
 if (validateSync(input,{whitelist:true,forbidNonWhitelisted:true}).length) throw new BadRequestException({code:'SYNC_INPUT',message:'Invalid personal synchronization payload'});
 return input;
}
@Injectable()
export class MobilePersonal {
 constructor(private readonly personal: PersonalFinance) {}
 async resource(tx: Tx, workspaceId: string, key: string) {
  const [type,id]=key.split(':');
  let row: object|null;
  switch(type) {
   case 'category': row=await tx.flowCategory.findFirst({where:{workspaceId,id}});break;
   case 'budget': row=await tx.budget.findFirst({where:{workspaceId,id}});break;
   case 'template': row=await tx.quickTemplate.findFirst({where:{workspaceId,id}});break;
   case 'routine': row=await tx.routine.findFirst({where:{workspaceId,id}});break;
   case 'preferences': row=await tx.flowPreferences.findUnique({where:{workspaceId}}) ?? {financialDay:1,defaultWalletId:null,jars:[5500,1000,1000,1000,1000,500]};break;
   case 'wallet': row=await tx.wallet.findFirst({where:{workspaceId,id}});break;
   case 'asset': {
    const asset=await tx.asset.findFirst({where:{workspaceId,id},include:{valuations:{orderBy:[{valuedOn:'desc'},{createdAt:'desc'}],take:1}}});
    row=asset?{...asset,currentValueMinor:asset.valuations[0]?.valueMinor??asset.costMinor}:null;break;
   }
   case 'action':row=await tx.financeAction.findFirst({where:{workspaceId,id}});break;
   default:throw new BadRequestException();
  }
  const value=view(type,row);return {key,value,version:value?version(value):null};
 }
 async snapshot(tx: Tx, workspaceId: string) {
  const wallets=await tx.wallet.findMany({where:{workspaceId},select:{currency:true}});
  const budgets=await tx.budget.findMany({where:{workspaceId},select:{currency:true},distinct:['currency']});
  const currencies=[...new Set<Currency>(['VND',...wallets.map(row=>row.currency),...budgets.map(row=>row.currency)])];
  const overviews=await Promise.all(currencies.map(currency=>this.personal.overview(tx,workspaceId,currency)));
  const categories=await this.personal.categories(tx,workspaceId),templates=await this.personal.templates(tx,workspaceId),routines=await this.personal.routines(tx,workspaceId);
  const actions=await tx.financeAction.findMany({where:{workspaceId},orderBy:{createdAt:'desc'},take:20,select:{id:true,kind:true,createdAt:true,undoneAt:true,result:true}});
  const receipts=await tx.receiptAttachment.findMany({where:{workspaceId},select:{transactionId:true,mime:true,byteLength:true,updatedAt:true}});
  const versions:Record<string,string>={};
  const add=(type:string,row:object,id?:string)=>{versions[type+(id?':'+id:'')]=version(view(type,row));};
  categories.forEach(row=>add('category',row,row.id));templates.forEach(row=>add('template',row,row.id));routines.forEach(row=>add('routine',row,row.id));
  overviews.forEach(row=>row.budgets.forEach(budget=>add('budget',budget,budget.id)));
  const prefs=await this.resource(tx,workspaceId,'preferences');versions.preferences=prefs.version!;
  for(const row of await tx.wallet.findMany({where:{workspaceId}}))add('wallet',row,row.id);
  for(const row of await tx.asset.findMany({where:{workspaceId},select:{id:true}})){const resource=await this.resource(tx,workspaceId,'asset:'+row.id);versions[resource.key]=resource.version!;}
  actions.forEach(row=>add('action',row,row.id));
  return {overviews,currencies,categories,templates,routines,versions,actions,receipts};
 }
 async apply(tx: Tx, workspaceId: string, userId: string, input: PersonalWriteDto) {
  const hash=version(input),where={workspaceId_requestId:{workspaceId,requestId:input.requestId}};
  const prior=await tx.mobilePersonalMutation.findUnique({where});
  if(prior) {
   if(prior.requestHash!==hash)financeError(409,'REQUEST_ALREADY_USED','Operation key has different input');
   return {status:'APPLIED',result:prior.result};
  }
  const {kind,entityId:id,data,requestId}=input;
  const editable={CATEGORY:'category',BUDGET:'budget',TEMPLATE:'template',ROUTINE:'routine'} as Record<string,string>;
  const required=['RUN_TEMPLATE','RUN_ROUTINE','COLLECT','UNDO'].includes(kind);
  if(required&&!id)financeError(400,'SYNC_INPUT','Entity is required');
  if(!editable[kind]&&!required&&id)financeError(400,'SYNC_INPUT','Unexpected entity');
  // Validate domain DTOs before any receipt or financial effect is committed.
  const dto:Partial<Record<PersonalKind,ClassConstructor<object>>>={CATEGORY:CategoryDto,BUDGET:BudgetDto,TEMPLATE:TemplateDto,ROUTINE:RoutineDto,PREFERENCES:PreferencesDto,RUN_TEMPLATE:RunDto,RUN_ROUTINE:RunDto,RECONCILE:ReconcileDto,COMMAND:CommandDto,REBALANCE:RebalanceDto,COLLECT:CollectDto,ALERTS:AlertReadDto};
  const withId=['RUN_TEMPLATE','RUN_ROUTINE','RECONCILE','COMMAND','REBALANCE','COLLECT'].includes(kind);
  const body=dto[kind]?validated(dto[kind]!,{...data,...(withId?{requestId}:{})}):data;
  if((kind==='UNDO'&&Object.keys(data).length)||(kind==='CHECKIN'&&(Object.keys(data).length!==1||data.day!==dateKey(currentDay()))))
   financeError(409,'CHECKIN_DAY_CHANGED','Review the current day before checking in');
  let key=editable[kind]&&id?editable[kind]+':'+id
   : kind==='PREFERENCES'?'preferences'
   :kind==='RUN_TEMPLATE'?'template:'+id:kind==='RUN_ROUTINE'?'routine:'+id
   :kind==='RECONCILE'?'wallet:'+data.walletId:kind==='COLLECT'?'asset:'+id
   :kind==='UNDO'?'action:'+id:kind==='REBALANCE'?'budget:'+data.sourceId:undefined;
  if(kind==='COMMAND'&&(await this.personal.preview(String(data.text))).intent==='RECONCILE')key='wallet:'+data.walletId;
  if(key) {
   const current=await this.resource(tx,workspaceId,key);
   if(!input.baseVersion||input.baseVersion!==current.version)return {status:'CONFLICT',current};
  } else if(input.baseVersion) financeError(400,'SYNC_INPUT','Unexpected base version');
  if(kind==='REBALANCE') {
   const current=await this.resource(tx,workspaceId,'budget:'+data.destinationId);
   if(!input.otherVersion||input.otherVersion!==current.version)return {status:'CONFLICT',current};
  } else if(input.otherVersion)financeError(400,'SYNC_INPUT','Unexpected secondary version');
  let result:unknown;
  switch(kind) {
   case 'CATEGORY':result=await this.personal.saveCategory(tx,workspaceId,body as CategoryDto,id);break;
   case 'BUDGET':result=await this.personal.saveBudget(tx,workspaceId,body as BudgetDto,id);break;
   case 'TEMPLATE':result=await this.personal.saveTemplate(tx,workspaceId,body as TemplateDto,id);break;
   case 'ROUTINE':result=await this.personal.saveRoutine(tx,workspaceId,body as RoutineDto,id);break;
   case 'PREFERENCES':result=await this.personal.preferences(tx,workspaceId,body as PreferencesDto);break;
   case 'RUN_TEMPLATE':result=await this.personal.executeTemplate(tx,workspaceId,id!,body as RunDto);break;
   case 'RUN_ROUTINE':result=await this.personal.runRoutine(tx,workspaceId,id!,body as RunDto);break;
   case 'RECONCILE':result=await this.personal.reconcile(tx,workspaceId,body as ReconcileDto);break;
   case 'COMMAND':result=await this.personal.command(tx,workspaceId,userId,body as CommandDto);break;
   case 'REBALANCE':result=await this.personal.rebalance(tx,workspaceId,body as RebalanceDto);break;
   case 'COLLECT':result=await this.personal.collect(tx,workspaceId,id!,body as CollectDto);break;
   case 'UNDO':result=await this.personal.undo(tx,workspaceId,userId,id!);break;
   case 'CHECKIN':result=await this.personal.checkin(tx,workspaceId);break;
   case 'ALERTS':{
    const previous=await tx.flowPreferences.findUnique({where:{workspaceId}});
    const ids=[...new Set([...(previous?.readAlerts as string[]??[]),...(body as AlertReadDto).ids])].slice(-100);
    result=await this.personal.readAlerts(tx,workspaceId,{ids});break;
   }
  }
  const json=jsonMoney(result) as Prisma.InputJsonValue;
  await tx.mobilePersonalMutation.create({data:{workspaceId,requestId,requestHash:hash,result:json}});
  return {status:'APPLIED',result:json};
 }
}
@ApiTags('mobile personal synchronization') @ApiBearerAuth() @UseGuards(Sessions,NativeSession)
@Controller('workspaces/:workspaceId/sync/personal')
export class MobilePersonalController {
 constructor(private readonly scope:FinanceScope,private readonly personal:MobilePersonal,private readonly push:MobilePush){}
 @Post() @HttpCode(200)
 apply(@Req() req:SignedIn,@Param('workspaceId',ParseUUIDPipe) workspaceId:string,@Body() input:PersonalWriteDto) {
  return this.scope.write(req.auth.userId,workspaceId,async tx=>{
   const result=await this.personal.apply(tx,workspaceId,req.auth.userId,input);
   if(result.status==='APPLIED')await this.push.enqueue(tx,req.auth.userId,req.auth.sessionId,input.requestId+':PERSONAL');
   return jsonMoney(result);
  });
 }
}
