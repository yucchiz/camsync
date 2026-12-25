import { createBackupView } from './views/backup-view.mjs';
import { initCalculatorView } from './views/calculator-view.mjs';
import { createEditorView } from './views/editor-view.mjs';
import { initHistoryMenu } from './views/history-menu.mjs';
import { createHistoryView } from './views/history-view.mjs';
import { createMarkdownView } from './views/markdown-view.mjs';
import { initTimeCalcView } from './views/time-calc-view.mjs';
import { initUpdateView } from './views/update-view.mjs';
import {
  createToast, el, formatFileSize, formatRecordCount, requestPersistentStorage,
  storageErrorMessage, UNDO_TOAST_MS,
} from './ui/ui.mjs';
import { createDeferredRecordDeleter, getAllRecords, listAllAttachments } from './lib/storage.mjs';
import { describePersistence, formatStorageUsage } from './lib/storage-info.mjs';
import { createKeyboardViewportTracker, resolveVisibleAppHeight } from './lib/viewport.mjs';

const APP_VERSION = '2.12.0';

// 下書き・バックアップ情報は端末内の localStorage にだけ保存する。使えない環境では null。
const localStore = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

let isDirty = false;
let viewportSyncFrame = null;
let keyboardScrollTop = null;
let keyboardWasActive = false;

// 個別削除は取り消し猶予の間は実際には削除せず、猶予が過ぎてから記録と添付をまとめて確定削除する。
// アプリが背面に回るときは猶予を待たずに確定する。確定前に強制終了された場合、記録と添付は残る。
const recordDeleter = createDeferredRecordDeleter({
  delayMs: UNDO_TOAST_MS + 500,
  onCommitError: (id, error) => {
    console.error('記録の削除を確定できませんでした', id, error);
    showToast(storageErrorMessage(error, '記録の削除に失敗しました。記録は残っています'), true);
    renderHistory();
  },
});

// navigator.standalone は iOS だけが持つ。ホーム画面から起動したときに true になる。
const IOS_STANDALONE = navigator.standalone === true;
if (IOS_STANDALONE) document.documentElement.classList.add('ios-standalone');

const viewportTracker = createKeyboardViewportTracker(
  window.visualViewport?.height ?? window.innerHeight,
);

function setDirty(value = true) {
  isDirty = value;
}

function switchScreen(name, { focus = false } = {}) {
  document.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
    const selected = panel.id === `screen-${name}`;
    panel.hidden = !selected;
    panel.classList.toggle('active', selected);
  });
  document.querySelectorAll('[role="tab"]').forEach((tab) => {
    const selected = tab.dataset.screen === name;
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focus) tab.focus();
  });
  if (name === 'history') renderHistory();
  if (name === 'info') refreshStorageCard();
  el('appBody').scrollTop = 0;
}

function handleTabKey(event) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const current = tabs.indexOf(event.currentTarget);
  let next = null;
  if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
  if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = tabs.length - 1;
  if (next === null) return;
  event.preventDefault();
  switchScreen(tabs[next].dataset.screen, { focus: true });
}

async function refreshStorageCard() {
  const manager = navigator.storage;
  let persisted = null;
  let estimate = null;
  try {
    if (typeof manager?.persisted === 'function') persisted = await manager.persisted();
  } catch (error) {
    console.warn('永続化の状態を取得できませんでした', error);
  }
  try {
    if (typeof manager?.estimate === 'function') estimate = await manager.estimate();
  } catch (error) {
    console.warn('使用量の目安を取得できませんでした', error);
  }
  const info = describePersistence(persisted);
  el('storagePersistState').textContent = info.label;
  el('storagePersistDetail').textContent = info.detail;
  el('storageUsage').textContent = formatStorageUsage(estimate);
  el('storageAttachmentUsage').textContent = await describeAttachmentUsage();
}

async function describeAttachmentUsage() {
  try {
    const attachments = (await listAllAttachments()).filter((item) => !recordDeleter.isPending(item.recordId));
    if (attachments.length === 0) return '添付ファイル：なし';
    const total = attachments.reduce((sum, item) => sum + item.size, 0);
    return `添付ファイル：${formatRecordCount(attachments.length)}（合計 ${formatFileSize(total)}）。バックアップ時は「写真・PDFも含めて保存」を選んでください。`;
  } catch (error) {
    console.warn('添付ファイルの使用量を取得できませんでした', error);
    return '添付ファイル：確認できません';
  }
}

function bindDirtyTracking() {
  el('appRoot').querySelectorAll('input, textarea').forEach((input) => {
    if (input.type !== 'file') input.addEventListener('input', () => setDirty());
  });
}

function isKeyboardInput(target) {
  return target instanceof Element && target.matches('input, textarea, select, [contenteditable="true"]');
}

function applyViewportAnchor() {
  viewportSyncFrame = null;
  const viewport = window.visualViewport;
  if (!viewport) return;

  const state = viewportTracker.update({
    height: viewport.height,
    offsetTop: viewport.offsetTop,
  });
  const offsetTop = Math.round(state.offsetTop * 100) / 100;
  const root = document.documentElement;
  const visibleHeight = resolveVisibleAppHeight({
    keyboardActive: state.keyboardActive,
    recoveryOffset: offsetTop,
    viewportHeight: viewport.height,
    viewportScale: viewport.scale,
  });

  // iOS のホーム画面アプリでは visualViewport の高さが短く報告されるため、CSS 側の 100vh に任せる。
  if (visibleHeight !== null && !IOS_STANDALONE) {
    root.style.setProperty('--app-height', `${Math.round(visibleHeight * 100) / 100}px`);
  }
  root.style.setProperty('--visual-viewport-offset-top', `${offsetTop}px`);
  root.classList.toggle('viewport-reanchored', offsetTop > 0);

  if (keyboardWasActive && !state.keyboardActive && keyboardScrollTop !== null) {
    el('appBody').scrollTop = keyboardScrollTop;
    keyboardScrollTop = null;
  }
  keyboardWasActive = state.keyboardActive;

  if (!state.keyboardActive) {
    root.scrollTop = 0;
    document.body.scrollTop = 0;
  }
}

function scheduleViewportAnchor() {
  if (viewportSyncFrame !== null) cancelAnimationFrame(viewportSyncFrame);
  viewportSyncFrame = requestAnimationFrame(applyViewportAnchor);
}

function bindViewportRecovery() {
  const viewport = window.visualViewport;
  if (!viewport) return;

  document.addEventListener('focusin', (event) => {
    if (!isKeyboardInput(event.target)) return;
    if (viewportTracker.focus(viewport.height)) {
      keyboardScrollTop = el('appBody').scrollTop;
    }
    scheduleViewportAnchor();
  });
  document.addEventListener('focusout', (event) => {
    if (!isKeyboardInput(event.target)) return;
    setTimeout(() => {
      if (isKeyboardInput(document.activeElement)) return;
      viewportTracker.blur();
      scheduleViewportAnchor();
      setTimeout(scheduleViewportAnchor, 120);
      setTimeout(scheduleViewportAnchor, 360);
    }, 0);
  });
  viewport.addEventListener('resize', scheduleViewportAnchor);
  viewport.addEventListener('scroll', scheduleViewportAnchor);
  window.addEventListener('resize', scheduleViewportAnchor);
  scheduleViewportAnchor();
}

// 各画面からの変更通知は、初期化後に同じ記録一覧へ反映する。
function renderHistory() {
  return historyView.renderHistory();
}

const showToast = createToast(() => recordDeleter.hasCancellable()
  ? { label: '削除を元に戻す', onClick: historyView.undoRemoveRecord }
  : null);
const flushDeletes = () => recordDeleter.flush();
// 新規保存と編集は同時に実行しない。
const saveState = { isSavingRecord: false };

el('appVersion').textContent = `v${APP_VERSION.replace(/\.0$/, '')}`;
initHistoryMenu();
const { updateSummary } = createBackupView({
  appVersion: APP_VERSION, localStore, flushDeletes, renderHistory, showToast,
});
const { exportMarkdown } = createMarkdownView({ flushDeletes, renderHistory, showToast });
const editor = createEditorView({ showToast, switchScreen, renderHistory, saveState });
const historyView = createHistoryView({
  recordDeleter, updateSummary, showToast, openEditModal: editor.openEditModal, exportMarkdown,
});

document.querySelectorAll('[role="tab"]').forEach((tab) => {
  tab.addEventListener('click', () => switchScreen(tab.dataset.screen));
  tab.addEventListener('keydown', handleTabKey);
});
bindDirtyTracking();
initCalculatorView({
  localStore, showToast, openAttachmentsForRecord: editor.openAttachmentsForRecord, setDirty, saveState,
});
initTimeCalcView({ showToast });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushDeletes();
});
bindViewportRecovery();
initUpdateView({
  appVersion: APP_VERSION, localStore, hasUnsavedChanges: () => isDirty || editor.isEditing(), flushDeletes,
});

// 既に記録がある状態での起動時にも、永続化されていなければ要求する。
getAllRecords()
  .then((records) => { if (records.length > 0) requestPersistentStorage(); })
  .catch((error) => console.warn('記録の有無を確認できませんでした', error));
