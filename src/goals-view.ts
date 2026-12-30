export interface GoalStep {
  id: string;
  text: string;
  done: boolean;
}

export interface GoalItem {
  id: string;
  title: string;
  why: string;
  steps: GoalStep[];
  targetText: string;
  targetCount: number;
  habitId: string;
  aimFor: string;
  createdAt: string;
}

export interface HabitRef {
  id: string;
  name: string;
}

export interface GoalDayRef {
  tasks?: Array<{ done?: boolean }>;
  exercises?: Array<{ done?: boolean }>;
  studySessions?: Array<{ done?: boolean }>;
  skin?: {
    am?: Array<{ done?: boolean }>;
    pm?: Array<{ done?: boolean }>;
  };
}

export interface GoalsDeps {
  getGoals: () => GoalItem[];
  setGoals: (next: GoalItem[]) => void;
  getHabits: () => HabitRef[];
  getHabitChecks: () => Record<string, string[]>;
  getAllDays: () => Record<string, GoalDayRef>;
  getTodayKey: () => string;
  getOpenQuickTaskCount: () => number;
  onPersistDebounced: () => void;
  onPersistImmediate: () => void;
  onToast: (msg: string) => void;
  onSelectDate?: (dateKey: string) => void;
  onUpdateNavBadge?: () => void;
}

const TARGET_YEAR = 2027;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const AIM_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'year', label: `Any time in ${TARGET_YEAR}` },
  { value: 'q1', label: 'Q1 (Jan – Mar)' },
  { value: 'q2', label: 'Q2 (Apr – Jun)' },
  { value: 'q3', label: 'Q3 (Jul – Sep)' },
  { value: 'q4', label: 'Q4 (Oct – Dec)' },
  ...FULL_MONTHS.map((m, i) => ({ value: `m-${i + 1}`, label: `${m} ${TARGET_YEAR}` })),
];

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c),
  );
}

function parseTargetNumber(text: string): number {
  const m = String(text || '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  const n = Math.floor(Number(m[1]));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function daysInMonth(year: number, monthIdx: number): number {
  return new Date(year, monthIdx + 1, 0).getDate();
}

function dateKey(year: number, monthIdx: number, day: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseKeyToLocalDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y || TARGET_YEAR, (m || 1) - 1, d || 1);
}

function aimLabelFor(val: string): string {
  return AIM_OPTIONS.find((o) => o.value === val)?.label || `Any time in ${TARGET_YEAR}`;
}

export function normalizeGoalItem(raw: unknown): GoalItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const steps = Array.isArray(r.steps)
    ? r.steps.map((s, idx) => {
        const sr = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        return {
          id: typeof sr.id === 'string' && sr.id ? sr.id : `step-${Date.now().toString(36)}-${idx}`,
          text: String(sr.text || ''),
          done: Boolean(sr.done),
        };
      })
    : [];
  return {
    id: typeof r.id === 'string' && r.id ? r.id : `goal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(r.title || 'Untitled goal'),
    why: String(r.why || ''),
    steps,
    targetText: String(r.targetText || ''),
    targetCount: Math.max(0, Math.floor(Number(r.targetCount) || 0)),
    habitId: String(r.habitId || ''),
    aimFor: typeof r.aimFor === 'string' && r.aimFor ? r.aimFor : 'year',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
  };
}

export interface GoalsController {
  render: () => void;
  getOpenCount: () => number;
}

export function mountGoalsWorkspace(container: HTMLElement, deps: GoalsDeps): GoalsController {
  let activeGoalId: string | null = null;
  let confirmDeleteId: string | null = null;
  let debounceTimer: number | null = null;
  let mounted = false;

  const schedulePersist = () => {
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      deps.onPersistDebounced();
    }, 450);
  };

  const flushPersist = () => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    deps.onPersistImmediate();
  };

  const countHabitCompletions = (habitId: string): number => {
    if (!habitId) return 0;
    const checks = deps.getHabitChecks() || {};
    let total = 0;
    for (const arr of Object.values(checks)) {
      if (Array.isArray(arr) && arr.includes(habitId)) total++;
    }
    return total;
  };

  const computeYearCountdown = (todayKey: string): string => {
    const todayDate = parseKeyToLocalDate(todayKey);
    const yearStart = new Date(TARGET_YEAR, 0, 1);
    const yearEnd = new Date(TARGET_YEAR + 1, 0, 1);
    const msDay = 86400000;
    if (todayDate < yearStart) {
      const diff = Math.round((yearStart.getTime() - todayDate.getTime()) / msDay);
      return diff === 1 ? 'Starts tomorrow' : `Starts in ${diff} days`;
    }
    if (todayDate >= yearEnd) {
      return `${TARGET_YEAR} complete`;
    }
    const dayNo = Math.floor((todayDate.getTime() - yearStart.getTime()) / msDay) + 1;
    const totalDays = Math.round((yearEnd.getTime() - yearStart.getTime()) / msDay);
    return `Day ${dayNo} of ${totalDays}`;
  };

  const dayFinishedSummary = (key: string): number => {
    const day = deps.getAllDays()[key];
    let count = 0;
    if (day) {
      count += (day.tasks || []).filter((t) => t.done).length;
      count += (day.exercises || []).filter((e) => e.done).length;
      count += (day.studySessions || []).filter((s) => s.done).length;
      count += (day.skin?.am || []).filter((s) => s.done).length;
      count += (day.skin?.pm || []).filter((s) => s.done).length;
    }
    const checks = deps.getHabitChecks()[key];
    if (Array.isArray(checks)) count += checks.length;
    return count;
  };

  const renderYearGrid = () => {
    const host = container.querySelector('#gl-year-panel');
    if (!host) return;
    const todayKey = deps.getTodayKey();
    const countdown = computeYearCountdown(todayKey);

    let finishedDays = 0;
    const rowsHtml = MONTH_NAMES.map((name, mIdx) => {
      const count = daysInMonth(TARGET_YEAR, mIdx);
      let dots = '';
      for (let d = 1; d <= count; d++) {
        const key = dateKey(TARGET_YEAR, mIdx, d);
        const doneCount = dayFinishedSummary(key);
        const isToday = key === todayKey;
        const isPast = key < todayKey;
        let state = 'ahead';
        if (isToday) state = doneCount > 0 ? 'today finished' : 'today';
        else if (doneCount > 0) {
          state = 'finished';
          finishedDays++;
        } else if (isPast) state = 'gone';

        const tooltip = doneCount > 0
          ? `${FULL_MONTHS[mIdx]} ${d}, ${TARGET_YEAR} · ${doneCount} completed`
          : isToday
            ? `${FULL_MONTHS[mIdx]} ${d}, ${TARGET_YEAR} · Today`
            : isPast
              ? `${FULL_MONTHS[mIdx]} ${d}, ${TARGET_YEAR} · Nothing logged`
              : `${FULL_MONTHS[mIdx]} ${d}, ${TARGET_YEAR} · Ahead`;

        dots += `<button type="button" class="gl-dot ${state}" data-gl-date="${key}" title="${esc(tooltip)}" aria-label="${esc(tooltip)}"></button>`;
      }
      return `
        <div class="gl-month-row">
          <span class="gl-month-label">${name}</span>
          <div class="gl-month-dots">${dots}</div>
        </div>`;
    }).join('');

    host.innerHTML = `
      <div class="gl-year-head">
        <div>
          <h3>${TARGET_YEAR}</h3>
          <span class="gl-year-sub">${finishedDays ? `${finishedDays} active ${finishedDays === 1 ? 'day' : 'days'} logged` : 'Your year in dots'}</span>
        </div>
        <span class="gl-year-countdown">${esc(countdown)}</span>
      </div>
      <div class="gl-months-grid">${rowsHtml}</div>
      <div class="gl-year-legend" aria-label="Calendar legend">
        <span><i class="gl-leg finished"></i>Something finished</span>
        <span><i class="gl-leg gone"></i>Day gone</span>
        <span><i class="gl-leg ahead"></i>Ahead</span>
        <span><i class="gl-leg today"></i>Today</span>
      </div>
    `;
  };

  const renderGoalsList = () => {
    const listHost = container.querySelector('#gl-goals-list');
    if (!listHost) return;

    const goals = deps.getGoals();
    const habits = deps.getHabits();

    if (goals.length && (!activeGoalId || !goals.some((g) => g.id === activeGoalId))) {
      activeGoalId = goals[0].id;
    }

    if (!goals.length) {
      listHost.innerHTML = `
        <div class="gl-empty">
          <strong>Set your first goal for ${TARGET_YEAR}</strong>
          <span>Write something meaningful above — like “Learn Spanish” or “Read 12 books” — then break it into small steps and link a habit.</span>
        </div>`;
      return;
    }

    listHost.innerHTML = goals
      .map((goal) => {
        const isOpen = goal.id === activeGoalId;
        const doneSteps = goal.steps.filter((s) => s.done).length;
        const totalSteps = goal.steps.length;
        const parsedTarget = parseTargetNumber(goal.targetText);
        const linkedHabit = habits.find((h) => h.id === goal.habitId) || null;
        const currentCount = linkedHabit ? countHabitCompletions(linkedHabit.id) : goal.targetCount;
        const stepPct = totalSteps ? Math.round((doneSteps / totalSteps) * 100) : 0;
        const countPct = parsedTarget ? Math.min(100, Math.round((currentCount / parsedTarget) * 100)) : 0;
        const displayPct = totalSteps ? stepPct : countPct;
        const isConfirming = confirmDeleteId === goal.id;

        const habitOptions = habits.length
          ? `<option value="">None (count manually)</option>` +
            habits
              .map(
                (h) =>
                  `<option value="${esc(h.id)}" ${goal.habitId === h.id ? 'selected' : ''}>${esc(h.name)}</option>`,
              )
              .join('')
          : `<option value="">No habits yet</option>`;

        const aimOptions = AIM_OPTIONS.map(
          (o) => `<option value="${esc(o.value)}" ${goal.aimFor === o.value ? 'selected' : ''}>${esc(o.label)}</option>`,
        ).join('');

        const metaParts: string[] = [aimLabelFor(goal.aimFor)];
        if (totalSteps) metaParts.push(`${doneSteps}/${totalSteps} steps`);
        if (parsedTarget) metaParts.push(`${currentCount}/${parsedTarget}${linkedHabit ? ` (${linkedHabit.name})` : ''}`);
        else if (goal.targetText.trim()) metaParts.push(goal.targetText.trim());
        else if (linkedHabit) metaParts.push(`${currentCount}× ${linkedHabit.name}`);

        if (!isOpen) {
          return `
            <article class="gl-goal-card collapsed" data-goal-id="${esc(goal.id)}">
              <button type="button" class="gl-goal-summary" data-gl-expand="${esc(goal.id)}" aria-expanded="false">
                <div class="gl-goal-summary-copy">
                  <h4>${esc(goal.title)}</h4>
                  <span class="gl-goal-meta">${esc(metaParts.join(' · '))}</span>
                </div>
                <span class="gl-goal-pct">${displayPct}%</span>
              </button>
              <div class="gl-goal-meter"><i style="width:${displayPct}%"></i></div>
            </article>`;
        }

        const stepsHtml = goal.steps.length
          ? goal.steps
              .map(
                (s) => `
                  <div class="gl-step-row ${s.done ? 'done' : ''}">
                    <label class="gl-step-label">
                      <input type="checkbox" class="todo-check" data-gl-step-check="${esc(goal.id)}" data-step-id="${esc(s.id)}" ${s.done ? 'checked' : ''}>
                      <span>${esc(s.text)}</span>
                    </label>
                    <button type="button" class="gl-step-del" data-gl-step-del="${esc(goal.id)}" data-step-id="${esc(s.id)}" aria-label="Remove step">×</button>
                  </div>`,
              )
              .join('')
          : `<p class="gl-steps-empty">No steps yet — break this goal into small actions below.</p>`;

        const manualCounterHtml = !linkedHabit && parsedTarget > 0
          ? `<div class="gl-manual-count">
               <span>Progress: <strong>${currentCount}</strong> / ${parsedTarget}</span>
               <div class="gl-manual-btns">
                 <button type="button" data-gl-count-step="-1" data-goal-id="${esc(goal.id)}" aria-label="Decrease count">−</button>
                 <button type="button" data-gl-count-step="1" data-goal-id="${esc(goal.id)}" aria-label="Increase count">+1</button>
               </div>
             </div>`
          : linkedHabit
            ? `<div class="gl-manual-count linked"><span>Auto-counting <strong>${esc(linkedHabit.name)}</strong>: ${currentCount}${parsedTarget ? ` / ${parsedTarget}` : ' days'}</span></div>`
            : '';

        return `
          <article class="gl-goal-card expanded" data-goal-id="${esc(goal.id)}">
            <div class="gl-goal-head">
              <h4>${esc(goal.title)}</h4>
              ${goals.length > 1 ? `<button type="button" class="gl-collapse-btn" data-gl-collapse="${esc(goal.id)}" aria-label="Collapse goal">Hide</button>` : ''}
            </div>

            <div class="gl-goal-meter"><i style="width:${displayPct}%"></i></div>

            <div class="gl-field">
              <label for="gl-title-${esc(goal.id)}">Goal</label>
              <input id="gl-title-${esc(goal.id)}" type="text" maxlength="120" value="${esc(goal.title)}" data-gl-edit-title="${esc(goal.id)}" placeholder="Goal title">
            </div>

            <div class="gl-field">
              <label for="gl-why-${esc(goal.id)}">Why this matters to you</label>
              <textarea id="gl-why-${esc(goal.id)}" maxlength="600" data-gl-edit-why="${esc(goal.id)}" placeholder="Why this matters to you">${esc(goal.why)}</textarea>
            </div>

            <div class="gl-steps-section">
              <div class="gl-steps-head">
                <span>Steps</span>
                <span>${doneSteps} / ${totalSteps} done</span>
              </div>
              <div class="gl-steps-list">${stepsHtml}</div>
              <form class="gl-step-form" data-gl-step-form="${esc(goal.id)}">
                <input type="text" name="stepText" maxlength="140" placeholder="Add a step" aria-label="Add a step" required>
                <button type="submit" class="secondary-btn">Add step</button>
              </form>
            </div>

            <div class="gl-two-col">
              <div class="gl-field">
                <label for="gl-target-${esc(goal.id)}">Number to reach</label>
                <input id="gl-target-${esc(goal.id)}" type="text" maxlength="60" value="${esc(goal.targetText)}" data-gl-edit-target="${esc(goal.id)}" placeholder="e.g. 100 workouts">
              </div>
              <div class="gl-field">
                <label for="gl-habit-${esc(goal.id)}">Count a habit</label>
                <select id="gl-habit-${esc(goal.id)}" data-gl-edit-habit="${esc(goal.id)}" ${habits.length ? '' : 'disabled'}>${habitOptions}</select>
              </div>
            </div>
            ${manualCounterHtml}

            <div class="gl-two-col gl-bottom-row">
              <div class="gl-field">
                <label for="gl-aim-${esc(goal.id)}">Aim for</label>
                <select id="gl-aim-${esc(goal.id)}" data-gl-edit-aim="${esc(goal.id)}">${aimOptions}</select>
              </div>
              <div class="gl-delete-wrap">
                ${isConfirming
                  ? `<span class="gl-confirm-text">Delete?</span>
                     <button type="button" class="gl-delete-confirm" data-gl-delete-yes="${esc(goal.id)}">Yes, delete</button>
                     <button type="button" class="gl-delete-cancel" data-gl-delete-no="${esc(goal.id)}">Cancel</button>`
                  : `<button type="button" class="gl-delete-btn" data-gl-delete-ask="${esc(goal.id)}">
                       <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                       <span>Delete goal</span>
                     </button>`}
              </div>
            </div>
          </article>`;
      })
      .join('');
  };

  const ensureShell = () => {
    if (mounted) return;
    mounted = true;

    container.innerHTML = `
      <div class="gl-layout">
        <section class="bento-card wash-cream gl-main-panel" aria-label="Goals list">
          <form class="gl-add-form" id="gl-add-form">
            <input type="text" id="gl-new-title" maxlength="120" placeholder="Add a goal, like: read 12 books" aria-label="New goal" required>
            <button type="submit" class="primary-btn">Add goal</button>
          </form>
          <div class="gl-goals-list" id="gl-goals-list"></div>
        </section>
        <aside class="bento-card wash-sky gl-year-panel" id="gl-year-panel" aria-label="${TARGET_YEAR} progress calendar"></aside>
      </div>
    `;

    // Add a new goal
    container.querySelector('#gl-add-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = container.querySelector('#gl-new-title') as HTMLInputElement | null;
      const title = input?.value.trim() || '';
      if (!title) return;
      const goal: GoalItem = {
        id: `goal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        why: '',
        steps: [],
        targetText: '',
        targetCount: 0,
        habitId: '',
        aimFor: 'year',
        createdAt: new Date().toISOString(),
      };
      const next = [goal, ...deps.getGoals()];
      deps.setGoals(next);
      activeGoalId = goal.id;
      confirmDeleteId = null;
      if (input) input.value = '';
      flushPersist();
      renderGoalsList();
      deps.onUpdateNavBadge?.();
      deps.onToast('Goal added');
    });

    // Click handlers (expand/collapse, delete, step delete, manual count, calendar dot click)
    container.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;

      const expandBtn = target.closest('[data-gl-expand]') as HTMLButtonElement | null;
      if (expandBtn?.dataset.glExpand) {
        activeGoalId = expandBtn.dataset.glExpand;
        confirmDeleteId = null;
        renderGoalsList();
        return;
      }

      const collapseBtn = target.closest('[data-gl-collapse]') as HTMLButtonElement | null;
      if (collapseBtn?.dataset.glCollapse) {
        activeGoalId = null;
        confirmDeleteId = null;
        renderGoalsList();
        return;
      }

      const delAsk = target.closest('[data-gl-delete-ask]') as HTMLButtonElement | null;
      if (delAsk?.dataset.glDeleteAsk) {
        confirmDeleteId = delAsk.dataset.glDeleteAsk;
        renderGoalsList();
        return;
      }

      const delNo = target.closest('[data-gl-delete-no]') as HTMLButtonElement | null;
      if (delNo) {
        confirmDeleteId = null;
        renderGoalsList();
        return;
      }

      const delYes = target.closest('[data-gl-delete-yes]') as HTMLButtonElement | null;
      if (delYes?.dataset.glDeleteYes) {
        const id = delYes.dataset.glDeleteYes;
        const remaining = deps.getGoals().filter((g) => g.id !== id);
        deps.setGoals(remaining);
        if (activeGoalId === id) activeGoalId = remaining[0]?.id || null;
        confirmDeleteId = null;
        flushPersist();
        renderGoalsList();
        deps.onUpdateNavBadge?.();
        deps.onToast('Goal deleted');
        return;
      }

      const stepDel = target.closest('[data-gl-step-del]') as HTMLButtonElement | null;
      if (stepDel?.dataset.glStepDel && stepDel.dataset.stepId) {
        const goals = deps.getGoals();
        const goal = goals.find((g) => g.id === stepDel.dataset.glStepDel);
        if (goal) {
          goal.steps = goal.steps.filter((s) => s.id !== stepDel.dataset.stepId);
          flushPersist();
          renderGoalsList();
        }
        return;
      }

      const countBtn = target.closest('[data-gl-count-step]') as HTMLButtonElement | null;
      if (countBtn?.dataset.goalId) {
        const delta = Number(countBtn.dataset.glCountStep) || 0;
        const goals = deps.getGoals();
        const goal = goals.find((g) => g.id === countBtn.dataset.goalId);
        if (goal) {
          const max = parseTargetNumber(goal.targetText);
          goal.targetCount = Math.max(0, max ? Math.min(max, goal.targetCount + delta) : goal.targetCount + delta);
          flushPersist();
          renderGoalsList();
        }
        return;
      }

      const dotBtn = target.closest('[data-gl-date]') as HTMLButtonElement | null;
      if (dotBtn?.dataset.glDate && deps.onSelectDate) {
        deps.onSelectDate(dotBtn.dataset.glDate);
      }
    });

    // Submit step form
    container.addEventListener('submit', (e) => {
      const form = (e.target as HTMLElement).closest('[data-gl-step-form]') as HTMLFormElement | null;
      if (!form?.dataset.glStepForm) return;
      e.preventDefault();
      const input = form.elements.namedItem('stepText') as HTMLInputElement | null;
      const text = input?.value.trim() || '';
      if (!text) return;
      const goal = deps.getGoals().find((g) => g.id === form.dataset.glStepForm);
      if (!goal) return;
      goal.steps.push({
        id: `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        text,
        done: false,
      });
      if (input) input.value = '';
      flushPersist();
      renderGoalsList();
    });

    // Inline edits (title, why, targetText)
    container.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement | HTMLTextAreaElement;

      if (target.dataset.glEditTitle) {
        const goal = deps.getGoals().find((g) => g.id === target.dataset.glEditTitle);
        if (goal) {
          goal.title = target.value;
          const headH4 = target.closest('.gl-goal-card')?.querySelector('.gl-goal-head h4');
          if (headH4) headH4.textContent = target.value || 'Untitled goal';
          schedulePersist();
        }
        return;
      }

      if (target.dataset.glEditWhy) {
        const goal = deps.getGoals().find((g) => g.id === target.dataset.glEditWhy);
        if (goal) {
          goal.why = target.value;
          schedulePersist();
        }
        return;
      }

      if (target.dataset.glEditTarget) {
        const goal = deps.getGoals().find((g) => g.id === target.dataset.glEditTarget);
        if (goal) {
          goal.targetText = target.value;
          schedulePersist();
        }
      }
    });

    container.addEventListener('change', (e) => {
      const target = e.target as HTMLInputElement | HTMLSelectElement;

      if (target.dataset.glStepCheck && target.dataset.stepId) {
        const goal = deps.getGoals().find((g) => g.id === target.dataset.glStepCheck);
        const step = goal?.steps.find((s) => s.id === target.dataset.stepId);
        if (step) {
          step.done = (target as HTMLInputElement).checked;
          flushPersist();
          renderGoalsList();
          renderYearGrid();
        }
        return;
      }

      if (target.dataset.glEditHabit) {
        const goal = deps.getGoals().find((g) => g.id === target.dataset.glEditHabit);
        if (goal) {
          goal.habitId = target.value;
          flushPersist();
          renderGoalsList();
        }
        return;
      }

      if (target.dataset.glEditAim) {
        const goal = deps.getGoals().find((g) => g.id === target.dataset.glEditAim);
        if (goal) {
          goal.aimFor = target.value;
          flushPersist();
          renderGoalsList();
        }
        return;
      }

      if (target.dataset.glEditTarget) {
        flushPersist();
        renderGoalsList();
      }
    });
  };

  return {
    render() {
      ensureShell();
      // Preserve focus when user is actively typing inside a goal editor input/textarea
      const active = document.activeElement as HTMLElement | null;
      const typingInside = active && container.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
      if (!typingInside) {
        renderGoalsList();
      }
      renderYearGrid();
    },
    getOpenCount() {
      const goals = deps.getGoals();
      return goals.filter((g) => !g.steps.length || g.steps.some((s) => !s.done)).length;
    },
  };
}
