import type { Currency } from '@tichsan/types';
import { useState } from 'react';
import { View } from 'react-native';
import { personalNames, rebasePersonal } from './personal-sync';
import { syncErrors } from './sync-errors';
import { FlowScreen, jarNames, useFlow } from './personal-ui';
import { Action, Banner, Body, Card, Heading, styles } from './ui';
import { money } from './money';
function Description({value,currency='VND',wallets=[],categories=[],budgets=[]}:{value:unknown;currency?:Currency;wallets?:{id:string;name:string}[];categories?:{id:string;name:string}[];budgets?:{id:string;name:string}[]}){
 if(!value||typeof value!=='object')return <Body>Bản gốc không còn khả dụng.</Body>;
 const row=value as Record<string,unknown>;
 const code=['VND','USD','EUR','JPY'].includes(String(row.currency))?row.currency as Currency:currency;
 return <>{typeof row.name==='string'&&<Body>{row.name}</Body>}
  {typeof row.text==='string'&&<Body>{row.text}</Body>}
  {typeof row.kind==='string'&&<Body>Loại: {({INCOME:'Thu nhập',EXPENSE:'Chi tiêu',TRANSFER:'Chuyển tiền'} as Record<string,string>)[row.kind]??row.kind}</Body>}
  {typeof row.walletId==='string'&&<Body>Ví: {wallets.find(w=>w.id===row.walletId)?.name??'Không còn trong danh sách'}</Body>}
  {typeof row.destinationWalletId==='string'&&<Body>Ví nhận: {wallets.find(w=>w.id===row.destinationWalletId)?.name??'Không còn trong danh sách'}</Body>}
  {'categoryId' in row&&<Body>Danh mục: {categories.find(c=>c.id===row.categoryId)?.name??'Chưa phân loại'}</Body>}
  {typeof row.incomeKind==='string'&&<Body>Nguồn thu: {({ACTIVE:'Chủ động',PASSIVE:'Thụ động',BUSINESS:'Kinh doanh'} as Record<string,string>)[row.incomeKind]}</Body>}
  {typeof row.essential==='boolean'&&<Body>Chi thiết yếu: {row.essential?'Có':'Không'}</Body>}
  {typeof row.jar==='string'&&<Body>Hũ: {jarNames[row.jar]}</Body>}
  {typeof row.archived==='boolean'&&<Body>{row.archived?'Đã ẩn':'Đang dùng'}</Body>}
  {typeof row.active==='boolean'&&<Body>Lịch: {row.active?'Đang bật':'Tạm dừng'}</Body>}
  {typeof row.autoExecute==='boolean'&&<Body>Tự động: {row.autoExecute?'Bật':'Tắt'}</Body>}
  {typeof row.frequency==='string'&&<Body>Tần suất: {({DAILY:'Ngày',WEEKLY:'Tuần',MONTHLY:'Tháng',YEARLY:'Năm'} as Record<string,string>)[row.frequency]}</Body>}
  {typeof row.startsOn==='string'&&<Body>Ngày gốc: {row.startsOn.slice(0,10)}</Body>}
  {typeof row.businessCostBps==='number'&&<Body>Giá vốn: {row.businessCostBps/100}%</Body>}
  {'defaultWalletId' in row&&<Body>Ví mặc định: {wallets.find(w=>w.id===row.defaultWalletId)?.name??'Không chọn'}</Body>}
  {typeof row.sourceId==='string'&&<Body>Ngân sách nguồn: {budgets.find(b=>b.id===row.sourceId)?.name??'Không còn khả dụng'}</Body>}
  {typeof row.destinationId==='string'&&<Body>Ngân sách nhận: {budgets.find(b=>b.id===row.destinationId)?.name??'Không còn khả dụng'}</Body>}
  {typeof row.amountMinor==='string'&&<Body>Số tiền {money(row.amountMinor,code)}</Body>}
  {typeof row.limitMinor==='string'&&<Body>Hạn mức {money(row.limitMinor,code)}</Body>}
  {typeof row.actualMinor==='string'&&<Body>Số dư thực tế muốn đặt {money(row.actualMinor,code)}</Body>}
  {typeof row.balanceMinor==='string'&&<Body>Số dư máy chủ {money(row.balanceMinor,code)}</Body>}
  {typeof row.occurredOn==='string'&&<Body>Ngày ghi {row.occurredOn.slice(0,10)}</Body>}
  {typeof row.nextOn==='string'&&<Body>Kỳ tiếp {row.nextOn.slice(0,10)}</Body>}
  {typeof row.financialDay==='number'&&<Body>Ngày bắt đầu kỳ {row.financialDay}</Body>}
  {Array.isArray(row.jars)&&<Body>Tỷ lệ 6 hũ {(row.jars as number[]).map(n=>n/100+'%').join(' · ')}</Body>}
  {typeof row.reason==='string'&&<Body>Lý do: {row.reason}</Body>}
 </>;
}
export default function SyncCenter(){
 const flow=useFlow(),[review,setReview]=useState<string>(),queue=flow.app.data?.personalQueue??[],ledger=flow.app.data?.queue??[];
 const describe={wallets:flow.app.data?.snapshot?.wallets,categories:flow.personal?.categories,budgets:flow.personal?.overviews.flatMap(row=>row.budgets)};
 const currency=(value:object,id?:string)=>flow.app.data?.snapshot?.wallets.find(w=>w.id===(value as {walletId?:string}).walletId)?.currency??flow.personal?.templates.find(t=>t.id===id)?.currency??'VND';
 return <FlowScreen flow={flow} title="Đồng bộ và bản nháp" currencies={false}>
  <Action title={flow.app.syncing?'Đang đồng bộ…':'Đồng bộ ngay'} disabled={flow.app.syncing||!flow.app.online||flow.app.needsLogin} onPress={()=>void flow.app.sync()}/>
  {flow.app.needsLogin&&<Banner>Đăng nhập lại để đồng bộ. Bản nháp vẫn được giữ trên thiết bị.</Banner>}
  {queue.length===0&&ledger.length===0&&<Card><Heading>Không có thay đổi chờ gửi</Heading><Body>Kéo xuống để tải bản mới nhất từ web.</Body></Card>}
  {queue.map(row=><Card key={row.operation.requestId}><Heading>{personalNames[row.operation.kind]}</Heading>
   <Body muted>Bản nháp của anh</Body>{row.review&&<Body>{row.review.name} · {money(row.review.amountMinor,row.review.currency)} · {row.review.wallet}</Body>}<Description {...describe} value={row.operation.data} currency={currency(row.operation.data,row.operation.entityId)}/>
   {!row.issue&&<Body>{row.attempts?'Đang chờ gửi lại, '+row.attempts+' lần thử.':'Chờ máy chủ xác nhận.'} Mã yêu cầu được giữ nguyên khi mất kết nối.</Body>}
   {row.issue?.type==='REJECTED'&&<><Banner>{syncErrors[row.issue.code??'']??'Máy chủ từ chối thay đổi. Kiểm tra dữ liệu hoặc quyền truy cập rồi thử lại.'}</Banner>
    <Action title="Thử lại bản nháp" secondary disabled={flow.busy||!flow.app.online} onPress={()=>void flow.act(()=>flow.app.retryPersonal(row.operation.requestId))}/>
    <Action title="Bỏ bản nháp" secondary disabled={flow.busy} onPress={()=>void flow.act(()=>flow.app.resolvePersonal(row.operation.requestId,false))}/>
   </>}
   {row.issue?.type==='CONFLICT'&&<>
    <Banner>Dữ liệu đã thay đổi từ web hoặc thiết bị khác. Chưa áp dụng bản nháp này.</Banner>
    <Body muted>Bản hiện tại trên máy chủ</Body><Description {...describe} value={row.issue.current.value} currency={currency(row.operation.data,row.operation.entityId)}/>
    <Action title="Giữ bản máy chủ" secondary disabled={flow.busy} onPress={()=>void flow.act(()=>flow.app.resolvePersonal(row.operation.requestId,false))}/>
    {rebasePersonal(row,'preview')&&<Action title="Xem lại trước khi áp dụng bản nháp" secondary disabled={flow.busy} onPress={()=>setReview(row.operation.requestId)}/>}
    {review===row.operation.requestId&&<><Banner>Áp dụng bản nháp lên phiên bản vừa hiển thị. Với mẫu ghi nhanh, số tiền theo mẫu hiện tại trên máy chủ; với đối soát, số dư sẽ được đặt thành số thực tế anh nhập.</Banner><View style={styles.choices}><Action title="Xác nhận áp dụng" disabled={flow.busy} onPress={()=>void flow.act(async()=>{await flow.app.resolvePersonal(row.operation.requestId,true);setReview(undefined);})}/><Action title="Quay lại" secondary onPress={()=>setReview(undefined)}/></View></>}
   </>}
  </Card>)}
  {ledger.length>0&&<Heading>Thu, chi và chuyển tiền</Heading>}
  {ledger.map(row=>{const movement=row.operation.action==='DELETE'?undefined:row.operation.movement;return <Card key={row.operation.requestId}><Heading>{row.operation.action==='CREATE'?'Giao dịch mới':row.operation.action==='UPDATE'?'Sửa giao dịch':'Xóa giao dịch'}</Heading>
   {movement&&<Body>{movement.kind==='INCOME'?'Thu':movement.kind==='EXPENSE'?'Chi':'Chuyển'} {money(movement.amountMinor,flow.app.data?.snapshot?.wallets.find(w=>w.id===movement.walletId)?.currency??'VND')}</Body>}
   {row.issue?.type==='CONFLICT'?<><Banner>Bản máy chủ đã thay đổi.</Banner>{row.issue.current&&<><Body>{money(row.issue.current.amountMinor,row.issue.current.currency)} · {row.issue.current.note}</Body><Action title="Áp dụng bản sửa của tôi" disabled={flow.busy} onPress={()=>void flow.act(()=>flow.app.resolve(row.operation.requestId,true))}/></>}<Action title="Giữ bản máy chủ" secondary disabled={flow.busy} onPress={()=>void flow.act(()=>flow.app.resolve(row.operation.requestId,false))}/></>:row.issue?<><Banner>{syncErrors[row.issue.code??'']??'Kiểm tra bản nháp ở màn hình Giao dịch để sửa.'}</Banner><Action title="Bỏ thay đổi" secondary disabled={flow.busy} onPress={()=>void flow.act(()=>flow.app.resolve(row.operation.requestId,false))}/></>:<Body>Đang chờ xác nhận. Số dư cập nhật sau khi đồng bộ.</Body>}
  </Card>;})}
 </FlowScreen>;
}
