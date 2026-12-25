import { MAX_BACKUP_BYTES, parseBackup, serializeBackup } from './backup.mjs';
import { ATTACHMENT_LIMITS, prepareAttachment } from './attachment.mjs';

// CS01 + 4バイトのヘッダー長（ビッグエンディアン）+ SHA-256 + JSON + 添付の生バイト列
const MAGIC = 'CS01';
const PREFIX = 40;
const MAX_HEADER = 16 * 1024 * 1024;
const MAX_ARCHIVE = 256 * 1024 * 1024;

function check(condition) {
  if (!condition) throw new Error('添付込みバックアップが破損しているか、形式が正しくありません');
}

function checkSize(size) {
  if (size > MAX_ARCHIVE) throw new Error('写真・PDFを含む場合の上限は256 MiBです。「記録だけを保存」も選べます。');
}

async function digest(blob) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
}

async function inspect(item, blob, counts) {
  const count = counts.get(item.recordId);
  check(count !== undefined && blob instanceof Blob);
  check(typeof item.name === 'string' && Number.isSafeInteger(item.createdAt) && item.createdAt >= 0);
  const file = new File([blob], item.name);
  const result = await prepareAttachment(file, { existingCount: count });
  check(result.ok && result.value.name === item.name);
  counts.set(item.recordId, count + 1);
  return { ...result.value, createdAt: item.createdAt };
}

export async function packArchive(backup, attachments, blobs) {
  if (new Blob([serializeBackup(backup)]).size > MAX_BACKUP_BYTES) throw new Error('記録が10 MiBを超えています');
  const byId = new Map(blobs.map(({ id, blob }) => [id, blob]));
  const counts = new Map(backup.records.map(({ id }) => [id, 0]));
  const files = [];
  const parts = [];
  let size = PREFIX;
  for (const item of attachments) {
    const blob = byId.get(item.id);
    const { name, createdAt } = await inspect(item, blob, counts);
    size += blob.size;
    checkSize(size);
    files.push({ recordId: item.recordId, name, createdAt, size: blob.size, hash: [...await digest(blob)] });
    parts.push(blob);
  }
  const header = new Blob([JSON.stringify({ backup, files })]);
  if (header.size > MAX_HEADER) throw new Error('記録と添付一覧が16 MiBを超えています');
  checkSize(size + header.size);
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.size);
  return new Blob([MAGIC, length, await digest(header), header, ...parts], { type: 'application/octet-stream' });
}

export async function isArchive(file) {
  return await file.slice(0, 4).text() === MAGIC;
}

export async function unpackArchive(file) {
  checkSize(file.size);
  check(file.size >= PREFIX && await isArchive(file));
  const prefix = await file.slice(0, PREFIX).arrayBuffer();
  const length = new DataView(prefix).getUint32(4);
  let offset = PREFIX + length;
  check(length <= MAX_HEADER && offset <= file.size);
  const header = file.slice(PREFIX, offset);
  const expected = new Uint8Array(prefix, 8);
  check((await digest(header)).every((byte, i) => byte === expected[i]));
  const raw = JSON.parse(await header.text());
  check(Object.keys(raw).length === 2 && Array.isArray(raw.files));
  const { records } = await parseBackup(serializeBackup(raw.backup));
  check(raw.files.length <= records.length * ATTACHMENT_LIMITS.maxPerRecord);
  const counts = new Map(records.map(({ id }) => [id, 0]));
  const groups = new Map();
  for (const item of raw.files) {
    check(Object.keys(item).length === 5 && Number.isSafeInteger(item.size) && item.size > 0);
    check(offset + item.size <= file.size && Array.isArray(item.hash) && item.hash.length === 32);
    const blob = file.slice(offset, offset + item.size);
    const attachment = await inspect(item, blob, counts);
    check((await digest(blob)).every((byte, i) => byte === item.hash[i]));
    if (!groups.has(item.recordId)) groups.set(item.recordId, []);
    groups.get(item.recordId).push(attachment);
    offset += item.size;
  }
  check(offset === file.size);
  return { records, groups, fileCount: raw.files.length };
}
