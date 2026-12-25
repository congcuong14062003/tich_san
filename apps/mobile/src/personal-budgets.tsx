import { useState } from 'react';
import type { Budget, BudgetInput } from '@tichsan/types';
import { fromMinor, money, toMinor } from './money';
import { FlowScreen, Pick, useFlow, validName } from './personal-ui';
import { Action, Body, Card, Field, MoneyField, Heading } from './ui';
export default function Budgets(){
 const flow=useFlow(),[form,setForm]=useState<{id?:string;name:string;categoryId:string;amount:string;month:string}>(),[source,setSource]=useState(''),[destination,setDestination]=useState(''),[amount,setAmount]=useState('');
 const budgets=flow.overview?.budgets??[],set=(v:Partial<NonNullable<typeof form>>)=>setForm(p=>p?{...p,...v}:p);
 const payload=(row:Budget):BudgetInput=>({name:row.name,month:row.month,currency:row.currency,categoryId:row.categoryId,limitMinor:row.limitMinor,archived:row.archived});
 return <FlowScreen flow={flow} title="Ngân sách" currencies={!form}>
  <Body muted>Kỳ {flow.overview?.from.slice(0,10)} — {flow.overview?.to.slice(0,10)}. Free tối đa 3 ngân sách/kỳ; hạn mức được kiểm tra tại API.</Body>
  <Action title="Thêm ngân sách" disabled={flow.busy||!flow.overview} onPress={()=>setForm({name:'',categoryId:'',amount:'',month:flow.overview!.month})}/>
  {form&&<Card><Heading>{form.id?'Sửa ngân sách':'Ngân sách mới'}</Heading><Field label="Tên ngân sách" value={form.name} onChangeText={name=>set({name})}/><Field label="Tháng bắt đầu kỳ (YYYY-MM)" value={form.month} editable={false}/>
   <Pick label="Danh mục chi" items={[{id:'',name:'Tổng kỳ'},...flow.categories.filter(r=>r.kind==='EXPENSE')]} value={form.categoryId} onChange={categoryId=>set({categoryId})}/>
   <MoneyField currency={flow.currency} label={'Hạn mức ('+flow.currency+')'} value={form.amount} onChangeText={amount=>set({amount})}/>
   <Action title="Lưu ngân sách" disabled={flow.busy} onPress={()=>void flow.act(async()=>{await flow.send('BUDGET',{name:validName(form.name),categoryId:form.categoryId||null,month:form.month,currency:flow.currency,limitMinor:toMinor(form.amount,flow.currency),archived:false},form.id,form.id?'budget:'+form.id:undefined);setForm(undefined);})}/>
   <Action title="Đóng" secondary onPress={()=>setForm(undefined)}/>
  </Card>}
  {budgets.map(row=><Card key={row.id}><Heading>{row.name}</Heading><Body>Đã chi {money(row.spentMinor,row.currency)} / {money(row.limitMinor,row.currency)}</Body><Body>Còn lại {money(row.remainingMinor,row.currency)} · {(row.usedBps/100).toFixed(1)}%</Body>
   <Action title={'Sửa '+row.name} secondary disabled={flow.busy} onPress={()=>setForm({id:row.id,name:row.name,categoryId:row.categoryId??'',month:row.month,amount:fromMinor(row.limitMinor,row.currency)})}/>
   <Action title={'Ẩn '+row.name} secondary disabled={flow.busy} onPress={()=>void flow.act(()=>flow.send('BUDGET',{...payload(row),archived:true},row.id,'budget:'+row.id))}/>
  </Card>)}
  {budgets.length===0&&<Body>Chưa có ngân sách trong kỳ và loại tiền này.</Body>}
  {budgets.filter(r=>r.categoryId).length>1&&<Card><Heading>Chuyển hạn mức chưa dùng</Heading><Body muted>Giữ nguyên tổng ngân sách của hai danh mục. Không chuyển tiền giữa các ví.</Body>
   <Pick label="Ngân sách nguồn" items={budgets.filter(r=>r.categoryId)} value={source} onChange={setSource}/><Pick label="Ngân sách nhận" items={budgets.filter(r=>r.categoryId&&r.id!==source)} value={destination} onChange={setDestination}/>
   <MoneyField currency={flow.currency} label="Hạn mức chuyển" value={amount} onChangeText={setAmount}/><Action title="Chuyển hạn mức" disabled={flow.busy||!source||!destination} onPress={()=>void flow.act(async()=>{await flow.send('REBALANCE',{sourceId:source,destinationId:destination,amountMinor:toMinor(amount,flow.currency)},undefined,'budget:'+source,'budget:'+destination);setAmount('');})}/>
  </Card>}
 </FlowScreen>;
}
