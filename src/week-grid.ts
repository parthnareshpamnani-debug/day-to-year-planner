export type WeekEventSource = 'task' | 'workout' | 'study';

export type WeekEventCategory =
  | 'personal'
  | 'work'
  | 'wellness'
  | 'home'
  | 'study'
  | 'other';

export interface WeekGridEvent {
  source: WeekEventSource;
  dateKey: string;
  index: number;
  title: string;
  detail: string;
  time: string; // HH:MM (24h)
  endTime?: string; // HH:MM (24h)
  duration?: number; // minutes
  kind: string;
  done: boolean;
}

export interface WeekGridBridge {
  getWeekEvents: (dateKeys: string[]) => WeekGridEvent[];
  moveEvent: (payload: {
    source: WeekEventSource;
    fromDate: string;
    index: number;
    toDate: string;
    newTime: string;
    duration: number;
  }) => void;
  resizeEvent: (payload: {
    source: WeekEventSource;
    dateKey: string;
    index: number;
    newTime: string;
    duration: number;
  }) => void;
  toggleEventDone: (source: WeekEventSource, dateKey: string, index: number, nextDone: boolean) => void;
  openCreateAt: (dateKey: string, time: string, duration?: number) => void;
  openEditEvent: (ev: WeekGridEvent) => void;
  selectDate: (dateKey: string, openDay?: boolean) => void;
  shiftWeek: (delta: number) => void;
  goToday: () => void;
}

const HOUR_HEIGHT = 64; // px per hour
const SNAP_MINUTES = 15;
const MIN_DURATION = 15;
const MAX_MINUTES = 24 * 60;
const START_HOUR = 0;
const END_HOUR = 24;
const TOTAL_HOURS = END_HOUR - START_HOUR;
const GRID_HEIGHT = TOTAL_HOURS * HOUR_HEIGHT;
const DEFAULT_SCROLL_HOUR = 7; // matches screenshot starting at 7 am

let savedScrollTop: number | null = null;
let savedScrollLeft: number | null = null;
let activeCleanup: (() => void) | null = null;

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) =>
    ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch] || ch),
  );
}

export function normalizeCategory(rawKind: string, source: WeekEventSource): WeekEventCategory {
  if (source === 'workout') return 'wellness';
  if (source === 'study') return 'study';
  const k = String(rawKind || 'personal').trim().toLowerCase();
  if (k === 'work' || k === 'career' || k === 'meeting') return 'work';
  if (k === 'wellness' || k === 'health' || k === 'fitness' || k === 'gym' || k === 'workout') return 'wellness';
  if (k === 'home' || k === 'errand' || k === 'chore') return 'home';
  if (k === 'study' || k === 'learning' || k === 'focus') return 'study';
  if (k === 'other') return 'other';
  return 'personal';
}

export function parseMinutes(hhmm: string | undefined, fallback = 12 * 60): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return fallback;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return h * 60 + min;
}

export function minutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function defaultDurationFor(source: WeekEventSource): number {
  if (source === 'workout') return 45;
  if (source === 'study') return 60;
  return 75;
}

export function getEventDuration(ev: WeekGridEvent): number {
  const explicit = Number(ev.duration);
  if (Number.isFinite(explicit) && explicit >= MIN_DURATION) {
    return Math.min(12 * 60, Math.round(explicit / 5) * 5);
  }
  if (ev.endTime) {
    const start = parseMinutes(ev.time, 9 * 60);
    const end = parseMinutes(ev.endTime, start + defaultDurationFor(ev.source));
    if (end > start) return Math.min(12 * 60, end - start);
  }
  return defaultDurationFor(ev.source);
}

export function formatShortTime12(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % MAX_MINUTES) + MAX_MINUTES) % MAX_MINUTES;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatHourAxis(hour: number): string {
  if (hour === 0) return '12 am';
  if (hour === 12) return '12 pm';
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}

function formatDateKeyLocal(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseDateKeyLocal(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDaysLocal(date: Date, delta: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + delta);
  return copy;
}

function snapMinutes(rawMinutes: number): number {
  const snapped = Math.round(rawMinutes / SNAP_MINUTES) * SNAP_MINUTES;
  return Math.max(0, Math.min(MAX_MINUTES - MIN_DURATION, snapped));
}

interface PositionedEvent {
  event: WeekGridEvent;
  startMin: number;
  endMin: number;
  duration: number;
  category: WeekEventCategory;
  lane: number;
  laneCount: number;
}

/**
 * Simple sweep-line column packing so overlapping events sit side by side cleanly.
 */
function layoutDayEvents(events: WeekGridEvent[]): PositionedEvent[] {
  const items: PositionedEvent[] = events
    .map((ev) => {
      const startMin = parseMinutes(ev.time, 9 * 60);
      const duration = getEventDuration(ev);
      const endMin = Math.min(MAX_MINUTES, startMin + duration);
      return {
        event: ev,
        startMin,
        endMin: Math.max(startMin + MIN_DURATION, endMin),
        duration,
        category: normalizeCategory(ev.kind, ev.source),
        lane: 0,
        laneCount: 1,
      };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  let cluster: PositionedEvent[] = [];
  let clusterEnd = -1;
  let laneEnds: number[] = [];

  const finalizeCluster = () => {
    const count = Math.max(1, laneEnds.length);
    for (const item of cluster) {
      item.laneCount = count;
    }
    cluster = [];
    laneEnds = [];
  };

  for (const item of items) {
    if (cluster.length && item.startMin >= clusterEnd) {
      finalizeCluster();
    }
    let placed = -1;
    for (let i = 0; i < laneEnds.length; i++) {
      if (laneEnds[i] <= item.startMin) {
        placed = i;
        break;
      }
    }
    if (placed === -1) {
      placed = laneEnds.length;
      laneEnds.push(item.endMin);
    } else {
      laneEnds[placed] = item.endMin;
    }
    item.lane = placed;
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  if (cluster.length) finalizeCluster();

  return items;
}

export function renderWeekGridHtml(weekStartDate: Date, selectedKey: string, todayKey: string): string {
  const days = Array.from({ length: 7 }, (_, i) => addDaysLocal(weekStartDate, i));
  const dateKeys = days.map(formatDateKeyLocal);
  const first = days[0];
  const last = days[6];
  const sameYear = first.getFullYear() === last.getFullYear();
  const rangeLabel = sameYear
    ? `${first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : `${first.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} – ${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  const hourRows = Array.from({ length: TOTAL_HOURS }, (_, h) => {
    const hour = START_HOUR + h;
    return `<div class="wk-axis-hour" style="height:${HOUR_HEIGHT}px"><span>${formatHourAxis(hour)}</span></div>`;
  }).join('');

  const hourLines = Array.from({ length: TOTAL_HOURS }, (_, h) => {
    const top = h * HOUR_HEIGHT;
    return `<div class="wk-hour-line" style="top:${top}px"></div><div class="wk-half-line" style="top:${top + HOUR_HEIGHT / 2}px"></div>`;
  }).join('');

  const headCols = days
    .map((day, i) => {
      const key = dateKeys[i];
      const isSelected = key === selectedKey;
      const isToday = key === todayKey;
      const dow = day.toLocaleDateString(undefined, { weekday: 'short' });
      return `<button type="button" class="wk-day-head ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}" data-wk-select="${key}" title="Tap to select · Double-tap to open Day view">
        <span class="wk-day-pill">
          <span class="wk-day-num">${day.getDate()}</span>
          <span class="wk-day-dow">${esc(dow)}</span>
        </span>
      </button>`;
    })
    .join('');

  const dayCols = dateKeys
    .map((key) => {
      const isSelected = key === selectedKey;
      const isToday = key === todayKey;
      return `<div class="wk-day-col ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}" data-wk-date="${key}" style="height:${GRID_HEIGHT}px">${hourLines}</div>`;
    })
    .join('');

  return `
  <section class="wk-shell" aria-label="Weekly time-grid calendar">
    <div class="wk-toolbar">
      <div class="wk-toolbar-left">
        <h2 class="wk-range-title">${esc(rangeLabel)}</h2>
        <div class="wk-toolbar-nav" role="group" aria-label="Week navigation">
          <button type="button" class="wk-nav-btn" data-wk-shift="-1" aria-label="Previous week">‹</button>
          <button type="button" class="wk-nav-btn" data-wk-shift="1" aria-label="Next week">›</button>
          <button type="button" class="wk-today-btn" data-wk-today>Today</button>
        </div>
      </div>
      <div class="wk-toolbar-right">
        <span class="wk-drag-hint">Drag any block to any day or time · Drag bottom edge to resize</span>
        <button type="button" class="wk-new-btn" data-wk-new>＋ New task</button>
      </div>
    </div>

    <div class="wk-scroller" id="wk-scroller">
      <div class="wk-canvas" id="wk-canvas">
        <div class="wk-head-row">
          <div class="wk-axis-corner" aria-hidden="true"></div>
          <div class="wk-head-days">${headCols}</div>
        </div>
        <div class="wk-body-row">
          <div class="wk-axis-col" style="height:${GRID_HEIGHT}px" aria-hidden="true">${hourRows}</div>
          <div class="wk-days-grid" id="wk-days-grid">${dayCols}</div>
        </div>
      </div>
    </div>

    <div class="wk-legend" aria-label="Category colors">
      <span><i class="dot-personal"></i>Personal</span>
      <span><i class="dot-work"></i>Work</span>
      <span><i class="dot-wellness"></i>Wellness</span>
      <span><i class="dot-home"></i>Home</span>
      <span><i class="dot-study"></i>Study</span>
      <span><i class="dot-other"></i>Other</span>
    </div>
  </section>`;
}

export function mountWeekGrid(
  root: HTMLElement,
  weekStartDate: Date,
  selectedKey: string,
  todayKey: string,
  bridge: WeekGridBridge,
): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  const prevScroller = root.querySelector<HTMLElement>('#wk-scroller');
  if (prevScroller) {
    savedScrollTop = prevScroller.scrollTop;
    savedScrollLeft = prevScroller.scrollLeft;
  }

  const days = Array.from({ length: 7 }, (_, i) => addDaysLocal(weekStartDate, i));
  const dateKeys = days.map(formatDateKeyLocal);

  root.innerHTML = renderWeekGridHtml(weekStartDate, selectedKey, todayKey);

  const scroller = root.querySelector<HTMLElement>('#wk-scroller');
  const daysGrid = root.querySelector<HTMLElement>('#wk-days-grid');
  if (!scroller || !daysGrid) return;

  // Populate event cards in each day column with overlap column packing
  const allEvents = bridge.getWeekEvents(dateKeys);
  const byDate = new Map<string, WeekGridEvent[]>();
  for (const key of dateKeys) byDate.set(key, []);
  for (const ev of allEvents) {
    const list = byDate.get(ev.dateKey);
    if (list) list.push(ev);
  }

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  for (const key of dateKeys) {
    const col = daysGrid.querySelector<HTMLElement>(`.wk-day-col[data-wk-date="${key}"]`);
    if (!col) continue;

    const positioned = layoutDayEvents(byDate.get(key) || []);
    const frag = document.createDocumentFragment();

    for (const item of positioned) {
      const { event: ev, startMin, endMin, duration, category, lane, laneCount } = item;
      const top = (startMin / 60) * HOUR_HEIGHT;
      const height = Math.max(28, ((endMin - startMin) / 60) * HOUR_HEIGHT - 2);
      const widthPct = 100 / laneCount;
      const leftPct = lane * widthPct;
      const isCompact = height < 44;
      const timeRange = `${formatShortTime12(startMin)} – ${formatShortTime12(startMin + duration)}`;

      const card = document.createElement('article');
      card.className = `wk-event cat-${category} ${ev.done ? 'is-done' : ''} ${isCompact ? 'is-compact' : ''}`;
      card.style.top = `${top + 1}px`;
      card.style.height = `${height}px`;
      card.style.left = `calc(${leftPct}% + 3px)`;
      card.style.width = `calc(${widthPct}% - 6px)`;
      card.dataset.source = ev.source;
      card.dataset.date = ev.dateKey;
      card.dataset.index = String(ev.index);
      card.dataset.startMin = String(startMin);
      card.dataset.duration = String(duration);
      card.tabIndex = 0;
      card.setAttribute('aria-label', `${ev.title}, ${timeRange}`);

      card.innerHTML = `
        <div class="wk-event-inner">
          <div class="wk-event-top">
            <span class="wk-event-title">${esc(ev.title)}</span>
            <button type="button" class="wk-event-check" data-wk-check aria-label="Mark ${esc(ev.title)} ${ev.done ? 'incomplete' : 'complete'}" aria-pressed="${ev.done ? 'true' : 'false'}">${ev.done ? '✓' : ''}</button>
          </div>
          <div class="wk-event-time">${esc(timeRange)}</div>
        </div>
        <div class="wk-resize-handle" data-wk-resize aria-hidden="true" title="Drag to change duration"></div>
      `;

      // Store reference so click opens edit reliably
      (card as HTMLElement & { __wkEvent?: WeekGridEvent }).__wkEvent = ev;
      frag.appendChild(card);
    }

    if (key === todayKey) {
      const nowLine = document.createElement('div');
      nowLine.className = 'wk-now-line';
      nowLine.style.top = `${(nowMinutes / 60) * HOUR_HEIGHT}px`;
      nowLine.innerHTML = '<i aria-hidden="true"></i>';
      frag.appendChild(nowLine);
    }

    col.appendChild(frag);
  }

  // Restore scroll position (or default gently to 7 am like screenshot)
  if (savedScrollTop !== null) {
    scroller.scrollTop = savedScrollTop;
  } else {
    scroller.scrollTop = DEFAULT_SCROLL_HOUR * HOUR_HEIGHT - 8;
  }
  if (savedScrollLeft !== null) {
    scroller.scrollLeft = savedScrollLeft;
  }

  const onScroll = () => {
    savedScrollTop = scroller.scrollTop;
    savedScrollLeft = scroller.scrollLeft;
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });

  // Toolbar navigation buttons
  const onToolbarClick = (e: Event) => {
    const target = e.target as HTMLElement;
    const shiftBtn = target.closest<HTMLElement>('[data-wk-shift]');
    if (shiftBtn) {
      bridge.shiftWeek(Number(shiftBtn.dataset.wkShift) || 0);
      return;
    }
    if (target.closest('[data-wk-today]')) {
      savedScrollTop = DEFAULT_SCROLL_HOUR * HOUR_HEIGHT - 8;
      bridge.goToday();
      return;
    }
    if (target.closest('[data-wk-new]')) {
      const startMin = Math.max(6 * 60, Math.min(22 * 60, snapMinutes(nowMinutes + 30)));
      bridge.openCreateAt(selectedKey, minutesToHHMM(startMin), 60);
      return;
    }
    const dayHead = target.closest<HTMLElement>('[data-wk-select]');
    if (dayHead?.dataset.wkSelect) {
      bridge.selectDate(dayHead.dataset.wkSelect, false);
    }
  };

  const onHeadDblClick = (e: Event) => {
    const dayHead = (e.target as HTMLElement).closest<HTMLElement>('[data-wk-select]');
    if (dayHead?.dataset.wkSelect) {
      bridge.selectDate(dayHead.dataset.wkSelect, true);
    }
  };

  root.addEventListener('click', onToolbarClick);
  root.addEventListener('dblclick', onHeadDblClick);

  // Locate day column + snapped time from client coordinates
  const findDropTarget = (clientX: number, clientY: number) => {
    const cols = Array.from(daysGrid.querySelectorAll<HTMLElement>('.wk-day-col'));
    if (!cols.length) return null;

    let targetCol: HTMLElement | null = null;
    for (const col of cols) {
      const rect = col.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right) {
        targetCol = col;
        break;
      }
    }
    if (!targetCol) {
      const firstRect = cols[0].getBoundingClientRect();
      targetCol = clientX < firstRect.left ? cols[0] : cols[cols.length - 1];
    }

    const colRect = targetCol.getBoundingClientRect();
    const relY = clientY - colRect.top;
    const rawMinutes = (relY / HOUR_HEIGHT) * 60;
    return {
      col: targetCol,
      dateKey: targetCol.dataset.wkDate || selectedKey,
      rawMinutes,
      colRect,
    };
  };

  // Auto-scroll while dragging near edges of the scrollable container
  let autoScrollRaf = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let isPointerActive = false;

  const stopAutoScroll = () => {
    if (autoScrollRaf) {
      cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = 0;
    }
  };

  const runAutoScroll = (onTick: () => void) => {
    stopAutoScroll();
    const step = () => {
      if (!isPointerActive) return;
      const rect = scroller.getBoundingClientRect();
      const edgeY = 58;
      const edgeX = 48;
      let dy = 0;
      let dx = 0;

      if (lastPointerY < rect.top + edgeY) {
        dy = -Math.ceil((rect.top + edgeY - lastPointerY) * 0.25);
      } else if (lastPointerY > rect.bottom - edgeY) {
        dy = Math.ceil((lastPointerY - (rect.bottom - edgeY)) * 0.25);
      }
      if (lastPointerX < rect.left + edgeX) {
        dx = -Math.ceil((rect.left + edgeX - lastPointerX) * 0.22);
      } else if (lastPointerX > rect.right - edgeX) {
        dx = Math.ceil((lastPointerX - (rect.right - edgeX)) * 0.22);
      }

      if (dy !== 0 || dx !== 0) {
        scroller.scrollTop += dy;
        scroller.scrollLeft += dx;
        onTick();
      }
      autoScrollRaf = requestAnimationFrame(step);
    };
    autoScrollRaf = requestAnimationFrame(step);
  };

  // Click empty time slot to add a task right at that date + time
  const onGridClick = (e: MouseEvent) => {
    if (Date.now() < suppressClickUntil) return;
    const target = e.target as HTMLElement;
    const checkBtn = target.closest<HTMLElement>('[data-wk-check]');
    if (checkBtn) {
      e.stopPropagation();
      const card = checkBtn.closest<HTMLElement>('.wk-event') as (HTMLElement & { __wkEvent?: WeekGridEvent }) | null;
      const ev = card?.__wkEvent;
      if (ev) bridge.toggleEventDone(ev.source, ev.dateKey, ev.index, !ev.done);
      return;
    }

    const card = target.closest<HTMLElement>('.wk-event') as (HTMLElement & { __wkEvent?: WeekGridEvent }) | null;
    if (card?.__wkEvent) {
      if (target.closest('[data-wk-resize]')) return;
      bridge.openEditEvent(card.__wkEvent);
      return;
    }

    const col = target.closest<HTMLElement>('.wk-day-col');
    if (col?.dataset.wkDate) {
      const rect = col.getBoundingClientRect();
      const relY = e.clientY - rect.top;
      const startMin = Math.floor(((relY / HOUR_HEIGHT) * 60) / 30) * 30;
      const clamped = Math.max(0, Math.min(23 * 60 + 30, startMin));
      bridge.openCreateAt(col.dataset.wkDate, minutesToHHMM(clamped), 60);
    }
  };

  daysGrid.addEventListener('click', onGridClick);

  let suppressClickUntil = 0;

  // Pointer drag (move) & bottom-edge resize
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-wk-check]')) return;

    const card = target.closest<HTMLElement>('.wk-event') as (HTMLElement & { __wkEvent?: WeekGridEvent }) | null;
    if (!card || !card.__wkEvent) return;

    const ev = card.__wkEvent;
    const isResize = Boolean(target.closest('[data-wk-resize]'));
    const pointerId = e.pointerId;
    const pointerType = e.pointerType;
    const startX = e.clientX;
    const startY = e.clientY;
    const cardRect = card.getBoundingClientRect();
    const grabOffsetY = startY - cardRect.top;
    const origStartMin = Number(card.dataset.startMin) || parseMinutes(ev.time, 9 * 60);
    const origDuration = Number(card.dataset.duration) || getEventDuration(ev);
    const category = normalizeCategory(ev.kind, ev.source);

    let mode: 'pending' | 'move' | 'resize' = isResize ? 'resize' : 'pending';
    let holdTimer: number | null = null;
    let ghostEl: HTMLElement | null = null;
    let floatingEl: HTMLElement | null = null;
    let currentToDate = ev.dateKey;
    let currentStartMin = origStartMin;
    let currentDuration = origDuration;
    let lastColHighlight: HTMLElement | null = null;

    isPointerActive = true;
    lastPointerX = startX;
    lastPointerY = startY;

    const clearColHighlight = () => {
      if (lastColHighlight) {
        lastColHighlight.classList.remove('is-drop-target');
        lastColHighlight = null;
      }
    };

    const ensureGhost = (col: HTMLElement) => {
      if (!ghostEl) {
        ghostEl = document.createElement('div');
        ghostEl.className = `wk-drop-ghost cat-${category}`;
        ghostEl.innerHTML = '<strong class="wk-ghost-title"></strong><span class="wk-ghost-time"></span>';
      }
      if (ghostEl.parentElement !== col) {
        col.appendChild(ghostEl);
      }
      clearColHighlight();
      col.classList.add('is-drop-target');
      lastColHighlight = col;
      return ghostEl;
    };

    const updateMoveVisual = (clientX: number, clientY: number) => {
      const hit = findDropTarget(clientX, clientY);
      if (!hit) return;

      const rawStart = hit.rawMinutes - (grabOffsetY / HOUR_HEIGHT) * 60;
      const snappedStart = Math.max(0, Math.min(MAX_MINUTES - origDuration, snapMinutes(rawStart)));
      currentToDate = hit.dateKey;
      currentStartMin = snappedStart;
      currentDuration = origDuration;

      const ghost = ensureGhost(hit.col);
      const top = (snappedStart / 60) * HOUR_HEIGHT;
      const height = Math.max(28, (origDuration / 60) * HOUR_HEIGHT - 2);
      ghost.style.top = `${top + 1}px`;
      ghost.style.height = `${height}px`;
      const dayLabel = parseDateKeyLocal(currentToDate).toLocaleDateString(undefined, { weekday: 'short' });
      const timeRange = `${formatShortTime12(snappedStart)} – ${formatShortTime12(snappedStart + origDuration)}`;
      const titleEl = ghost.querySelector('.wk-ghost-title');
      const timeEl = ghost.querySelector('.wk-ghost-time');
      if (titleEl) titleEl.textContent = ev.title;
      if (timeEl) timeEl.textContent = `${dayLabel} · ${timeRange}`;

      if (floatingEl) {
        floatingEl.style.transform = `translate3d(${Math.round(clientX - cardRect.width / 2)}px, ${Math.round(clientY - grabOffsetY)}px, 0) scale(1.03)`;
      }
    };

    const updateResizeVisual = (clientY: number) => {
      const col = card.parentElement as HTMLElement | null;
      if (!col) return;
      const colRect = col.getBoundingClientRect();
      const pointerMin = ((clientY - colRect.top) / HOUR_HEIGHT) * 60;
      const snappedEnd = Math.max(origStartMin + MIN_DURATION, Math.min(MAX_MINUTES, Math.round(pointerMin / SNAP_MINUTES) * SNAP_MINUTES));
      currentDuration = snappedEnd - origStartMin;
      const height = Math.max(26, (currentDuration / 60) * HOUR_HEIGHT - 2);
      card.style.height = `${height}px`;
      card.classList.add('is-resizing');
      const timeEl = card.querySelector('.wk-event-time');
      if (timeEl) {
        timeEl.textContent = `${formatShortTime12(origStartMin)} – ${formatShortTime12(origStartMin + currentDuration)}`;
      }
    };

    const startMoveDrag = () => {
      if (mode === 'move') return;
      mode = 'move';
      card.classList.add('is-drag-source');
      document.body.classList.add('wk-is-dragging');
      if (navigator.vibrate) {
        try { navigator.vibrate(10); } catch { /* ignore */ }
      }

      floatingEl = document.createElement('div');
      floatingEl.className = `wk-drag-floating cat-${category}`;
      floatingEl.style.width = `${Math.max(108, Math.min(220, cardRect.width))}px`;
      floatingEl.style.height = `${Math.max(38, cardRect.height)}px`;
      floatingEl.innerHTML = `<div class="wk-event-title">${esc(ev.title)}</div><div class="wk-event-time">${esc(formatShortTime12(origStartMin))} – ${esc(formatShortTime12(origStartMin + origDuration))}</div>`;
      document.body.appendChild(floatingEl);

      updateMoveVisual(lastPointerX, lastPointerY);
      runAutoScroll(() => updateMoveVisual(lastPointerX, lastPointerY));
    };

    if (mode === 'resize') {
      e.preventDefault();
      e.stopPropagation();
      document.body.classList.add('wk-is-resizing');
      try { card.setPointerCapture(pointerId); } catch { /* ignore */ }
      runAutoScroll(() => updateResizeVisual(lastPointerY));
    } else if (pointerType === 'touch') {
      // Short press-and-hold on touch so quick swipes still scroll the calendar smoothly
      holdTimer = window.setTimeout(() => {
        holdTimer = null;
        startMoveDrag();
        try { card.setPointerCapture(pointerId); } catch { /* ignore */ }
      }, 170);
    }

    const onMove = (evMove: PointerEvent) => {
      if (evMove.pointerId !== pointerId) return;
      lastPointerX = evMove.clientX;
      lastPointerY = evMove.clientY;
      const dist = Math.hypot(evMove.clientX - startX, evMove.clientY - startY);

      if (mode === 'pending') {
        if (pointerType === 'touch') {
          if (dist > 10 && holdTimer !== null) {
            clearTimeout(holdTimer);
            holdTimer = null;
            cleanup();
          }
          return;
        }
        if (dist >= 5) {
          evMove.preventDefault();
          startMoveDrag();
          try { card.setPointerCapture(pointerId); } catch { /* ignore */ }
        }
        return;
      }

      evMove.preventDefault();
      if (mode === 'move') {
        updateMoveVisual(evMove.clientX, evMove.clientY);
      } else if (mode === 'resize') {
        updateResizeVisual(evMove.clientY);
      }
    };

    const cleanup = () => {
      isPointerActive = false;
      stopAutoScroll();
      if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      clearColHighlight();
      card.classList.remove('is-drag-source', 'is-resizing');
      document.body.classList.remove('wk-is-dragging', 'wk-is-resizing');
      ghostEl?.remove();
      ghostEl = null;
      floatingEl?.remove();
      floatingEl = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const onUp = (evUp: PointerEvent) => {
      if (evUp.pointerId !== pointerId) return;
      const finishedMode = mode;
      cleanup();

      if (finishedMode === 'move') {
        suppressClickUntil = Date.now() + 260;
        const changedDate = currentToDate !== ev.dateKey;
        const changedTime = currentStartMin !== origStartMin;
        if (changedDate || changedTime) {
          bridge.moveEvent({
            source: ev.source,
            fromDate: ev.dateKey,
            index: ev.index,
            toDate: currentToDate,
            newTime: minutesToHHMM(currentStartMin),
            duration: currentDuration,
          });
        }
      } else if (finishedMode === 'resize') {
        suppressClickUntil = Date.now() + 260;
        if (currentDuration !== origDuration) {
          bridge.resizeEvent({
            source: ev.source,
            dateKey: ev.dateKey,
            index: ev.index,
            newTime: minutesToHHMM(origStartMin),
            duration: currentDuration,
          });
        }
      }
    };

    const onCancel = (evCancel: PointerEvent) => {
      if (evCancel.pointerId !== pointerId) return;
      if (mode === 'resize') {
        card.style.height = `${Math.max(28, (origDuration / 60) * HOUR_HEIGHT - 2)}px`;
      }
      cleanup();
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  daysGrid.addEventListener('pointerdown', onPointerDown);

  activeCleanup = () => {
    stopAutoScroll();
    scroller.removeEventListener('scroll', onScroll);
    root.removeEventListener('click', onToolbarClick);
    root.removeEventListener('dblclick', onHeadDblClick);
    daysGrid.removeEventListener('click', onGridClick);
    daysGrid.removeEventListener('pointerdown', onPointerDown);
    document.body.classList.remove('wk-is-dragging', 'wk-is-resizing');
  };
}
