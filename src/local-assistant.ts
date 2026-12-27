export type ParsedCapture =
  | {
      kind: 'water';
      glasses: number;
      label: string;
    }
  | {
      kind: 'money';
      direction: 'in' | 'out';
      amount: number;
      title: string;
      label: string;
    }
  | {
      kind: 'task';
      title: string;
      date: string;
      time: string;
      category: 'personal' | 'study' | 'wellness';
      label: string;
    };

export interface ExtraProfile {
  name: string;
  word: string;
  tintA: string;
  tintB: string;
  preset: string;
}

export interface ExtraMoneyTx {
  id: string;
  k: 'in' | 'out';
  v: number;
  n: string;
  at: string;
  cat?: string;
}

export interface ExtraBudget {
  id: string;
  name: string;
  limit: number;
  spent: number;
  color: string;
}

export interface ExtraMoney {
  goal: number;
  saved: number;
  tx: ExtraMoneyTx[];
  budgets?: ExtraBudget[];
  noSpend?: Record<string, boolean>;
}

export interface ExtraNote {
  id: string;
  text: string;
  updatedAt: string;
}

export interface ExtraPin {
  id: string;
  src: string;
  c: string;
  x: number;
  y: number;
}

export interface ExtraReview {
  good: string;
  change: string;
}

export interface PlannerExtras {
  profile: ExtraProfile;
  money: ExtraMoney;
  notes: ExtraNote[];
  board: ExtraPin[];
  reviews: Record<string, ExtraReview>;
}

export const EXTRAS_KEY = 'day-to-year-extras-v1';

export const MOODS: ReadonlyArray<[string, string, string]> = [
  ['😄', '#f0c45d', 'Bright'],
  ['🙂', '#7ab5d6', 'Calm'],
  ['😐', '#95a1c4', 'Steady'],
  ['😔', '#798ec8', 'Low'],
  ['😣', '#cf868e', 'Heavy'],
];

export const THEME_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  a: string;
  b: string;
}> = [
  { id: 'bloom', label: 'Cloud Bloom', a: '#c7d9f2', b: '#f6e7c4' },
  { id: 'softhour', label: 'Soft Lavender', a: '#cbd4f8', b: '#d5f0e6' },
  { id: 'seaglass', label: 'Sky & Mint', a: '#bfe3f2', b: '#d7ecdc' },
  { id: 'dusk', label: 'Warm Dusk', a: '#f4d9cf', b: '#cfd5f2' },
  { id: 'sage', label: 'Calm Meadow', a: '#cde3d5', b: '#f2e4ce' },
];

export function defaultBudgets(): ExtraBudget[] {
  return [
    { id: 'home', name: 'Home', limit: 8000, spent: 0, color: '#e68c82' },
    { id: 'food', name: 'Food', limit: 5000, spent: 0, color: '#f1c76b' },
    { id: 'fun', name: 'Fun & treats', limit: 3000, spent: 0, color: '#8ab8f0' },
  ];
}

export function defaultExtras(): PlannerExtras {
  return {
    profile: {
      name: '',
      word: '',
      tintA: '#c7d9f2',
      tintB: '#f6e7c4',
      preset: 'bloom',
    },
    money: {
      goal: 50000,
      saved: 0,
      tx: [],
      budgets: defaultBudgets(),
      noSpend: {},
    },
    notes: [],
    board: [],
    reviews: {},
  };
}

export function loadExtras(): PlannerExtras {
  const base = defaultExtras();
  try {
    const raw = JSON.parse(localStorage.getItem(EXTRAS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return base;
    if (raw.profile && typeof raw.profile === 'object') {
      base.profile = {
        name: String(raw.profile.name || '').slice(0, 48),
        word: String(raw.profile.word || '').slice(0, 40),
        tintA: /^#[0-9a-fA-F]{6}$/.test(raw.profile.tintA)
          ? raw.profile.tintA
          : base.profile.tintA,
        tintB: /^#[0-9a-fA-F]{6}$/.test(raw.profile.tintB)
          ? raw.profile.tintB
          : base.profile.tintB,
        preset: String(raw.profile.preset || 'bloom'),
      };
    }
    if (raw.money && typeof raw.money === 'object') {
      base.money = {
        goal: Math.max(1, Number(raw.money.goal) || 50000),
        saved: Math.max(0, Number(raw.money.saved) || 0),
        tx: Array.isArray(raw.money.tx)
          ? raw.money.tx
              .filter(
                (t: unknown): t is ExtraMoneyTx =>
                  Boolean(t) &&
                  typeof t === 'object' &&
                  ((t as ExtraMoneyTx).k === 'in' ||
                    (t as ExtraMoneyTx).k === 'out') &&
                  Number((t as ExtraMoneyTx).v) > 0,
              )
              .slice(0, 300)
          : [],
        budgets:
          Array.isArray(raw.money.budgets) && raw.money.budgets.length
            ? raw.money.budgets
                .filter(
                  (b: unknown): b is ExtraBudget =>
                    Boolean(b) &&
                    typeof b === 'object' &&
                    typeof (b as ExtraBudget).name === 'string',
                )
                .slice(0, 8)
            : defaultBudgets(),
        noSpend:
          raw.money.noSpend && typeof raw.money.noSpend === 'object'
            ? raw.money.noSpend
            : {},
      };
    }
    if (Array.isArray(raw.notes)) {
      base.notes = raw.notes
        .filter(
          (n: unknown): n is ExtraNote =>
            Boolean(n) &&
            typeof n === 'object' &&
            typeof (n as ExtraNote).text === 'string',
        )
        .slice(0, 200);
    }
    if (Array.isArray(raw.board)) {
      base.board = raw.board
        .filter(
          (p: unknown): p is ExtraPin =>
            Boolean(p) &&
            typeof p === 'object' &&
            typeof (p as ExtraPin).src === 'string',
        )
        .slice(0, 40);
    }
    if (raw.reviews && typeof raw.reviews === 'object') {
      base.reviews = raw.reviews;
    }
  } catch {
    return base;
  }
  return base;
}

export function saveExtras(extras: PlannerExtras): boolean {
  try {
    localStorage.setItem(EXTRAS_KEY, JSON.stringify(extras));
    return true;
  } catch {
    return false;
  }
}

export function escHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function fmtIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatInr(n: number): string {
  return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
}

export function parseQuickCapture(
  rawText: string,
  baseDate: Date,
): ParsedCapture | null {
  const input = rawText.trim();
  if (!input) return null;
  const lower = input.toLowerCase();

  const waterMl = lower.match(/\b(\d{2,4})\s*ml\b.*\bwater\b|\bwater\b.*\b(\d{2,4})\s*ml\b/);
  if (waterMl) {
    const ml = Number(waterMl[1] || waterMl[2]);
    const glasses = Math.max(1, Math.min(8, Math.round(ml / 250)));
    return {
      kind: 'water',
      glasses,
      label: `Water · +${glasses} glass${glasses === 1 ? '' : 'es'} (${glasses * 250} ml)`,
    };
  }
  const waterGlass = lower.match(
    /(?:^|\s)(?:\+|log\s+|drank\s+|add\s+)?(\d)?\s*(?:glass(?:es)?\s+(?:of\s+)?)?water\b/,
  );
  if (
    waterGlass &&
    /\b(water|glass|drank|hydrate|sip)\b/.test(lower) &&
    !/\bbuy\b|\bspent\b|₹|\$|rs\.?\s*\d/.test(lower)
  ) {
    const glasses = Math.max(1, Math.min(8, Number(waterGlass[1]) || 1));
    return {
      kind: 'water',
      glasses,
      label: `Water · +${glasses} glass${glasses === 1 ? '' : 'es'}`,
    };
  }

  const moneyMatch = input.match(
    /(?:₹|\$|rs\.?\s*|inr\s*)(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:₹|\$|rs\.?|inr|rupees?)\b/i,
  );
  const verbMoney = input.match(
    /\b(spent|paid|bought|earned|received|income|saved)\s+(\d+(?:\.\d{1,2})?)\b/i,
  );
  if (moneyMatch || verbMoney) {
    const rawNum = moneyMatch
      ? Number(moneyMatch[1] || moneyMatch[2])
      : Number(verbMoney?.[2] || 0);
    if (rawNum > 0) {
      const isIncome =
        /\b(earned|received|income|salary|refund|bonus|got paid)\b/i.test(lower);
      const cleaned = input
        .replace(moneyMatch?.[0] || '', ' ')
        .replace(verbMoney?.[0] || '', ' ')
        .replace(
          /\b(spent|paid|bought|earned|received|for|on|at|today|yesterday)\b/gi,
          ' ',
        )
        .replace(/\s+/g, ' ')
        .trim();
      const title = cleaned || (isIncome ? 'Income' : 'Expense');
      return {
        kind: 'money',
        direction: isIncome ? 'in' : 'out',
        amount: Math.round(rawNum),
        title,
        label: `Money · ${isIncome ? 'In +' : 'Out −'}${formatInr(rawNum)} · ${title}`,
      };
    }
  }

  let targetDate = new Date(baseDate);
  targetDate.setHours(0, 0, 0, 0);
  let dateLabel = 'Selected day';
  let text = input;

  if (/\btomorrow\b/i.test(text)) {
    targetDate = new Date();
    targetDate.setHours(0, 0, 0, 0);
    targetDate.setDate(targetDate.getDate() + 1);
    dateLabel = 'Tomorrow';
    text = text.replace(/\btomorrow\b/gi, ' ');
  } else if (/\btoday\b/i.test(text)) {
    targetDate = new Date();
    targetDate.setHours(0, 0, 0, 0);
    dateLabel = 'Today';
    text = text.replace(/\btoday\b/gi, ' ');
  } else {
    const days = [
      'sunday',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
    ];
    const dayRegex = new RegExp(`\\b(${days.join('|')})\\b`, 'i');
    const dm = text.match(dayRegex);
    if (dm) {
      const wanted = days.indexOf(dm[1].toLowerCase());
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      let diff = (wanted - today.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      targetDate = new Date(today);
      targetDate.setDate(today.getDate() + diff);
      dateLabel = dm[1][0].toUpperCase() + dm[1].slice(1).toLowerCase();
      text = text.replace(dayRegex, ' ');
    }
  }

  let time = '12:00';
  let explicitTime = false;
  const tm = text.match(
    /\b(?:at\s+)?(noon|midnight|\d{1,2}(?::(\d{2}))?\s*(am|pm)|\d{1,2}:\d{2})\b/i,
  );
  if (tm) {
    const token = tm[1].toLowerCase().trim();
    if (token === 'noon') {
      time = '12:00';
      explicitTime = true;
    } else if (token === 'midnight') {
      time = '00:00';
      explicitTime = true;
    } else {
      const parts = token.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
      if (parts) {
        let h = Number(parts[1]);
        const m = Number(parts[2] || 0);
        const mer = parts[3];
        if (mer && h >= 1 && h <= 12) {
          h = (h % 12) + (mer === 'pm' ? 12 : 0);
        }
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
          explicitTime = true;
        }
      }
    }
    text = text.replace(tm[0], ' ');
  } else if (/\bmorning\b/i.test(text)) {
    time = '09:00';
    explicitTime = true;
  } else if (/\bafternoon\b/i.test(text)) {
    time = '14:00';
    explicitTime = true;
  } else if (/\bevening\b/i.test(text)) {
    time = '19:00';
    explicitTime = true;
  } else if (/\bnight\b/i.test(text)) {
    time = '21:00';
    explicitTime = true;
  }

  const title = text
    .replace(/\b(?:at|on|in|add|schedule|remind me to)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!title) return null;

  const category: 'personal' | 'study' | 'wellness' =
    /\b(study|read|exam|chapter|lecture|notes|math|python|biology|course|practice|revise|revision|ai|ml|quiz|homework|assignment)\b/i.test(
      lower,
    )
      ? 'study'
      : /\b(walk|run|yoga|stretch|workout|gym|meditat|breathe|breath|skin|sleep|nap|hydrat|therapy|doctor|dentist|physio)\b/i.test(
            lower,
          )
        ? 'wellness'
        : 'personal';

  const dateKey = fmtIsoDate(targetDate);
  return {
    kind: 'task',
    title: title[0].toUpperCase() + title.slice(1),
    date: dateKey,
    time,
    category,
    label: `${category[0].toUpperCase() + category.slice(1)} · ${dateLabel}${explicitTime ? ` · ${time}` : ''}`,
  };
}

export function renderLivingHeroSvg(progress: number, _hour: number): string {
  // Subtle airy horizon ornament — main mountain sky is the full-bleed backdrop
  const clamped = Math.max(0, Math.min(1, progress));
  return `<div class="hero-progress-pill" aria-hidden="true"><span style="width:${Math.round(clamped * 100)}%"></span></div>`;
}

export function renderWaterVesselSvg(glasses: number, uid = 'w1'): string {
  const pct = Math.max(0, Math.min(100, (glasses / 8) * 100));
  const y = pct > 0 ? 232 - pct * 1.72 : 252;
  const wave =
    'M0 0 Q25 -9 50 0 T100 0 T150 0 T200 0 T250 0 T300 0 T350 0 T400 0 V260 H0 Z';
  return `<svg class="vessel-svg" viewBox="0 0 200 264" aria-hidden="true">
    <defs>
      <linearGradient id="dty-water-${uid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#92b9f5"/>
        <stop offset="100%" stop-color="#5d8ce2"/>
      </linearGradient>
      <clipPath id="dty-cup-${uid}">
        <path d="M40 52 H160 L146 230 Q144 246 128 246 H72 Q56 246 54 230 Z"/>
      </clipPath>
    </defs>
    <!-- Striped pastel straw -->
    <g transform="rotate(14 128 70)">
      <rect x="122" y="10" width="12" height="120" rx="6" fill="#edf2fa" stroke="rgba(148,170,204,0.7)" stroke-width="2"/>
      <path d="M122 30 L134 22 M122 50 L134 42 M122 70 L134 62 M122 90 L134 82" stroke="#f0a8b8" stroke-width="4" stroke-linecap="round"/>
    </g>
    <ellipse cx="100" cy="252" rx="62" ry="7" fill="rgba(50,72,108,0.09)"/>
    <path d="M40 52 H160 L146 230 Q144 246 128 246 H72 Q56 246 54 230 Z" fill="rgba(255,255,255,0.58)"/>
    <g clip-path="url(#dty-cup-${uid})">
      <g class="vessel-liq" style="transform:translateY(${y.toFixed(1)}px)">
        <path class="vessel-wave vessel-wave-back" d="${wave}" fill="#c1d8fb" opacity="0.72"/>
        <path class="vessel-wave" d="${wave}" fill="url(#dty-water-${uid})" opacity="0.93"/>
        <circle class="vessel-bub" cx="72" r="3" fill="#fff" opacity="0.7" style="animation-delay:0s"/>
        <circle class="vessel-bub" cx="100" r="3.6" fill="#fff" opacity="0.65" style="animation-delay:0.8s"/>
        <circle class="vessel-bub" cx="126" r="2.4" fill="#fff" opacity="0.7" style="animation-delay:1.6s"/>
      </g>
    </g>
    <path d="M40 52 H160 L146 230 Q144 246 128 246 H72 Q56 246 54 230 Z" fill="none" stroke="rgba(162,184,218,0.85)" stroke-width="4.5"/>
    <path d="M58 76 L67 216" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity="0.65"/>
    <ellipse cx="100" cy="52" rx="60" ry="8" fill="rgba(255,255,255,0.45)" stroke="rgba(176,196,226,0.9)" stroke-width="3"/>
  </svg>`;
}

export function renderSleepDialSvg(hours: number, goal = 8): string {
  const minH = 4;
  const maxH = 12;
  const clamped = Math.max(minH, Math.min(maxH, hours || goal - 1));
  const frac = (clamped - minH) / (maxH - minH);
  const cx = 120;
  const cy = 122;
  const r = 82;
  const startAngle = Math.PI;
  const endAngle = startAngle + Math.PI * frac;
  const x1 = cx + r * Math.cos(startAngle);
  const y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle);
  const y2 = cy + r * Math.sin(endAngle);
  const goalFrac = (Math.max(minH, Math.min(maxH, goal)) - minH) / (maxH - minH);
  const gx = cx + r * Math.cos(startAngle + Math.PI * goalFrac);
  const gy = cy + r * Math.sin(startAngle + Math.PI * goalFrac);
  return `<svg class="sleep-dial-svg" viewBox="0 0 240 144" role="img" aria-label="Sleep dial ${hours} hours">
    <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="rgba(148,163,184,0.28)" stroke-width="18" stroke-linecap="round"/>
    <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="var(--accent-strong)" stroke-width="18" stroke-linecap="round"/>
    <circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="3.5" fill="rgba(255,255,255,0.88)"/>
    <g transform="translate(${x2.toFixed(1)} ${y2.toFixed(1)})">
      <circle r="13" fill="#fff" stroke="var(--accent-strong)" stroke-width="2.5"/>
      <circle r="4.5" fill="#f0c85b"/>
    </g>
    <text x="${cx - r}" y="${cy + 20}" class="dial-tick">4h</text>
    <text x="${cx}" y="${cy - r - 12}" class="dial-tick">8h</text>
    <text x="${cx + r}" y="${cy + 20}" class="dial-tick">12h</text>
    <text x="${cx}" y="${cy - 8}" class="dial-value">${hours ? hours : 0}h</text>
    <text x="${cx}" y="${cy + 12}" class="dial-sub">goal ${goal}h</text>
  </svg>`;
}

export function renderWeekCompareSvg(
  days: Array<{ label: string; sleep: number; water: number; isToday?: boolean }>,
): string {
  const maxS = 12;
  const maxW = 8;
  const cols = days
    .map((d, i) => {
      const gx = 18 + i * 38;
      const sh = Math.max(8, Math.min(82, (Math.max(0, d.sleep) / maxS) * 82));
      const wh = Math.max(8, Math.min(82, (Math.max(0, d.water) / maxW) * 82));
      return `<g>
        <rect x="${gx}" y="12" width="11" height="82" rx="5.5" fill="rgba(148,163,196,0.18)"/>
        <rect x="${gx}" y="${(94 - sh).toFixed(1)}" width="11" height="${sh.toFixed(1)}" rx="5.5" fill="url(#dty-bar-sleep)"/>
        <rect x="${gx + 14}" y="12" width="11" height="82" rx="5.5" fill="rgba(148,163,196,0.18)"/>
        <rect x="${gx + 14}" y="${(94 - wh).toFixed(1)}" width="11" height="${wh.toFixed(1)}" rx="5.5" fill="url(#dty-bar-water)"/>
        <text x="${gx + 12.5}" y="112" class="bar-day ${d.isToday ? 'today' : ''}">${escHtml(d.label)}</text>
      </g>`;
    })
    .join('');
  return `<svg class="week-compare-svg" viewBox="0 0 286 122" role="img" aria-label="Weekly sleep and water chart">
    <defs>
      <linearGradient id="dty-bar-sleep" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#9ca8f8"/>
        <stop offset="100%" stop-color="#7c8be8"/>
      </linearGradient>
      <linearGradient id="dty-bar-water" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#95d7f5"/>
        <stop offset="100%" stop-color="#65b2e6"/>
      </linearGradient>
    </defs>
    ${cols}
  </svg>`;
}

export function renderStepsRingSvg(steps: number, goal = 8000): string {
  const r = 46;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, steps / goal));
  const offset = c * (1 - pct);
  return `<svg class="bento-ring-svg" viewBox="0 0 116 116" role="img" aria-label="${steps} of ${goal} steps">
    <circle cx="58" cy="58" r="${r}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="11"/>
    <circle cx="58" cy="58" r="${r}" fill="none" stroke="var(--accent-strong)" stroke-width="11" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 58 58)"/>
    <text x="58" y="55" class="ring-val">${steps.toLocaleString('en-IN')}</text>
    <text x="58" y="72" class="ring-sub">of ${goal.toLocaleString('en-IN')}</text>
  </svg>`;
}

export function renderWorkoutRingSvg(count: number, goal = 3): string {
  const r = 42;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, count / Math.max(1, goal)));
  const offset = c * (1 - pct);
  return `<svg class="bento-ring-svg bento-ring-sm" viewBox="0 0 108 108" role="img" aria-label="${count} workouts this week">
    <circle cx="54" cy="54" r="${r}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="10"/>
    <circle cx="54" cy="54" r="${r}" fill="none" stroke="var(--accent-strong)" stroke-width="10" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 54 54)"/>
    <text x="54" y="52" class="ring-val">${count}</text>
    <text x="54" y="68" class="ring-sub">this week</text>
  </svg>`;
}

export function renderSavingsJarSvg(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  const fillH = Math.max(8, clamped * 1.78);
  const fillY = 238 - fillH;
  return `<svg class="jar-svg" viewBox="0 0 200 264" role="img" aria-label="Savings jar ${Math.round(clamped)} percent full">
    <defs>
      <pattern id="dty-jar-dots" width="22" height="22" patternUnits="userSpaceOnUse">
        <circle cx="7" cy="7" r="4.2" fill="#fff7d6" opacity="0.82"/>
        <circle cx="18" cy="18" r="3.4" fill="#fff7d6" opacity="0.65"/>
      </pattern>
      <linearGradient id="dty-honey-grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fae08c"/>
        <stop offset="100%" stop-color="#f2c95d"/>
      </linearGradient>
      <clipPath id="dty-jar-clip">
        <path d="M62 46 H138 V60 Q172 68 172 104 V216 Q172 242 146 242 H54 Q28 242 28 216 V104 Q28 68 62 60 Z"/>
      </clipPath>
    </defs>
    <ellipse cx="100" cy="249" rx="68" ry="8" fill="rgba(50,72,108,0.09)"/>
    <path d="M62 46 H138 V60 Q172 68 172 104 V216 Q172 242 146 242 H54 Q28 242 28 216 V104 Q28 68 62 60 Z" fill="rgba(255,255,255,0.52)"/>
    <g clip-path="url(#dty-jar-clip)">
      <rect x="24" y="${fillY.toFixed(1)}" width="152" height="${(fillH + 10).toFixed(1)}" fill="url(#dty-honey-grad)"/>
      <rect x="24" y="${fillY.toFixed(1)}" width="152" height="${(fillH + 10).toFixed(1)}" fill="url(#dty-jar-dots)"/>
      <ellipse cx="100" cy="${fillY.toFixed(1)}" rx="74" ry="7" fill="#ffe9a6" opacity="0.85"/>
    </g>
    <path d="M62 46 H138 V60 Q172 68 172 104 V216 Q172 242 146 242 H54 Q28 242 28 216 V104 Q28 68 62 60 Z" fill="none" stroke="rgba(166,184,210,0.82)" stroke-width="4.5"/>
    <path d="M46 112 V204" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity="0.62"/>
    <rect x="56" y="20" width="88" height="24" rx="9" fill="#d9c6a3" stroke="#b9a37d" stroke-width="1.5"/>
    <ellipse cx="100" cy="24" rx="14" ry="4" fill="#e8c35f"/>
  </svg>`;
}

export function renderPiggyBankSvg(): string {
  return `<svg class="piggy-svg" viewBox="0 0 96 76" aria-hidden="true">
    <ellipse cx="48" cy="68" rx="30" ry="5" fill="rgba(50,72,108,0.1)"/>
    <rect x="26" y="52" width="10" height="14" rx="4" fill="#e5d0f2"/>
    <rect x="58" y="52" width="10" height="14" rx="4" fill="#e5d0f2"/>
    <ellipse cx="46" cy="40" rx="28" ry="22" fill="#f2dcf5" stroke="rgba(160,140,190,0.45)" stroke-width="1.5"/>
    <path d="M36 16 Q42 10 50 18" fill="#ebd0f0"/>
    <ellipse cx="72" cy="40" rx="8" ry="6.5" fill="#f7c8d6"/>
    <circle cx="70" cy="39" r="1.4" fill="#8b6578"/>
    <circle cx="74" cy="39" r="1.4" fill="#8b6578"/>
    <circle cx="62" cy="32" r="2.5" fill="#2a3548"/>
    <rect x="40" y="21" width="14" height="3.2" rx="1.6" fill="#9c89b8"/>
    <circle cx="47" cy="14" r="5" fill="#f6d575" stroke="#d4aa3c" stroke-width="1.2"/>
  </svg>`;
}

export interface StudyTreeNode {
  id: string;
  name: string;
  done?: boolean;
  open?: boolean;
  notes?: string;
  children?: StudyTreeNode[];
}

export function renderStarMapSvg(
  root: StudyTreeNode | null,
  selectedId: string | null,
): string {
  if (!root) {
    return '<div class="empty-hint">Create a study tree to explore its constellation.</div>';
  }
  const palette = [
    '#7fb6f0',
    '#a394f0',
    '#6bc7d9',
    '#f0c766',
    '#e491ab',
    '#e4a374',
    '#87a7ed',
    '#9ccca4',
  ];
  const leaves = (node: StudyTreeNode): number => {
    const kids = node.children || [];
    if (!kids.length) return 1;
    return kids.reduce((sum, child) => sum + leaves(child), 0);
  };
  let lines = '';
  let nodes = '';
  let maxDepth = 1;
  const place = (
    node: StudyTreeNode,
    a0: number,
    a1: number,
    depth: number,
    px: number,
    py: number,
    col: string,
    parentDone: boolean,
  ) => {
    const kids = node.children || [];
    const totalLeaves = leaves(node);
    let cursor = a0;
    kids.forEach((child, index) => {
      const color = depth === 1 ? palette[index % palette.length] : col;
      const span = ((a1 - a0) * leaves(child)) / totalLeaves;
      const mid = cursor + span / 2;
      const radius = depth * 92;
      const x = Math.cos(mid) * radius;
      const y = Math.sin(mid) * radius;
      maxDepth = Math.max(maxDepth, depth);
      const cls = child.done ? 'star-lit' : parentDone ? 'star-open' : '';
      lines += `<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${parentDone || child.done ? color : '#5b6782'}" stroke-width="${child.done ? 3 : 2.2}" class="${cls}" style="--sc:${color}"/>`;
      const short =
        child.name.length > 15 ? child.name.slice(0, 14) + '…' : child.name;
      const isSel = selectedId === child.id;
      nodes += `<g data-star-node="${escHtml(child.id)}" tabindex="0" role="button" aria-label="${escHtml(child.name)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <circle r="${isSel ? 21 : depth === 1 ? 18 : 14}" fill="${child.done ? color : '#182236'}" stroke="${parentDone || child.done ? color : '#647292'}" stroke-width="${isSel ? 3.5 : 2.2}" class="${child.done ? 'star-lit' : ''}" style="--sc:${color}"/>
        <text y="4" class="star-icon" style="fill:${child.done ? '#121927' : '#eef2fa'}">${child.done ? '✓' : '○'}</text>
        <text y="${depth === 1 ? 33 : 28}" class="star-label">${escHtml(short)}</text>
      </g>`;
      place(child, cursor, cursor + span, depth + 1, x, y, color, Boolean(child.done));
      cursor += span;
    });
  };
  place(root, -Math.PI / 2, Math.PI * 1.5, 1, 0, 0, '#9eb7e8', true);
  const R = maxDepth * 92 + 64;
  return `<div class="star-map-canvas">
    <svg viewBox="${-R} ${-R} ${R * 2} ${R * 2}" role="img" aria-label="${escHtml(root.name)} constellation map">
      ${lines}
      <g data-star-node="${escHtml(root.id)}" tabindex="0" role="button" aria-label="${escHtml(root.name)}">
        <circle r="27" fill="#f7f9ff" class="star-lit" style="--sc:#a8c3f5"/>
        <text y="6" style="fill:#1f2c40;font-size:18px;font-weight:700;text-anchor:middle">${escHtml((root.name || 'S')[0].toUpperCase())}</text>
      </g>
      ${nodes}
    </svg>
  </div>`;
}

export function burstParticles(x: number, y: number): void {
  if (
    typeof window === 'undefined' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  const colors = ['#78a6f0', '#9ea3f5', '#f2cf70', '#8bd4ea', '#eda0b2'];
  for (let i = 0; i < 8; i++) {
    const dot = document.createElement('i');
    const angle = (Math.PI * 2 * i) / 8;
    dot.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:8px;height:8px;border-radius:50%;pointer-events:none;z-index:60;background:${colors[i % colors.length]}`;
    document.body.appendChild(dot);
    const anim = dot.animate(
      [
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        {
          transform: `translate(${Math.cos(angle) * 56}px, ${Math.sin(angle) * 56 + 26}px) scale(0)`,
          opacity: 0,
        },
      ],
      { duration: 680, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    anim.onfinish = () => dot.remove();
  }
}

let rainCtx: AudioContext | null = null;

export function toggleRainSound(): boolean {
  if (rainCtx) {
    rainCtx.close().catch(() => {});
    rainCtx = null;
    return false;
  }
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtor) return false;
    rainCtx = new AudioCtor();
    const bufferSize = rainCtx.sampleRate * 2;
    const buffer = rainCtx.createBuffer(1, bufferSize, rainCtx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      channel[i] = Math.random() * 2 - 1;
    }
    const source = rainCtx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = rainCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1150;
    const gain = rainCtx.createGain();
    gain.gain.value = 0.09;
    source.connect(filter).connect(gain).connect(rainCtx.destination);
    source.start();
    return true;
  } catch {
    rainCtx = null;
    return false;
  }
}
