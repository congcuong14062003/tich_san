import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Currency, PersonalKind, PersonalOperation, PersonalPayloads } from '@tichsan/types';
import { errorLabel, useMobile } from './session-provider';
import { Action, Banner, Body, Choice, Screen, styles } from './ui';
export const jarNames:Record<string,string>={NEC:'Thiết yếu',LTSS:'Tiết kiệm dài hạn',EDUC:'Giáo dục',PLAY:'Hưởng thụ',FFA:'Tự do tài chính',GIVE:'Cho đi'};
export const flowLinks=[['/finance','Dòng tiền'],['/finance/budgets','Ngân sách'],['/finance/categories','Danh mục'],['/finance/recurring','Định kỳ'],['/finance/quick-entry','Ghi nhanh'],['/finance/jars','6 hũ'],['/finance/sync','Đồng bộ'],['/(tabs)','Tổng quan']] as const;
export function useFlow() {
 const app=useMobile(),personal=app.data?.snapshot?.personal;
 const [currency,setCurrency]=useState<Currency>('VND'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const overview=personal?.overviews.find(row=>row.currency===currency);
 async function act(work:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await work();}catch(e){setError(errorLabel(e));}finally{setBusy(false);}}
 async function send<K extends PersonalKind>(kind:K,data:PersonalPayloads[K],entityId?:string,key?:string,otherKey?:string){
  const baseVersion=key?personal?.versions[key]:undefined,otherVersion=otherKey?personal?.versions[otherKey]:undefined;
  if((key&&!baseVersion)||(otherKey&&!otherVersion))throw new Error('Đồng bộ để tải phiên bản hiện tại trước khi sửa mục này.');
  await app.submitPersonal({kind,data,entityId,baseVersion,otherVersion,requestId:Crypto.randomUUID()} as PersonalOperation);
  setNotice('Đã lưu thay đổi trên thiết bị. Kiểm tra Đồng bộ để xem xác nhận hoặc xử lý xung đột.');
 }
 return {app,personal,overview,currency,setCurrency,busy,error,notice,act,send,setNotice,setError,
  wallets:app.data?.snapshot?.wallets.filter(row=>!row.archivedAt)??[],
  categories:personal?.categories.filter(row=>!row.archived)??[]};
}
export type FlowState=ReturnType<typeof useFlow>;
export function FlowScreen({flow,title,children,currencies=true}:{flow:FlowState;title:string;children:ReactNode;currencies?:boolean}){
 const router=useRouter(),pending=(flow.app.data?.personalQueue??[]).length+(flow.app.data?.queue.length??0);
 return <Screen title={title} refresh={()=>void flow.app.sync()} syncing={flow.app.syncing}>
  <View style={styles.choices}>{flowLinks.map(([href,label])=><Action key={href} title={label+(href==='/finance/sync'&&pending?' · '+pending:'')} secondary onPress={()=>router.navigate(href)}/>)}</View>
  {!flow.app.online&&<Banner>Đang ngoại tuyến. Hiển thị bản đã đồng bộ; thay đổi sẽ chờ máy chủ xác nhận.</Banner>}
  {flow.app.data?.snapshot&&<Body muted>Cập nhật {new Date(flow.app.data.snapshot.syncedAt).toLocaleString('vi-VN')}. Số dư chưa gồm các bản nháp.</Body>}
  {!flow.personal&&<Banner>Đồng bộ với API mới để tải các chức năng tài chính.</Banner>}
  {flow.error&&<Banner>{flow.error}</Banner>}{flow.notice&&<Banner>{flow.notice}</Banner>}
  {currencies&&<View style={styles.choices}>{(flow.personal?.currencies??['VND']).map(code=><Choice key={code} label={code} selected={flow.currency===code} onPress={()=>flow.setCurrency(code)}/>)}</View>}
  {children}
 </Screen>;
}
export function Pick({label,items,value,onChange}:{label:string;items:{id:string;name:string}[];value:string;onChange:(value:string)=>void}){
 return <><Body muted>{label}</Body><View style={styles.choices}>{items.map(item=><Choice key={item.id} label={item.name} selected={value===item.id} onPress={()=>onChange(item.id)}/>)}</View></>;
}
export function validDay(value:string){const date=new Date(value+'T00:00:00Z');if(!/^20\d{2}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw new Error('Nhập ngày hợp lệ theo YYYY-MM-DD.');return value;}
export function validName(value:string){const name=value.trim();if(name.length<1||name.length>80)throw new Error('Nhập tên từ 1 đến 80 ký tự.');return name;}
export function percent(value:string){if(!/^\d{1,3}([.,]\d{1,2})?$/.test(value))throw new Error('Nhập tỷ lệ từ 0 đến 100%, tối đa 2 số lẻ.');const n=Math.round(Number(value.replace(',','.'))*100);if(n>10000)throw new Error('Tỷ lệ tối đa 100%.');return n;}
