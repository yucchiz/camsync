import assert from 'node:assert/strict';
import test from 'node:test';
import { installDocument } from '../helpers/view-fixture.mjs';
import { createToast } from '../../ui/ui.mjs';

test('別の通知にも削除の取り消し操作を引き継ぎ、明示した操作を優先する', async (t) => {
  const toast = installDocument(t)('toast');
  const timer = t.mock.method(globalThis, 'setTimeout', () => 0);
  let undone = false;
  const undo = { label: '削除を元に戻す', onClick: () => { undone = true; } };
  const showToast = createToast(() => undo);
  showToast('処理しました');
  assert.equal(toast.children.at(-1).textContent, undo.label);
  assert.equal(timer.mock.calls[0].arguments[1], 6000);
  await toast.children.at(-1).click();
  assert.equal(undone, true);
  showToast('保存しました', false, { action: { label: '添付を追加', onClick() {} } });
  assert.equal(toast.children.at(-1).textContent, '添付を追加');
});
