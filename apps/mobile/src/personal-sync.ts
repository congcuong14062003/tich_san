import type { PersonalOperation } from '@tichsan/types';
import type { PersonalQueued } from './sync';
export function queuePersonal(workspaceId: string, operation: PersonalOperation): PersonalQueued {
 return {workspaceId,operation,attempts:0,retryAt:0};
}
export function rebasePersonal(row:PersonalQueued,requestId:string):PersonalQueued|null {
 if(row.issue?.type!=='CONFLICT'||!row.issue.current.version||!row.issue.current.value)return null;
 const {current}=row.issue,operation={...row.operation,requestId};
 if(operation.kind==='RUN_ROUTINE'&&(current.value as {nextOn?:string}).nextOn?.slice(0,10)!==operation.data.occurredOn)return null;
 if(operation.kind==='REBALANCE'&&current.key==='budget:'+operation.data.destinationId)operation.otherVersion=current.version!;
 else operation.baseVersion=current.version!;
 return queuePersonal(row.workspaceId,operation);
}
export const personalNames:Record<PersonalOperation['kind'],string>={
 CATEGORY:'Danh mục',BUDGET:'Ngân sách',TEMPLATE:'Mẫu ghi nhanh',ROUTINE:'Lịch định kỳ',PREFERENCES:'Chu kỳ và 6 hũ',
 RUN_TEMPLATE:'Ghi theo mẫu',RUN_ROUTINE:'Ghi nhận kỳ',RECONCILE:'Đối soát số dư',COMMAND:'Câu lệnh đã xác nhận',
 REBALANCE:'Chuyển hạn mức',COLLECT:'Thu hồi ứng hộ',UNDO:'Hoàn tác',ALERTS:'Đọc cảnh báo',CHECKIN:'Ngày không chi',
};
