import { useState } from 'react';
import { View } from 'react-native';
import type { CategoryInput, FlowCategory } from '@tichsan/types';
import { FlowScreen, jarNames, Pick, useFlow, validName } from './personal-ui';
import { Action, Body, Card, Choice, Field, Heading, styles } from './ui';
const blank=():CategoryInput=>({name:'',kind:'EXPENSE',incomeKind:'ACTIVE',essential:false,jar:'NEC',archived:false});
export default function Categories(){
 const flow=useFlow(),[form,setForm]=useState<CategoryInput>(),[id,setId]=useState<string>();
 const set=(value:Partial<CategoryInput>)=>setForm(previous=>previous?{...previous,...value}:previous);
 function edit(row:FlowCategory){setId(row.id);setForm({name:row.name,kind:row.kind,incomeKind:row.incomeKind,essential:row.essential,jar:row.jar,archived:row.archived});}
 return <FlowScreen flow={flow} title="Danh mục thu chi" currencies={false}>
  <Action title="Thêm danh mục" disabled={flow.busy||!flow.personal} onPress={()=>{setId(undefined);setForm(blank());}}/>
  {form&&<Card><Heading>{id?'Sửa danh mục':'Danh mục mới'}</Heading>
   <Field label="Tên danh mục" value={form.name} onChangeText={name=>set({name})} maxLength={80}/>
   {!id&&<View style={styles.choices}>{(['EXPENSE','INCOME'] as const).map(kind=><Choice key={kind} label={kind==='EXPENSE'?'Chi tiêu':'Thu nhập'} selected={form.kind===kind} onPress={()=>set({kind})}/>)}</View>}
   {form.kind==='INCOME'?<Pick label="Nguồn thu" value={form.incomeKind} onChange={incomeKind=>set({incomeKind:incomeKind as CategoryInput['incomeKind']})} items={[{id:'ACTIVE',name:'Chủ động'},{id:'PASSIVE',name:'Thụ động'},{id:'BUSINESS',name:'Kinh doanh'}]}/>:<>
    <Choice label="Chi thiết yếu" selected={form.essential} onPress={()=>set({essential:!form.essential})}/>
    <Pick label="Hũ" value={form.jar} items={Object.entries(jarNames).map(([id,name])=>({id,name}))} onChange={jar=>set({jar})}/>
   </>}
   <Choice label="Ẩn danh mục" selected={form.archived} onPress={()=>set({archived:!form.archived})}/>
   <Action title="Lưu danh mục" disabled={flow.busy} onPress={()=>void flow.act(async()=>{await flow.send('CATEGORY',{...form,name:validName(form.name)},id,id?'category:'+id:undefined);setForm(undefined);})}/>
   <Action title="Đóng" secondary onPress={()=>setForm(undefined)}/>
  </Card>}
  {flow.personal?.categories.map(row=><Card key={row.id}><Heading>{row.name}{row.archived?' · Đã ẩn':''}</Heading><Body>{row.kind==='EXPENSE'?'Chi tiêu · Hũ '+jarNames[row.jar]:'Thu nhập · '+({ACTIVE:'Chủ động',PASSIVE:'Thụ động',BUSINESS:'Kinh doanh'}[row.incomeKind])}{row.essential?' · Chi thiết yếu':''}</Body><Action title={'Sửa '+row.name} secondary disabled={flow.busy} onPress={()=>edit(row)}/></Card>)}
  {flow.personal?.categories.length===0&&<Body>Chưa có danh mục.</Body>}
 </FlowScreen>;
}
