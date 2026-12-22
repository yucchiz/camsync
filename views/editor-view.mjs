import { getRecord, updateRecord } from '../lib/storage.mjs';
import { validateRecord } from '../lib/record.mjs';
import { createAttachmentView } from './attachment-view.mjs';
import {
  bindDialogKeys,
  closeDialog,
  el,
  openDialog,
  storageErrorMessage,
} from '../ui/ui.mjs';
import {
  buildRecordFromForm,
  createRecordForm,
  fillEditForm,
  snapshotFormValues,
} from '../ui/record-form.mjs';

export function createEditorView({ showToast, switchScreen, renderHistory, saveState }) {
  let editingRecordId = null;
  let editingBaseResult = null;
  let editSnapshot = null;
  const form = createRecordForm({ showToast });
  const attachments = createAttachmentView({
    getEditingRecordId: () => editingRecordId,
    renderHistory,
    showToast,
  });

  async function openEditModal(id, trigger, { focusAttachments = false } = {}) {
    try {
      const record = await getRecord(id);
      if (!record) throw new Error('Record not found');
      editingRecordId = id;
      editingBaseResult = {
        refTime: record.refTime,
        camTime: record.camTime,
        diffSec: record.diffSec,
        direction: record.direction,
        displayVal: record.displayVal,
      };
      fillEditForm(record);
      editSnapshot = snapshotFormValues('edit');
      form.clearFieldErrors('edit');
      attachments.resetAttachmentPanel();
      openDialog(el('editOverlay'), {
        initialFocus: focusAttachments ? el('addAttachmentBtn') : el('editLocation'),
        returnFocus: trigger,
      });
      await attachments.renderAttachmentList(id);
    } catch (error) {
      console.error(error);
      showToast('記録を読み込めませんでした', true);
    }
  }

  async function openAttachmentsForRecord(id) {
    if (el('appRoot').inert) return;
    switchScreen('history');
    await openEditModal(id, el('tab-history'), { focusAttachments: true });
  }

  function closeEditModal() {
    attachments.resetAttachmentPanel();
    editingRecordId = null;
    editingBaseResult = null;
    editSnapshot = null;
    form.clearFieldErrors('edit');
    closeDialog(el('editOverlay'));
  }

  function requestCloseEditModal() {
    const changed = editSnapshot !== null && snapshotFormValues('edit') !== editSnapshot;
    if (changed && !window.confirm('変更を破棄しますか？')) return;
    closeEditModal();
  }

  async function saveEditedRecord() {
    if (editingRecordId === null || saveState.isSavingRecord) return;
    saveState.isSavingRecord = true;
    try {
      const existing = await getRecord(editingRecordId);
      if (!existing) {
        showToast('記録が見つかりません', true);
        return;
      }
      const draft = buildRecordFromForm({
        mode: 'edit',
        calculation: editingBaseResult,
        timestamp: existing.timestamp,
      });
      const result = validateRecord({ ...draft, id: existing.id }, { allowId: true });
      if (!result.ok) {
        form.reportFormErrors('edit', result.errors);
        return;
      }
      const { id: ignored, ...data } = result.value;
      await updateRecord(editingRecordId, data);
      closeEditModal();
      await renderHistory();
      showToast('記録を更新しました');
    } catch (error) {
      console.error(error);
      showToast(storageErrorMessage(error, '更新に失敗しました'), true);
    } finally {
      saveState.isSavingRecord = false;
    }
  }

  el('editCancelBtn').addEventListener('click', requestCloseEditModal);
  el('editSaveBtn').addEventListener('click', saveEditedRecord);
  el('editOverlay').addEventListener('click', (event) => {
    if (event.target === el('editOverlay')) requestCloseEditModal();
  });
  bindDialogKeys(el('editDialog'), requestCloseEditModal);
  form.bindExtractAssist('edit');
  form.bindFieldErrorClearing('edit');

  return {
    isEditing: () => editingRecordId !== null,
    openAttachmentsForRecord,
    openEditModal,
  };
}
