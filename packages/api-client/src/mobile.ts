import { makePersonalApi } from '@tichsan/api-client/personal';
import type { PersonalOperation, PersonalResult } from '@tichsan/types';
import type { Account, MobileCredentials, MobileOperation, MobileResult, MobileSnapshot, Workspace } from '@tichsan/types';

export class MobileApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string) {
    super(code ?? 'HTTP ' + status);
    this.status = status;
    this.code = code;
  }
}

export interface NativeTokenStore {
  read(): { credentials: MobileCredentials; rotationId?: string };
  prepareRotation(id: string, expectedAccess: string): Promise<void>;
  replace(credentials: MobileCredentials, expectedAccess?: string): Promise<void>;
}

async function request<T>(origin: string, path: string, method = 'GET', data?: unknown, access?: string): Promise<T> {
  const signal = new AbortController();
  const timeout = setTimeout(() => signal.abort(), 12000);
  const headers: Record<string, string> = {};
  const multipart = typeof FormData !== 'undefined' && data instanceof FormData;
  if (data !== undefined && !multipart) headers['Content-Type'] = 'application/json';
  if (access) headers.Authorization = 'Bearer ' + access;
  try {
    const response = await fetch(origin + '/api/v1' + path, {
      method, credentials: 'omit', headers, signal: signal.signal,
      ...(data !== undefined ? { body: multipart ? data as FormData : JSON.stringify(data) } : {}),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new MobileApiError(response.status, typeof body.code === 'string' ? body.code : undefined);
    }
    return response.status === 204 ? undefined as T : await response.json() as T;
  } finally { clearTimeout(timeout); }
}

export const mobileLogin = (origin: string, input: { email: string; password: string; code?: string }) =>
  request<MobileCredentials>(origin, '/auth/mobile/login', 'POST', input);
export const mobileLogout = (origin: string, refresh: string) =>
  request<void>(origin, '/auth/mobile/logout', 'POST', { token: refresh });

export function mobileApi(origin: string, store: NativeTokenStore, randomId: () => string) {
  let refreshing: Promise<void> | undefined;
  async function refresh(stale: string) {
    if (store.read().credentials.access !== stale) return;
    if (!refreshing) {
      refreshing = (async () => {
        const { credentials, rotationId } = store.read();
        const id = rotationId ?? randomId();
        if (!rotationId) await store.prepareRotation(id, stale);
        if (store.read().credentials.access !== stale) return;
        const next = await request<MobileCredentials>(origin, '/auth/mobile/refresh', 'POST', { token: credentials.refresh, requestId: id });
        await store.replace(next, stale);
      })().finally(() => { refreshing = undefined; });
    }
    return refreshing;
  }

  async function authorized<T>(path: string, method = 'GET', data?: unknown) {
    const { access } = store.read().credentials;
    try { return await request<T>(origin, path, method, data, access); }
    catch (error) {
      if (!(error instanceof MobileApiError) || error.status !== 401 || error.code !== 'SESSION_REQUIRED') throw error;
      await refresh(access);
      return request<T>(origin, path, method, data, store.read().credentials.access);
    }
  }

  const syncPath = (workspace: string) => '/workspaces/' + encodeURIComponent(workspace) + '/sync';
  return {
    account: () => authorized<Account>('/account'),
    workspaces: () => authorized<Workspace[]>('/workspaces'),
    pull: (workspace: string) => authorized<MobileSnapshot>(syncPath(workspace)),
    write: (workspace: string, operation: MobileOperation) =>
      authorized<MobileResult>(syncPath(workspace) + '/transactions', 'POST', operation),
    personal: (workspace: string) => makePersonalApi(authorized, workspace),
    writePersonal: (workspace: string, operation: PersonalOperation) => authorized<PersonalResult>(syncPath(workspace) + '/personal', 'POST', operation),
    receiptMeta: (workspace: string, transaction: string) => authorized<{ mime: string; byteLength: number; updatedAt: string } | null>('/workspaces/' + workspace + '/transactions/' + transaction + '/receipt/meta'),
    receiptUpload: (workspace: string, transaction: string, body: FormData) => authorized('/workspaces/' + workspace + '/transactions/' + transaction + '/receipt', 'POST', body),
    receiptDelete: (workspace: string, transaction: string) => authorized('/workspaces/' + workspace + '/transactions/' + transaction + '/receipt', 'DELETE'),
    receiptSource: async (workspace: string, transaction: string) => {
      await authorized('/workspaces/' + workspace + '/transactions/' + transaction + '/receipt/meta');
      return { uri: origin + '/api/v1/workspaces/' + workspace + '/transactions/' + transaction + '/receipt', headers: { Authorization: 'Bearer ' + store.read().credentials.access } };
    },
    pushStatus: () => authorized<{ available: boolean; registered: boolean }>('/mobile/push'),
    pushRegister: (token: string) => authorized<void>('/mobile/push', 'PUT', { token }),
    pushRemove: () => authorized<void>('/mobile/push', 'DELETE'),
  };
}
