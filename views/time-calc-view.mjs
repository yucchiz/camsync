import { el, bindAutoAdvance, firstErrorMessage, hasEmptyInput, readClockInputs } from '../ui/ui.mjs';
import { calculateTimeOffset } from '../lib/time.mjs';

const BASE_INPUT_IDS = ['timeCalcH', 'timeCalcM', 'timeCalcS'];
const DURATION_INPUT_IDS = ['timeCalcDiffH', 'timeCalcDiffM', 'timeCalcDiffS'];

export function initTimeCalcView({ showToast }) {
  let operator = 'add';

  function setOperator(next) {
    operator = next === 'sub' ? 'sub' : 'add';
    const isAdd = operator === 'add';
    el('timeCalcAddBtn').classList.toggle('active', isAdd);
    el('timeCalcSubBtn').classList.toggle('active', !isAdd);
    el('timeCalcAddBtn').setAttribute('aria-pressed', String(isAdd));
    el('timeCalcSubBtn').setAttribute('aria-pressed', String(!isAdd));
  }

  function calculate() {
    if (hasEmptyInput(BASE_INPUT_IDS)) {
      showToast('基準時刻を入力してください', true);
      return;
    }
    const base = readClockInputs(BASE_INPUT_IDS);
    const duration = readClockInputs(DURATION_INPUT_IDS, { emptyAsZero: true });
    const result = calculateTimeOffset(base, duration, operator);
    if (!result.ok) {
      showToast(firstErrorMessage(result, '時刻と時間差を確認してください'), true);
      return;
    }
    el('timeCalcResultTime').textContent = result.value.resultTime;
    el('timeCalcDayNote').textContent = result.value.dayLabel;
    el('timeCalcDayNote').classList.toggle('shifted', result.value.dayOffset !== 0);
    el('timeCalcDetail').textContent = `計算: ${base} ${operator === 'sub' ? '-' : '+'} ${duration}\n結果: ${result.value.dayLabel} ${result.value.resultTime}`;
    el('timeCalcResultPanel').hidden = false;
  }

  el('timeCalcAddBtn').addEventListener('click', () => setOperator('add'));
  el('timeCalcSubBtn').addEventListener('click', () => setOperator('sub'));
  el('calculateTimeBtn').addEventListener('click', calculate);
  bindAutoAdvance(BASE_INPUT_IDS, [2, 2, 2]);
  bindAutoAdvance(DURATION_INPUT_IDS, [3, 2, 2]);
  setOperator('add');
}
