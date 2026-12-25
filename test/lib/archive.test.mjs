import test from 'node:test';
import assert from 'node:assert/strict';
import { unpackArchive } from '../../lib/archive.mjs';

test('添付込みの容量超過時に記録だけを保存する選択肢を案内する', async () => {
  await assert.rejects(unpackArchive({ size: 256 * 1024 * 1024 + 1 }), /256 MiB.*記録だけを保存/);
});
