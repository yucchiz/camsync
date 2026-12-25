import test from 'node:test';
import assert from 'node:assert/strict';

import { packArchive } from '../../lib/archive.mjs';
import { createBackup } from '../../lib/backup.mjs';
import { addRecord, getAllRecords, listAllAttachments } from '../../lib/storage.mjs';
import { createFakeIndexedDB } from '../helpers/fake-indexeddb.mjs';
import { createBackupView, formatBackupMib } from '../../views/backup-view.mjs';
import { createMarkdownView } from '../../views/markdown-view.mjs';
import { installDocument } from '../helpers/view-fixture.mjs';

test('バックアップ容量は切り上げず小数第2位まで表示する', () => {
  assert.equal(formatBackupMib(0), '0.00 MiB');
  assert.equal(formatBackupMib(1.239 * 1024 * 1024), '1.23 MiB');
});

test('バックアップ画面は操作を登録し、履歴の容量と保存状態を更新する', async (t) => {
  const el = installDocument(t);
  const view = createBackupView({
    appVersion: '2.10.0',
    localStore: null,
    flushDeletes: async () => {},
    renderHistory: async () => {},
    showToast() {},
  });

  view.updateSummary([]);

  const click = t.mock.method(el('restoreFileInput'), 'click', () => {});
  await el('restoreBackupBtn').click();
  assert.equal(click.mock.callCount(), 1);
  assert.match(el('historyCapacitySummary').textContent, /保存済み：0件/);
  assert.equal(el('historyBackupStatus').textContent, '最後のバックアップ：まだありません');
});

test('Markdown画面は入出力と重複確認の操作を登録する', async (t) => {
  const el = installDocument(t);
  const view = createMarkdownView({
    flushDeletes: async () => {},
    renderHistory: async () => {},
    showToast() {},
  });

  assert.equal(typeof view.exportMarkdown, 'function');
  const click = t.mock.method(el('importFileInput'), 'click', () => {});
  await el('importMarkdownBtn').click();
  assert.equal(click.mock.callCount(), 1);
  await el('duplicateCancelBtn').click();
  assert.equal(el('duplicateDialog').hidden, true);
});

test('添付込みの追加では重複を飛ばして新IDに紐付け、置換では元IDに戻す', async (t) => {
  const el = installDocument(t);
  globalThis.indexedDB = createFakeIndexedDB();
  globalThis.window = { confirm: () => true };
  t.after(() => {
    delete globalThis.indexedDB;
    delete globalThis.window;
  });
  createBackupView({
    appVersion: '2.10.0',
    localStore: null,
    flushDeletes: async () => {},
    renderHistory: async () => {},
    showToast() {},
  });

  const record = {
    timestamp: 1_786_406_445_678, refTime: '12:34:05', camTime: '12:36:05',
    diffSec: 120, direction: 'ahead', displayVal: '+2分0秒', location: '入口',
  };
  await addRecord(record);
  const backup = await createBackup([
    { ...record, id: 10 },
    { ...record, id: 20, location: '裏口' },
  ], { appVersion: '2.10.0' });
  const items = backup.records.map(({ id }) => ({ id, recordId: id, name: id + '.pdf', createdAt: 123 }));
  const archive = await packArchive(backup, items, items.map(({ id }) => ({ id, blob: new Blob(['%PDF-1.4']) })));

  async function restore(button) {
    el('restoreFileInput').files = [archive];
    await el('restoreFileInput').dispatch('change');
    await el(button).click();
    return (await listAllAttachments()).map(({ recordId, name }) => [recordId, name]);
  }

  const added = await restore('restoreMergeBtn');
  const fresh = (await getAllRecords()).find(({ location }) => location === '裏口');
  assert.notEqual(fresh.id, 20);
  assert.deepEqual(added, [[fresh.id, '20.pdf']]);
  assert.deepEqual(await restore('restoreReplaceBtn'), [[10, '10.pdf'], [20, '20.pdf']]);
});
