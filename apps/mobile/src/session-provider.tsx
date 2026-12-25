import NetInfo from '@react-native-community/netinfo';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { MobileApiError, mobileApi, mobileLogin, mobileLogout } from '@tichsan/api-client/mobile';
import type { PersonalOperation, CommandDraft, MobileOperation } from '@tichsan/types';
import { eraseVault, storedMode, Vault } from './vault';
import { privateActivity } from './private-activity';
import { queuePersonal, rebasePersonal } from './personal-sync';
import { syncErrors } from './sync-errors';
import { queued, rebase, synchronize, type OfflineData } from './sync';

const configured = process.env.EXPO_PUBLIC_API_URL;
const origin = configured?.trim().replace(/\/$/, '');
const validOrigin = origin && /^https:\/\/[\w.-]+(?::\d+)?$/i.test(origin)
  ? origin : __DEV__ && origin && /^http:\/\/[\w.-]+(?::\d+)?$/i.test(origin) ? origin : undefined;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

type Phase = 'loading' | 'guest' | 'locked' | 'ready';
type Login = { email: string; password: string; code?: string };
interface MobileState {
  phase: Phase;
  privacyShield: boolean;
  nativeActivity: <T>(work: () => Promise<T>) => Promise<T>;
  profile?: ReturnType<Vault['profile']>;
  data?: OfflineData;
  online: boolean;
  syncing: boolean;
  waiting: boolean;
  needsLogin: boolean;
  message?: string;
  configured: boolean;
  signIn: (input: Login) => Promise<void>;
  unlock: () => Promise<void>;
  reset: () => Promise<void>;
  sync: () => Promise<void>;
  submit: (operation: MobileOperation, replaceRequest?: string) => Promise<void>;
  resolve: (requestId: string, keepLocal: boolean) => Promise<void>;
  submitPersonal: (operation: PersonalOperation) => Promise<void>;
  retryPersonal: (requestId: string) => Promise<void>;
  resolvePersonal: (requestId: string, keepLocal: boolean) => Promise<void>;
  preview: (text: string) => Promise<CommandDraft>;
  receipt: (id: string, action: 'source' | 'delete' | 'upload', file?: FormData) => Promise<unknown>;
  biometrics: (enabled: boolean) => Promise<void>;
  pushStatus: () => Promise<{ available: boolean; registered: boolean }>;
  notifications: (enabled: boolean) => Promise<void>;
}

const State = createContext<MobileState | null>(null);

export function errorLabel(error: unknown) {
  if (error instanceof MobileApiError) {
    const byCode: Record<string, string> = {
      ...syncErrors,
      MFA_REQUIRED: 'Nhập mã xác thực hai lớp.',
      MFA_INVALID: 'Mã xác thực đã dùng hoặc không hợp lệ.',
      EMAIL_UNVERIFIED: 'Xác minh email trước khi đăng nhập.',
      SESSION_REQUIRED: 'Phiên hết hạn. Đăng nhập lại để đồng bộ.',
      FUNDS_INSUFFICIENT: 'Ví không đủ số dư.',
      WALLET_ARCHIVED: 'Ví này đã được lưu trữ.',
      CURRENCY_MISMATCH: 'Hai ví phải dùng cùng tiền tệ.',
    };
    return (error.code && byCode[error.code]) || (error.status === 401 ? 'Thông tin đăng nhập không hợp lệ.' :
      error.status === 429 ? 'Quá nhiều yêu cầu. Hãy thử lại sau.' : 'Máy chủ chưa nhận được thay đổi.');
  }
  return error instanceof Error ? error.message : 'Không thể hoàn tất.';
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const vault = useRef<Vault | null>(null);
  const client = useRef<ReturnType<typeof mobileApi> | null>(null);
  const syncingRef = useRef<Promise<void> | null>(null);
  const net = useRef(true);
  const applying = useRef(false);
  const [phase, setPhase] = useState<Phase>('loading');
  const [profile, setProfile] = useState<MobileState['profile']>();
  const [data, setData] = useState<OfflineData>();
  const [privacyShield, setPrivacyShield] = useState(false);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [message, setMessage] = useState<string>();

  const publish = useCallback((current: Vault) => {
    if (current !== vault.current) return;
    setProfile(current.profile());
    setData(current.offline());
  }, []);

  const run = useCallback(async () => {
    if (syncingRef.current) return syncingRef.current;
    const current = vault.current;
    const api = client.current;
    if (!current || !api || !net.current || applying.current || AppState.currentState === 'background') return;
    setSyncing(true);
    const work = (async () => {
      try {
        await synchronize(current, api, current.profile().workspace.id);
        if (current === vault.current) { setNeedsLogin(false); setMessage(undefined); setWaiting(false); }
      } catch (error) {
        if (current !== vault.current) return;
        if (error instanceof MobileApiError && error.status === 401) {
          setNeedsLogin(true);
          setWaiting(false);
        } else {
          setWaiting(true);
          setMessage('Đồng bộ sẽ thử lại khi kết nối khả dụng.');
        }
      } finally {
        publish(current);
        syncingRef.current = null;
        setSyncing(false);
      }
    })();
    syncingRef.current = work;
    return work;
  }, [publish]);

  const attach = useCallback((current: Vault) => {
    vault.current = current;
    client.current = validOrigin ? mobileApi(validOrigin, current, Crypto.randomUUID) : null;
    setNeedsLogin(false);
    setMessage(undefined);
    setWaiting(false);
    publish(current);
    setPhase('ready');
    void run();
  }, [publish, run]);

  const lock = useCallback(async () => {
    const current = vault.current;
    vault.current = null;
    client.current = null;
    setProfile(undefined);
    setData(undefined);
    setNeedsLogin(false);
    setWaiting(false);
    setMessage(undefined);
    await current?.close();
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const mode = await storedMode();
        if (!active) return;
        if (mode === 'biometric') setPhase('locked');
        else if (mode === 'device') {
          const current = await Vault.open(mode);
          if (active) attach(current);
          else await current.close();
        } else setPhase('guest');
      } catch (error) { if (active) { setPhase('locked'); setMessage(errorLabel(error)); } }
    })();
    const unsubscribe = NetInfo.addEventListener(state => {
      const reachable = state.isConnected !== false && state.isInternetReachable !== false;
      net.current = reachable;
      setOnline(reachable);
      if (reachable) void run();
    });
    const appState = AppState.addEventListener('change', state => {
      if (state === 'background' && vault.current?.mode === 'biometric' && !applying.current) {
        setPhase('locked');
        void lock().catch(() => {});
      } else if (state === 'active') void run();
    });
    const event = Notifications.addNotificationReceivedListener(() => { void run(); });
    const tapped = Notifications.addNotificationResponseReceivedListener(() => { void run(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') void run(); }, 15000);
    return () => { active = false; unsubscribe(); appState.remove(); event.remove(); tapped.remove(); clearInterval(timer); };
  }, [attach, lock, run]);

  async function signIn(input: Login) {
    if (!validOrigin) throw new Error('Thiếu địa chỉ API TichSan.');
    const credentials = await mobileLogin(validOrigin, input);
    const temporary = mobileApi(validOrigin, {
      read: () => ({ credentials }),
      prepareRotation: async () => { throw new Error('Phiên đăng nhập vừa tạo đã hết hạn.'); },
      replace: async () => {},
    }, Crypto.randomUUID);
    try {
      const account = await temporary.account();
      const current = vault.current;
      if (current) {
        if (current.profile().account.id !== account.id) throw new Error('Hãy đăng nhập đúng tài khoản đang lưu trên thiết bị.');
        const previous = current.read().credentials.refresh;
        await current.replace(credentials);
        void mobileLogout(validOrigin, previous).catch(() => {});
        setNeedsLogin(false);
        void run();
      } else {
        const space = (await temporary.workspaces()).find(item => item.kind === 'PERSONAL' && item.role === 'OWNER');
        if (!space) throw new Error('Tài khoản chưa có không gian cá nhân.');
        attach(await Vault.create(account, space, credentials));
      }
    } catch (error) {
      await mobileLogout(validOrigin, credentials.refresh).catch(() => {});
      throw error;
    }
  }

  async function unlock() {
    setMessage(undefined);
    const mode = await storedMode();
    if (!mode) { setPhase('guest'); return; }
    attach(await Vault.open(mode));
  }

  async function reset() {
    const current = vault.current;
    const rotation = current?.read();
    setPhase('loading');
    try {
      await lock();
      await eraseVault();
      setPhase('guest');
    } catch (error) {
      setPhase('locked');
      throw error;
    }
    if (validOrigin && rotation && net.current) void mobileLogout(validOrigin, rotation.credentials.refresh).catch(() => {});
  }

  async function submit(operation: MobileOperation, replaceRequest?: string) {
    const current = vault.current;
    if (!current) return;
    await current.updateOffline(before => {
      const remaining = before.queue.filter(row => row.operation.requestId !== replaceRequest || row.issue?.type !== 'REJECTED');
      if (operation.action !== 'CREATE' && remaining.some(row => row.operation.action !== 'CREATE' &&
        row.operation.transactionId === operation.transactionId)) throw new Error('Giao dịch này đã có thay đổi trong hàng đợi.');
      return { ...before, queue: [...remaining, queued(operation)] };
    });
    publish(current);
    void run();
  }

  async function submitPersonal(operation: PersonalOperation) {
    const current = vault.current;
    if (!current) throw new Error('Mở khóa ứng dụng trước khi lưu.');
    await current.updateOffline(before => {
      const queue = before.personalQueue ?? [];
      const pending = queue.find(row => row.operation.kind === operation.kind &&
        (operation.entityId ? row.operation.entityId === operation.entityId : operation.kind === 'PREFERENCES'));
      if (pending) throw new Error('Mục này đã có thay đổi chờ xử lý trong Đồng bộ.');
      const row = queuePersonal(current.profile().workspace.id, operation);
      const personal = before.snapshot?.personal;
      const template = operation.kind === 'RUN_TEMPLATE' ? personal?.templates.find(item => item.id === operation.entityId) : operation.kind === 'RUN_ROUTINE' ? personal?.routines.find(item => item.id === operation.entityId) : undefined;
      if (template) row.review = { name: template.name, amountMinor: 'remainingRuns' in template && template.remainingRuns === 1 && template.finalAmountMinor ? template.finalAmountMinor : template.amountMinor, currency: template.currency, wallet: before.snapshot?.wallets.find(w => w.id === template.walletId)?.name ?? 'Ví đã chọn' };
      return { ...before, personalQueue: [...queue, row] };
    });
    publish(current); void run();
  }

  async function retryPersonal(requestId: string) {
    const current = vault.current; if (!current) return;
    await current.updateOffline(before => ({ ...before, personalQueue: (before.personalQueue ?? []).map(row => row.operation.requestId === requestId && row.issue?.type === 'REJECTED' ? { ...row, issue: undefined, retryAt: 0 } : row) }));
    publish(current); void run();
  }

  async function resolvePersonal(requestId: string, keepLocal: boolean) {
    const current = vault.current;
    if (!current) return;
    const row = current.offline().personalQueue?.find(item => item.operation.requestId === requestId);
    if (!row?.issue) return;
    const replacement = keepLocal ? rebasePersonal(row, Crypto.randomUUID()) : null;
    if (keepLocal && !replacement) throw new Error('Không thể áp dụng vào bản hiện tại. Giữ bản máy chủ rồi tạo thay đổi mới.');
    await current.updateOffline(before => ({ ...before, personalQueue: [...(before.personalQueue ?? []).filter(item => item.operation.requestId !== requestId), ...(replacement ? [replacement] : [])] }));
    publish(current); void run();
  }

  async function resolve(requestId: string, keepLocal: boolean) {
    const current = vault.current;
    if (!current) return;
    const row = current.offline().queue.find(item => item.operation.requestId === requestId);
    if (!row?.issue) return;
    const replacement = keepLocal ? rebase(row, Crypto.randomUUID()) : null;
    if (keepLocal && !replacement) throw new Error('Giao dịch gốc không còn để áp dụng bản sửa.');
    await current.updateOffline(before => ({
      ...before, queue: [...before.queue.filter(item => item.operation.requestId !== requestId), ...(replacement ? [replacement] : [])],
    }));
    publish(current);
    void run();
  }

  async function biometrics(enabled: boolean) {
    const current = vault.current;
    if (!current) return;
    if (enabled && await LocalAuthentication.getEnrolledLevelAsync() !== LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG) {
      throw new Error('Hãy đăng ký vân tay hoặc khuôn mặt mức bảo mật cao trên thiết bị.');
    }
    applying.current = true;
    try { await current.protect(enabled ? 'biometric' : 'device'); publish(current); }
    finally {
      applying.current = false;
      if (current === vault.current && current.mode === 'biometric' && AppState.currentState === 'background') {
        setPhase('locked');
        await lock();
      }
    }
  }

  const apiForVault = useCallback(() => {
    if (!client.current) throw new Error('Cần một phiên đã mở để thực hiện.');
    return client.current;
  }, []);

  async function preview(text: string) {
    if (!net.current) throw new Error('Kết nối mạng để phân tích câu lệnh. Anh vẫn có thể dùng mẫu hoặc ghi giao dịch khi ngoại tuyến.');
    return apiForVault().personal(vault.current!.profile().workspace.id).preview(text);
  }
  async function receipt(id: string, action: 'source' | 'delete' | 'upload', file?: FormData) {
    if (!net.current) throw new Error('Kết nối mạng để xem hoặc cập nhật ảnh hóa đơn.');
    const api = apiForVault(), workspace = vault.current!.profile().workspace.id;
    if (action === 'source') return api.receiptSource(workspace, id);
    if (action === 'upload') { if (!file) throw new Error('Chọn ảnh trước khi lưu.'); await api.receiptUpload(workspace, id, file); }
    else await api.receiptDelete(workspace, id);
    await run();
  }

  const pushStatus = useCallback(() => apiForVault().pushStatus(), [apiForVault]);

  async function nativeActivity<T>(work: () => Promise<T>): Promise<T> {
    const current = vault.current;
    if (!current) throw new Error('Mở khóa ứng dụng trước khi chọn ảnh.');
    if (current.mode !== 'biometric') return work();
    if (applying.current) throw new Error('Đang xác thực. Hãy thử lại sau.');
    applying.current = true;
    const active = () => AppState.currentState === 'active' ? Promise.resolve(true) : new Promise<boolean>(resolve => {
      const timeout = setTimeout(() => { listener.remove(); resolve(false); }, 5000);
      const listener = AppState.addEventListener('change', state => { if (state === 'active') { clearTimeout(timeout); listener.remove(); resolve(true); } });
    });
    try {
      return await privateActivity({
        shield: setPrivacyShield, active,
        authenticate: async () => {
          const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Mở khóa TichSan để xem ảnh', disableDeviceFallback: true, biometricsSecurityLevel: 'strong' });
          return result.success && await active();
        },
        current: () => current === vault.current && AppState.currentState === 'active',
        lock: async () => { if (current === vault.current) { setPhase('locked'); await lock(); } },
      }, work);
    } finally {
      applying.current = false;
      if (current === vault.current && current.mode === 'biometric' && AppState.currentState === 'background') {
        setPhase('locked'); await lock();
      }
    }
  }

  async function notifications(enabled: boolean) {
    const api = apiForVault();
    if (!enabled) { await api.pushRemove(); return; }
    if (!(await api.pushStatus()).available) throw new Error('Máy chủ chưa bật gửi thông báo đẩy.');
    const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if (typeof projectId !== 'string' || !projectId) throw new Error('Bản cài chưa có mã dự án Expo.');
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('sync', {
      name: 'Đồng bộ TichSan', importance: Notifications.AndroidImportance.DEFAULT,
    });
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') throw new Error('Bạn có thể cấp quyền thông báo trong cài đặt thiết bị.');
    await api.pushRegister((await Notifications.getExpoPushTokenAsync({ projectId })).data);
  }

  return <State.Provider value={{
    phase, profile, data, online, syncing, waiting, needsLogin, message, configured: !!validOrigin, privacyShield, nativeActivity,
    signIn, unlock, reset, sync: run, submit, resolve, submitPersonal, resolvePersonal, retryPersonal, preview, receipt, biometrics, notifications, pushStatus,
  }}>{children}</State.Provider>;
}

export function useMobile() {
  const state = useContext(State);
  if (!state) throw new Error('SessionProvider required');
  return state;
}
