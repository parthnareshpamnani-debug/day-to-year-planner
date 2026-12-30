export interface JournalDayData {
  mood?: number | null;
  journal?: string;
}

export interface JournalDeps {
  getAllDays: () => Record<string, JournalDayData>;
  getTodayKey: () => string;
  getDayData: (dateKey: string) => JournalDayData;
  ensureDayData: (dateKey: string) => JournalDayData;
  onPersistDebounced: () => void;
  onPersistImmediate: () => void;
  onMoodBurst?: (x: number, y: number) => void;
}

// Ordered Rough -> Great to match the reference mood progression while
// preserving the app's existing mood indices (0 = happiest, 4 = heaviest).
const JOURNAL_MOODS: ReadonlyArray<{ idx: number; label: string; emoji: string; color: string }> = [
  { idx: 4, label: 'Rough', emoji: '😣', color: '#cf868e' },
  { idx: 3, label: 'Low', emoji: '😔', color: '#798ec8' },
  { idx: 2, label: 'Okay', emoji: '😐', color: '#95a1c4' },
  { idx: 1, label: 'Good', emoji: '🙂', color: '#7ab5d6' },
  { idx: 0, label: 'Great', emoji: '😄', color: '#f0c45d' },
];

const MOOD_BY_IDX = new Map(JOURNAL_MOODS.map((m) => [m.idx, m]));

const REFLECTION_PROMPTS: readonly string[] = [
  'What can you let go of?',
  'What felt unexpectedly good today?',
  'Where did your energy go most naturally?',
  'What is one small win worth remembering?',
  'What would make tomorrow feel lighter?',
  'Who or what are you quietly grateful for today?',
  'What distracted you, and what helped you return?',
  'If today were a sentence, what would it say?',
  'What do you need more of this week?',
  'What are you proud of handling today?',
  'What question has been sitting in the back of your mind?',
  'How did you take care of yourself today?',
  'What can wait until next week without any harm?',
  'What sparked your curiosity recently?',
];

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c),
  );
}

function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

function toKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, delta: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + delta);
  return next;
}

function formatHeadingDate(key: string, todayKey: string): string {
  const dt = parseKey(key);
  const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(dt);
  if (key === todayKey) return `Today, ${short}`;
  const today = parseKey(todayKey);
  const yesterdayKey = toKey(addDays(today, -1));
  if (key === yesterdayKey) return `Yesterday, ${short}`;
  const tomorrowKey = toKey(addDays(today, 1));
  if (key === tomorrowKey) return `Tomorrow, ${short}`;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: dt.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  }).format(dt);
}

function formatEntryDate(key: string, todayKey: string): string {
  if (key === todayKey) return 'Today';
  const today = parseKey(todayKey);
  if (key === toKey(addDays(today, -1))) return 'Yesterday';
  const dt = parseKey(key);
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: dt.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  }).format(dt);
}

function promptIndexForDate(key: string, offset = 0): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return (hash + offset) % REFLECTION_PROMPTS.length;
}

function dayOfYearLabel(key: string): string {
  const dt = parseKey(key);
  const start = new Date(dt.getFullYear(), 0, 1);
  const diff = Math.floor((dt.getTime() - start.getTime()) / 86400000) + 1;
  return `p. ${diff}`;
}

export interface JournalController {
  render: () => void;
  setDate: (dateKey: string) => void;
}

export function mountJournalWorkspace(container: HTMLElement, deps: JournalDeps): JournalController {
  let activeKey = deps.getTodayKey();
  let searchTerm = '';
  let promptOffset = 0;
  let saveStatus: 'idle' | 'saving' | 'saved' = 'saved';
  let saveTimer: number | null = null;
  let flipTimer: number | null = null;
  let wheelCooldown = false;
  let mounted = false;

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const getSaveLabel = () => {
    if (saveStatus === 'saving') return 'Saving…';
    const text = (deps.getDayData(activeKey).journal || '').trim();
    const mood = deps.getDayData(activeKey).mood;
    if (!text && mood == null) return 'Ready to write';
    return 'Saved';
  };

  const renderEntriesList = () => {
    const listEl = container.querySelector('#jr-entries-list') as HTMLElement | null;
    if (!listEl) return;

    const todayKey = deps.getTodayKey();
    const allDays = deps.getAllDays();
    const q = searchTerm.trim().toLowerCase();

    const entries = Object.entries(allDays)
      .filter(([, day]) => {
        if (!day || typeof day !== 'object') return false;
        const text = String(day.journal || '').trim();
        return text.length > 0;
      })
      .map(([key, day]) => {
        const text = String(day.journal || '').trim();
        const moodObj = day.mood != null ? MOOD_BY_IDX.get(day.mood) : undefined;
        const dateLabel = formatEntryDate(key, todayKey);
        return { key, text, moodObj, dateLabel };
      })
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.text.toLowerCase().includes(q) ||
          entry.dateLabel.toLowerCase().includes(q) ||
          entry.key.includes(q) ||
          (entry.moodObj?.label.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.key.localeCompare(a.key));

    const countEl = container.querySelector('#jr-entries-count');
    if (countEl) {
      countEl.textContent =
        entries.length === 1 ? '1 entry' : `${entries.length} entries`;
    }

    if (!entries.length) {
      listEl.innerHTML = q
        ? `<div class="jr-empty"><strong>No matching entries</strong><span>Try a different word or date.</span></div>`
        : `<div class="jr-empty"><strong>Your first page awaits</strong><span>Write a few lines on the left page and they will be indexed here.</span></div>`;
      return;
    }

    listEl.innerHTML = entries
      .map((entry) => {
        const preview = entry.text.length > 140 ? `${entry.text.slice(0, 140).trim()}…` : entry.text;
        const isCurrent = entry.key === activeKey;
        return `
          <button type="button" class="jr-entry-card ${isCurrent ? 'active' : ''}" data-jr-jump="${esc(entry.key)}" aria-current="${isCurrent ? 'true' : 'false'}">
            <div class="jr-entry-meta">
              <strong>${esc(entry.dateLabel)}</strong>
              ${entry.moodObj ? `<span class="jr-entry-mood">${esc(entry.moodObj.emoji)} ${esc(entry.moodObj.label)}</span>` : ''}
            </div>
            <p class="jr-entry-snippet">${esc(preview)}</p>
          </button>`;
      })
      .join('');
  };

  const renderEditor = () => {
    const todayKey = deps.getTodayKey();
    const day = deps.getDayData(activeKey);
    const heading = formatHeadingDate(activeKey, todayKey);
    const prompt = REFLECTION_PROMPTS[promptIndexForDate(activeKey, promptOffset)];

    const dateTitle = container.querySelector('#jr-date-title');
    if (dateTitle) dateTitle.textContent = heading;

    const pageNum = container.querySelector('#jr-page-num');
    if (pageNum) pageNum.textContent = dayOfYearLabel(activeKey);

    const dateInput = container.querySelector('#jr-date-input') as HTMLInputElement | null;
    if (dateInput) dateInput.value = activeKey;

    const todayBtn = container.querySelector('#jr-today-btn') as HTMLButtonElement | null;
    if (todayBtn) todayBtn.hidden = activeKey === todayKey;

    const moodRow = container.querySelector('#jr-mood-row');
    if (moodRow) {
      moodRow.innerHTML = JOURNAL_MOODS.map(
        (m) => `
          <button type="button" class="jr-mood-btn ${day.mood === m.idx ? 'active' : ''}" data-jr-mood="${m.idx}" aria-pressed="${day.mood === m.idx}">
            <span aria-hidden="true">${m.emoji}</span>
            <span>${esc(m.label)}</span>
          </button>`,
      ).join('');
    }

    const promptEl = container.querySelector('#jr-prompt-text');
    if (promptEl) promptEl.textContent = prompt;

    const textarea = container.querySelector('#jr-textarea') as HTMLTextAreaElement | null;
    if (textarea && document.activeElement !== textarea) {
      textarea.value = String(day.journal || '');
    }

    const wordEl = container.querySelector('#jr-word-count');
    if (wordEl) {
      const words = String(day.journal || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      wordEl.textContent = words === 1 ? '1 word' : `${words} words`;
    }

    const statusEl = container.querySelector('#jr-save-status');
    if (statusEl) {
      statusEl.textContent = getSaveLabel();
      statusEl.setAttribute('data-state', saveStatus);
    }
  };

  const triggerPageTurn = (direction: 'next' | 'prev', prevSnapshotTitle: string, prevSnapshotText: string) => {
    const book = container.querySelector('#jr-book') as HTMLElement | null;
    const leaf = container.querySelector('#jr-turn-leaf') as HTMLElement | null;
    const ribbon = container.querySelector('#jr-ribbon') as HTMLElement | null;
    if (!book || !leaf || prefersReducedMotion()) return;

    if (flipTimer !== null) {
      window.clearTimeout(flipTimer);
      flipTimer = null;
    }

    leaf.classList.remove('flip-next', 'flip-prev', 'is-turning');
    book.classList.remove('turning-next', 'turning-prev');
    ribbon?.classList.remove('sway');

    const frontTitle = leaf.querySelector('.jr-leaf-title');
    const frontPreview = leaf.querySelector('.jr-leaf-preview');
    if (frontTitle) frontTitle.textContent = prevSnapshotTitle;
    if (frontPreview) frontPreview.textContent = prevSnapshotText;

    // Force reflow so rapid consecutive turns restart smoothly
    void leaf.offsetWidth;

    const dirClass = direction === 'next' ? 'flip-next' : 'flip-prev';
    leaf.classList.add('is-turning', dirClass);
    book.classList.add(direction === 'next' ? 'turning-next' : 'turning-prev');
    ribbon?.classList.add('sway');

    flipTimer = window.setTimeout(() => {
      flipTimer = null;
      leaf.classList.remove('is-turning', 'flip-next', 'flip-prev');
      book.classList.remove('turning-next', 'turning-prev');
      ribbon?.classList.remove('sway');
    }, 640);
  };

  const ensureShell = () => {
    if (mounted) return;
    mounted = true;

    container.innerHTML = `
      <header class="bento-page-head">
        <div>
          <div class="bento-page-eyebrow">PERSONAL NOTEBOOK</div>
          <h2 id="journal-title">Journal</h2>
          <p>Turn the page with the arrows, scroll wheel, or swipe.</p>
        </div>
        <button type="button" class="secondary-btn" id="jr-today-btn" hidden>Back to today</button>
      </header>
      <div class="jr-desk">
        <div class="jr-book" id="jr-book" role="region" aria-label="Open journal notebook">
          <div class="jr-ribbon" id="jr-ribbon" aria-hidden="true"></div>
          <div class="jr-spine-crease" aria-hidden="true"></div>

          <section class="jr-page jr-page-left" id="jr-page-left" aria-label="Journal entry editor">
            <div class="jr-editor-head">
              <div class="jr-date-nav">
                <button type="button" class="jr-icon-btn" id="jr-prev-day" aria-label="Previous page" title="Previous day">‹</button>
                <h3 class="jr-date-title" id="jr-date-title">Today</h3>
                <button type="button" class="jr-icon-btn" id="jr-next-day" aria-label="Next page" title="Next day">›</button>
              </div>
              <label class="jr-cal-btn" title="Jump to a date" aria-label="Pick a journal date">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                <input type="date" id="jr-date-input" class="jr-date-input" aria-label="Choose date">
              </label>
            </div>
            <div class="jr-mood-row" id="jr-mood-row" role="group" aria-label="How are you feeling"></div>
            <div class="jr-prompt-row">
              <p class="jr-prompt" id="jr-prompt-text">What can you let go of?</p>
              <button type="button" class="jr-prompt-cycle" id="jr-prompt-cycle" title="Show another prompt" aria-label="Show another prompt">Another prompt</button>
            </div>
            <div class="jr-sheet-wrap">
              <textarea
                id="jr-textarea"
                class="jr-textarea"
                placeholder="Write freely about your day…"
                aria-label="Journal entry"
              ></textarea>
            </div>
            <div class="jr-editor-foot">
              <span class="jr-page-num" id="jr-page-num">p. 1</span>
              <span class="jr-word-count" id="jr-word-count">0 words</span>
              <span class="jr-save-status" id="jr-save-status" data-state="saved">Ready to write</span>
            </div>
            <button type="button" class="jr-corner-curl jr-curl-left" id="jr-curl-prev" title="Flip to previous day" aria-label="Previous day"></button>
            <button type="button" class="jr-corner-curl jr-curl-right" id="jr-curl-next" title="Flip to next day" aria-label="Next day"></button>
          </section>

          <aside class="jr-page jr-page-right" aria-label="Journal entries index">
            <div class="jr-right-head">
              <span class="jr-index-title">Entries</span>
              <span id="jr-entries-count" class="jr-index-count">0 entries</span>
            </div>
            <div class="jr-search-wrap">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="search" id="jr-search" class="jr-search-input" placeholder="Search your journal" aria-label="Search your journal">
            </div>
            <div class="jr-entries-list" id="jr-entries-list"></div>
            <div class="jr-right-foot">
              <span class="jr-turn-hint">Scroll or swipe to turn pages</span>
              <span class="jr-page-num">Index</span>
            </div>
          </aside>

          <div class="jr-turn-leaf" id="jr-turn-leaf" aria-hidden="true">
            <div class="jr-leaf-face jr-leaf-front">
              <div class="jr-leaf-title"></div>
              <div class="jr-leaf-preview"></div>
            </div>
            <div class="jr-leaf-face jr-leaf-back"></div>
          </div>
        </div>
      </div>
    `;

    const flushSave = () => {
      if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      saveStatus = 'saved';
      deps.onPersistImmediate();
      const statusEl = container.querySelector('#jr-save-status');
      if (statusEl) {
        statusEl.textContent = getSaveLabel();
        statusEl.setAttribute('data-state', 'saved');
      }
    };

    const setDate = (nextKey: string, animate = true) => {
      if (!nextKey || !/^\d{4}-\d{2}-\d{2}$/.test(nextKey)) return;
      if (nextKey === activeKey) return;
      if (saveTimer !== null) flushSave();

      const direction: 'next' | 'prev' = nextKey > activeKey ? 'next' : 'prev';
      const oldHeading = formatHeadingDate(activeKey, deps.getTodayKey());
      const oldText = String(deps.getDayData(activeKey).journal || '').slice(0, 320);

      activeKey = nextKey;
      promptOffset = 0;

      if (animate) {
        triggerPageTurn(direction, oldHeading, oldText);
      }

      const textarea = container.querySelector('#jr-textarea') as HTMLTextAreaElement | null;
      if (textarea) textarea.value = String(deps.getDayData(activeKey).journal || '');

      const leftPage = container.querySelector('#jr-page-left') as HTMLElement | null;
      if (leftPage && !prefersReducedMotion()) {
        leftPage.classList.remove('page-settle-next', 'page-settle-prev');
        void leftPage.offsetWidth;
        leftPage.classList.add(direction === 'next' ? 'page-settle-next' : 'page-settle-prev');
      }

      renderEditor();
      renderEntriesList();
    };

    const stepDays = (delta: number) => {
      setDate(toKey(addDays(parseKey(activeKey), delta)), true);
    };

    container.querySelector('#jr-prev-day')?.addEventListener('click', () => stepDays(-1));
    container.querySelector('#jr-next-day')?.addEventListener('click', () => stepDays(1));
    container.querySelector('#jr-curl-prev')?.addEventListener('click', () => stepDays(-1));
    container.querySelector('#jr-curl-next')?.addEventListener('click', () => stepDays(1));
    container.querySelector('#jr-today-btn')?.addEventListener('click', () => {
      setDate(deps.getTodayKey(), true);
    });
    container.querySelector('#jr-date-input')?.addEventListener('change', (e) => {
      const val = (e.currentTarget as HTMLInputElement).value;
      if (val) setDate(val, true);
    });
    container.querySelector('#jr-prompt-cycle')?.addEventListener('click', () => {
      promptOffset = (promptOffset + 1) % REFLECTION_PROMPTS.length;
      const promptEl = container.querySelector('#jr-prompt-text');
      if (promptEl) {
        promptEl.textContent = REFLECTION_PROMPTS[promptIndexForDate(activeKey, promptOffset)];
      }
    });

    // Scroll wheel on the left page (when not actively scrolling inside textarea or entries list) flips pages smoothly
    const bookEl = container.querySelector('#jr-book') as HTMLElement | null;
    bookEl?.addEventListener(
      'wheel',
      (e) => {
        if (wheelCooldown || Math.abs(e.deltaY) < 28) return;
        const target = e.target as HTMLElement;
        if (target.closest('.jr-entries-list')) return;
        const ta = target.closest('#jr-textarea') as HTMLTextAreaElement | null;
        if (ta && ta.scrollHeight > ta.clientHeight + 4) {
          const atTop = ta.scrollTop <= 0 && e.deltaY < 0;
          const atBottom = ta.scrollTop + ta.clientHeight >= ta.scrollHeight - 2 && e.deltaY > 0;
          if (!atTop && !atBottom) return;
        }
        e.preventDefault();
        wheelCooldown = true;
        stepDays(e.deltaY > 0 ? 1 : -1);
        window.setTimeout(() => {
          wheelCooldown = false;
        }, 560);
      },
      { passive: false },
    );

    // Touch swipe left/right on the left page flips pages smoothly
    const leftPageEl = container.querySelector('#jr-page-left') as HTMLElement | null;
    let touchStartX: number | null = null;
    let touchStartY: number | null = null;
    leftPageEl?.addEventListener(
      'touchstart',
      (e) => {
        const t = e.touches[0];
        if (!t) return;
        touchStartX = t.clientX;
        touchStartY = t.clientY;
      },
      { passive: true },
    );
    leftPageEl?.addEventListener(
      'touchend',
      (e) => {
        if (touchStartX === null || touchStartY === null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - touchStartX;
        const dy = t.clientY - touchStartY;
        touchStartX = null;
        touchStartY = null;
        if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          stepDays(dx < 0 ? 1 : -1);
        }
      },
      { passive: true },
    );

    container.querySelector('#jr-mood-row')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('[data-jr-mood]') as HTMLButtonElement | null;
      if (!btn) return;
      const idx = Number(btn.dataset.jrMood);
      const day = deps.ensureDayData(activeKey);
      day.mood = day.mood === idx ? null : idx;
      saveStatus = 'saved';
      deps.onPersistImmediate();
      if (day.mood != null && deps.onMoodBurst) {
        const r = btn.getBoundingClientRect();
        deps.onMoodBurst(r.left + r.width / 2, r.top + r.height / 2);
      }
      renderEditor();
      renderEntriesList();
    });

    container.querySelector('#jr-textarea')?.addEventListener('input', (e) => {
      const val = (e.currentTarget as HTMLTextAreaElement).value;
      const day = deps.ensureDayData(activeKey);
      day.journal = val;
      saveStatus = 'saving';

      const statusEl = container.querySelector('#jr-save-status');
      if (statusEl) {
        statusEl.textContent = 'Saving…';
        statusEl.setAttribute('data-state', 'saving');
      }

      const wordEl = container.querySelector('#jr-word-count');
      if (wordEl) {
        const words = val.trim().split(/\s+/).filter(Boolean).length;
        wordEl.textContent = words === 1 ? '1 word' : `${words} words`;
      }

      renderEntriesList();

      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        saveStatus = 'saved';
        deps.onPersistDebounced();
        const el = container.querySelector('#jr-save-status');
        if (el) {
          el.textContent = getSaveLabel();
          el.setAttribute('data-state', 'saved');
        }
      }, 450);
    });

    container.querySelector('#jr-textarea')?.addEventListener('blur', () => {
      if (saveTimer !== null) flushSave();
    });

    container.querySelector('#jr-search')?.addEventListener('input', (e) => {
      searchTerm = (e.currentTarget as HTMLInputElement).value;
      renderEntriesList();
    });

    container.querySelector('#jr-entries-list')?.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest('[data-jr-jump]') as HTMLButtonElement | null;
      if (!card || !card.dataset.jrJump) return;
      setDate(card.dataset.jrJump, true);
    });
  };

  return {
    render() {
      ensureShell();
      renderEditor();
      renderEntriesList();
    },
    setDate(nextKey: string) {
      if (!nextKey || !/^\d{4}-\d{2}-\d{2}$/.test(nextKey)) return;
      activeKey = nextKey;
      promptOffset = 0;
      ensureShell();
      const textarea = container.querySelector('#jr-textarea') as HTMLTextAreaElement | null;
      if (textarea) textarea.value = String(deps.getDayData(activeKey).journal || '');
      renderEditor();
      renderEntriesList();
    },
  };
}
