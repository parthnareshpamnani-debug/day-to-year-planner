import './styles.css';
import lightBackdrop from './assets/images/pastel_mountain_backdrop_1798385702468.jpg';
import darkBackdrop from './assets/images/twilight_mountain_backdrop_1798385702733.jpg';
import { initBackground3D } from './scene3d';
import { initImmersion } from './immersion';
import { initMobileNav } from './mobile-nav';
import { initPwaInstall } from './pwa-install';
import { initCloudSync } from './cloud-sync';
import { mountWeekGrid, formatShortTime12, parseMinutes } from './week-grid';
import { mountJournalWorkspace } from './journal-view';
import { mountGoalsWorkspace, normalizeGoalItem } from './goals-view';

(window as unknown as Record<string, unknown>).__dtyWeekGrid = {
  mountWeekGrid,
  formatShortTime12,
  parseMinutes,
};
(window as unknown as Record<string, unknown>).__dtyFeatures = {
  mountJournalWorkspace,
  mountGoalsWorkspace,
  normalizeGoalItem,
};
window.dispatchEvent(new Event('dty:weekgrid-ready'));
window.dispatchEvent(new Event('dty:features-ready'));

const root = document.documentElement.style;
root.setProperty('--bg-light-art', `url("${lightBackdrop}")`);
root.setProperty('--bg-dark-art', `url("${darkBackdrop}")`);

const BG3D_KEY = 'day-to-year-3d-enabled';
const bg3d = initBackground3D();

if (bg3d) {
  let savedEnabled = true;
  try {
    savedEnabled = localStorage.getItem(BG3D_KEY) !== '0';
  } catch {
    savedEnabled = true;
  }
  bg3d.setEnabled(savedEnabled);

  const syncTheme = () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    bg3d.setTheme(theme);
  };
  syncTheme();

  const observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  window.addEventListener('dty:toggle3d', (e: Event) => {
    const next = Boolean((e as CustomEvent<{ enabled?: boolean }>).detail?.enabled);
    bg3d.setEnabled(next);
    try {
      localStorage.setItem(BG3D_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  });
}

initImmersion(
  (intensity) => bg3d?.triggerPulse(intensity),
  (ws) => bg3d?.setWorkspace(ws),
);
initMobileNav();
initPwaInstall();
initCloudSync();

