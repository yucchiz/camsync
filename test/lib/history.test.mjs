import test from 'node:test';
import assert from 'node:assert/strict';
import { filterHistory } from '../../lib/history.mjs';

test('履歴の複数語・全半角・添付有無を組み合わせて絞り込む', () => {
  const rows = [{ id: 1, location: 'Ａ棟', notes: '入口' }, { id: 2, location: 'A棟' }];
  const counts = new Map([[2, 1]]);
  assert.deepEqual(filterHistory(rows, counts, 'a棟　入口', false), [rows[0]]);
  assert.deepEqual(filterHistory(rows, counts, 'a棟', true), [rows[1]]);
  assert.deepEqual(filterHistory(rows, counts, '', false), rows);
});
