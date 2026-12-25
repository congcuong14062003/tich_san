import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, type ImageSourcePropType } from 'react-native';
import { errorLabel, useMobile } from './session-provider';
import { Action, Banner, Body, Card, Heading } from './ui';
export function ReceiptEditor({transactionId,close}:{transactionId:string;close:()=>void}){
 const app=useMobile(),[source,setSource]=useState<ImageSourcePropType>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState<ImagePicker.ImagePickerAsset>();
 const exists=app.data?.snapshot?.personal?.receipts.some(row=>row.transactionId===transactionId);
 async function act(work:()=>Promise<void>){setBusy(true);setError('');try{await work();}catch(e){setError(errorLabel(e));}finally{setBusy(false);}}
 async function pick(camera:boolean){
  const result=await app.nativeActivity(async()=>{
   if(camera&&!(await ImagePicker.requestCameraPermissionsAsync()).granted)throw new Error('Cấp quyền máy ảnh để chụp hóa đơn.');
   const options:ImagePicker.ImagePickerOptions={mediaTypes:['images'],quality:0.7,allowsEditing:true};
   return camera?ImagePicker.launchCameraAsync(options):ImagePicker.launchImageLibraryAsync(options);
  });
  if(result.canceled)return;
  const asset=result.assets[0],mime=asset.mimeType??'image/jpeg';
  if(!['image/png','image/jpeg','image/webp'].includes(mime))throw new Error('Chọn ảnh PNG, JPEG hoặc WebP. Có thể chụp ảnh mới để chuyển sang JPEG.');
  if(asset.fileSize&&asset.fileSize>1024*1024)throw new Error('Ảnh tối đa 1 MiB. Chọn hoặc chụp ảnh nhỏ hơn.');
  setSelected(asset);setSource({uri:asset.uri});
 }
 return <Card><Heading>Ảnh hóa đơn</Heading><Body muted>Ảnh riêng tư theo tài khoản. Xem/lưu/xóa ảnh cần mạng; ảnh không thuộc dữ liệu đồng bộ ngoại tuyến.</Body>
  {error&&<Banner>{error}</Banner>}{source&&<Image accessibilityLabel="Ảnh hóa đơn" source={source} style={{height:240,width:'100%',resizeMode:'contain'}} onError={()=>setError('Không tải được ảnh. Kiểm tra kết nối và mở lại ảnh.')}/>}
  <Action title="Chọn ảnh hóa đơn" secondary disabled={busy||!app.online} onPress={()=>void act(()=>pick(false))}/><Action title="Chụp hóa đơn" secondary disabled={busy||!app.online} onPress={()=>void act(()=>pick(true))}/>
  {selected&&<Action title="Lưu ảnh hóa đơn" disabled={busy||!app.online} onPress={()=>void act(async()=>{const form=new FormData();form.append('file',selected.file??({uri:selected.uri,name:selected.fileName??'receipt.jpg',type:selected.mimeType??'image/jpeg'} as unknown as Blob));await app.receipt(transactionId,'upload',form);setSelected(undefined);})}/>}
  {exists&&<><Action title="Xem ảnh đã lưu" secondary disabled={busy||!app.online} onPress={()=>void act(async()=>{setSource(await app.receipt(transactionId,'source') as ImageSourcePropType);setSelected(undefined);})}/><Action title="Xóa ảnh đã lưu" secondary disabled={busy||!app.online} onPress={()=>void act(async()=>{await app.receipt(transactionId,'delete');setSource(undefined);setSelected(undefined);})}/></>}
  <Action title="Đóng ảnh hóa đơn" secondary disabled={busy} onPress={close}/>
 </Card>;
}
