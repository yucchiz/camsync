import { filterHistory, historyMeta } from './lib/history.mjs';
import { formatRecordDateTime } from './lib/time.mjs';

export function createHistoryView({ el, makeButton, formatRecordCount, openEditModal, exportMarkdown, removeRecord }) {
  const query = el('historyQuery');
  const only = el('attachedOnly');
  let records = [];
  let attachmentCounts = new Map();

  function render() {
    const visible = filterHistory(records, attachmentCounts, query.value, only.checked);
    el('historyMatches').textContent = `${formatRecordCount(visible)} / 全${formatRecordCount(records.length)}`;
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
