import assert from 'node:assert/strict';
import test from 'node:test';
import { getAllRecords, listAllAttachments } from '../lib/storage.mjs';
import { createBackup, serializeBackup } from '../lib/backup.mjs';
import { createFakeIndexedDB } from './helpers/fake-indexeddb.mjs';
import { installDocument } from './helpers/view-fixture.mjs';

test('画面を連携して計算・保存・添付・編集・復元できる', async (t) => {
  const el = installDocument(t);
  globalThis.indexedDB = createFakeIndexedDB();
  globalThis.window = new EventTarget();
  t.after(() => {
    delete globalThis.window;
    delete globalThis.indexedDB;
  });
  t.mock.method(globalThis, 'setInterval', () => 0);
  // 通知のタイマーだけを省略し、IndexedDBの非同期処理は実行する。
  const timeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => ms >= 3000 ? 0 : timeout(fn, ms));
  await import('../app.mjs');
  assert.match(el('liveClock').textContent, /^\d\d:\d\d:\d\d$/);
  await el('lockBtn').click();
  const [h, m, s] = el('lockedTime').textContent.split(':');
  el('camH').value = h;
  el('camM').value = m;
  el('camS').value = s;
  await el('calculateBtn').click();
  assert.equal(el('resultDir').textContent, '時刻は正確です');

  el('timeCalcH').value = '00';
  el('timeCalcM').value = '00';
  el('timeCalcS').value = '00';
  el('timeCalcDiffS').value = '1';
  await el('timeCalcSubBtn').click();
  await el('calculateTimeBtn').click();
  assert.equal(el('timeCalcResultTime').textContent, '23:59:59');
  assert.equal(el('resultDir').textContent, '時刻は正確です');
  await el('camH').dispatch('input');
  assert.equal(el('resultDir').textContent, '再計算が必要です');

  await el('calculateBtn').click();
  el('camLocation').value = '入口';
  await el('saveRecordBtn').click();
  const [saved] = await getAllRecords();
  assert.equal(saved.location, '入口');
  const addFiles = el('toast').children.at(-1);
  assert.equal(addFiles.textContent, '添付を追加');
  await addFiles.click();
  assert.equal(el('editLocation').value, '入口');
  el('attachmentFileInput').files = [new File(['%PDF-1.7'], 'test.pdf')];
  await el('attachmentFileInput').dispatch('change');
  assert.equal((await listAllAttachments())[0].recordId, saved.id);
  el('editLocation').value = '裏口';
  await el('editSaveBtn').click();
  const [edited] = await getAllRecords();
  assert.equal(edited.timestamp, saved.timestamp);
  assert.equal(edited.location, '裏口');
  assert.equal(el('editOverlay').hidden, true);

  await el('historyMenuBtn').click();
  assert.equal(el('historyMenu').hidden, false);
  assert.equal(el('appRoot').inert, true);
  await el('backupOptionsBtn').click();
  assert.equal(el('historyMenu').hidden, true);
  assert.equal(el('backupOptions').hidden, false);
  assert.equal(el('includeAttachments').checked, true);
  await el('cancelBackupBtn').click();
  assert.equal(el('appRoot').inert, false);
  await el('historyMenuBtn').click();
  await el('manageRecordsBtn').click();
  assert.equal(el('recordManagement').hidden, false);
  await el('closeManagementBtn').click();
  assert.equal(el('recordManagement').hidden, true);

  const downloads = [];
  document.body = {
    append(anchor) {
      anchor.click = () => downloads.push(anchor.download);
      anchor.remove = () => {};
    },
  };
  for (const includeFiles of [false, true]) {
    await el('historyMenuBtn').click();
    await el('backupOptionsBtn').click();
    assert.equal(el('includeAttachments').checked, true);
    el('includeAttachments').checked = includeFiles;
    await el('backupAllBtn').click();
    assert.equal(el('backupOptions').hidden, true);
    assert.equal(el('appRoot').inert, false);
    assert.match(downloads.at(-1), includeFiles ? /[.]camsync$/ : /[.]json$/);
  }

  const json = serializeBackup(await createBackup([saved], { appVersion: '2.10.0' }));
  el('restoreFileInput').files = [new File([json], 'test.json')];
  await el('restoreFileInput').dispatch('change');
  assert.equal(el('restoreDialog').hidden, false);
  await Promise.all([el('restoreMergeBtn').click(), el('restoreMergeBtn').click()]);
  assert.equal(el('restoreDialog').hidden, true);
  assert.equal(el('historyMatches').textContent, '2件');
  assert.equal((await listAllAttachments()).length, 1);
  el('filterOptions').hidden = true;
  await el('filterBtn').click();
  assert.equal(el('filterOptions').hidden, false);
  el('attachedOnly').checked = true;
  await el('attachedOnly').dispatch('change');
  assert.equal(el('historyMatches').textContent, '1件 / 全2件');
  const openCard = () => el('historyList').children[0].children[0].click();
  await openCard();
  await el('recordDetailExportBtn').click();
  assert.match(downloads.at(-1), /[.]md$/);
  await el('recordDetailEditBtn').click();
  assert.equal(el('recordDetailOverlay').hidden, true);
  assert.equal(el('editLocation').value, '裏口');
  await el('editCancelBtn').click();
  await openCard();
  await el('recordDetailDeleteBtn').click();
  assert.equal(el('historyMatches').textContent, '0件 / 全1件');
  await el('toast').children.at(-1).click();
  assert.equal(el('historyMatches').textContent, '1件 / 全2件');
  assert.equal((await listAllAttachments())[0].recordId, saved.id);
});
