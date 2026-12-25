import { useState } from 'react';
import { money } from './money';
import { FlowScreen, jarNames, percent, Pick, useFlow } from './personal-ui';
import { Action, Body, Card, Field, Heading } from './ui';
export default function Jars(){
 const flow=useFlow(),prefs=flow.overview?.prefs,[form,setForm]=useState<{day:string;wallet:string;weights:string[]}>();
 const jarKeys=Object.keys(jarNames);
 return <FlowScreen flow={flow} title="Chu kỳ và 6 hũ" currencies={!form}>
  <Body muted>Phân bổ thu nhập để lập kế hoạch; các hũ không tự tạo chuyển tiền giữa ví.</Body>
  {flow.overview?.jars.map(row=><Card key={row.jar}><Heading>{jarNames[row.jar]} · {row.weightBps/100}%</Heading><Body>Phân bổ {money(row.allocatedMinor,flow.currency)}</Body><Body>Đã chi {money(row.spentMinor,flow.currency)}</Body></Card>)}
  {prefs&&<Action title="Sửa chu kỳ và tỷ lệ" disabled={flow.busy} onPress={()=>setForm({day:String(prefs.financialDay),wallet:prefs.defaultWalletId??'',weights:prefs.jars.map(v=>String(v/100))})}/>}
  {form&&<Card><Heading>Cấu hình dùng chung với web</Heading><Field label="Ngày bắt đầu kỳ (1–28)" value={form.day} keyboardType="number-pad" onChangeText={day=>setForm({...form,day})}/>
   <Pick label="Ví mặc định" items={[{id:'',name:'Không chọn'},...flow.wallets]} value={form.wallet} onChange={wallet=>setForm({...form,wallet})}/>
   {jarKeys.map((key,index)=><Field key={key} label={jarNames[key]+' (%)'} value={form.weights[index]} keyboardType="decimal-pad" onChangeText={v=>setForm({...form,weights:form.weights.map((old,i)=>i===index?v:old)})}/>)}
   <Action title="Lưu cấu hình" disabled={flow.busy} onPress={()=>void flow.act(async()=>{const day=Number(form.day),jars=form.weights.map(percent);if(!Number.isInteger(day)||day<1||day>28)throw new Error('Ngày bắt đầu kỳ cần từ 1 đến 28.');if(jars.reduce((s,n)=>s+n,0)!==10000)throw new Error('Tổng tỷ lệ 6 hũ cần bằng 100%.');await flow.send('PREFERENCES',{financialDay:day,defaultWalletId:form.wallet||null,jars},undefined,'preferences');setForm(undefined);})}/>
   <Action title="Đóng" secondary onPress={()=>setForm(undefined)}/>
  </Card>}
 </FlowScreen>;
}
