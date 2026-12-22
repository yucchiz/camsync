import { groupFormErrors } from '../lib/form-errors.mjs';
import { normalizeExtractRange, pad2 } from '../lib/time.mjs';
import { el } from './ui.mjs';

export const FORM_FIELD_IDS = Object.freeze({
  create: Object.freeze({
    location: 'camLocation',
    viewDate: 'viewDate',
    extractDate: 'extractDate',
    extractStartTime: 'extractStartTime',
    extractEndDate: 'extractEndDate',
    extractEndTime: 'extractEndTime',
    witnessName: 'witnessName',
    witnessAge: 'witnessAge',
    notes: 'notes',
  }),
  edit: Object.freeze({
    location: 'editLocation',
    viewDate: 'editViewDate',
    extractDate: 'editExtractDate',
    extractStartTime: 'editExtractStartTime',
    extractEndDate: 'editExtractEndDate',
    extractEndTime: 'editExtractEndTime',
    witnessName: 'editWitnessName',
    witnessAge: 'editWitnessAge',
    notes: 'editNotes',
  }),
});

const EXTRACT_FIELDS = ['extractDate', 'extractStartTime', 'extractEndDate', 'extractEndTime'];

export function buildRecordFromForm({ mode = 'create', el: getElement = el, calculation, timestamp }) {
  const ids = FORM_FIELD_IDS[mode];
  const range = normalizeExtractRange({
    startDate: getElement(ids.extractDate).value,
    startTime: getElement(ids.extractStartTime).value,
    endDate: getElement(ids.extractEndDate).value,
    endTime: getElement(ids.extractEndTime).value,
  });
  return {
    timestamp,
    ...calculation,
    location: getElement(ids.location).value.trim(),
    viewDate: getElement(ids.viewDate).value,
    extractDate: range.startDate,
    extractStartTime: range.startTime,
    extractEndDate: range.endDate,
    extractEndTime: range.endTime,
    witnessName: getElement(ids.witnessName).value.trim(),
    witnessAge: getElement(ids.witnessAge).value,
    notes: getElement(ids.notes).value.trim(),
  };
}

export function snapshotFormValues(mode, getElement = el) {
  return JSON.stringify(Object.values(FORM_FIELD_IDS[mode]).map((id) => getElement(id).value));
}

export function fillEditForm(record) {
  el('editReadonly').textContent = `基準時刻: ${record.refTime}\nカメラ時刻: ${record.camTime}\n誤差: ${record.displayVal}`;
  for (const [field, id] of Object.entries(FORM_FIELD_IDS.edit)) el(id).value = record[field] || '';
}

function errorElementId(mode, group) {
  return `${mode}-error-${group}`;
}

function errorGroupOf(field) {
  return EXTRACT_FIELDS.includes(field) ? 'extract' : field;
}

export function createRecordForm({ showToast }) {
  function clearFieldErrors(mode) {
    for (const id of Object.values(FORM_FIELD_IDS[mode])) {
      el(id).removeAttribute('aria-invalid');
      el(id).removeAttribute('aria-describedby');
    }
    document.querySelectorAll(`[data-form-mode="${mode}"]`).forEach((node) => node.remove());
  }

  function clearFieldError(mode, field) {
    const group = errorGroupOf(field);
    document.getElementById(errorElementId(mode, group))?.remove();
    const ids = FORM_FIELD_IDS[mode];
    const fields = group === 'extract' ? EXTRACT_FIELDS : [field];
    for (const name of fields) {
      el(ids[name]).removeAttribute('aria-invalid');
      el(ids[name]).removeAttribute('aria-describedby');
    }
  }

  function appendFieldError(mode, group, host, messages) {
    const node = document.createElement('p');
    node.id = errorElementId(mode, group);
    node.className = 'field-error';
    node.dataset.formMode = mode;
    node.textContent = messages.join('\n');
    host.append(node);
    return node.id;
  }

  function reportFormErrors(mode, errors) {
    clearFieldErrors(mode);
    const ids = FORM_FIELD_IDS[mode];
    const { fields, general } = groupFormErrors(errors);
    const extractMessages = [];
    const extractInvalid = new Set();
    let firstInput = null;

    for (const { field, messages } of fields) {
      const isExtract = field === 'extractRange' || EXTRACT_FIELDS.includes(field);
      const input = el(field === 'extractRange' ? ids.extractDate : ids[field]);
      firstInput ??= input;
      if (isExtract) {
        extractMessages.push(...messages);
        if (field === 'extractRange') EXTRACT_FIELDS.forEach((name) => extractInvalid.add(name));
        else extractInvalid.add(field);
        continue;
      }
      const errorId = appendFieldError(mode, field, input.closest('.field'), messages);
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', errorId);
    }
    if (extractMessages.length > 0) {
      const errorId = appendFieldError(mode, 'extract', el(ids.extractDate).closest('fieldset'), extractMessages);
      extractInvalid.forEach((name) => {
        el(ids[name]).setAttribute('aria-invalid', 'true');
        el(ids[name]).setAttribute('aria-describedby', errorId);
      });
    }
    firstInput?.focus();
    showToast(fields.length > 0 ? '入力内容を確認してください' : general[0] || '入力内容を確認してください', true);
  }

  function bindFieldErrorClearing(mode) {
    for (const [field, id] of Object.entries(FORM_FIELD_IDS[mode])) {
      for (const type of ['input', 'change']) el(id).addEventListener(type, () => clearFieldError(mode, field));
    }
  }

  function bindExtractAssist(mode = 'create') {
    const ids = FORM_FIELD_IDS[mode];
    const startDate = el(ids.extractDate);
    const startTime = el(ids.extractStartTime);
    const endDate = el(ids.extractEndDate);
    const endTime = el(ids.extractEndTime);
    const assist = () => {
      if (startDate.value && startTime.value && endTime.value && !endDate.value && endTime.value < startTime.value) {
        const [year, month, day] = startDate.value.split('-').map(Number);
        const next = new Date(year, month - 1, day + 1);
        endDate.value = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}-${pad2(next.getDate())}`;
        showToast('終了日を翌日に設定しました');
      }
    };
    for (const field of [startDate, startTime, endTime]) field.addEventListener('change', assist);
  }

  return { bindExtractAssist, bindFieldErrorClearing, clearFieldErrors, reportFormErrors };
}
