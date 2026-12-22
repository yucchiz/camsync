import {
  addAttachment,
  deleteAttachment,
  getAttachment,
  listAttachments,
} from '../lib/storage.mjs';
import {
  ATTACHMENT_LIMITS,
  normalizeAttachmentFileName,
  prepareAttachment,
} from '../lib/attachment.mjs';
import {
  downloadBlob,
  el,
  firstErrorMessage,
  formatFileSize,
  makeButton,
  requestPersistentStorage,
  storageErrorMessage,
} from '../ui/ui.mjs';

const ATTACHMENT_TYPE_LABELS = Object.freeze({
  'image/jpeg': 'JPEG画像',
  'image/png': 'PNG画像',
  'image/webp': 'WebP画像',
  'image/heic': 'HEIC画像',
  'image/heif': 'HEIF画像',
  'application/pdf': 'PDF',
});

// 添付の保存は大きなファイルもあるため、URLの解放を少し長めに待つ。
const ATTACHMENT_DOWNLOAD_URL_TTL_MS = 30000;

export function createAttachmentView({ getEditingRecordId, renderHistory, showToast }) {
  let renderGeneration = 0;
  let uploadInProgress = false;
  let previewUrl = null;
  let previewName = '';
  let previewToken = 0;
  // 共有シートはユーザー操作の直後にしか開けないため、準備済みファイルを次のタップ用に持つ。
  let preparedShare = null;
  let fileShareSupported = null;

  function showAttachmentStatus(message, isError = false) {
    const status = el('attachmentStatus');
    status.textContent = message;
    status.classList.toggle('error', isError);
    status.hidden = message === '';
  }

  function closeAttachmentPreview() {
    previewToken += 1;
    const image = el('attachmentPreviewImage');
    image.removeAttribute('src');
    image.alt = '';
    image.hidden = false;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    previewName = '';
    el('attachmentPreviewCaption').textContent = '';
    el('attachmentPreview').hidden = true;
  }

  function resetAttachmentPanel() {
    renderGeneration += 1;
    closeAttachmentPreview();
    preparedShare = null;
    el('attachmentList').replaceChildren();
    showAttachmentStatus('');
  }

  function handlePreviewImageError() {
    if (!previewUrl) return;
    el('attachmentPreviewImage').hidden = true;
    el('attachmentPreviewCaption').textContent = `${previewName}：この端末では画像を表示できません。「保存」または「共有」で取り出して確認してください。`;
  }

  function supportsFileShare() {
    if (fileShareSupported === null) {
      try {
        fileShareSupported = typeof navigator.share === 'function'
          && typeof navigator.canShare === 'function'
          && navigator.canShare({ files: [new File(['%PDF-'], 'camsync.pdf', { type: 'application/pdf' })] });
      } catch {
        fileShareSupported = false;
      }
    }
    return fileShareSupported;
  }

  // disabled にするとフォーカスが外れて Esc が効かなくなるため、aria-disabled で無効を伝える。
  function updateAddAttachmentButton(count) {
    const button = el('addAttachmentBtn');
    const full = count !== null && count >= ATTACHMENT_LIMITS.maxPerRecord;
    button.setAttribute('aria-disabled', String(uploadInProgress || full));
    button.textContent = uploadInProgress
      ? '添付を保存しています…'
      : full ? `添付は上限（${ATTACHMENT_LIMITS.maxPerRecord}件）に達しています` : '写真・PDFを添付';
  }

  function makeAttachmentButton(label, accessibleLabel, className, onClick) {
    const button = makeButton(label, className, onClick);
    button.setAttribute('aria-label', accessibleLabel);
    return button;
  }

  async function loadAttachmentForAction(meta) {
    const recordId = getEditingRecordId();
    const attachment = await getAttachment(meta.id);
    if (getEditingRecordId() !== recordId) return null;
    if (!attachment) {
      showAttachmentStatus(`「${meta.name}」が見つかりません。一覧を更新しました。`, true);
      await renderAttachmentList(recordId);
      return null;
    }
    return attachment;
  }

  async function previewAttachment(meta) {
    closeAttachmentPreview();
    const token = previewToken;
    try {
      const attachment = await loadAttachmentForAction(meta);
      if (!attachment || token !== previewToken) return;
      previewUrl = URL.createObjectURL(attachment.blob);
      previewName = attachment.name;
      const image = el('attachmentPreviewImage');
      image.alt = `${attachment.name}のプレビュー`;
      image.src = previewUrl;
      el('attachmentPreviewCaption').textContent = attachment.name;
      el('attachmentPreview').hidden = false;
      el('attachmentPreviewCloseBtn').focus();
    } catch (error) {
      console.error(error);
      showAttachmentStatus(storageErrorMessage(error, '添付ファイルを読み込めませんでした'), true);
    }
  }

  async function saveAttachmentToDevice(meta) {
    try {
      const attachment = await loadAttachmentForAction(meta);
      if (!attachment) return;
      downloadBlob(attachment.name, attachment.blob, ATTACHMENT_DOWNLOAD_URL_TTL_MS);
      showToast(`「${attachment.name}」を保存しました`);
    } catch (error) {
      console.error(error);
      showToast(storageErrorMessage(error, '添付ファイルを保存できませんでした'), true);
    }
  }

  async function shareAttachment(meta) {
    let file = preparedShare?.id === meta.id ? preparedShare.file : null;
    try {
      if (!file) {
        const attachment = await loadAttachmentForAction(meta);
        if (!attachment) return;
        file = new File([attachment.blob], attachment.name, { type: attachment.mime });
      }
      await navigator.share({ files: [file], title: file.name });
      preparedShare = null;
    } catch (error) {
      if (error?.name === 'AbortError') return;
      if (error?.name === 'NotAllowedError' && file) {
        preparedShare = { id: meta.id, file };
        showAttachmentStatus(`「${meta.name}」の準備ができました。もう一度「共有」を押してください。`);
        return;
      }
      console.error(error);
      showToast(storageErrorMessage(error, '添付ファイルを共有できませんでした。「保存」をお試しください'), true);
    }
  }

  async function removeAttachment(meta) {
    const recordId = getEditingRecordId();
    if (!window.confirm(`添付ファイル「${meta.name}」を削除しますか？\nこの操作は取り消せません。`)) return;
    try {
      await deleteAttachment(meta.id);
      if (preparedShare?.id === meta.id) preparedShare = null;
      showAttachmentStatus(`「${meta.name}」を削除しました。`);
    } catch (error) {
      console.error(error);
      showAttachmentStatus(storageErrorMessage(error, '添付ファイルを削除できませんでした'), true);
    }
    if (getEditingRecordId() === recordId) {
      await renderAttachmentList(recordId);
      el('addAttachmentBtn').focus();
    }
    renderHistory();
  }

  function renderAttachmentItem(meta) {
    const item = document.createElement('li');
    item.className = 'attachment-item';
    const name = document.createElement('p');
    name.className = 'attachment-name';
    name.textContent = meta.name;
    const info = document.createElement('p');
    info.className = 'attachment-info';
    info.textContent = `${ATTACHMENT_TYPE_LABELS[meta.mime] ?? '不明な種類'}・${formatFileSize(meta.size)}`;
    const actions = document.createElement('div');
    actions.className = 'attachment-actions';
    if (meta.mime.startsWith('image/')) {
      actions.append(makeAttachmentButton('プレビュー', `${meta.name}をプレビュー`, '', () => previewAttachment(meta)));
    }
    actions.append(makeAttachmentButton('保存', `${meta.name}を端末に保存`, '', () => saveAttachmentToDevice(meta)));
    if (supportsFileShare()) {
      actions.append(makeAttachmentButton('共有', `${meta.name}を共有`, '', () => shareAttachment(meta)));
    }
    actions.append(makeAttachmentButton('削除', `${meta.name}を削除`, 'delete-btn', () => removeAttachment(meta)));
    item.append(name, info, actions);
    return item;
  }

  async function renderAttachmentList(recordId) {
    const generation = ++renderGeneration;
    closeAttachmentPreview();
    let attachments;
    try {
      attachments = await listAttachments(recordId);
    } catch (error) {
      if (generation !== renderGeneration) return;
      console.error(error);
      el('attachmentList').replaceChildren();
      updateAddAttachmentButton(null);
      showAttachmentStatus(storageErrorMessage(error, '添付ファイルの一覧を読み込めませんでした'), true);
      return;
    }
    if (generation !== renderGeneration || getEditingRecordId() !== recordId) return;
    const fragment = document.createDocumentFragment();
    if (attachments.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'attachment-empty';
      empty.textContent = '添付ファイルはありません';
      fragment.append(empty);
    }
    attachments.forEach((meta) => fragment.append(renderAttachmentItem(meta)));
    el('attachmentList').replaceChildren(fragment);
    updateAddAttachmentButton(attachments.length);
  }

  function attachmentFileLabel(file) {
    return normalizeAttachmentFileName(file?.name, null);
  }

  function describeAttachResult(added, failures) {
    const lines = [added > 0 ? `${added}件を添付しました。` : '添付ファイルを追加できませんでした。'];
    if (failures.length > 0) {
      lines.push(`追加できなかったファイル（${failures.length}件）：`);
      failures.forEach(({ file, message }) => lines.push(`・${attachmentFileLabel(file)}：${message}`));
    }
    return lines.join('\n');
  }

  async function attachSelectedFiles(files) {
    const recordId = getEditingRecordId();
    if (recordId === null || files.length === 0 || uploadInProgress) return;
    uploadInProgress = true;
    updateAddAttachmentButton(null);
    showAttachmentStatus(`${files.length}件のファイルを確認しています…`);
    let added = 0;
    const failures = [];
    try {
      let existingCount = (await listAttachments(recordId)).length;
      for (const [index, file] of files.entries()) {
        const prepared = await prepareAttachment(file, { existingCount });
        if (!prepared.ok) {
          failures.push({ file, message: firstErrorMessage(prepared, '添付できないファイルです') });
          continue;
        }
        try {
          await addAttachment(recordId, prepared.value);
          existingCount += 1;
          added += 1;
        } catch (error) {
          console.error(error);
          failures.push({ file, message: storageErrorMessage(error, '保存できませんでした') });
          if (error?.code !== 'ATTACHMENT_LIMIT_REACHED') {
            files.slice(index + 1).forEach((rest) => failures.push({ file: rest, message: '前のファイルを保存できなかったため中止しました' }));
            break;
          }
        }
      }
    } catch (error) {
      console.error(error);
      failures.push(...files.slice(added + failures.length).map((file) => ({
        file,
        message: storageErrorMessage(error, '添付ファイルの一覧を読み込めませんでした'),
      })));
    } finally {
      uploadInProgress = false;
    }
    const message = describeAttachResult(added, failures);
    if (getEditingRecordId() === recordId) showAttachmentStatus(message, failures.length > 0);
    // 保存中に別の記録を開いた場合は、現在の記録を再描画する。
    const currentRecordId = getEditingRecordId();
    if (currentRecordId !== null) await renderAttachmentList(currentRecordId);
    showToast(
      failures.length === 0 ? `${added}件を添付しました` : `${added}件を添付、${failures.length}件は追加できませんでした`,
      failures.length > 0,
    );
    if (added > 0) requestPersistentStorage();
    renderHistory();
  }

  function bindEvents() {
    el('addAttachmentBtn').addEventListener('click', (event) => {
      if (event.currentTarget.getAttribute('aria-disabled') === 'true') return;
      el('attachmentFileInput').click();
    });
    el('attachmentFileInput').addEventListener('change', async (event) => {
      const files = [...event.target.files];
      event.target.value = '';
      await attachSelectedFiles(files);
    });
    el('attachmentPreviewCloseBtn').addEventListener('click', () => {
      closeAttachmentPreview();
      el('addAttachmentBtn').focus();
    });
    el('attachmentPreviewImage').addEventListener('error', handlePreviewImageError);
  }

  bindEvents();
  return {
    resetAttachmentPanel,
    renderAttachmentList,
  };
}
