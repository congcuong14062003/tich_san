export interface PrivateActivityGate {
 shield(visible:boolean):void;
 active():Promise<boolean>;
 authenticate():Promise<boolean>;
 current():boolean;
 lock():Promise<void>;
}
export async function privateActivity<T>(gate:PrivateActivityGate,work:()=>Promise<T>):Promise<T>{
 gate.shield(true);
 let verified=false;
 try{
  const result=await work();
  if(!await gate.active()||!await gate.authenticate()||!gate.current())throw new Error('Mở khóa lại ứng dụng để tiếp tục.');
  verified=true;
  return result;
 }finally{
  try{if(!verified||!gate.current())await gate.lock();}
  finally{gate.shield(false);}
 }
}
