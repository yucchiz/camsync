import { createDuplicatePlan } from '../lib/backup.mjs';
import {
  MAX_MARKDOWN_BYTES,
  parseMarkdownRecord,
  serializeRecordToMarkdown,
} from '../lib/markdown.mjs';
import { addRecord, getAllRecords, getRecord } from '../lib/storage.mjs';
import { formatCompactDateTime } from '../lib/time.mjs';
import {
  bindDialogKeys,
  closeDialog,
  downloadText,
  el,
  firstErrorMessage,
  formatCaughtError,
  openDialog,
  readFileText,
} from '../ui/ui.mjs';

export function createMarkdownView({ flushDeletes, renderHistory, showToast }) {
  let pendingDuplicateRecord = null;

  async function exportMarkdown(id) {
    try {
      const record = await getRecord(id);
      if (!record) throw new Error('Record not found');
      const result = serializeRecordToMarkdown(record);
      if (!result.ok) throw new Error(firstErrorMessage(result, 'Markdownを生成できません'));
      const filename = `camsync_${formatCompactDateTime(new Date(record.timestamp))}.md`;
      downloadText(filename, result.value, 'text/markdown;charset=utf-8');
      showToast('Markdownを出力しました');
    } catch (error) {
      console.error(error);
      showToast(formatCaughtError(error, 'Markdown出力に失敗しました'), true);
    }
  }

  async function importMarkdownFile(file) {
    try {
      await flushDeletes();
      const markdown = await readFileText(file, MAX_MARKDOWN_BYTES);
      const parsed = parseMarkdownRecord(markdown);
      if (!parsed.ok) throw new Error(firstErrorMessage(parsed, 'Markdown形式が不正です'));
      const existing = await getAllRecords();
      const duplicatePlan = createDuplicatePlan([parsed.value], existing, { timestampPrecision: 'minute' });
      if (duplicatePlan.duplicates.length > 0) {
        pendingDuplicateRecord = parsed.value;
        openDialog(el('duplicateDialog'), { initialFocus: el('duplicateCancelBtn'), returnFocus: el('importMarkdownBtn') });
        return;
      }
      await addRecord(parsed.value);
      await renderHistory();
      showToast('記録をインポートしました');
    } catch (error) {
      console.error(error);
      showToast(formatCaughtError(error, 'インポートに失敗しました'), true);
    }
  }

  function closeDuplicateDialog() {
    pendingDuplicateRecord = null;
    closeDialog(el('duplicateDialog'));
  }

  async function forceAddDuplicate() {
    if (!pendingDuplicateRecord) return;
    try {
      await addRecord(pendingDuplicateRecord);
      closeDuplicateDialog();
      await renderHistory();
      showToast('重複する記録を追加しました');
    } catch (error) {
      console.error(error);
      showToast('追加に失敗しました', true);
    }
  }

  el('importMarkdownBtn').addEventListener('click', () => el('importFileInput').click());
  el('importFileInput').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (file) await importMarkdownFile(file);
    event.target.value = '';
  });
  el('duplicateCancelBtn').addEventListener('click', closeDuplicateDialog);
  el('duplicateAddBtn').addEventListener('click', forceAddDuplicate);
  bindDialogKeys(el('duplicateDialog'), closeDuplicateDialog);

  return { exportMarkdown };
}
