import assert from 'node:assert/strict';
import test from 'node:test';
import { initTimeCalcView } from '../../views/time-calc-view.mjs';
import { installDocument } from '../helpers/view-fixture.mjs';

test('時間電卓は加算を初期選択し、日を跨ぐ結果を表示する', async (t) => {
  const el = installDocument(t);
  initTimeCalcView({ showToast: assert.fail });
  el('timeCalcH').value = '23';
  el('timeCalcM').value = '59';
  el('timeCalcS').value = '59';
  el('timeCalcDiffS').value = '2';
  await el('calculateTimeBtn').click();
  assert.equal(el('timeCalcAddBtn').getAttribute('aria-pressed'), 'true');
  assert.equal(el('timeCalcResultTime').textContent, '00:00:01');
  assert.equal(el('timeCalcDayNote').textContent, '翌日');
  assert.equal(el('timeCalcResultPanel').hidden, false);
});

test('時間電卓は未入力の基準時刻を通知する', async (t) => {
  const el = installDocument(t);
  const messages = [];
  initTimeCalcView({ showToast: (...args) => messages.push(args) });
  await el('calculateTimeBtn').click();
  assert.deepEqual(messages, [['基準時刻を入力してください', true]]);
});
