import { formatRecordDateTime } from './time.mjs';

function normalize(value) {
  return value.normalize('NFKC').toLowerCase();
}

export function filterHistory(records, counts, query, attachedOnly) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return records.filter((record) => {
    if (attachedOnly && !counts.get(record.id)) return false;
    if (!terms.length) return true;
    const text = normalize([formatRecordDateTime(record.timestamp), historyMeta(record), record.displayVal].join(' '));
    return terms.every((term) => text.includes(term));
  });
}

export function historyMeta(record) {
  const rows = [];
  if (record.location) rows.push(`設置場所: ${record.location}`);
  if (record.viewDate) rows.push(`閲覧日: ${record.viewDate}`);
  if (record.extractDate) {
    const start = `${record.extractDate}${record.extractStartTime ? ` ${record.extractStartTime}` : ''}`;
    const end = record.extractEndDate || record.extractEndTime
      ? `${record.extractEndDate ? `${record.extractEndDate} ` : ''}${record.extractEndTime || ''}`
      : '';
    rows.push(`抽出: ${start}${end ? `〜${end}` : ''}`);
  }
  if (record.witnessName) rows.push(`立会人: ${record.witnessName}${record.witnessAge ? ` (${record.witnessAge}歳)` : ''}`);
  rows.push(`基準: ${record.refTime}　カメラ: ${record.camTime}`);
  if (record.notes) rows.push(`補足: ${record.notes}`);
  return rows.join('\n');
}
