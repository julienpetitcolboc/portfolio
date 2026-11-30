let manualField: HTMLTextAreaElement | null = null;
const wired = new WeakSet<HTMLElement>();
const timers = new WeakMap<HTMLElement, number>();

/** Selects the address in a temporary field, so a refused clipboard still leaves a manual copy. */
const selectEmail = (address: string): void => {
  try {
    manualField?.remove();
    const field = document.createElement('textarea');
    field.value = address;
    field.setAttribute('readonly', '');
    field.className = 'copy-email-manual';
    document.body.appendChild(field);
    field.focus();
    field.select();
    field.setSelectionRange(0, address.length);
    manualField = field;
  } catch {
    // selecting is best effort: no technical message for the visitor
  }
};

const statusOf = (button: HTMLElement): HTMLElement | null => {
  const describedBy = button.getAttribute('aria-describedby')?.split(/\s+/)[0];
  return describedBy ? document.getElementById(describedBy) : null;
};

const showCopied = (status: HTMLElement | null): void => {
  if (!status) return;
  status.textContent = status.dataset.copied ?? '';
  const previous = timers.get(status);
  if (previous !== undefined) window.clearTimeout(previous);
  const timer = window.setTimeout(() => {
    status.textContent = '';
    timers.delete(status);
  }, 2000);
  timers.set(status, timer);
};

const clearStatus = (status: HTMLElement | null): void => {
  if (!status) return;
  const previous = timers.get(status);
  if (previous !== undefined) window.clearTimeout(previous);
  timers.delete(status);
  status.textContent = '';
};

/** Wires every e-mail copy button; safe to call once more after a page morph. */
export const initCopyEmail = (): void => {
  document.querySelectorAll<HTMLElement>('[data-copy-email]').forEach((button) => {
    if (wired.has(button)) return;
    wired.add(button);
    button.addEventListener('click', async () => {
      const address = button.dataset.copyEmail ?? '';
      if (!address) return;
      const status = statusOf(button);
      manualField?.remove();
      manualField = null;
      const clipboard = navigator.clipboard;
      if (!clipboard || typeof clipboard.writeText !== 'function') {
        clearStatus(status);
        selectEmail(address);
        return;
      }
      try {
        await clipboard.writeText(address);
        showCopied(status);
      } catch {
        clearStatus(status);
        selectEmail(address);
      }
    });
  });
};
