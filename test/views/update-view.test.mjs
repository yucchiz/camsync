import assert from 'node:assert/strict';
import test from 'node:test';
import { requestReleaseNotes } from '../../views/update-view.mjs';

test('Service Workerから受け取った更新内容を表示可能な一覧へ整える', async () => {
  const notes = await requestReleaseNotes({
    postMessage(message, [port]) {
      assert.deepEqual(message, { type: 'GET_RELEASE_NOTES' });
      port.postMessage({ notes: [' 追加機能 ', '', 42] });
      port.close();
    },
  });
  assert.deepEqual(notes, ['追加機能']);
});
