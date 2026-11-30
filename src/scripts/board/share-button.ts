import type { World } from './life';
import { shareUrl } from './share';

/** Copies the current drawing link and shows a short confirmation. */
export const initShareButton = (pageUrl: () => string, world: () => World): void => {
  const button = document.querySelector<HTMLElement>('[data-share-drawing]');
  if (!button) return;
  const status = document.querySelector<HTMLElement>('[data-share-status]');
  let timer: number | undefined;

  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(pageUrl(), world()));
    } catch {
      return;
    }
    if (!status) return;
    status.textContent = status.dataset.copied ?? '';
    if (timer !== undefined) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      status.textContent = '';
      timer = undefined;
    }, 2000);
  });
};
