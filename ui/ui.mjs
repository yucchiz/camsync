export const el = (id) => document.getElementById(id);
export const UNDO_TOAST_MS = 6000;
const TOAST_MS = 3200;
const HISTORY_COUNT_FORMATTER = new Intl.NumberFormat('ja-JP');
// 利用者が対処できる理由を含むストレージエラー。これ以外は操作ごとの汎用メッセージにする。
const USER_FACING_STORAGE_ERRORS = new Set([
  'QUOTA_EXCEEDED',
  'BLOCKED',
  'VERSION_MISMATCH',
  'UNAVAILABLE',
  'ATTACHMENT_LIMIT_REACHED',
  'ATTACHMENT_MISSING',
]);

export function createToast(getUndoAction) {
  let toastTimer = null;

  function hideToast() {
    clearTimeout(toastTimer);
    const toast = el('toast');
    toast.classList.remove('show', 'has-action');
    toast.replaceChildren();
  }

  // action を渡すと、メッセージの横に操作ボタン（例：元に戻す）を表示する。
  function showToast(message, isError = false, { action = null, duration = TOAST_MS, focusAction = false } = {}) {
    const toast = el('toast');
    clearTimeout(toastTimer);
    // 取り消し猶予中の削除があるのに別のトーストで「元に戻す」が消えると、戻す手段がなくなる。
    // 猶予中は後続のトーストにも取り消しボタンを付ける。
    if (!action) {
      action = getUndoAction();
      if (action) duration = Math.max(duration, UNDO_TOAST_MS);
    }
    const text = document.createElement('span');
    text.textContent = message;
    toast.replaceChildren(text);
    let actionButton = null;
    if (action) {
      actionButton = makeButton(action.label, 'toast-action', async () => {
        hideToast();
        await action.onClick();
      });
      toast.append(actionButton);
    }
    toast.classList.toggle('error', isError);
    toast.classList.toggle('has-action', Boolean(action));
    toast.setAttribute('role', isError ? 'alert' : 'status');
    toast.setAttribute('aria-live', isError ? 'assertive' : 'polite');
    toast.classList.add('show');
    toastTimer = setTimeout(hideToast, duration);
    // 操作元の要素が再描画で消えるため、スクリーンリーダー・キーボード利用者が届くようボタンへ移す。
    if (focusAction) actionButton?.focus({ preventScroll: true });
  }

  return showToast;
}

let dialogReturnFocus = null;

// 非表示の祖先（例: 閉じているプレビュー）の中の要素はフォーカスできないため除く。
function focusableElements(container) {
  return [...container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((node) => !node.closest('[hidden]'));
}

function trapFocus(event, container) {
  if (event.key !== 'Tab') return;
  const focusable = focusableElements(container);
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function openDialog(container, { initialFocus, returnFocus }) {
  dialogReturnFocus = returnFocus;
  el('appRoot').inert = true;
  container.hidden = false;
  initialFocus.focus();
}

export function closeDialog(container) {
  container.hidden = true;
  el('appRoot').inert = false;
  dialogReturnFocus?.focus();
  dialogReturnFocus = null;
}

export function bindDialogKeys(dialog, onClose) {
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') onClose();
    else trapFocus(event, dialog);
  });
}

export function makeButton(label, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  if (className) button.className = className;
  button.addEventListener('click', onClick);
  return button;
}

export function formatRecordCount(value) {
  return `${HISTORY_COUNT_FORMATTER.format(value)}件`;
}

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

export function firstErrorMessage(result, fallback) {
  return result?.errors?.[0]?.message || fallback;
}

export function formatCaughtError(error, fallback) {
  const nested = error?.details?.errors?.[0]?.message;
  const message = typeof error?.message === 'string' ? error.message : '';
  if (message && nested && !message.includes(nested)) {
    return `${message}（${nested}）`;
  }
  return message || fallback;
}

export function storageErrorMessage(error, fallback) {
  return USER_FACING_STORAGE_ERRORS.has(error?.code) && error.message ? error.message : fallback;
}

export function hasEmptyInput(ids) {
  return ids.some((id) => el(id).value === '');
}

// 時間差の「時」は3桁まで入るため、桁を切らずに2桁未満だけ0埋めする。
export function readClockInputs(ids, { emptyAsZero = false } = {}) {
  return ids
    .map((id) => {
      const value = el(id).value;
      return (emptyAsZero && value === '' ? '0' : value).padStart(2, '0');
    })
    .join(':');
}

export function bindAutoAdvance(ids, lengths) {
  ids.forEach((id, index) => {
    el(id).addEventListener('input', (event) => {
      const input = event.currentTarget;
      input.value = input.value.replace(/\D/g, '').slice(0, lengths[index]);
      if (input.value.length === lengths[index] && index < ids.length - 1) el(ids[index + 1]).focus();
    });
  });
}

export function downloadBlob(filename, blob, revokeAfterMs = 1000) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs);
}

export function downloadText(filename, text, type) {
  downloadBlob(filename, new Blob([text], { type }));
}

export async function readFileText(file, maxBytes) {
  if (file.size > maxBytes) throw new Error(`ファイルサイズの上限は${Math.round(maxBytes / 1024 / 1024)}MiBです`);
  return file.text();
}

export async function requestPersistentStorage() {
  try {
    const manager = navigator.storage;
    if (typeof manager?.persisted !== 'function' || typeof manager?.persist !== 'function') return;
    if (await manager.persisted()) return;
    await manager.persist();
  } catch (error) {
    console.warn('保存領域の永続化を要求できませんでした', error);
  }
}
