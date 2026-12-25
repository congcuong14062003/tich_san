import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { queued, rebase, synchronize } from '../src/sync.ts';

const workspace = randomUUID();
const walletId = randomUUID();
const newMovement = (action = 'CREATE', transactionId) => {
  const requestId = randomUUID();
  return {
    requestId, action, ...(transactionId ? { transactionId } : {}),
    movement: { requestId, kind: 'EXPENSE', amountMinor: '15000', walletId, occurredOn: '2026-12-16' },
  };
};

function disk(initial) {
  let saved = JSON.stringify(initial);
  return () => ({
    offline: () => JSON.parse(saved),
    updateOffline: async change => { saved = JSON.stringify(change(JSON.parse(saved))); },
  });
}

test('Persists the offline queue, reuses the original key and saves the newest snapshot', async () => {
  const operation = newMovement();
  const open = disk({ queue: [] });
  await open().updateOffline(before => ({ ...before, queue: [queued(operation)] }));
  let time = 10;
  let attempts = 0;
  const written = new Set();
  const api = {
    async write(id, draft) {
      assert.equal(id, workspace);
      assert.deepEqual(draft, operation);
      attempts++;
      written.add(draft.requestId);
      if (attempts === 1) throw new Error('response lost');
      return { status: 'APPLIED', transactionId: randomUUID() };
    },
    async pull(id) { return { workspaceId: id, syncedAt: String(time), history: { items: [...written] } }; },
  };
  await assert.rejects(synchronize(open(), api, workspace, () => time), /response lost/);
  assert.equal(open().offline().queue[0].retryAt, 2010);
  time = 2009;
  await synchronize(open(), api, workspace, () => time);
  assert.equal(attempts, 1);
  time = 2010;
  await synchronize(open(), api, workspace, () => time);
  assert.equal(attempts, 2);
  assert.deepEqual(open().offline(), {
    queue: [], snapshot: { workspaceId: workspace, syncedAt: '2010', history: { items: [operation.requestId] } },
  });
});

test('Keeps a conflict across restarts until the user rebases or discards it', async () => {
  const operation = newMovement('UPDATE', randomUUID());
  const latest = { id: randomUUID(), amountMinor: '12000' };
  const open = disk({ queue: [queued(operation)] });
  let writes = 0;
  const api = {
    async write(id, draft) {
      assert.equal(id, workspace);
      writes++;
      if (draft.transactionId === operation.transactionId) return { status: 'CONFLICT', current: latest };
      assert.equal(draft.transactionId, latest.id);
      assert.equal(draft.movement.amountMinor, operation.movement.amountMinor);
      assert.equal(draft.requestId, draft.movement.requestId);
      assert.notEqual(draft.requestId, operation.requestId);
      return { status: 'APPLIED', transactionId: randomUUID() };
    },
    async pull(id) { return { workspaceId: id }; },
  };
  await synchronize(open(), api, workspace);
  await synchronize(open(), api, workspace);
  assert.equal(writes, 1);
  const conflicted = open().offline().queue[0];
  assert.deepEqual(conflicted.issue, { type: 'CONFLICT', current: latest });
  assert.equal(rebase({ ...conflicted, issue: { type: 'CONFLICT', current: null } }, randomUUID()), null);
  await open().updateOffline(data => ({ ...data, queue: [rebase(conflicted, randomUUID())] }));
  await synchronize(open(), api, workspace);
  assert.equal(writes, 2);
  assert.deepEqual(open().offline().queue, []);
});

test('Preserves queued data on an expired session and rejects a snapshot from another workspace', async () => {
  const queuedOperation = queued(newMovement());
  const snapshot = { workspaceId: workspace };
  const open = disk({ queue: [queuedOperation], snapshot });
  const expired = Object.assign(new Error('expired'), { status: 401 });
  await assert.rejects(synchronize(open(), {
    write: async () => { throw expired; },
    pull: async () => { assert.fail('pull must wait for reauthentication'); },
  }, workspace), expired);
  await assert.rejects(synchronize(open(), {
    write: async () => { throw Object.assign(new Error('not enough funds'), { status: 409, code: 'FUNDS_INSUFFICIENT' }); },
    pull: async () => ({ workspaceId: randomUUID() }),
  }, workspace), /Unexpected snapshot workspace/);
  assert.deepEqual(open().offline(), { snapshot, queue: [{
    ...queuedOperation, issue: { type: 'REJECTED', code: 'FUNDS_INSUFFICIENT' },
  }] });
});
