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
  assert.equal(el('historyMatches').textContent, '0件 / 全0件');
  assert.equal((await getAllRecords()).length, 1);
  await history.undoRemoveRecord();
  assert.equal(el('historyMatches').textContent, '1件 / 全1件');
  assert.deepEqual(counts, [1, 0, 1]);
});
