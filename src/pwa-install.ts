interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function initPwaInstall(): void {
  if (typeof window === 'undefined') return;

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  let deferredPrompt: BeforeInstallPromptEvent | null = null;
  let installed = isStandalone;

  // Expose helper for Cloud Sync modal button
  const win = window as unknown as {
    __dtyInstallApp?: () => Promise<boolean>;
    __dtyCanInstall?: () => boolean;
  };

  // Create header Install App button (placed neatly in .top-actions)
  const topActions = document.querySelector('.app .top-actions');
  const installBtn = document.createElement('button');
  installBtn.id = 'pwa-install-btn';
  installBtn.type = 'button';
  installBtn.className = 'pwa-install-btn';
  installBtn.hidden = true;
  installBtn.innerHTML = `<span aria-hidden="true">⇩</span><span>${isIOS ? 'Add to phone' : 'Install app'}</span>`;
  if (topActions) {
    topActions.prepend(installBtn);
  }

  // Create Offline connectivity pill
  const offlinePill = document.createElement('div');
  offlinePill.id = 'offline-indicator';
  offlinePill.className = 'offline-indicator';
  offlinePill.hidden = navigator.onLine;
  offlinePill.innerHTML = `<span class="offline-dot" aria-hidden="true"></span><span>Offline — saved locally</span>`;
  document.body.appendChild(offlinePill);

  const updateOffline = () => {
    offlinePill.hidden = navigator.onLine;
  };
  window.addEventListener('online', updateOffline);
  window.addEventListener('offline', updateOffline);

  const syncButtons = () => {
    const canPrompt = !installed && (Boolean(deferredPrompt) || isIOS);
    installBtn.hidden = !canPrompt;
    const sheetBtn = document.getElementById('mobile-install-shortcut');
    if (sheetBtn) sheetBtn.hidden = !canPrompt;
  };

  const showIosGuide = () => {
    let dialog = document.getElementById('ios-install-dialog') as HTMLDialogElement | null;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'ios-install-dialog';
      dialog.innerHTML = `
        <div class="modal-form">
          <div class="modal-top">
            <div>
              <h3>Install Day to Year</h3>
              <p>Add it right to your home screen in two taps.</p>
            </div>
            <button type="button" class="close-btn" id="ios-close-x" aria-label="Close">×</button>
          </div>
          <div class="sync-benefits">
            <div><strong>1.</strong> Tap the <strong>Share</strong> icon in Safari's toolbar.</div>
            <div><strong>2.</strong> Scroll down and choose <strong>Add to Home Screen</strong>.</div>
            <div><strong>3.</strong> Open the app and sign in with Google to sync.</div>
          </div>
          <div class="modal-actions">
            <button type="button" class="primary-btn" id="ios-done-btn">Got it</button>
          </div>
        </div>
      `;
      document.body.appendChild(dialog);
      dialog.querySelector('#ios-close-x')?.addEventListener('click', () => dialog?.close());
      dialog.querySelector('#ios-done-btn')?.addEventListener('click', () => dialog?.close());
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog?.close();
      });
    }
    dialog.showModal();
  };

  const triggerInstall = async (): Promise<boolean> => {
    if (installed) return false;
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        installed = true;
        deferredPrompt = null;
        syncButtons();
        return true;
      }
      return false;
    }
    if (isIOS) {
      showIosGuide();
      return false;
    }
    return false;
  };

  win.__dtyInstallApp = triggerInstall;
  win.__dtyCanInstall = () => !installed && (Boolean(deferredPrompt) || isIOS);

  installBtn.addEventListener('click', () => {
    void triggerInstall();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    syncButtons();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    syncButtons();
  });

  // Also add compact Install App + Sync shortcuts inside mobile All Sections sheet
  window.setTimeout(() => {
    const quick = document.querySelector('.mobile-sheet-quick');
    if (!quick) return;
    if (!document.getElementById('mobile-sync-shortcut')) {
      const syncShortcut = document.createElement('button');
      syncShortcut.type = 'button';
      syncShortcut.id = 'mobile-sync-shortcut';
      syncShortcut.className = 'mobile-quick-btn mobile-quick-sync';
      syncShortcut.innerHTML = `☁ <span id="m-sync-label">Sign in to sync</span>`;
      syncShortcut.addEventListener('click', () => {
        document.getElementById('mobile-sheet-close')?.click();
        document.getElementById('sync-account')?.click();
      });
      quick.prepend(syncShortcut);
    }
    if (!document.getElementById('mobile-install-shortcut')) {
      const mobInstall = document.createElement('button');
      mobInstall.type = 'button';
      mobInstall.id = 'mobile-install-shortcut';
      mobInstall.className = 'mobile-quick-btn';
      mobInstall.hidden = !win.__dtyCanInstall?.();
      mobInstall.textContent = isIOS ? '⇩ Add to phone' : '⇩ Install app';
      mobInstall.addEventListener('click', () => {
        document.getElementById('mobile-sheet-close')?.click();
        void triggerInstall();
      });
      quick.appendChild(mobInstall);
    }
  }, 0);

  syncButtons();
}
