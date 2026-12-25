import { isArchive, packArchive, unpackArchive } from '../lib/archive.mjs';
import {
  MAX_BACKUP_BYTES,
  assessBackupCapacity,
  createBackup,
  createRestorePlan,
  estimateSerializedBackupBytes,
  parseBackup,
  serializeBackup,
} from '../lib/backup.mjs';
import {
  createBackupMeta,
  describeBackupStatus,
  loadBackupMeta,
  saveBackupMeta,
} from '../lib/backup-status.mjs';
import {
  bulkAddRecords,
  clearAllRecords,
  getAllRecords,
  listAllAttachments,
  readArchiveSnapshot,
  replaceAllRecords,
} from '../lib/storage.mjs';
import { formatCompactDateTime } from '../lib/time.mjs';
import {
  bindDialogKeys,
  closeDialog,
  downloadBlob,
  downloadText,
  el,
  formatCaughtError,
  formatRecordCount,
  openDialog,
  readFileText,
} from '../ui/ui.mjs';

const BACKUP_MIB_FORMATTER = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const CAPACITY_STATE_MESSAGES = {
  warning: '上限に近づいています',
  limit: '上限に達しています',
  over: '上限を超えています',
};
const CAPACITY_LEVEL_LABELS = {
  warning: '注意',
  limit: '上限',
  over: '上限超過',
};
const CAPACITY_LEVEL_ACTIONS = {
  warning: '早めにバックアップを作成し、不要な記録を整理してください。',
  limit: 'これ以上増える前にバックアップを作成し、不要な記録を整理してください。',
  over: 'バックアップの作成や復元ができない可能性があります。重要な記録を個別にファイルへ保存してから、不要な記録を整理してください。',
};

export function formatBackupMib(value) {
  const hundredths = Math.floor((value * 100) / 1024 / 1024);
  return `${BACKUP_MIB_FORMATTER.format(hundredths / 100)} MiB`;
}

function capacityReason(label, state) {
  const message = CAPACITY_STATE_MESSAGES[state];
  return message ? `${label}が${message}` : '';
}

function renderHistoryCapacityState(capacity) {
  const warning = el('historyCapacityWarning');
  const reasons = [
    capacityReason('件数', capacity.records.state),
    capacityReason('推定容量', capacity.bytes.state),
  ].filter(Boolean);
  const levelLabel = CAPACITY_LEVEL_LABELS[capacity.level];
  const levelAction = CAPACITY_LEVEL_ACTIONS[capacity.level];

  warning.className = 'history-capacity-warning';
  if (!levelLabel || !levelAction || reasons.length === 0) {
    warning.textContent = '';
    warning.hidden = true;
    return;
  }

  warning.classList.add(`level-${capacity.level}`);
  warning.hidden = false;
  warning.textContent = `${levelLabel}：復元できるバックアップの${reasons.join('。')}。${levelAction}`;
}

export function createBackupView({ appVersion, localStore, flushDeletes, renderHistory, showToast }) {
  let pendingRestore = null;
  let lastHistoryCount = 0;

  function renderBackupStatus(count) {
    const status = describeBackupStatus(loadBackupMeta(localStore), count);
    el('historyBackupStatus').textContent = status.label;
    el('historyBackupNotice').textContent = status.notice;
    el('historyBackupNotice').hidden = !status.needsAttention;
  }

  function updateSummary(records) {
    const count = records.length;
    const formattedCount = formatRecordCount(count);
    lastHistoryCount = count;
    try {
      const backupBytes = estimateSerializedBackupBytes(records, {
        appVersion,
        exportedAt: new Date().toISOString(),
      });
      const capacity = assessBackupCapacity({ recordCount: count, backupBytes });
      el('historyCapacitySummary').textContent = `保存済み：${formattedCount} / ${formatRecordCount(capacity.records.max)} ／ 推定バックアップ容量：${formatBackupMib(backupBytes)} / ${formatBackupMib(capacity.bytes.max)}`;
      renderHistoryCapacityState(capacity);
    } catch (error) {
      console.error('推定バックアップ容量を算出できません', error);
      const capacity = assessBackupCapacity({ recordCount: count, backupBytes: 0 });
      el('historyCapacitySummary').textContent = `保存済み：${formattedCount} / ${formatRecordCount(capacity.records.max)} ／ 推定容量を算出できません`;
      renderHistoryCapacityState(capacity);
    }
    renderBackupStatus(count);
  }

  async function attachmentLossNote() {
    try {
      const count = (await listAllAttachments()).length;
      return count > 0 ? `添付ファイル${count}件もすべて削除されます（復元時は選んだファイルの内容だけが残ります）。\n` : '';
    } catch (error) {
      console.warn('添付ファイルの件数を確認できませんでした', error);
      return '添付ファイルがある場合は、それもすべて削除されます（復元時は選んだファイルの内容だけが残ります）。\n';
    }
  }

  function showProgress(message) {
    const status = el('backupProgressText');
    status.textContent = message;
    openDialog(el('backupProgress'), { initialFocus: status, returnFocus: el('historyMenuBtn') });
  }

  async function backupAllRecords(includeFiles = false) {
    const button = el('backupAllBtn');
    if (button.disabled) return;
    button.disabled = true;
    showProgress('バックアップを作成しています…');
    try {
      await flushDeletes();
      const snapshot = includeFiles ? await readArchiveSnapshot() : { records: await getAllRecords() };
      const { records } = snapshot;
      const backup = await createBackup(records, { appVersion });
      const name = `camsync_backup_${formatCompactDateTime(new Date(), { seconds: true })}`;
      if (includeFiles) {
        const archive = await packArchive(backup, snapshot.attachments, snapshot.blobs);
        downloadBlob(`${name}.camsync`, archive, 30000);
      } else {
        const json = serializeBackup(backup);
        if (new Blob([json]).size > MAX_BACKUP_BYTES) throw new Error('記録が10 MiBを超えています');
        downloadText(`${name}.json`, json, 'application/json;charset=utf-8');
      }
      saveBackupMeta(localStore, createBackupMeta({ backedUpAt: Date.now(), recordCount: records.length }));
      renderBackupStatus(records.length);
      showToast(`${records.length}件のバックアップを保存しました`);
    } catch (error) {
      console.error(error);
      showToast(formatCaughtError(error, 'バックアップに失敗しました'), true);
    } finally {
      closeDialog(el('backupProgress'));
      button.disabled = false;
    }
  }

  async function prepareRestore(file) {
    const button = el('restoreBackupBtn');
    if (button.disabled) return;
    button.disabled = true;
    showProgress('バックアップを確認しています…');
    try {
      const backup = await isArchive(file)
        ? await unpackArchive(file)
        : await parseBackup(await readFileText(file, MAX_BACKUP_BYTES));
      closeDialog(el('backupProgress'));
      pendingRestore = backup;
      el('restoreSummary').textContent = `${backup.records.length}件の記録と添付ファイル${backup.fileCount ?? 0}件を確認しました。追加する場合、同じ記録とその添付ファイルは追加されません。記録を追加するか、現在の記録を置き換えるか選んでください。`;
      openDialog(el('restoreDialog'), { initialFocus: el('restoreCancelBtn'), returnFocus: el('historyMenuBtn') });
    } catch (error) {
      console.error(error);
      closeDialog(el('backupProgress'));
      showToast(formatCaughtError(error, 'バックアップを読み取れません'), true);
    } finally {
      button.disabled = false;
    }
  }

  function closeRestoreDialog() {
    pendingRestore = null;
    closeDialog(el('restoreDialog'));
  }

  const restoreButtons = [el('restoreMergeBtn'), el('restoreReplaceBtn'), el('restoreCancelBtn')];

  function cancelRestore() {
    if (!el('restoreCancelBtn').disabled) closeRestoreDialog();
  }

  async function runRestore(action) {
    if (!pendingRestore || el('restoreMergeBtn').disabled) return;
    for (const button of restoreButtons) button.disabled = true;
    el('restoreProgress').hidden = false;
    try {
      await flushDeletes();
      await action();
    } catch (error) {
      console.error(error);
      showToast(formatCaughtError(error, '復元に失敗しました'), true);
    } finally {
      el('restoreProgress').hidden = true;
      for (const button of restoreButtons) button.disabled = false;
    }
  }

  async function restoreMerge() {
    const existing = await getAllRecords();
    const plan = createRestorePlan(pendingRestore.records, existing, {
      mode: 'merge',
      groups: pendingRestore.groups,
    });
    await bulkAddRecords(plan.records, { files: plan.files });
    closeRestoreDialog();
    await renderHistory();
    showToast(`${plan.records.length}件を追加しました（重複${plan.duplicates.length}件を除く）`);
  }

  async function restoreReplace() {
    const attachmentNote = await attachmentLossNote();
    const backupNote = describeBackupStatus(loadBackupMeta(localStore), lastHistoryCount).confirmNote;
    if (!window.confirm(`現在の記録を削除し、${pendingRestore.records.length}件の記録で置き換えます。\n${attachmentNote}${backupNote}\nよろしいですか？`)) return;
    const plan = createRestorePlan(pendingRestore.records, [], {
      mode: 'replace',
      groups: pendingRestore.groups,
    });
    await replaceAllRecords(plan.records, { files: plan.files });
    closeRestoreDialog();
    await renderHistory();
    showToast(`${plan.records.length}件を復元しました`);
  }

  async function clearAll() {
    await flushDeletes();
    const attachmentNote = await attachmentLossNote();
    const backupNote = describeBackupStatus(loadBackupMeta(localStore), lastHistoryCount).confirmNote;
    if (!window.confirm(`すべての記録を削除しますか？\n${attachmentNote}${backupNote}\nこの操作は取り消せません。`)) return;
    try {
      await clearAllRecords();
      await renderHistory();
      showToast('すべての記録を削除しました');
    } catch (error) {
      console.error(error);
      showToast('記録の削除に失敗しました', true);
    }
  }

  el('backupAllBtn').addEventListener('click', () => backupAllRecords(el('includeAttachments').checked));
  el('restoreBackupBtn').addEventListener('click', () => el('restoreFileInput').click());
  el('restoreFileInput').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (file) await prepareRestore(file);
    event.target.value = '';
  });
  el('clearAllBtn').addEventListener('click', clearAll);
  el('restoreCancelBtn').addEventListener('click', cancelRestore);
  el('restoreMergeBtn').addEventListener('click', () => runRestore(restoreMerge));
  el('restoreReplaceBtn').addEventListener('click', () => runRestore(restoreReplace));
  bindDialogKeys(el('restoreDialog'), cancelRestore);

  return { updateSummary };
}
