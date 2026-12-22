import assert from 'node:assert/strict';
import test from 'node:test';

import {
  collectModuleGraph,
  dependencyViolations,
  findCycles,
  importedModulePaths,
} from './helpers/module-graph.mjs';

test('副作用import・複数行import・再exportを抽出する', () => {
  const rootUrl = new URL('https://example.test/camsync/');
  const source = `
import './setup.mjs';
import {
  openDialog,
  closeDialog,
} from '../ui/ui.mjs';
export {
  parseBackup,
} from '../lib/backup.mjs';
`;
  assert.deepEqual(importedModulePaths(source, 'views/editor-view.mjs', rootUrl), [
    'views/setup.mjs',
    'ui/ui.mjs',
    'lib/backup.mjs',
  ]);
});

test('本番モジュールの依存方向を守り、循環参照を作らない', async () => {
  const graph = await collectModuleGraph('app.mjs');
  assert.deepEqual(dependencyViolations(graph), []);
  assert.deepEqual(findCycles(graph), []);
});

test('UIから画面への逆依存を検出する', () => {
  const graph = new Map([
    ['ui/dialog.mjs', ['views/editor-view.mjs']],
    ['views/editor-view.mjs', []],
  ]);
  assert.deepEqual(dependencyViolations(graph), [
    'ui/dialog.mjs -> views/editor-view.mjs: ui から views への依存は禁止です',
  ]);
});

test('循環参照の経路を検出する', () => {
  const graph = new Map([
    ['views/editor-view.mjs', ['ui/record-form.mjs']],
    ['ui/record-form.mjs', ['lib/record.mjs']],
    ['lib/record.mjs', ['views/editor-view.mjs']],
  ]);
  assert.deepEqual(findCycles(graph), [[
    'views/editor-view.mjs',
    'ui/record-form.mjs',
    'lib/record.mjs',
    'views/editor-view.mjs',
  ]]);
});
