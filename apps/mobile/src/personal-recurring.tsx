import { useState } from 'react';
import { View } from 'react-native';
import type { Routine, RoutineInput } from '@tichsan/types';
import { fromMinor, money, toMinor } from './money';
import { FlowScreen, Pick, useFlow, validDay, validName } from './personal-ui';
import { Action, Body, Card, Choice, Field, MoneyField, Heading, styles, today, dateLabel } from './ui';
const frequencies=[{id:'DAILY',name:'Hằng ngày'},{id:'WEEKLY',name:'Hằng tuần'},{id:'MONTHLY',name:'Hằng tháng'},{id:'YEARLY',name:'Hằng năm'}];
export default function Recurring(){
 const flow=useFlow(),[form,setForm]=useState<{id?:string;name:string;kind:RoutineInput['kind'];walletId:string;destination:string;category:string;amount:string;startsOn:string;frequency:string;auto:boolean}>();
 const set=(v:Partial<NonNullable<typeof form>>)=>setForm(p=>p?{...p,...v}:p),wallet=flow.wallets.find(r=>r.id===form?.walletId);
 const payload=(r:Routine):RoutineInput=>({name:r.name,kind:r.kind,walletId:r.walletId,destinationWalletId:r.destinationWalletId,categoryId:r.categoryId,amountMinor:r.amountMinor,frequency:r.frequency,startsOn:r.startsOn.slice(0,10),autoExecute:r.autoExecute,active:r.active});
 return <FlowScreen flow={flow} title="Giao dịch định kỳ" currencies={false}>
  <Action title="Thêm lịch định kỳ" disabled={flow.busy||!flow.wallets.length} onPress={()=>setForm({name:'',kind:'EXPENSE',walletId:flow.wallets[0]?.id??'',destination:'',category:'',amount:'',startsOn:today(),frequency:'MONTHLY',auto:false})}/>
  {form&&<Card><Heading>{form.id?'Sửa lịch':'Lịch mới'}</Heading><Field label="Tên lịch" value={form.name} onChangeText={name=>set({name})}/>
   <View style={styles.choices}>{(['INCOME','EXPENSE','TRANSFER'] as const).map(kind=><Choice key={kind} label={{INCOME:'Thu nhập',EXPENSE:'Chi tiêu',TRANSFER:'Chuyển tiền'}[kind]} selected={form.kind===kind} onPress={()=>set({kind,category:'',destination:''})}/>)}</View>
   <Pick label="Ví" items={flow.wallets} value={form.walletId} onChange={walletId=>set({walletId,destination:''})}/>
   {form.kind==='TRANSFER'?<Pick label="Ví nhận" items={flow.wallets.filter(r=>r.id!==wallet?.id&&r.currency===wallet?.currency)} value={form.destination} onChange={destination=>set({destination})}/>:<Pick label="Danh mục" items={[{id:'',name:'Chưa phân loại'},...flow.categories.filter(r=>r.kind===form.kind)]} value={form.category} onChange={category=>set({category})}/>}
   <MoneyField currency={wallet?.currency ?? 'VND'} label={'Số tiền mỗi kỳ ('+(wallet?.currency??'VND')+')'} value={form.amount} onChangeText={amount=>set({amount})}/>
   <Field label="Ngày bắt đầu (YYYY-MM-DD)" value={form.startsOn} editable={!form.id} onChangeText={startsOn=>set({startsOn})}/>
   <Pick label="Tần suất" items={frequencies} value={form.frequency} onChange={frequency=>set({frequency})}/>
   <Choice label="Tự động ghi khi đến hạn · Premium" selected={form.auto} onPress={()=>set({auto:!form.auto})}/>
   <Body muted>Lịch giữ ngày gốc khi gặp cuối tháng. Khi mất quyền Premium, API dừng tự động ghi.</Body>
   <Action title="Lưu lịch" disabled={flow.busy||!wallet} onPress={()=>void flow.act(async()=>{if(!wallet) return;if(form.kind==='TRANSFER'&&!form.destination)throw new Error('Chọn ví nhận.');await flow.send('ROUTINE',{name:validName(form.name),kind:form.kind,walletId:wallet.id,destinationWalletId:form.kind==='TRANSFER'?form.destination:null,categoryId:form.kind==='TRANSFER'?null:form.category||null,amountMinor:toMinor(form.amount,wallet.currency),frequency:form.frequency as RoutineInput['frequency'],startsOn:validDay(form.startsOn),autoExecute:form.auto,active:true},form.id,form.id?'routine:'+form.id:undefined);setForm(undefined);})}/>
   <Action title="Đóng" secondary onPress={()=>setForm(undefined)}/>
  </Card>}
  {flow.personal?.routines.map(row=><Card key={row.id}><Heading>{row.name}</Heading><Body>{money(row.amountMinor,row.currency)} · {frequencies.find(f=>f.id===row.frequency)?.name}</Body><Body>Kỳ tiếp {dateLabel(row.nextOn)} · {row.active?'Đang bật':'Tạm dừng'}{row.autoExecute?' · Tự động':''}</Body>
   {row.remainingRuns!==null&&<Body muted>Còn {row.remainingRuns} kỳ; kỳ cuối {money(row.finalAmountMinor??row.amountMinor,row.currency)}. Trả gốc không tính chi tiêu lần hai.</Body>}
   {row.lastError&&<Body muted>Lịch chưa ghi được. Kiểm tra số dư, ví và quyền Premium.</Body>}
   <Action title={'Ghi kỳ '+dateLabel(row.nextOn)+' · '+row.name} disabled={flow.busy||!row.active||row.nextOn.slice(0,10)>today()} onPress={()=>void flow.act(()=>flow.send('RUN_ROUTINE',{occurredOn:row.nextOn.slice(0,10)},row.id,'routine:'+row.id))}/>
   <Action title={'Sửa '+row.name} secondary disabled={flow.busy||row.remainingRuns!==null} onPress={()=>setForm({id:row.id,name:row.name,kind:row.kind,walletId:row.walletId,destination:row.destinationWalletId??'',category:row.categoryId??'',amount:fromMinor(row.amountMinor,row.currency),frequency:row.frequency,startsOn:row.startsOn.slice(0,10),auto:row.autoExecute})}/>
   <Action title={(row.active?'Tạm dừng ':'Bật lại ')+row.name} secondary disabled={flow.busy||row.remainingRuns===0} onPress={()=>void flow.act(()=>flow.send('ROUTINE',{...payload(row),active:!row.active},row.id,'routine:'+row.id))}/>
  </Card>)}
  {flow.personal?.routines.length===0&&<Body>Chưa có lịch định kỳ.</Body>}
 </FlowScreen>;
}
