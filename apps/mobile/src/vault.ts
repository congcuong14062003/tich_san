import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
import type { Account, MobileCredentials, Workspace } from '@tichsan/types';
import type { OfflineData, SyncStore } from './sync';

export type VaultMode = 'device' | 'biometric';
interface State {
  account: Account;
  workspace: Workspace;
  credentials: MobileCredentials;
  rotationId?: string;
  offline: OfflineData;
}
const dbName = 'tichsan-mobile.db';
const modeSlot = 'tichsan.vault.mode.v1';
const keySlot = (mode: VaultMode) => 'tichsan.vault.' + mode + '.v1';
const options = (mode: VaultMode) => ({
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  requireAuthentication: mode === 'biometric',
  authenticationPrompt: 'Mở khóa TichSan',
});

export async function storedMode(): Promise<VaultMode | null> {
  const mode = await SecureStore.getItemAsync(modeSlot);
  return mode === 'biometric' || mode === 'device' ? mode : null;
}

async function openDatabase(key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Khóa dữ liệu không hợp lệ.');
  const db = await SQLite.openDatabaseAsync(dbName, { useNewConnection: true });
  try {
    const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
    if (!cipher?.cipher_version) throw new Error('Cần bản cài TichSan hỗ trợ SQLCipher.');
    await db.execAsync(`PRAGMA key = "x'${key}'"; CREATE TABLE IF NOT EXISTS vault (id INTEGER PRIMARY KEY CHECK(id = 1), body TEXT NOT NULL);`);
    return db;
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}

export async function eraseVault() {
  try {
    await SQLite.deleteDatabaseAsync(dbName);
  } catch (error) {
    if (!(error instanceof Error) || !/Database .+ not found/i.test(error.message)) throw error;
  }
  await SecureStore.deleteItemAsync(keySlot('device'), options('device'));
  await SecureStore.deleteItemAsync(keySlot('biometric'), options('biometric'));
  await SecureStore.deleteItemAsync(modeSlot);
}

export class Vault implements SyncStore {
  private tail = Promise.resolve();
  private closed = false;

  private constructor(
    private readonly db: SQLite.SQLiteDatabase,
    private key: string,
    public mode: VaultMode,
    private state: State,
  ) {}

  static async open(mode: VaultMode) {
    const key = await SecureStore.getItemAsync(keySlot(mode), options(mode));
    if (!key) throw new Error('Không mở được khóa trên thiết bị. Hãy thử lại hoặc xóa dữ liệu cục bộ để đăng nhập mới.');
    const db = await openDatabase(key);
    try {
      const row = await db.getFirstAsync<{ body: string }>('SELECT body FROM vault WHERE id = 1');
      if (!row) throw new Error('Phiên đã lưu không còn trên thiết bị.');
      if (mode === 'biometric') await SecureStore.deleteItemAsync(keySlot('device'), options('device'));
      return new Vault(db, key, mode, JSON.parse(row.body) as State);
    } catch (error) {
      await db.closeAsync();
      throw error;
    }
  }

  static async create(account: Account, workspace: Workspace, credentials: MobileCredentials) {
    await eraseVault();
    const bytes = await Crypto.getRandomBytesAsync(32);
    const key = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const db = await openDatabase(key);
    try {
      const state = { account, workspace, credentials, offline: { queue: [] } };
      await db.runAsync('INSERT INTO vault (id, body) VALUES (1, ?)', JSON.stringify(state));
      await SecureStore.setItemAsync(keySlot('device'), key, options('device'));
      await SecureStore.setItemAsync(modeSlot, 'device');
      return new Vault(db, key, 'device', state);
    } catch (error) {
      await db.closeAsync();
      await eraseVault();
      throw error;
    }
  }

  read = () => ({ credentials: this.state.credentials, rotationId: this.state.rotationId });
  offline = () => this.state.offline;
  profile = () => ({ account: this.state.account, workspace: this.state.workspace, mode: this.mode });

  private serial(work: () => Promise<void>) {
    const next = this.tail.then(async () => {
      if (this.closed) throw new Error('Kho dữ liệu đã khóa.');
      await work();
    });
    this.tail = next.catch(() => {});
    return next;
  }

  private alter(change: (state: State) => State) {
    return this.serial(async () => {
      const next = change(this.state);
      await this.db.runAsync('UPDATE vault SET body = ? WHERE id = 1', JSON.stringify(next));
      this.state = next;
    });
  }

  updateOffline = (change: (data: OfflineData) => OfflineData) =>
    this.alter(state => ({ ...state, offline: change(state.offline) }));
  prepareRotation = (rotationId: string, expectedAccess: string) =>
    this.alter(state => state.credentials.access === expectedAccess ? { ...state, rotationId } : state);
  replace = (credentials: MobileCredentials, expectedAccess?: string) =>
    this.alter(state => !expectedAccess || state.credentials.access === expectedAccess ? { ...state, credentials, rotationId: undefined } : state);

  async protect(mode: VaultMode) {
    if (mode === this.mode) return;
    await this.serial(async () => {
      await SecureStore.setItemAsync(keySlot(mode), this.key, options(mode));
      await SecureStore.setItemAsync(modeSlot, mode);
      this.mode = mode;
      await SecureStore.deleteItemAsync(keySlot(mode === 'biometric' ? 'device' : 'biometric'));
    });
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    await this.tail;
    this.key = '';
    await this.db.closeAsync();
  }
}
