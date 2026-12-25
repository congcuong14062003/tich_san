import { useState } from 'react';
import type { CommandDraft, TemplateInput } from '@tichsan/types';
import { fromMinor, money, toMinor } from './money';
import { FlowScreen, Pick, percent, useFlow, validName } from './personal-ui';
import { Action, Body, Card, Field, MoneyField, Heading, today } from './ui';
const intents:Record<CommandDraft['intent'],string>={INCOME:'Thu nhập',EXPENSE:'Chi tiêu',RECONCILE:'Đối soát số dư',SPLIT:'Chia tiền và ứng hộ',INSTALLMENT:'Mua trả góp',INVESTMENT:'Mua đầu tư',BUSINESS:'Doanh thu và giá vốn'};
export default function QuickEntry(){
 const flow=useFlow(),[text,setText]=useState(''),[preview,setPreview]=useState<CommandDraft>(),[walletId,setWallet]=useState(''),[category,setCategory]=useState(''),[repayment,setRepayment]=useState('');
 const [form,setForm]=useState<{id?:string;name:string;kind:'INCOME'|'EXPENSE';wallet:string;category:string;amount:string;cost:string}>();
 const wallet=flow.wallets.find(r=>r.id===form?.wallet),set=(v:Partial<NonNullable<typeof form>>)=>setForm(p=>p?{...p,...v}:p);
 const templates=flow.personal?.templates??[];
 return <FlowScreen flow={flow} title="Ghi nhanh" currencies={false}>
  <Card><Heading>Câu lệnh hoặc SMS</Heading><Body muted>Ví dụ: ăn trưa 45k; lương về 25tr; ăn lẩu 1200k chia 4 người; doanh thu 10tr chi phí 60%; mua máy 12tr trả góp 6 tháng. Phân tích cần mạng; bản đã xem trước có thể xác nhận vào hàng đợi.</Body>
   <Field label="Nội dung câu lệnh" value={text} multiline maxLength={2000} onChangeText={v=>{setText(v);setPreview(undefined);}}/>
   <Action title="Phân tích để xem trước" disabled={flow.busy||!flow.app.online||text.trim().length<3} onPress={()=>void flow.act(async()=>{const draft=await flow.app.preview(text);setPreview(draft);setWallet(draft.intent==='INSTALLMENT'?(flow.wallets.find(w=>w.currency==='VND'&&w.kind==='CREDIT')?.id??''):(draft.walletId??flow.personal?.overviews[0]?.prefs.defaultWalletId??flow.wallets.find(w=>w.currency==='VND')?.id??''));setCategory(draft.categoryId??'');setRepayment('');})}/>
   {preview&&<><Heading>{intents[preview.intent]} · {money(preview.amountMinor,'VND')}</Heading><Body>{preview.description}</Body>
    {preview.people&&<Body>Chia {preview.people} người; chỉ phần cá nhân tính chi tiêu.</Body>}{preview.months&&<Body>{preview.months} kỳ trả góp; chi tiêu ghi một lần.</Body>}{preview.costBps!==undefined&&<Body>Giá vốn {preview.costBps/100}%. Ghi thu và chi trong cùng một giao dịch hệ thống.</Body>}{preview.ticker&&<Body>{preview.quantity} {preview.ticker}. Giá vốn dùng tổng tiền đã xác nhận; định giá thị trường cần cập nhật riêng.</Body>}
    <Pick label="Ví ghi nhận" items={flow.wallets.filter(w=>w.currency==='VND'&&(preview.intent!=='INSTALLMENT'||w.kind==='CREDIT'))} value={walletId} onChange={setWallet}/>
    {!['RECONCILE','INVESTMENT'].includes(preview.intent)&&<Pick label="Danh mục" items={[{id:'',name:'Chưa phân loại'},...flow.categories.filter(c=>c.kind===(['INCOME','BUSINESS'].includes(preview.intent)?'INCOME':'EXPENSE'))]} value={category} onChange={setCategory}/>}
    {preview.intent==='INSTALLMENT'&&<Pick label="Ví trả góp" items={flow.wallets.filter(w=>w.currency==='VND'&&w.kind!=='CREDIT')} value={repayment} onChange={setRepayment}/>}
    <Action title="Xác nhận ghi nhận" disabled={flow.busy||!walletId||(preview.intent==='INSTALLMENT'&&!repayment)} onPress={()=>void flow.act(async()=>{await flow.send('COMMAND',{text,walletId,categoryId:category||null,...(repayment?{repaymentWalletId:repayment}:{}),occurredOn:today()},undefined,preview.intent==='RECONCILE'?'wallet:'+walletId:undefined);setText('');setPreview(undefined);})}/>
   </>}
  </Card>
  <Action title="Thêm mẫu ghi nhanh" disabled={flow.busy||!flow.wallets.length} onPress={()=>setForm({name:'',kind:'EXPENSE',wallet:flow.personal?.overviews[0]?.prefs.defaultWalletId??flow.wallets[0].id,category:'',amount:'',cost:''})}/>
  {form&&<Card><Heading>{form.id?'Sửa mẫu':'Mẫu mới'}</Heading><Field label="Tên mẫu" value={form.name} onChangeText={name=>set({name})}/>
   <Pick label="Loại mẫu" items={[{id:'EXPENSE',name:'Chi tiêu'},{id:'INCOME',name:'Thu nhập'}]} value={form.kind} onChange={kind=>set({kind:kind as TemplateInput['kind'],category:'',cost:''})}/>
   <Pick label="Ví" items={flow.wallets} value={form.wallet} onChange={wallet=>set({wallet})}/>
   <Pick label="Danh mục của mẫu" items={[{id:'',name:'Chưa phân loại'},...flow.categories.filter(r=>r.kind===form.kind)]} value={form.category} onChange={category=>set({category})}/>
   <MoneyField currency={wallet?.currency ?? 'VND'} label={'Số tiền ('+(wallet?.currency??'VND')+')'} value={form.amount} onChangeText={amount=>set({amount})}/>
   {form.kind==='INCOME'&&<Field label="Tỷ lệ giá vốn (%) · để trống nếu không dùng" value={form.cost} onChangeText={cost=>set({cost})}/>}
   <Action title="Lưu mẫu" disabled={flow.busy||!wallet} onPress={()=>void flow.act(async()=>{if(!wallet)return;await flow.send('TEMPLATE',{name:validName(form.name),kind:form.kind,walletId:wallet.id,categoryId:form.category||null,amountMinor:toMinor(form.amount,wallet.currency),businessCostBps:form.kind==='INCOME'&&form.cost?percent(form.cost):null,archived:false},form.id,form.id?'template:'+form.id:undefined);setForm(undefined);})}/>
   <Action title="Đóng" secondary onPress={()=>setForm(undefined)}/>
  </Card>}
  {templates.map(row=><Card key={row.id}><Heading>{row.name}{row.archived?' · Đã ẩn':''}</Heading><Body>{row.kind==='INCOME'?'Thu':'Chi'} {money(row.amountMinor,row.currency)}{row.businessCostBps!==null?' · giá vốn '+row.businessCostBps/100+'%':''}</Body>
   {!row.archived&&<Action title={'Ghi '+row.name} disabled={flow.busy} onPress={()=>void flow.act(()=>flow.send('RUN_TEMPLATE',{occurredOn:today()},row.id,'template:'+row.id))}/>}
   <Action title={'Sửa '+row.name} secondary disabled={flow.busy} onPress={()=>setForm({id:row.id,name:row.name,kind:row.kind,wallet:row.walletId,category:row.categoryId??'',amount:fromMinor(row.amountMinor,row.currency),cost:row.businessCostBps===null?'':String(row.businessCostBps/100)})}/>
   <Action title={(row.archived?'Mở lại ':'Ẩn ')+row.name} secondary disabled={flow.busy} onPress={()=>void flow.act(()=>{const {id,currency: _currency,...data}=row;void _currency;return flow.send('TEMPLATE',{...data,archived:!row.archived},id,'template:'+id);} )}/>
  </Card>)}
  <Heading>Hoàn tác thao tác gần đây</Heading><Body muted>Trong 5 phút sau khi máy chủ ghi nhận và chưa có nghiệp vụ phụ thuộc. Chọn Đồng bộ để cập nhật trạng thái.</Body>
  {flow.personal?.actions.filter(row=>row.result.canUndo&&!row.undoneAt&&Date.now()-Date.parse(row.createdAt)<300000).map(row=><Card key={row.id}><Body>{new Date(row.createdAt).toLocaleString('vi-VN')} · {row.result.transactionIds?.length??0} bút toán</Body><Action title="Hoàn tác" secondary disabled={flow.busy} onPress={()=>void flow.act(()=>flow.send('UNDO',{},row.id,'action:'+row.id))}/></Card>)}
 </FlowScreen>;
}
