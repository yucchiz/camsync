import assert from 'node:assert/strict';
import test from 'node:test';
import { createAttachmentView } from '../../views/attachment-view.mjs';
import { installDocument } from '../helpers/view-fixture.mjs';

test('添付を選択でき、編集終了時に一覧とプレビューを初期化する', async (t) => {
  const el = installDocument(t);
  const view = createAttachmentView({
    getEditingRecordId: () => null,
    renderHistory() {},
    showToast() {},
  });
  const click = t.mock.method(el('attachmentFileInput'), 'click', () => {});
  await el('addAttachmentBtn').click();
  assert.equal(click.mock.callCount(), 1);
  el('attachmentList').append('以前の添付');
  el('attachmentPreviewImage').setAttribute('src', 'blob:preview');
  view.resetAttachmentPanel();
  assert.equal(el('attachmentList').children.length, 0);
  assert.equal(el('attachmentStatus').textContent, '');
  assert.equal(el('attachmentStatus').hidden, true);
  assert.equal(el('attachmentPreviewImage').getAttribute('src'), undefined);
  assert.equal(el('attachmentPreview').hidden, true);
});
