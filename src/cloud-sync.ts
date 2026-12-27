import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';

const STORAGE_KEYS = {
  days: 'day-to-year-planner-v1',
  movementRepeat: 'day-to-year-movement-repeat-v1',
  studyTree: 'day-to-year-ai-tree-v1',
  overallTasks: 'day-to-year-overall-todos-v1',
  lifeData: 'day-to-year-life-progress-v1',
  extras: 'day-to-year-extras-v1',
} as const;

const TRACKED_KEY_SET = new Set<string>(Object.values(STORAGE_KEYS));
const MAX_TASK_ITEMS = 300;
const DEBOUNCE_MS = 1600;

interface LocalBundle {
  days: Record<string, unknown>;
  movementRepeat: Record<string, unknown> | null;
  studyTree: Record<string, unknown>;
  overallTasks: unknown[];
  lifeData: Record<string, unknown>;
  extras: Record<string, unknown>;
}

function showToast(message: string): void {
  const existing = document.getElementById('toast');
  if (existing) {
    existing.textContent = message;
    existing.classList.add('show');
    window.setTimeout(() => existing.classList.remove('show'), 2800);
    return;
  }
  console.info('[sync]', message);
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// Strip undefined values and oversized data-URI images so Firestore docs stay compact (<1MB).
function sanitizeForCloud(value: unknown, depth = 0): unknown {
  if (depth > 18) return null;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return Number.isNaN(value) || !Number.isFinite(value as number) && typeof value === 'number'
      ? 0
      : value;
  }
  if (typeof value === 'string') {
    // Keep inline data-URI images local on device rather than bloating cloud storage
    if (value.startsWith('data:image/') && value.length > 2048) {
      return '';
    }
    return value.length > 16000 ? value.slice(0, 16000) : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_TASK_ITEMS).map((item) => sanitizeForCloud(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (k === 'board' && depth === 1) {
        // Vision board images remain safely local on each device
        out[k] = [];
        continue;
      }
      out[k] = sanitizeForCloud(v, depth + 1);
    }
    return out;
  }
  return null;
}

function readLocalBundle(): LocalBundle {
  const days = safeParse<Record<string, unknown>>(localStorage.getItem(STORAGE_KEYS.days), {});
  const movementRepeat = safeParse<Record<string, unknown> | null>(
    localStorage.getItem(STORAGE_KEYS.movementRepeat),
    null,
  );
  const studyTree = safeParse<Record<string, unknown>>(
    localStorage.getItem(STORAGE_KEYS.studyTree),
    {},
  );
  const overallTasks = safeParse<unknown[]>(
    localStorage.getItem(STORAGE_KEYS.overallTasks),
    [],
  );
  const lifeData = safeParse<Record<string, unknown>>(
    localStorage.getItem(STORAGE_KEYS.lifeData),
    {},
  );
  const extras = safeParse<Record<string, unknown>>(
    localStorage.getItem(STORAGE_KEYS.extras),
    {},
  );

  return {
    days: (sanitizeForCloud(days) as Record<string, unknown>) || {},
    movementRepeat: movementRepeat
      ? (sanitizeForCloud(movementRepeat) as Record<string, unknown>)
      : null,
    studyTree: (sanitizeForCloud(studyTree) as Record<string, unknown>) || {},
    overallTasks: Array.isArray(overallTasks)
      ? (sanitizeForCloud(overallTasks.slice(0, MAX_TASK_ITEMS)) as unknown[])
      : [],
    lifeData: (sanitizeForCloud(lifeData) as Record<string, unknown>) || {},
    extras: (sanitizeForCloud(extras) as Record<string, unknown>) || {},
  };
}

function applyCloudBundleToLocal(cloud: Record<string, unknown>, origSetItem: typeof Storage.prototype.setItem): void {
  const localExtras = safeParse<Record<string, unknown>>(localStorage.getItem(STORAGE_KEYS.extras), {});
  const cloudExtras = (cloud.extras as Record<string, unknown>) || {};
  // Preserve device-local vision board pins/images when syncing down
  if (Array.isArray(localExtras.board) && localExtras.board.length > 0 && (!Array.isArray(cloudExtras.board) || cloudExtras.board.length === 0)) {
    cloudExtras.board = localExtras.board;
  }

  origSetItem.call(localStorage, STORAGE_KEYS.days, JSON.stringify(cloud.days || {}));
  if (cloud.movementRepeat) {
    origSetItem.call(localStorage, STORAGE_KEYS.movementRepeat, JSON.stringify(cloud.movementRepeat));
  }
  origSetItem.call(localStorage, STORAGE_KEYS.studyTree, JSON.stringify(cloud.studyTree || {}));
  origSetItem.call(localStorage, STORAGE_KEYS.overallTasks, JSON.stringify(cloud.overallTasks || []));
  origSetItem.call(localStorage, STORAGE_KEYS.lifeData, JSON.stringify(cloud.lifeData || {}));
  origSetItem.call(localStorage, STORAGE_KEYS.extras, JSON.stringify(cloudExtras));
}

function bundleSignature(b: Partial<LocalBundle>): string {
  return JSON.stringify({
    d: b.days || {},
    m: b.movementRepeat || null,
    s: b.studyTree || {},
    o: b.overallTasks || [],
    l: b.lifeData || {},
    e: b.extras || {},
  });
}

function createSyncDialog(): {
  dialog: HTMLDialogElement;
  renderContent: (html: string) => void;
} {
  let dialog = document.getElementById('cloud-sync-dialog') as HTMLDialogElement | null;
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'cloud-sync-dialog';
    dialog.setAttribute('aria-labelledby', 'cloud-sync-title');
    document.body.appendChild(dialog);
  }
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog?.close();
  });
  return {
    dialog,
    renderContent: (html: string) => {
      dialog!.innerHTML = `<div class="modal-form cloud-sync-modal">${html}</div>`;
    },
  };
}

export function initCloudSync(): void {
  if (typeof window === 'undefined') return;

  const syncBtn = document.getElementById('sync-account') as HTMLButtonElement | null;
  const syncLabel = document.getElementById('sync-label');
  const { dialog, renderContent } = createSyncDialog();

  // Save original localStorage.setItem to detect local planner mutations cleanly without loops
  const origSetItem = Storage.prototype.setItem;
  let suppressLocalHook = false;
  let currentUser: User | null = null;
  let unsubSnapshot: Unsubscribe | null = null;
  let pushTimer: number | null = null;
  let currentRevision = 1;
  let lastSyncedSig = '';
  let syncReady = false;

  // Ensure Google Sign-In stays persisted across reloads and mobile home-screen launches
  void setPersistence(auth, browserLocalPersistence).catch(() => undefined);

  const setStatus = (state: 'local' | 'connecting' | 'syncing' | 'synced' | 'error', label: string) => {
    if (syncBtn) {
      syncBtn.dataset.state = state;
      syncBtn.disabled = state === 'connecting';
      syncBtn.title = state === 'error' ? 'Sign-in or sync needs attention. Tap to view details.' : label;
      syncBtn.setAttribute('aria-label', label);
    }
    if (syncLabel) syncLabel.textContent = label;
    const sheetSyncLabel = document.getElementById('m-sync-label');
    if (sheetSyncLabel) sheetSyncLabel.textContent = label;
  };

  function explainAuthError(error: unknown): string {
    const code = typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : '';
    const msg = error instanceof Error ? error.message : String(error);
    if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
      return 'Your browser blocked the Google sign-in pop-up. Please allow pop-ups for this site and tap Sign in with Google again.';
    }
    if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
      const host = window.location.hostname;
      return `This domain (${host}) is not yet added under Firebase Console → Authentication → Settings → Authorized domains. Add it there, then try signing in again.`;
    }
    if (code === 'auth/operation-not-allowed' || msg.includes('operation-not-allowed')) {
      return 'Google Sign-In is currently disabled in Firebase Console. Enable Google under Authentication → Sign-in method.';
    }
    if (code === 'auth/network-request-failed' || msg.includes('network-request-failed')) {
      return 'Network issue while contacting Google Sign-In. Check your connection and try again.';
    }
    if (code === 'auth/cancelled-popup-request' || msg.includes('cancelled-popup-request')) {
      return 'A previous sign-in window was still opening. Please try again.';
    }
    return `Google sign-in could not complete (${code || 'error'}). Please allow pop-ups and try again.`;
  }

  const firstName = (user: User) => {
    const raw = user.displayName || user.email?.split('@')[0] || 'Account';
    return raw.split(/\s+/)[0].slice(0, 14);
  };

  async function ensureUserProfile(user: User): Promise<void> {
    const profileRef = doc(db, 'users', user.uid);
    const path = `users/${user.uid}`;
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Planner User').slice(0, 120);
    const email = (user.email || '').slice(0, 254);

    try {
      const snap = await getDoc(profileRef);
      if (!snap.exists()) {
        await setDoc(profileRef, {
          ownerId: user.uid,
          email,
          displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(profileRef, {
          email,
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async function pushLocalState(user: User, isCreate: boolean): Promise<void> {
    const stateRef = doc(db, 'users', user.uid, 'planner', 'state');
    const path = `users/${user.uid}/planner/state`;
    const bundle = readLocalBundle();
    const sig = bundleSignature(bundle);
    const nextRev = isCreate ? 1 : currentRevision + 1;

    setStatus('syncing', 'Syncing…');
    try {
      if (isCreate) {
        await setDoc(stateRef, {
          ownerId: user.uid,
          schemaVersion: 4,
          revision: nextRev,
          days: bundle.days,
          movementRepeat: bundle.movementRepeat,
          studyTree: bundle.studyTree,
          overallTasks: bundle.overallTasks,
          lifeData: bundle.lifeData,
          extras: bundle.extras,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(stateRef, {
          schemaVersion: 4,
          revision: nextRev,
          days: bundle.days,
          movementRepeat: bundle.movementRepeat,
          studyTree: bundle.studyTree,
          overallTasks: bundle.overallTasks,
          lifeData: bundle.lifeData,
          extras: bundle.extras,
          updatedAt: serverTimestamp(),
        });
      }
      currentRevision = nextRev;
      lastSyncedSig = sig;
      setStatus('synced', `Synced · ${firstName(user)}`);
    } catch (error) {
      setStatus('error', 'Sync error');
      handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
    }
  }

  function schedulePush(): void {
    if (!currentUser || !currentUser.emailVerified || !syncReady) return;
    if (pushTimer) window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => {
      pushTimer = null;
      if (!currentUser || !syncReady) return;
      const sig = bundleSignature(readLocalBundle());
      if (sig === lastSyncedSig) return;
      void pushLocalState(currentUser, false).catch((err) => {
        console.error(err);
        showToast('Could not sync right now — will retry on next change.');
      });
    }, DEBOUNCE_MS);
  }

  function attachRealtimeSync(user: User): void {
    if (unsubSnapshot) unsubSnapshot();
    const stateRef = doc(db, 'users', user.uid, 'planner', 'state');
    const path = `users/${user.uid}/planner/state`;

    unsubSnapshot = onSnapshot(
      stateRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const incomingRev = typeof data.revision === 'number' ? data.revision : 1;
        const sig = bundleSignature(data as Partial<LocalBundle>);
        if (sig === lastSyncedSig || incomingRev <= currentRevision) return;

        currentRevision = incomingRev;
        lastSyncedSig = sig;
        suppressLocalHook = true;
        applyCloudBundleToLocal(data, origSetItem);
        suppressLocalHook = false;
        showToast('Synced latest updates from your account');
        // Refresh view cleanly so every section reflects synced state
        window.setTimeout(() => window.location.reload(), 450);
      },
      (error) => {
        setStatus('error', 'Sync error');
        handleFirestoreError(error, OperationType.GET, path);
      },
    );
  }

  function showConflictModal(user: User, cloudData: Record<string, unknown>): void {
    renderContent(`
      <div class="modal-top">
        <div>
          <h3 id="cloud-sync-title">Choose which planner to sync</h3>
          <p>Signed in as <strong>${user.email || user.displayName}</strong>. This account already has a cloud planner saved.</p>
        </div>
        <button type="button" class="close-btn" id="sync-close-x" aria-label="Close">×</button>
      </div>
      <div class="sync-choice-actions">
        <button type="button" class="primary-btn" id="sync-use-cloud">Use cloud planner (recommended)</button>
        <button type="button" class="secondary-btn" id="sync-upload-local">Upload this device instead</button>
        <button type="button" class="quiet-link" id="sync-cancel-out" style="justify-self:center;margin-top:4px">Keep local &amp; sign out</button>
      </div>
    `);
    dialog.showModal();

    dialog.querySelector('#sync-close-x')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('#sync-use-cloud')?.addEventListener('click', () => {
      suppressLocalHook = true;
      applyCloudBundleToLocal(cloudData, origSetItem);
      suppressLocalHook = false;
      currentRevision = typeof cloudData.revision === 'number' ? cloudData.revision : 1;
      lastSyncedSig = bundleSignature(cloudData as Partial<LocalBundle>);
      syncReady = true;
      dialog.close();
      showToast('Cloud planner loaded');
      window.setTimeout(() => window.location.reload(), 300);
    });
    dialog.querySelector('#sync-upload-local')?.addEventListener('click', async () => {
      currentRevision = typeof cloudData.revision === 'number' ? cloudData.revision : 1;
      dialog.close();
      await pushLocalState(user, false);
      syncReady = true;
      attachRealtimeSync(user);
      showToast('This device uploaded to your account');
    });
    dialog.querySelector('#sync-cancel-out')?.addEventListener('click', async () => {
      dialog.close();
      await signOut(auth);
      showToast('Staying in local mode');
    });
  }

  function showAccountModal(user: User | null): void {
    if (!user) {
      renderContent(`
        <div class="modal-top">
          <div>
            <h3 id="cloud-sync-title">Sync across phone &amp; desktop</h3>
            <p>Your planner syncs privately only while you're signed in with Google.</p>
          </div>
          <button type="button" class="close-btn" id="sync-close-x" aria-label="Close">×</button>
        </div>
        <div class="sync-benefits">
          <div><strong>Private to your account</strong> — no one else can read or list your planner.</div>
          <div><strong>Phone + desktop sync</strong> — sign in with the same Google account on both.</div>
          <div><strong>Install as mobile app</strong> — tap Install App below (or Chrome → Add to Home Screen).</div>
        </div>
        <div class="sync-error-box" id="sync-error-box" hidden></div>
        <div class="sync-choice-actions">
          <button type="button" class="primary-btn" id="sync-google-go">Sign in with Google</button>
          <button type="button" class="secondary-btn" id="sync-trigger-install" hidden>Install mobile app</button>
        </div>
      `);
      dialog.showModal();
      dialog.querySelector('#sync-close-x')?.addEventListener('click', () => dialog.close());
      dialog.querySelector('#sync-google-go')?.addEventListener('click', () => {
        // Call signInWithPopup synchronously inside the click gesture so browsers allow the popup
        void handleSignIn();
      });
      // Wire install button if PWA install helper exposes it
      const installBtn = dialog.querySelector('#sync-trigger-install') as HTMLButtonElement | null;
      const globalInstall = (window as unknown as { __dtyInstallApp?: () => Promise<boolean>; __dtyCanInstall?: () => boolean });
      if (installBtn && globalInstall.__dtyCanInstall?.()) {
        installBtn.hidden = false;
        installBtn.addEventListener('click', async () => {
          await globalInstall.__dtyInstallApp?.();
        });
      }
      return;
    }

    renderContent(`
      <div class="modal-top">
        <div>
          <h3 id="cloud-sync-title">Account &amp; cloud sync</h3>
          <p>Signed in as <strong>${user.displayName || user.email}</strong>${user.email ? ` (${user.email})` : ''}</p>
        </div>
        <button type="button" class="close-btn" id="sync-close-x" aria-label="Close">×</button>
      </div>
      <div class="sync-benefits">
        <div><strong>Status:</strong> ${syncReady ? 'Connected — changes sync automatically' : 'Checking cloud state…'}</div>
        <div><strong>On mobile:</strong> Open this planner on your phone, tap <em>Install App</em>, and sign in with the same Google account.</div>
      </div>
      <div class="sync-choice-actions">
        <button type="button" class="primary-btn" id="sync-now-btn">Sync now</button>
        <button type="button" class="secondary-btn" id="sync-signout-btn">Sign out</button>
      </div>
    `);
    dialog.showModal();
    dialog.querySelector('#sync-close-x')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('#sync-now-btn')?.addEventListener('click', async () => {
      dialog.close();
      await pushLocalState(user, false);
      showToast('Planner synced');
    });
    dialog.querySelector('#sync-signout-btn')?.addEventListener('click', async () => {
      dialog.close();
      await signOut(auth);
      showToast('Signed out — local mode active');
    });
  }

  async function handleSignIn(): Promise<void> {
    const errorBox = dialog.querySelector('#sync-error-box') as HTMLElement | null;
    const goBtn = dialog.querySelector('#sync-google-go') as HTMLButtonElement | null;
    if (errorBox) {
      errorBox.hidden = true;
      errorBox.textContent = '';
    }
    if (goBtn) {
      goBtn.disabled = true;
      goBtn.textContent = 'Opening Google…';
    }
    setStatus('connecting', 'Signing in…');

    try {
      await signInWithPopup(auth, googleProvider);
      if (dialog.open) dialog.close();
    } catch (error) {
      const code = typeof (error as { code?: unknown })?.code === 'string'
        ? (error as { code: string }).code
        : '';
      const msg = error instanceof Error ? error.message : String(error);
      if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        setStatus('local', 'Sign in to sync');
        if (goBtn) {
          goBtn.disabled = false;
          goBtn.textContent = 'Sign in with Google';
        }
        return;
      }
      const friendly = explainAuthError(error);
      console.error('Google Sign-In failed:', code, msg);
      setStatus('error', 'Try sign in');
      if (errorBox) {
        errorBox.textContent = friendly;
        errorBox.hidden = false;
      }
      if (goBtn) {
        goBtn.disabled = false;
        goBtn.textContent = 'Try again with Google';
      }
      showToast(friendly);
    }
  }

  // Intercept local planner saves and debounce sync pushes when signed in
  Storage.prototype.setItem = function patchedSetItem(key: string, value: string): void {
    origSetItem.call(this, key, value);
    if (!suppressLocalHook && this === localStorage && TRACKED_KEY_SET.has(key)) {
      schedulePush();
    }
  };

  if (syncBtn) {
    syncBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      showAccountModal(currentUser);
    }, true);
  }

  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    syncReady = false;
    if (pushTimer) {
      window.clearTimeout(pushTimer);
      pushTimer = null;
    }
    if (unsubSnapshot) {
      unsubSnapshot();
      unsubSnapshot = null;
    }

    if (!user) {
      setStatus('local', 'Sign in to sync');
      return;
    }

    if (!user.emailVerified) {
      setStatus('error', 'Verify email');
      showToast('Please verify your Google email to enable cloud sync.');
      return;
    }

    setStatus('syncing', 'Connecting…');
    try {
      await ensureUserProfile(user);
      const stateRef = doc(db, 'users', user.uid, 'planner', 'state');
      const snap = await getDoc(stateRef);
      if (!snap.exists()) {
        await pushLocalState(user, true);
        syncReady = true;
        attachRealtimeSync(user);
        showToast('Cloud sync connected to your Google account');
      } else {
        const cloudData = snap.data() as Record<string, unknown>;
        const cloudSig = bundleSignature(cloudData as Partial<LocalBundle>);
        const localSig = bundleSignature(readLocalBundle());
        currentRevision = typeof cloudData.revision === 'number' ? cloudData.revision : 1;

        if (cloudSig === localSig) {
          lastSyncedSig = cloudSig;
          syncReady = true;
          setStatus('synced', `Synced · ${firstName(user)}`);
          attachRealtimeSync(user);
        } else {
          setStatus('synced', `Synced · ${firstName(user)}`);
          attachRealtimeSync(user);
          showConflictModal(user, cloudData);
        }
      }
    } catch (error) {
      setStatus('error', 'Sync error');
      console.error('Sync init error:', error);
    }
  });
}
