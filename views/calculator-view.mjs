import { calculateDrift, pad2 } from '../lib/time.mjs';
import { validateRecord } from '../lib/record.mjs';
import { addRecord } from '../lib/storage.mjs';
import { clearDraft, createDraft, loadDraft, saveDraft } from '../lib/draft.mjs';
import {
  UNDO_TOAST_MS,
  bindAutoAdvance,
  el,
  firstErrorMessage,
  hasEmptyInput,
  readClockInputs,
  requestPersistentStorage,
  storageErrorMessage,
} from '../ui/ui.mjs';
import { FORM_FIELD_IDS, buildRecordFromForm, createRecordForm } from '../ui/record-form.mjs';

const CAMERA_TIME_INPUT_IDS = ['camH', 'camM', 'camS'];
const STALE_RESULT_MESSAGE = '再計算が必要です';
const DIRECTION_LABELS = {
  ahead: 'カメラ時刻が進んでいます',
  behind: 'カメラ時刻が遅れています',
  exact: '時刻は正確です',
};

function formatHms(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function formatDateInput(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function initCalculatorView({ localStore, showToast, openAttachmentsForRecord, setDirty, saveState }) {
  let lockedRefDate = null;
  let lastCalcResult = null;
  const form = createRecordForm({ showToast });

  function updateClock() {
    const now = new Date();
    if (!lockedRefDate) el('liveClock').textContent = formatHms(now);
    const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
    el('liveDate').textContent = `${now.getFullYear()}/${pad2(now.getMonth() + 1)}/${pad2(now.getDate())} (${weekdays[now.getDay()]})`;
  }

  function showLockedUi() {
    const value = formatHms(lockedRefDate);
    el('liveClock').textContent = value;
    el('liveClock').classList.add('locked');
    el('lockBtn').textContent = '固定済み';
    el('lockBtn').classList.add('locked');
    el('lockBtn').setAttribute('aria-pressed', 'true');
    el('lockedTime').textContent = value;
    el('lockedDisplay').hidden = false;
  }

  function hideDraftNotice() {
    el('draftNotice').hidden = true;
  }

  function persistDraft() {
    if (!lockedRefDate) {
      clearDraft(localStore);
      return;
    }
    const fields = Object.fromEntries(
      Object.entries(FORM_FIELD_IDS.create).map(([field, id]) => [field, el(id).value]),
    );
    if (!/^\d{1,3}$/.test(fields.witnessAge)) fields.witnessAge = '';
    saveDraft(localStore, createDraft({
      lockedAt: lockedRefDate.getTime(),
      camera: { h: el('camH').value, m: el('camM').value, s: el('camS').value },
      calculated: lastCalcResult !== null,
      panelVisible: !el('resultPanel').hidden,
      fields,
    }));
  }

  function showCalcResult(value) {
    lastCalcResult = value;
    const { direction } = value;
    el('resultPanel').classList.remove('stale');
    el('resultDir').textContent = DIRECTION_LABELS[direction];
    el('resultDir').className = `result-direction ${direction}`;
    el('resultVal').textContent = value.displayVal;
    el('resultVal').className = `result-value ${direction}`;
    const sign = value.diffSec > 0 ? '+' : value.diffSec < 0 ? '-' : '±';
    el('resultUnit').textContent = `（${sign}${Math.abs(value.diffSec)}秒）`;
    el('resultDetail').textContent = `基準: ${value.refTime}\nカメラ: ${value.camTime}`;
    el('resultPanel').hidden = false;
  }

  function showStaleResult() {
    el('resultPanel').classList.add('stale');
    el('resultDir').textContent = STALE_RESULT_MESSAGE;
    el('resultDir').className = 'result-direction';
    el('resultVal').textContent = '--';
    el('resultVal').className = 'result-value';
    el('resultUnit').textContent = '';
    el('resultDetail').textContent = '基準時刻またはカメラ時刻が変わりました。「誤差を計算」を押してください。';
  }

  function invalidateCalculation() {
    if (!lastCalcResult) return;
    lastCalcResult = null;
    showStaleResult();
  }

  function lockClock() {
    if (lockedRefDate) return;
    lockedRefDate = new Date();
    showLockedUi();
    el('viewDate').value = formatDateInput(lockedRefDate);
    hideDraftNotice();
    setDirty();
    persistDraft();
  }

  function relockClock() {
    if (!lockedRefDate) return;
    lockedRefDate = new Date();
    showLockedUi();
    invalidateCalculation();
    hideDraftNotice();
    setDirty();
    persistDraft();
    showToast('基準時刻を固定し直しました。誤差を計算し直してください');
  }

  function resetLock() {
    lockedRefDate = null;
    lastCalcResult = null;
    el('liveClock').classList.remove('locked');
    el('lockBtn').textContent = 'タップで固定';
    el('lockBtn').classList.remove('locked');
    el('lockBtn').setAttribute('aria-pressed', 'false');
    el('lockedDisplay').hidden = true;
    el('resultPanel').hidden = true;
    el('resultPanel').classList.remove('stale');
  }

  function calculateCameraDrift() {
    if (!lockedRefDate) {
      showToast('先に基準時刻を固定してください', true);
      return;
    }
    if (hasEmptyInput(CAMERA_TIME_INPUT_IDS)) {
      showToast('カメラ時刻を入力してください', true);
      return;
    }
    const result = calculateDrift(formatHms(lockedRefDate), readClockInputs(CAMERA_TIME_INPUT_IDS));
    if (!result.ok) {
      showToast(firstErrorMessage(result, 'カメラ時刻を24時間表記で入力してください'), true);
      return;
    }
    showCalcResult(result.value);
    setDirty();
    persistDraft();
  }

  function resetRecordForm() {
    resetLock();
    for (const id of [...CAMERA_TIME_INPUT_IDS, ...Object.values(FORM_FIELD_IDS.create)]) el(id).value = '';
    form.clearFieldErrors('create');
    hideDraftNotice();
    clearDraft(localStore);
    setDirty(false);
  }

  function hasEnteredContent() {
    if (lastCalcResult || CAMERA_TIME_INPUT_IDS.some((id) => el(id).value !== '')) return true;
    const autoViewDate = lockedRefDate ? formatDateInput(lockedRefDate) : '';
    return Object.entries(FORM_FIELD_IDS.create).some(([field, id]) => {
      const value = el(id).value;
      return value !== '' && !(field === 'viewDate' && value === autoViewDate);
    });
  }

  function requestReset() {
    if (hasEnteredContent() && !window.confirm('入力済みの内容をすべて破棄してリセットしますか？\nこの操作は取り消せません。')) return;
    resetRecordForm();
  }

  async function saveCurrentRecord() {
    if (saveState.isSavingRecord) return;
    if (!lastCalcResult) {
      showToast(lockedRefDate ? '基準時刻またはカメラ時刻が変わりました。誤差を計算し直してください' : '先に誤差を計算してください', true);
      el('calculateBtn').focus();
      return;
    }
    const record = buildRecordFromForm({
      mode: 'create',
      calculation: lastCalcResult,
      timestamp: lockedRefDate.getTime(),
    });
    const result = validateRecord(record);
    if (!result.ok) {
      form.reportFormErrors('create', result.errors);
      return;
    }
    saveState.isSavingRecord = true;
    try {
      const id = await addRecord(result.value);
      resetRecordForm();
      requestPersistentStorage();
      showToast('記録を保存しました', false, {
        action: { label: '添付を追加', onClick: () => openAttachmentsForRecord(id) },
        duration: UNDO_TOAST_MS,
      });
    } catch (error) {
      console.error(error);
      showToast(storageErrorMessage(error, '保存に失敗しました'), true);
    } finally {
      saveState.isSavingRecord = false;
    }
  }

  function restoreDraftState() {
    const loaded = loadDraft(localStore);
    if (!loaded.ok) return;
    const draft = loaded.value;
    lockedRefDate = new Date(draft.lockedAt);
    showLockedUi();
    el('camH').value = draft.camera.h;
    el('camM').value = draft.camera.m;
    el('camS').value = draft.camera.s;
    for (const [field, id] of Object.entries(FORM_FIELD_IDS.create)) el(id).value = draft.fields[field];
    if (draft.panelVisible) {
      el('resultPanel').hidden = false;
      // 下書きの値から誤差を再計算する。
      const drift = draft.calculated && !hasEmptyInput(CAMERA_TIME_INPUT_IDS)
        ? calculateDrift(formatHms(lockedRefDate), readClockInputs(CAMERA_TIME_INPUT_IDS))
        : null;
      if (drift?.ok) showCalcResult(drift.value);
      else showStaleResult();
    }
    setDirty();
    el('draftNoticeText').textContent = `前回の入力途中の状態を復元しました（固定した基準時刻 ${formatHms(lockedRefDate)}）。不要な場合は「リセット」で破棄できます。`;
    el('draftNotice').hidden = false;
  }

  el('lockBtn').addEventListener('click', lockClock);
  el('relockBtn').addEventListener('click', relockClock);
  el('resetLockBtn').addEventListener('click', requestReset);
  el('calculateBtn').addEventListener('click', calculateCameraDrift);
  el('saveRecordBtn').addEventListener('click', saveCurrentRecord);
  form.bindExtractAssist('create');
  bindAutoAdvance(CAMERA_TIME_INPUT_IDS, [2, 2, 2]);
  for (const id of CAMERA_TIME_INPUT_IDS) el(id).addEventListener('input', invalidateCalculation);
  for (const id of [...CAMERA_TIME_INPUT_IDS, ...Object.values(FORM_FIELD_IDS.create)]) {
    for (const type of ['input', 'change']) el(id).addEventListener(type, persistDraft);
  }
  // 別タブで保存した下書きを未固定の画面から消さない。
  const persistIfLocked = () => { if (lockedRefDate) persistDraft(); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistIfLocked();
  });
  window.addEventListener('pagehide', persistIfLocked);
  form.bindFieldErrorClearing('create');
  restoreDraftState();
  updateClock();
  setInterval(updateClock, 250);
}
