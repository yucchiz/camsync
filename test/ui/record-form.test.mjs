import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FORM_FIELD_IDS,
  buildRecordFromForm,
  snapshotFormValues,
} from '../../ui/record-form.mjs';

function fakeValues(values) {
  return (id) => ({ value: values[id] ?? '' });
}

test('作成フォームを正規化した記録へ変換する', () => {
  const el = fakeValues({
    camLocation: '  入口  ',
    viewDate: '2026-12-22',
    extractDate: '2026-12-22',
    extractStartTime: '23:55',
    extractEndDate: '',
    extractEndTime: '00:10',
    witnessName: '  立会人  ',
    witnessAge: '30',
    notes: '  確認済み  ',
  });
  const calculation = { refTime: '12:00:00', camTime: '12:00:05', diffSec: 5 };
  const record = buildRecordFromForm({ mode: 'create', el, calculation, timestamp: 123 });

  assert.equal(record.timestamp, 123);
  assert.equal(record.location, '入口');
  assert.equal(record.witnessName, '立会人');
  assert.equal(record.notes, '確認済み');
  assert.equal(record.extractEndDate, '');
  assert.equal(record.diffSec, 5);
});

test('フォームのスナップショットはフィールド順が安定する', () => {
  const ids = FORM_FIELD_IDS.edit;
  const el = fakeValues(Object.fromEntries(Object.values(ids).map((id, index) => [id, String(index)])));
  assert.equal(snapshotFormValues('edit', el), '["0","1","2","3","4","5","6","7","8"]');
});
