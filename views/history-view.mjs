import { getAllRecords, getAttachment, getRecord, listAllAttachments, listAttachments } from '../lib/storage.mjs';
import {
  bindDialogKeys,
  closeDialog,
  el,
  formatFileSize,
  formatRecordCount,
  makeButton,
  openDialog,
  storageErrorMessage,
  UNDO_TOAST_MS,
} from '../ui/ui.mjs';
import { filterHistory } from '../lib/history.mjs';
import { formatRecordDateTime } from '../lib/time.mjs';

function describeDrift(record) {
  const amount = (record.displayVal || '').replace(/^[+−±-]/, '') || '誤差不明';
  if (record.direction === 'ahead') return `${amount} 進み`;
  if (record.direction === 'behind') return `${amount} 遅れ`;
  if (record.direction === 'exact') return '誤差なし';
  return amount;
}

function createHistoryList({ openRecordDetail }) {
  const query = el('historyQuery');
  const only = el('attachedOnly');
  let records = [];
  let attachmentCounts = new Map();

  function render() {
    const visible = filterHistory(records, attachmentCounts, query.value, only.checked);
    const filtering = query.value.trim() !== '' || only.checked;
    el('historyMatches').textContent = filtering
      ? `${formatRecordCount(visible.length)} / 全${formatRecordCount(records.length)}`
      : formatRecordCount(records.length);
    const fragment = document.createDocumentFragment();
    if (!visible.length) {
      const empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = records.length ? '条件に合う記録はありません' : '記録はまだありません';
      fragment.append(empty);
    }
    for (const record of visible) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'history-item';
      card.addEventListener('click', (event) => openRecordDetail(record.id, event.currentTarget));
      const main = document.createElement('span');
      main.className = 'history-card-main';
      const location = document.createElement('span');
      location.className = 'history-location';
      location.textContent = record.location || '場所未入力';
      const date = document.createElement('time');
      date.className = 'history-date';
      date.textContent = formatRecordDateTime(record.timestamp) ?? '日時不明';
      main.append(location, date);
      const end = document.createElement('span');
      end.className = 'history-card-end';
      const diff = document.createElement('span');
      const direction = ['ahead', 'behind'].includes(record.direction) ? record.direction : 'exact';
      diff.className = `history-diff ${direction}`;
      diff.textContent = describeDrift(record);
      const attachmentCount = attachmentCounts.get(record.id) ?? 0;
      const attachmentLine = document.createElement('span');
      attachmentLine.className = 'history-attachments';
      attachmentLine.textContent = `添付 ${formatRecordCount(attachmentCount)}`;
      attachmentLine.hidden = attachmentCount === 0;
      const disclosure = document.createElement('span');
      disclosure.className = 'history-disclosure';
      disclosure.textContent = '›';
      disclosure.setAttribute('aria-hidden', 'true');
      end.append(diff, attachmentLine, disclosure);
      card.append(main, end);
      fragment.append(card);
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

function formatExtractRange(record) {
  if (!record.extractDate) return '';
  const start = `${record.extractDate}${record.extractStartTime ? ` ${record.extractStartTime}` : ''}`;
  const end = record.extractEndDate || record.extractEndTime
    ? `${record.extractEndDate ? `${record.extractEndDate} ` : ''}${record.extractEndTime || ''}`
    : '';
  return `${start}${end ? `〜${end}` : ''}`;
}

function addDetailField(container, label, value) {
  if (!value) return;
  const row = document.createElement('div');
  row.className = 'record-detail-field';
  const term = document.createElement('dt');
  term.className = 'record-detail-label';
  term.textContent = label;
  const description = document.createElement('dd');
  description.className = 'record-detail-value';
  description.textContent = value;
  row.append(term, description);
  container.append(row);
}

function attachmentTypeLabel(mime) {
  if (mime === 'application/pdf') return 'PDF';
  if (mime?.startsWith('image/')) return '画像';
  return '添付ファイル';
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
    ? '添付ファイルの件数を確認できませんでした。写真・PDFも含める場合は、バックアップ作成時に含める内容を確認してください。'
    : `添付 ${formatRecordCount(total)}。バックアップに写真・PDFも含めることができます。`;
  notice.hidden = false;
}

export function createHistoryView({ recordDeleter, updateSummary, showToast, openEditModal, exportMarkdown }) {
  const updateList = createHistoryList({ openRecordDetail });
  let historyRenderGeneration = 0;
  let detailRecordId = null;
  let detailTrigger = null;
  let detailPreviewUrl = null;
  let detailPreviewToken = 0;

  function closeDetailPreview() {
    detailPreviewToken += 1;
    const image = el('recordDetailPreviewImage');
    image.removeAttribute('src');
    image.alt = '';
    image.hidden = false;
    if (detailPreviewUrl) {
      URL.revokeObjectURL(detailPreviewUrl);
      detailPreviewUrl = null;
    }
    el('recordDetailPreviewCaption').textContent = '';
    el('recordDetailPreview').hidden = true;
  }

  function handleDetailPreviewError() {
    if (!detailPreviewUrl) return;
    el('recordDetailPreviewImage').hidden = true;
    el('recordDetailPreviewCaption').textContent = 'この端末では画像を表示できません。「編集」からファイルを保存して確認できます。';
  }

  function closeRecordDetail() {
    closeDetailPreview();
    detailRecordId = null;
    detailTrigger = null;
    el('recordDetailBody').replaceChildren();
    closeDialog(el('recordDetailOverlay'));
  }

  async function previewDetailAttachment(meta) {
    closeDetailPreview();
    const token = detailPreviewToken;
    const expectedRecordId = detailRecordId;
    try {
      const attachment = await getAttachment(meta.id);
      if (detailRecordId !== expectedRecordId || token !== detailPreviewToken) return;
      if (!attachment) {
        showToast('添付ファイルが見つかりません', true);
        return;
      }
      detailPreviewUrl = URL.createObjectURL(attachment.blob);
      const image = el('recordDetailPreviewImage');
      image.alt = `${attachment.name}のプレビュー`;
      image.src = detailPreviewUrl;
      el('recordDetailPreviewCaption').textContent = attachment.name;
      el('recordDetailPreview').hidden = false;
      el('recordDetailPreviewCloseBtn').focus();
    } catch (error) {
      console.error(error);
      showToast(storageErrorMessage(error, '添付ファイルを読み込めませんでした'), true);
    }
  }

  function renderRecordDetail(record, attachments) {
    const summary = document.createElement('section');
    summary.className = 'record-detail-summary';
    const location = document.createElement('h3');
    location.className = 'record-detail-location';
    location.textContent = record.location || '場所未入力';
    const date = document.createElement('time');
    date.className = 'record-detail-date';
    date.textContent = formatRecordDateTime(record.timestamp) ?? '日時不明';
    const diff = document.createElement('p');
    const direction = ['ahead', 'behind'].includes(record.direction) ? record.direction : 'exact';
    diff.className = `record-detail-diff ${direction}`;
    diff.textContent = describeDrift(record);
    summary.append(location, date, diff);

    const fields = document.createElement('dl');
    fields.className = 'record-detail-fields';
    addDetailField(fields, '基準時刻', record.refTime);
    addDetailField(fields, 'カメラ表示時刻', record.camTime);
    addDetailField(fields, '閲覧日', record.viewDate);
    addDetailField(fields, '抽出期間', formatExtractRange(record));
    addDetailField(fields, '立会人', record.witnessName
      ? `${record.witnessName}${record.witnessAge ? `（${record.witnessAge}歳）` : ''}`
      : '');
    addDetailField(fields, '補足', record.notes);

    const detailParts = [summary, fields];
    if (attachments.length > 0) {
      const attachmentSection = document.createElement('section');
      attachmentSection.className = 'record-detail-attachments';
      const attachmentTitle = document.createElement('h3');
      attachmentTitle.textContent = `添付ファイル（${formatRecordCount(attachments.length)}）`;
      const list = document.createElement('ul');
      list.className = 'record-detail-attachment-list';
      for (const meta of attachments) {
        const item = document.createElement('li');
        item.className = 'record-detail-attachment';
        const description = `${meta.name}（${attachmentTypeLabel(meta.mime)}・${formatFileSize(meta.size)}）`;
        if (meta.mime?.startsWith('image/')) {
          const button = makeButton(description, '', () => previewDetailAttachment(meta));
          button.setAttribute('aria-label', `${meta.name}を表示`);
          item.append(button);
        } else {
          item.textContent = description;
        }
        list.append(item);
      }
      attachmentSection.append(attachmentTitle, list);
      detailParts.push(attachmentSection);
    }
    el('recordDetailBody').replaceChildren(...detailParts);
  }

  async function openRecordDetail(id, trigger) {
    try {
      const [record, attachments] = await Promise.all([getRecord(id), listAttachments(id)]);
      if (!record) {
        showToast('記録が見つかりません', true);
        await renderHistory();
        return;
      }
      detailRecordId = id;
      detailTrigger = trigger;
      closeDetailPreview();
      renderRecordDetail(record, attachments);
      openDialog(el('recordDetailOverlay'), {
        initialFocus: el('recordDetailCloseBtn'),
        returnFocus: trigger,
      });
    } catch (error) {
      console.error(error);
      showToast(storageErrorMessage(error, '記録を読み込めませんでした'), true);
    }
  }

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
      showToast('記録の読み込みに失敗しました', true);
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

  el('recordDetailCloseBtn').addEventListener('click', closeRecordDetail);
  el('recordDetailPreviewImage').addEventListener('error', handleDetailPreviewError);
  el('recordDetailPreviewCloseBtn').addEventListener('click', () => {
    closeDetailPreview();
    el('recordDetailCloseBtn').focus();
  });
  el('recordDetailEditBtn').addEventListener('click', async () => {
    if (detailRecordId === null) return;
    const id = detailRecordId;
    const trigger = detailTrigger;
    closeRecordDetail();
    await openEditModal(id, trigger);
  });
  el('recordDetailExportBtn').addEventListener('click', async () => {
    if (detailRecordId !== null) await exportMarkdown(detailRecordId);
  });
  el('recordDetailDeleteBtn').addEventListener('click', async () => {
    if (detailRecordId === null) return;
    const id = detailRecordId;
    closeRecordDetail();
    await removeRecord(id);
  });
  el('recordDetailOverlay').addEventListener('click', (event) => {
    if (event.target === el('recordDetailOverlay')) closeRecordDetail();
  });
  bindDialogKeys(el('recordDetailDialog'), closeRecordDetail);

  return { renderHistory, undoRemoveRecord };
}
