import type { PersonalOperation, PersonalResult, PersonalConflict } from '@tichsan/types';
import type { FinanceTransaction, MobileOperation, MobileResult, MobileSnapshot } from '@tichsan/types';

export interface Queued {
  operation: MobileOperation;
  attempts: number;
  retryAt: number;
  issue?: { type: 'CONFLICT'; current: FinanceTransaction | null } | { type: 'REJECTED'; code?: string };
}
export interface PersonalQueued {
  workspaceId: string;
  review?: { name: string; wallet: string; amountMinor: string; currency: import('@tichsan/types').Currency };
  operation: PersonalOperation;
  attempts: number;
  retryAt: number;
  issue?: { type: 'CONFLICT'; current: PersonalConflict } | { type: 'REJECTED'; code?: string };
}
export interface OfflineData {
  personalQueue?: PersonalQueued[];
  snapshot?: MobileSnapshot;
  queue: Queued[];
}
export interface SyncStore {
  offline(): OfflineData;
  updateOffline(change: (data: OfflineData) => OfflineData): Promise<void>;
}
interface SyncApi {
  writePersonal?(workspace: string, operation: PersonalOperation): Promise<PersonalResult>;
  write(workspace: string, operation: MobileOperation): Promise<MobileResult>;
  pull(workspace: string): Promise<MobileSnapshot>;
}

export const queued = (operation: MobileOperation): Queued => ({ operation, attempts: 0, retryAt: 0 });

function status(error: unknown) {
  if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number') return error.status;
  return undefined;
}
function code(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code;
  return undefined;
}

export async function synchronize(store: SyncStore, api: SyncApi, workspace: string, now = Date.now) {
  if (store.offline().snapshot && store.offline().snapshot!.workspaceId !== workspace) throw new Error('Unexpected snapshot workspace');
  if (store.offline().personalQueue?.some(row => row.workspaceId !== workspace)) throw new Error('Unexpected queue workspace');
  let offlineError: unknown;
  const changeRow = (id: string, update: (row: Queued) => Queued | undefined) =>
    store.updateOffline(data => ({ ...data, queue: data.queue.flatMap(row => {
      const next = row.operation.requestId === id ? update(row) : row;
      return next ? [next] : [];
    }) }));
  for (const queuedRow of store.offline().queue) {
    const id = queuedRow.operation.requestId;
    const current = store.offline().queue.find(row => row.operation.requestId === id);
    if (!current || current.issue) continue;
    if (current.retryAt > now()) break;
    let result: MobileResult;
    try {
      result = await api.write(workspace, current.operation);
    } catch (failure) {
      const http = status(failure);
      if (http === 401) throw failure;
      if (http && http < 500 && http !== 408 && (http !== 429 || code(failure) === 'SMART_QUOTA')) {
        await changeRow(id, row => ({ ...row, issue: { type: 'REJECTED', code: code(failure) } }));
        continue;
      }
      await changeRow(id, row => ({
        ...row, attempts: row.attempts + 1, retryAt: now() + Math.min(120000, 2000 * 2 ** Math.min(row.attempts, 6)),
      }));
      offlineError = failure;
      break;
    }
    await changeRow(id, row => result.status === 'APPLIED' ? undefined : { ...row, issue: { type: 'CONFLICT', current: result.current } });
  }
  if (!offlineError) for (const saved of store.offline().personalQueue ?? []) {
    const id=saved.operation.requestId;
    const current=store.offline().personalQueue?.find(row=>row.operation.requestId===id);
    if(!current||current.issue) continue;
    if(current.retryAt>now()) break;
    const update=(change:(row:PersonalQueued)=>PersonalQueued|undefined)=>store.updateOffline(data=>({...data,
      personalQueue:(data.personalQueue??[]).flatMap(row=>{const next=row.operation.requestId===id?change(row):row;return next?[next]:[];})}));
    let result: PersonalResult;
    try {
      if(!api.writePersonal) throw new Error('Personal synchronization requires an updated API');
      result=await api.writePersonal(workspace,current.operation);
    }catch(failure){
      const http=status(failure);
      if(http===401)throw failure;
      if(http&&http<500&&http!==408&&(http!==429||code(failure)==='SMART_QUOTA')){await update(row=>({...row,issue:{type:'REJECTED',code:code(failure)}}));continue;}
      await update(row=>({...row,attempts:row.attempts+1,retryAt:now()+Math.min(120000,2000*2**Math.min(row.attempts,6))}));
      offlineError=failure;break;
    }
    await update(row=>result.status==='APPLIED'?undefined:{...row,issue:{type:'CONFLICT',current:result.current}});
  }
  const snapshot = await api.pull(workspace);
  if (snapshot.workspaceId !== workspace) throw new Error('Unexpected snapshot workspace');
  await store.updateOffline(data => ({ ...data, snapshot }));
  if (offlineError) throw offlineError;
}

export function rebase(row: Queued, id: string): Queued | null {
  if (row.issue?.type !== 'CONFLICT' || !row.issue.current || row.operation.action === 'CREATE') return null;
  const transactionId = row.issue.current.id;
  return row.operation.action === 'DELETE' ? queued({ action: 'DELETE', requestId: id, transactionId })
    : queued({ action: 'UPDATE', requestId: id, transactionId, movement: { ...row.operation.movement, requestId: id } });
}
