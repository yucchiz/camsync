import assert from 'node:assert/strict';
import test from 'node:test';
import { installDocument } from '../helpers/view-fixture.mjs';
import { createHistoryView } from '../../views/history-view.mjs';
import { addRecord, createDeferredRecordDeleter, getAllRecords } from '../../lib/storage.mjs';
import { createFakeIndexedDB } from '../helpers/fake-indexeddb.mjs';

test('削除猶予中の記録は一覧と容量計算から外れ、取り消すと再表示される', async (t) => {
  globalThis.indexedDB = createFakeIndexedDB();
  const el = installDocument(t);
  const recordDeleter = createDeferredRecordDeleter({ delayMs: 6000 });
  t.after(() => {
    recordDeleter.cancelAll();
    delete globalThis.indexedDB;
  });
  const id = await addRecord({ timestamp: 1700000000000, location: '入口' });
  const counts = [];
  const history = createHistoryView({
    recordDeleter, updateSummary: (rows) => counts.push(rows.length), showToast() {},
  });
  await history.renderHistory();
  el('historyQuery').value = '屋上';
  await el('historyQuery').dispatch('input');
  assert.equal(el('historyMatches').textContent, '0件 / 全1件');
  el('historyQuery').value = '';
  recordDeleter.schedule(id);
  await history.renderHistory();
  assert.equal(el('historyMatches').textContent, '0件');
  assert.equal((await getAllRecords()).length, 1);
  await history.undoRemoveRecord();
  assert.equal(el('historyMatches').textContent, '1件');
  assert.deepEqual(counts, [1, 0, 1]);
});

test('記録一覧は場所と誤差を優先し、カードから読み取り専用の詳細を開く', async (t) => {
  globalThis.indexedDB = createFakeIndexedDB();
  const el = installDocument(t);
  const recordDeleter = createDeferredRecordDeleter({ delayMs: 6000 });
  t.after(() => {
    recordDeleter.cancelAll();
    delete globalThis.indexedDB;
  });
  await addRecord({
    timestamp: 1700000000000,
    refTime: '10:00:00',
    camTime: '10:00:15',
    diffSec: 15,
    direction: 'ahead',
    displayVal: '+15秒',
    location: '北口',
    viewDate: '2023-11-14',
    extractDate: '',
    extractStartTime: '',
    extractEndDate: '',
    extractEndTime: '',
    witnessName: '山田',
    witnessAge: '',
    notes: '入口を確認',
  });
  const history = createHistoryView({
    recordDeleter,
    updateSummary() {},
    showToast() {},
    openEditModal() {},
    exportMarkdown() {},
  });

  await history.renderHistory();
  const card = el('historyList').children[0].children[0];
  assert.equal(card.className, 'history-item');
  assert.equal(card.getAttribute('aria-label'), undefined);
  assert.equal(card.children[0].children[0].textContent, '北口');
  assert.equal(card.children[1].children[0].textContent, '15秒 進み');

  await card.dispatch('click');
  assert.equal(el('recordDetailOverlay').hidden, false);
  assert.equal(el('recordDetailBody').children.length, 2);
  assert.equal(el('recordDetailBody').children[0].children[0].textContent, '北口');
  const detailRows = el('recordDetailBody').children[1].children;
  const details = new Map(detailRows.map((row) => [row.children[0].textContent, row.children[1].textContent]));
  assert.equal(details.get('閲覧日'), '2023-11-14');
  assert.equal(details.get('立会人'), '山田');
  assert.equal(details.get('補足'), '入口を確認');
});
