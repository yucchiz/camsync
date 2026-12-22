import test from 'node:test';
import assert from 'node:assert/strict';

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
  assert.equal(el('historyBackupStatus').textContent, '最終バックアップ：未実施');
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
