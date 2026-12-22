import { getAllRecords, getRecord, listAllAttachments, listAttachments } from '../lib/storage.mjs';
import { el, formatRecordCount, makeButton, storageErrorMessage, UNDO_TOAST_MS } from '../ui/ui.mjs';
import { filterHistory, historyMeta } from '../lib/history.mjs';
import { formatRecordDateTime } from '../lib/time.mjs';

function createHistoryList({ openEditModal, exportMarkdown, removeRecord }) {
  const query = el('historyQuery');
  const only = el('attachedOnly');
  let records = [];
  let attachmentCounts = new Map();

  function render() {
    const visible = filterHistory(records, attachmentCounts, query.value, only.checked);
    el('historyMatches').textContent = `${formatRecordCount(visible.length)} / 全${formatRecordCount(records.length)}`;
    const fragment = document.createDocumentFragment();
    if (!visible.length) {
      const empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = records.length ? '条件に合う記録はありません' : '記録はまだありません';
      fragment.append(empty);
    }
    for (const record of visible) {
      const article = document.createElement('article');
      article.className = 'history-item';
      const header = document.createElement('div');
      header.className = 'history-header';
      const date = document.createElement('time');
      date.className = 'history-date';
      date.textContent = formatRecordDateTime(record.timestamp) ?? '日時不明';
      const diff = document.createElement('span');
      const direction = ['ahead', 'behind'].includes(record.direction) ? record.direction : 'exact';
      diff.className = `history-diff ${direction}`;
      diff.textContent = record.displayVal || '誤差不明';
      header.append(date, diff);
      const meta = document.createElement('p');
      meta.className = 'history-meta';
      meta.textContent = historyMeta(record);
      const attachmentCount = attachmentCounts.get(record.id) ?? 0;
      const attachmentLine = document.createElement('p');
      attachmentLine.className = 'history-attachments';
      attachmentLine.textContent = `添付ファイル：${formatRecordCount(attachmentCount)}`;
      attachmentLine.hidden = attachmentCount === 0;
      const actions = document.createElement('div');
      actions.className = 'history-actions';
      actions.append(
        makeButton('編集', '', (event) => openEditModal(record.id, event.currentTarget)),
        makeButton('MD出力', '', () => exportMarkdown(record.id)),
        makeButton('削除', 'delete-btn', () => removeRecord(record.id)),
      );
      article.append(header, meta, attachmentLine, actions);
      fragment.append(article);
    }
    el('historyList').replaceChildren(fragment);
  }

  query.addEventListener('input', render);
  only.addEventListener('change', render);
  return (rows, counts) => {
    records = rows;
    attachmentCounts = counts;
    only.disabled = !counts;
    if (!counts) only.checked = false;
    attachmentCounts ??= new Map();
    render();
  };
}

// 一覧の取得に失敗しても履歴は表示する。null は「件数不明」。
async function loadAttachmentSummary() {
  try {
    return await listAllAttachments();
  } catch (error) {
    console.warn('添付ファイルの一覧を取得できませんでした', error);
    return null;
  }
}

function countAttachmentsByRecord(attachments) {
  const counts = new Map();
  for (const item of attachments ?? []) counts.set(item.recordId, (counts.get(item.recordId) ?? 0) + 1);
  return counts;
}

function renderAttachmentNotice(total) {
  const notice = el('historyAttachmentNotice');
  if (total === 0) {
    notice.textContent = '';
    notice.hidden = true;
    return;
  }
  notice.textContent = total === null
    ? '添付ファイルの件数を確認できませんでした。JSONに添付ファイルは含まれません。'
    : `添付 ${formatRecordCount(total)}。写真・PDFも残すには「添付込み保存」を選んでください。`;
  notice.hidden = false;
}

export function createHistoryView({ recordDeleter, updateSummary, showToast, openEditModal, exportMarkdown }) {
  const updateList = createHistoryList({ openEditModal, exportMarkdown, removeRecord });
  let historyRenderGeneration = 0;

  async function renderHistory() {
    const generation = ++historyRenderGeneration;
    try {
      const [allRecords, attachments] = await Promise.all([getAllRecords(), loadAttachmentSummary()]);
      // 待機中に新しい呼び出しが始まっていたら、最新の呼び出しだけがDOMを更新する。
      if (generation !== historyRenderGeneration) return;
      // 取り消し猶予中の記録は、まだ削除していないが履歴には表示しない。
      const records = allRecords.filter((record) => !recordDeleter.isPending(record.id));
      const attachmentCounts = countAttachmentsByRecord(attachments);
      const visibleAttachmentTotal = attachments === null
        ? null
        : records.reduce((sum, record) => sum + (attachmentCounts.get(record.id) ?? 0), 0);
      renderAttachmentNotice(visibleAttachmentTotal);
      updateSummary(records);
      el('clearAllBtn').hidden = records.length === 0;
      updateList(records, attachments === null ? null : attachmentCounts);
    } catch (error) {
      if (generation !== historyRenderGeneration) return;
      console.error(error);
      updateList([], null);
      showToast('履歴の読み込みに失敗しました', true);
    }
  }

  // 削除の確認ダイアログは出さず、直後のトーストから元に戻せるようにする。
  // 取り消し猶予の間はデータベースから消さないため、元に戻すと記録の id も添付もそのまま残る。
  async function removeRecord(id) {
    let attachmentCount = 0;
    try {
      const record = await getRecord(id);
      if (!record) {
        showToast('記録が見つかりません', true);
        await renderHistory();
        return;
      }
      attachmentCount = (await listAttachments(id)).length;
    } catch (error) {
      console.error(error);
      showToast(storageErrorMessage(error, '記録の削除に失敗しました'), true);
      return;
    }
    recordDeleter.schedule(id);
    await renderHistory();
    const suffix = attachmentCount > 0 ? `（添付ファイル${attachmentCount}件を含む）` : '';
    showToast(`記録を削除しました${suffix}`, false, {
      action: { label: '元に戻す', onClick: undoRemoveRecord },
      duration: UNDO_TOAST_MS,
      focusAction: true,
    });
  }

  // 取り消し猶予中の削除をすべて元に戻す（続けて複数件を削除した場合も、まとめて戻す）。
  async function undoRemoveRecord() {
    const restored = recordDeleter.cancelAll();
    if (restored.length === 0) {
      showToast('削除が確定したため元に戻せませんでした', true);
      return;
    }
    await renderHistory();
    showToast(restored.length > 1 ? `${restored.length}件の記録を元に戻しました` : '記録を元に戻しました');
  }

  return { renderHistory, undoRemoveRecord };
}
