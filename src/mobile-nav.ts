interface NavItemDef {
  icon: string;
  label: string;
  kind: 'view' | 'workspace';
  target: string;
  badgeId?: string;
}

const ALL_SECTIONS: NavItemDef[] = [
  { icon: '◷', label: 'My day', kind: 'view', target: 'day' },
  { icon: '▦', label: 'Week view', kind: 'view', target: 'week' },
  { icon: '▤', label: 'Calendar', kind: 'view', target: 'month' },
  { icon: '✳', label: 'Year map', kind: 'view', target: 'year' },
  { icon: '♡', label: 'Health', kind: 'workspace', target: 'health' },
  { icon: '↗', label: 'Movement', kind: 'workspace', target: 'movement' },
  { icon: '⌘', label: 'Study tree', kind: 'workspace', target: 'study' },
  { icon: '☷', label: 'To-do list', kind: 'workspace', target: 'todo', badgeId: 'm-todo-badge' },
  { icon: '⌑', label: 'Journal', kind: 'workspace', target: 'journal' },
  { icon: '✧', label: 'Life overview', kind: 'workspace', target: 'life' },
  { icon: '₹', label: 'Finances', kind: 'workspace', target: 'money' },
  { icon: '✎', label: 'Notes & board', kind: 'workspace', target: 'notes' },
];

const QUICK_TABS: Array<{ icon: string; label: string; kind: 'view' | 'workspace' | 'menu'; target: string }> = [
  { icon: '◷', label: 'Day', kind: 'view', target: 'day' },
  { icon: '♡', label: 'Health', kind: 'workspace', target: 'health' },
  { icon: '↗', label: 'Move', kind: 'workspace', target: 'movement' },
  { icon: '⌘', label: 'Study', kind: 'workspace', target: 'study' },
  { icon: '☰', label: 'All', kind: 'menu', target: 'all' },
];

export function initMobileNav(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('mobile-tab-bar')) return;

  const sidebar = document.querySelector('.app .sidebar');
  const sourceNav = document.querySelector('.app .nav');
  if (!sidebar || !sourceNav) return;

  // 1. Add compact active-section pill + Menu button into sticky mobile header
  const mobileBarRight = document.createElement('div');
  mobileBarRight.className = 'mobile-header-actions';
  mobileBarRight.innerHTML = `
    <span class="mobile-current-pill" id="mobile-current-pill">My day</span>
    <button type="button" class="mobile-menu-trigger" id="mobile-menu-trigger" aria-label="Open all sections" aria-expanded="false" aria-controls="mobile-menu-sheet">
      <span aria-hidden="true">☰</span>
      <span>Menu</span>
    </button>
  `;
  sidebar.appendChild(mobileBarRight);

  // 2. Bottom floating glass tab bar (5 thumb-friendly labeled items)
  const tabBar = document.createElement('nav');
  tabBar.id = 'mobile-tab-bar';
  tabBar.className = 'mobile-tab-bar';
  tabBar.setAttribute('aria-label', 'Mobile quick navigation');
  tabBar.innerHTML = QUICK_TABS.map((t) =>
    t.kind === 'menu'
      ? `<button type="button" class="mobile-tab-btn" data-mobile-menu-toggle aria-expanded="false" aria-controls="mobile-menu-sheet">
           <span class="mobile-tab-ico" aria-hidden="true">${t.icon}</span>
           <span class="mobile-tab-label">${t.label}</span>
         </button>`
      : `<button type="button" class="mobile-tab-btn" data-m-${t.kind}="${t.target}">
           <span class="mobile-tab-ico" aria-hidden="true">${t.icon}</span>
           <span class="mobile-tab-label">${t.label}</span>
         </button>`,
  ).join('');

  // 3. Slide-up All Sections frosted sheet + scrim backdrop
  const backdrop = document.createElement('div');
  backdrop.id = 'mobile-menu-backdrop';
  backdrop.className = 'mobile-menu-backdrop';
  backdrop.hidden = true;

  const sheet = document.createElement('aside');
  sheet.id = 'mobile-menu-sheet';
  sheet.className = 'mobile-menu-sheet';
  sheet.setAttribute('aria-label', 'All planner sections');
  sheet.hidden = true;
  sheet.innerHTML = `
    <div class="mobile-sheet-grab" aria-hidden="true"></div>
    <div class="mobile-sheet-head">
      <div>
        <strong>All sections</strong>
        <small>Tap any space to open it</small>
      </div>
      <button type="button" class="mobile-sheet-close" id="mobile-sheet-close" aria-label="Close sections menu">×</button>
    </div>
    <div class="mobile-sheet-grid">
      ${ALL_SECTIONS.map(
        (item) => `
          <button type="button" class="mobile-sheet-item" data-m-${item.kind}="${item.target}">
            <span class="mobile-sheet-ico" aria-hidden="true">${item.icon}</span>
            <span class="mobile-sheet-label">${item.label}</span>
            ${item.badgeId ? `<span class="mobile-sheet-badge" id="${item.badgeId}">0</span>` : ''}
          </button>`,
      ).join('')}
    </div>
    <div class="mobile-sheet-divider"></div>
    <div class="mobile-sheet-quick">
      <button type="button" class="mobile-quick-btn" data-proxy-click="#assistant-open">✧ Assistant</button>
      <button type="button" class="mobile-quick-btn" data-proxy-click="#profile-open">⚙ Settings</button>
      <button type="button" class="mobile-quick-btn" data-proxy-click="#theme-toggle">☾ Theme</button>
      <button type="button" class="mobile-quick-btn" data-proxy-click="#export-btn">⇩ Backup</button>
    </div>
  `;

  document.body.append(backdrop, sheet, tabBar);

  const menuTrigger = document.getElementById('mobile-menu-trigger') as HTMLButtonElement | null;
  const tabMenuBtn = tabBar.querySelector('[data-mobile-menu-toggle]') as HTMLButtonElement | null;
  const closeBtn = document.getElementById('mobile-sheet-close') as HTMLButtonElement | null;
  const currentPill = document.getElementById('mobile-current-pill');
  let isOpen = false;

  const setOpen = (next: boolean) => {
    isOpen = next;
    backdrop.hidden = !next;
    sheet.hidden = !next;
    requestAnimationFrame(() => {
      backdrop.classList.toggle('open', next);
      sheet.classList.toggle('open', next);
    });
    menuTrigger?.setAttribute('aria-expanded', String(next));
    tabMenuBtn?.setAttribute('aria-expanded', String(next));
    tabMenuBtn?.classList.toggle('active', next);
    document.body.classList.toggle('mobile-sheet-open', next);
  };

  const navigateTarget = (kind: 'view' | 'workspace', target: string) => {
    const sel = kind === 'view' ? `.app .nav button[data-view="${target}"]` : `.app .nav button[data-workspace="${target}"]`;
    const btn = document.querySelector(sel) as HTMLButtonElement | null;
    if (btn) {
      btn.click();
      setOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const syncActiveState = () => {
    const activeDesktop = sourceNav.querySelector('button.active') as HTMLElement | null;
    const activeView = activeDesktop?.dataset.view || '';
    const activeWs = activeDesktop?.dataset.workspace || '';

    const allMobileNavBtns = [
      ...tabBar.querySelectorAll<HTMLButtonElement>('[data-m-view], [data-m-workspace]'),
      ...sheet.querySelectorAll<HTMLButtonElement>('[data-m-view], [data-m-workspace]'),
    ];
    let anyTabMatched = false;

    allMobileNavBtns.forEach((btn) => {
      const mView = btn.dataset.mView;
      const mWs = btn.dataset.mWorkspace;
      const isMatch = (mView && mView === activeView) || (mWs && mWs === activeWs);
      btn.classList.toggle('active', Boolean(isMatch));
      if (isMatch) {
        btn.setAttribute('aria-current', 'page');
        if (btn.closest('#mobile-tab-bar')) anyTabMatched = true;
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    // If user is on a section outside the 4 primary tabs, gently highlight "All"
    if (tabMenuBtn && !isOpen) {
      tabMenuBtn.classList.toggle('has-active', !anyTabMatched);
    }

    const crumb = document.getElementById('crumb-view');
    if (currentPill && crumb?.textContent) {
      currentPill.textContent = crumb.textContent.trim();
    }

    const srcBadge = document.getElementById('todo-nav-count');
    const dstBadge = document.getElementById('m-todo-badge');
    if (srcBadge && dstBadge) {
      dstBadge.textContent = srcBadge.textContent?.trim() || '0';
    }
  };

  // Wire menu open/close
  menuTrigger?.addEventListener('click', () => setOpen(!isOpen));
  tabMenuBtn?.addEventListener('click', () => setOpen(!isOpen));
  closeBtn?.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) setOpen(false);
  });

  // Wire navigation clicks inside tab bar & sheet
  const onNavClick = (e: Event) => {
    const target = (e.target as HTMLElement | null)?.closest('button') as HTMLButtonElement | null;
    if (!target) return;
    if (target.dataset.mView) {
      navigateTarget('view', target.dataset.mView);
      return;
    }
    if (target.dataset.mWorkspace) {
      navigateTarget('workspace', target.dataset.mWorkspace);
      return;
    }
    if (target.dataset.proxyClick) {
      const proxy = document.querySelector(target.dataset.proxyClick) as HTMLElement | null;
      setOpen(false);
      proxy?.click();
    }
  };
  tabBar.addEventListener('click', onNavClick);
  sheet.addEventListener('click', onNavClick);

  // Keep highlights, label pill, and todo badge live-synced
  const observer = new MutationObserver(syncActiveState);
  observer.observe(sourceNav, { attributes: true, subtree: true, characterData: true, childList: true });
  const crumbEl = document.getElementById('crumb-view');
  if (crumbEl) observer.observe(crumbEl, { childList: true, characterData: true, subtree: true });

  syncActiveState();
}
