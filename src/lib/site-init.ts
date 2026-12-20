import { initTrialForms } from './trial/trial-form';
import { initVideoDialogs } from './video-dialog';
import { initDyeLot } from './dye-lot';
import { initMotion, easeIn } from './motion';

function initMasthead() {
  const mast = document.querySelector<HTMLElement>('[data-mast]');
  if (!mast) return;
  const onScroll = () => mast.classList.toggle('is-stuck', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  const burger = mast.querySelector<HTMLButtonElement>('[data-burger]');
  const menu = document.getElementById('mast-menu');
  burger?.addEventListener('click', () => {
    const open = burger.getAttribute('aria-expanded') === 'true';
    burger.setAttribute('aria-expanded', String(!open));
    if (menu) {
      menu.hidden = open;
      // Opening, the menu drops in from under the bar it belongs to; closing is instant.
      if (!open) easeIn(menu, { rise: -6, duration: 200 });
    }
  });
}

export function initSite() {
  initMasthead();
  initMotion();
  initTrialForms();
  initVideoDialogs();
  initDyeLot();
}
