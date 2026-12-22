import { el } from '../ui/ui.mjs';
import { normalizeReleaseNotes } from '../lib/release-notes.mjs';
import { readItem, writeItem } from '../lib/safe-storage.mjs';

const LAST_SEEN_VERSION_KEY = 'camsync.lastSeenVersion.v1';

// Service Worker に、その版の更新内容を問い合わせる。応答がなければ空の一覧として扱う。
export function requestReleaseNotes(worker) {
  return new Promise((resolve) => {
    if (!worker || typeof MessageChannel !== 'function') {
      resolve([]);
      return;
    }
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve([]), 2000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(normalizeReleaseNotes(event.data?.notes));
    };
    try {
      worker.postMessage({ type: 'GET_RELEASE_NOTES' }, [channel.port2]);
    } catch (error) {
      clearTimeout(timer);
      console.warn('更新内容を取得できませんでした', error);
      resolve([]);
    }
  });
}

function renderReleaseNotes(list, notes) {
  list.replaceChildren(...notes.map((note) => {
    const item = document.createElement('li');
    item.textContent = note;
    return item;
  }));
  list.hidden = notes.length === 0;
}

export function initUpdateView({ appVersion, localStore, hasUnsavedChanges, flushDeletes }) {
  let waitingWorker = null;

  function showUpdate(worker) {
    waitingWorker = worker;
    el('updateBanner').hidden = false;
    // 更新内容は、待機中の新しい Service Worker が持っている。
    requestReleaseNotes(worker).then((notes) => {
      if (waitingWorker === worker) renderReleaseNotes(el('updateNotes'), notes);
    });
  }

  // 更新直後の最初の起動で、何が変わったかを一度だけ知らせる。
  async function showUpdatedNoticeOnce() {
    const previous = readItem(localStore, LAST_SEEN_VERSION_KEY);
    writeItem(localStore, LAST_SEEN_VERSION_KEY, appVersion);
    const controller = navigator.serviceWorker?.controller;
    // 初回インストール（制御中の Service Worker がまだ無い）では出さない。
    if (previous === appVersion || !controller) return;
    const notes = await requestReleaseNotes(controller);
    if (notes.length === 0) return;
    el('updatedNoticeTitle').textContent = `v${appVersion.replace(/\.0$/, '')} に更新しました。`;
    renderReleaseNotes(el('updatedNotes'), notes);
    el('updatedNotice').hidden = false;
  }

  function installServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').then((registration) => {
      if (registration.waiting) showUpdate(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(worker);
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(console.warn);
      });
    }).catch((error) => console.warn('Service worker registration failed:', error));
  }

  async function applyUpdate() {
    if (!waitingWorker) return;
    if (hasUnsavedChanges() && !window.confirm('未保存の入力があります。更新すると入力内容は失われます。更新しますか？')) return;
    // 取り消し猶予中の削除は、再読み込みで取り残さないよう確定してから更新する。
    await flushDeletes();
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  }

  el('updateLaterBtn').addEventListener('click', () => { el('updateBanner').hidden = true; });
  el('updateNowBtn').addEventListener('click', applyUpdate);
  el('updatedNoticeCloseBtn').addEventListener('click', () => { el('updatedNotice').hidden = true; });
  installServiceWorker();
  showUpdatedNoticeOnce();
}
