import { bindDialogKeys, closeDialog, el, openDialog } from '../ui/ui.mjs';

export function initHistoryMenu() {
  const menuButton = el('historyMenuBtn');
  const menu = el('historyMenu');
  const backup = el('backupOptions');
  const management = el('recordManagement');

  function bindPanel(panel, cancelButton) {
    const close = () => closeDialog(panel);
    bindDialogKeys(panel, close);
    cancelButton.addEventListener('click', close);
    panel.addEventListener('click', (event) => {
      if (event.target === panel) close();
    });
  }

  bindPanel(menu, el('closeMenuBtn'));
  bindPanel(backup, el('cancelBackupBtn'));
  bindPanel(management, el('closeManagementBtn'));
  menuButton.addEventListener('click', () => {
    openDialog(menu, { initialFocus: el('importMarkdownBtn'), returnFocus: menuButton });
  });
  el('backupOptionsBtn').addEventListener('click', () => {
    closeDialog(menu);
    const includeFiles = el('includeAttachments');
    includeFiles.checked = true;
    openDialog(backup, { initialFocus: includeFiles, returnFocus: menuButton });
  });
  el('manageRecordsBtn').addEventListener('click', () => {
    closeDialog(menu);
    openDialog(management, { initialFocus: el('closeManagementBtn'), returnFocus: menuButton });
  });
  el('importMarkdownBtn').addEventListener('click', () => closeDialog(menu));
  el('restoreBackupBtn').addEventListener('click', () => closeDialog(menu));
  el('backupAllBtn').addEventListener('click', () => closeDialog(backup));

  const filter = el('filterBtn');
  const options = el('filterOptions');
  filter.addEventListener('click', () => {
    options.hidden = !options.hidden;
    filter.setAttribute('aria-expanded', String(!options.hidden));
  });
}
