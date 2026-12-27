const TILT_SELECTORS =
  '.bento-card, .card, .life-panel, .life-stat, .todo-stat, .tree-panel, .study-week-panel, .note-card';

export function initImmersion(onPulse?: (intensity?: number) => void, onWorkspaceChange?: (ws: string) => void): void {
  if (typeof window === 'undefined') return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 1. Subtle 3D tilt & pointer specular sheen on frosted cards
  if (!reduced) {
    let activeCard: HTMLElement | null = null;
    const resetCard = (el: HTMLElement | null) => {
      if (!el) return;
      el.style.removeProperty('--tilt-x');
      el.style.removeProperty('--tilt-y');
      el.style.removeProperty('--sheen-x');
      el.style.removeProperty('--sheen-y');
      el.classList.remove('is-tilting');
    };

    document.addEventListener(
      'pointermove',
      (e) => {
        const target = (e.target as HTMLElement | null)?.closest(
          TILT_SELECTORS,
        ) as HTMLElement | null;
        if (!target) {
          resetCard(activeCard);
          activeCard = null;
          return;
        }
        // Keep textareas/sliders/drag handles steady while editing
        if (
          e.buttons > 0 ||
          (e.target as HTMLElement | null)?.closest('input, textarea, select, .sleep-dial-wrap, .vision-board')
        ) {
          resetCard(target);
          return;
        }
        if (activeCard && activeCard !== target) resetCard(activeCard);
        activeCard = target;
        const rect = target.getBoundingClientRect();
        const px = (e.clientX - rect.left) / Math.max(1, rect.width);
        const py = (e.clientY - rect.top) / Math.max(1, rect.height);
        const rx = (0.5 - py) * 3.4;
        const ry = (px - 0.5) * 3.4;
        target.style.setProperty('--tilt-x', `${rx.toFixed(2)}deg`);
        target.style.setProperty('--tilt-y', `${ry.toFixed(2)}deg`);
        target.style.setProperty('--sheen-x', `${(px * 100).toFixed(1)}%`);
        target.style.setProperty('--sheen-y', `${(py * 100).toFixed(1)}%`);
        target.classList.add('is-tilting');
      },
      { passive: true },
    );

    document.addEventListener('pointerleave', () => {
      resetCard(activeCard);
      activeCard = null;
    });
  }

  // 2. Tactile ripple feedback on interactive buttons + 3D background pulse on completions
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement | null)?.closest(
      'button.primary-btn, button.bento-btn-dark, button.capture-submit, button.chip-btn, button.bento-pill-btn, button.studio-add, button.timer-button',
    ) as HTMLElement | null;
    if (el && !reduced) {
      const rect = el.getBoundingClientRect();
      const rip = document.createElement('span');
      rip.className = 'ui-ripple';
      rip.style.left = `${e.clientX - rect.left}px`;
      rip.style.top = `${e.clientY - rect.top}px`;
      el.appendChild(rip);
      window.setTimeout(() => rip.remove(), 550);
    }

    const navBtn = (e.target as HTMLElement | null)?.closest(
      '[data-workspace], [data-view]',
    ) as HTMLElement | null;
    if (navBtn && onWorkspaceChange) {
      const ws = navBtn.dataset.workspace || 'planner';
      onWorkspaceChange(ws);
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement | null;
    if (t?.type === 'checkbox' && t.checked) {
      onPulse?.(1.0);
    }
  });

  // 3. Gentle keyboard shortcuts (when not typing in a field)
  document.addEventListener('keydown', (e) => {
    const active = document.activeElement as HTMLElement | null;
    const typing =
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable);
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === '/') {
      const qc = document.getElementById('quick-capture-input');
      if (qc && qc.offsetParent !== null) {
        e.preventDefault();
        qc.focus();
      }
    } else if (e.key.toLowerCase() === 'n') {
      const addBtn = document.getElementById('add-plan');
      if (addBtn && addBtn.offsetParent !== null) {
        e.preventDefault();
        addBtn.click();
      }
    } else if (e.key.toLowerCase() === 't') {
      const themeBtn = document.getElementById('theme-toggle');
      if (themeBtn) themeBtn.click();
    }
  });
}
