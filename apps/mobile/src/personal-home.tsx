import { useState } from 'react';
import type { Wallet } from '@tichsan/types';
import { money, toMinor } from './money';
import { FlowScreen, Pick, useFlow } from './personal-ui';
import { Action, Body, Card, Field, MoneyField, Heading, Metric, today } from './ui';
export default function Cashflow(){
 const flow=useFlow(),row=flow.overview,[walletId,setWallet]=useState(''),[actual,setActual]=useState(''),[reason,setReason]=useState(''),[collectId,setCollect]=useState(''),[collection,setCollection]=useState('');
 const wallet=flow.wallets.find(r=>r.id===walletId),receivables=flow.app.data?.snapshot?.assets.filter(a=>a.kind==='RECEIVABLE'&&!a.archivedAt&&a.currency===flow.currency)??[];
 function signedMinor(raw:string,w:Wallet){const negative=raw.trim().startsWith('-'),unsigned=raw.trim().replace(/^-/,'');if(negative&&/[+-]/.test(unsigned))throw new Error('Với số dư âm, nhập một số tiền như -500k, không ghép phép tính.');if(negative&&w.kind!=='CREDIT')throw new Error('Số dư âm chỉ dùng cho ví tín dụng.');const amount=unsigned==='0'?'0':toMinor(unsigned,w.currency);return negative&&amount!=='0'?'-'+amount:amount;}
 return <FlowScreen flow={flow} title="Dòng tiền thông minh">
  {row&&<><Card tone="green"><Metric label="Thực được tiêu dự kiến" value={money(row.trueBalanceMinor,flow.currency)} dark/><Metric label="An toàn mỗi ngày" value={money(row.dailySafeMinor,flow.currency)} dark/></Card>
   <Body muted>Kỳ {row.from.slice(0,10)} — {row.to.slice(0,10)}. Ước tính bảo thủ gồm dư nợ thẻ; cần đối chiếu sao kê và khoản chưa ghi.</Body>
   <Card><Metric label="Thu nhập thụ động / chi thiết yếu" value={row.freedomBps===null?'Chưa đủ dữ liệu':(row.freedomBps/100).toFixed(1)+'%'}/><Body>Thanh khoản {money(row.liquidityMinor,flow.currency)} · Nghĩa vụ {money(row.obligationsMinor,flow.currency)}</Body><Body>{row.burnRateDays===null?'Chưa đủ dữ liệu tốc độ chi 7 ngày':'Ước tính còn '+row.burnRateDays+' ngày theo tốc độ chi 7 ngày'}</Body></Card>
   <Card><Heading>Chuỗi ghi chép {row.streak} ngày</Heading><Action title={row.checkedInToday?'Đã ghi nhận hôm nay':'Hôm nay không chi tiêu'} disabled={flow.busy||row.checkedInToday} onPress={()=>void flow.act(()=>flow.send('CHECKIN',{day:today()}))}/></Card>
   {row.alerts.map(alert=><Card key={alert.id}><Heading>{alert.level==='CRITICAL'?'Cần xử lý':alert.level==='WARNING'?'Lưu ý':'Thông tin'}{alert.read?' · Đã đọc':''}</Heading><Body>{alert.text}</Body>{!alert.read&&<Action title="Đánh dấu đã đọc" secondary disabled={flow.busy} onPress={()=>void flow.act(()=>flow.send('ALERTS',{ids:[alert.id]}))}/>}</Card>)}
  </>}
  <Card><Heading>Đối soát số dư</Heading><Body muted>Điều chỉnh riêng; không tính chênh lệch vào thu/chi. Nếu ví đã thay đổi trên web, anh cần xem lại số dư trước khi áp dụng.</Body>
   <Pick label="Ví cần đối soát" items={flow.wallets} value={walletId} onChange={setWallet}/>
   {wallet&&<Body>Số dư đã đồng bộ {money(wallet.balanceMinor,wallet.currency)}</Body>}
   <MoneyField currency={wallet?.currency ?? flow.currency} label="Số dư thực tế" value={actual} onChangeText={setActual}/><Field label="Lý do đối soát" value={reason} onChangeText={setReason} maxLength={180}/>
   <Action title="Xác nhận đối soát" disabled={flow.busy||!wallet||!actual||reason.trim().length<4} onPress={()=>void flow.act(async()=>{if(!wallet)return;await flow.send('RECONCILE',{walletId:wallet.id,actualMinor:signedMinor(actual,wallet),reason:reason.trim(),occurredOn:today()},undefined,'wallet:'+wallet.id);setActual('');setReason('');})}/>
  </Card>
  {receivables.length>0&&<Card><Heading>Thu hồi khoản ứng hộ</Heading><Pick label="Khoản phải thu" items={receivables} value={collectId} onChange={setCollect}/><Pick label="Ví nhận tiền" items={flow.wallets.filter(w=>w.currency===flow.currency&&w.kind!=='CREDIT')} value={walletId} onChange={setWallet}/>
   {collectId&&<Body>Còn phải thu {money(receivables.find(r=>r.id===collectId)?.latest?.valueMinor??'0',flow.currency)}</Body>}
   <MoneyField currency={flow.currency} label="Số tiền thu hồi" value={collection} onChangeText={setCollection}/><Action title="Xác nhận thu hồi" disabled={flow.busy||!collectId||!walletId||!collection} onPress={()=>void flow.act(async()=>{await flow.send('COLLECT',{walletId,amountMinor:toMinor(collection,flow.currency),occurredOn:today()},collectId,'asset:'+collectId);setCollection('');})}/>
  </Card>}
 </FlowScreen>;
}
