import { db, json, error, requireAuth } from '@appdeploy/sdk';

import { projectedExercises, previewAssistantChange } from './planner-assistant';
import { examStudyPlan } from './study-plan';
import { generateReply } from './planner-ai';

type Row = Record<string, any>;
type Message = { role: 'user' | 'assistant'; text: string };
type Task = { date: string; time: string; name: string; detail: string; kind: 'personal' | 'study' | 'wellness' };
const obj = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
function dateOK(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
function zoneOK(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 80) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: v }).format(); return true; } catch { return false; }
}
function todayIn(zone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return p.year + '-' + p.month + '-' + p.day;
}
function plusDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function nextRevision(old?: string) {
  return new Date(Math.max(Date.now(), (Date.parse(old || '') || 0) + 1)).toISOString();
}
function validTask(v: unknown): v is Task {
  return obj(v) && dateOK(v.date) && typeof v.time === 'string' &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time) &&
    typeof v.name === 'string' && !!v.name.trim() && v.name.length <= 120 &&
    typeof v.detail === 'string' && v.detail.length <= 240 &&
    ['personal', 'study', 'wellness'].includes(v.kind);
}
async function history(id: string) {
  const [row] = await db.get<Row>('planner_chat_history', [id], { consistent: true });
  return row;
}
function messages(row?: Row): Message[] {
  return Array.isArray(row?.messages) ? row.messages.filter((m: any) =>
    obj(m) && ['user', 'assistant'].includes(m.role) && typeof m.text === 'string'
  ).slice(-30).map((m: any) => ({ role: m.role, text: m.text.slice(0, 2500) })) : [];
}
async function saveHistory(id: string, old: Row | undefined, list: Message[], proposal?: Row | null) {
  const updatedAt = nextRevision(old?.updatedAt);
  const lastProposal = proposal === undefined ? (obj(old?.lastProposal) ? old!.lastProposal : null) : proposal;
  if (old) {
    const [saved] = await db.tx.update('planner_chat_history', [{
      id, if: { updatedAt: old.updatedAt }, record: { messages: list.slice(-30), lastProposal, updatedAt },
    }], { patch: true });
    return !!saved;
  }
  const [created] = await db.tx.add('planner_chat_history', [{ id, messages: list.slice(-30), lastProposal, updatedAt }]);
  return !!created;
}
function plannerContext(planner: Row, today: string, selected: string) {
  const keys = new Set<string>();
  for (let n = -7; n <= 28; n++) keys.add(plusDays(today, n));
  for (let n = -3; n <= 7; n++) keys.add(plusDays(selected, n));
  return [...keys].sort().map(date => {
    const day = planner.days?.[date] || {};
    const compact = (items: unknown) => Array.isArray(items) ? items.slice(0, 20)
      .map((value: unknown) => obj(value) ? ({
        name: String(value.name || value.title || 'Activity').slice(0, 120),
        time: String(value.time || '').slice(0, 5), done: !!value.done,
      }) : null)
      .filter((value): value is { name: string; time: string; done: boolean } => value !== null) : [];
    return { date, tasks: compact(day.tasks), study: compact(day.studySessions), workouts: compact(projectedExercises(planner, date)),
      skincareAM: compact(day.skin?.am), skincarePM: compact(day.skin?.pm), water: Number(day.water) || 0 };
  }).filter(day => day.tasks.length || day.study.length || day.workouts.length || day.skincareAM.length || day.skincarePM.length || day.water);
}
function localTimeEdit(message: string, planner: Row, selectedDate: string, today: string, lastProposal: unknown): Row | null {
  const text = message.toLowerCase().replace(/[’]/g, "'").trim();
  const timeMatch = text.match(/\b(?:to|at|time|timing)\s+(noon|midnight|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/);
  if (!timeMatch || !/\b(?:change|edit|move|set|timing|time)\b/.test(text)) return null;
  const timeText = timeMatch[1].trim();
  let hour = timeText === 'noon' ? 12 : timeText === 'midnight' ? 0 : Number(timeText.match(/^\d{1,2}/)?.[0] || 0);
  const minute = Number(timeText.match(/:(\d{2})/)?.[1] || 0);
  const meridiem = timeText.match(/(am|pm)$/)?.[1];
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (meridiem === 'pm' ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return null;
  const time = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
  const scope: 'study' | 'workouts' | 'tasks' = /\b(study|studying|loop|loops|python|revision|lecture)\b/.test(text)
    ? 'study' : /\b(workout|exercise|gym|leg|squat|cardio|training)\b/.test(text) ? 'workouts' : 'tasks';
  const requestedDate = /\btoday\b/.test(text) ? today : /\btomorrow\b/.test(text) ? plusDays(today, 1) : /\byesterday\b/.test(text) ? plusDays(today, -1) : null;
  const clean = text
    .replace(/\b(?:today|tomorrow|yesterday)\b/g, ' ')
    .replace(/\b(?:please|change|edit|move|set|the|my|a|an|time|timing|study|studying|study session|workout|exercise|task|session)\b/g, ' ')
    .replace(/\b(?:to|at|time|timing)\s+(?:noon|midnight|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/, ' ')
    .replace(/\s+/g, ' ').trim();
  const hasName = clean.length > 0;
  const queryTokens = clean.split(' ').filter(Boolean);
  const proposal = obj(lastProposal) ? lastProposal : null;
  const days = planner.days || {};
  const fields = hasName
    ? (scope === 'study' ? ['studySessions'] : scope === 'workouts' ? ['exercises'] : ['tasks'])
    : ['studySessions', 'exercises', 'tasks'];
  const matches: Array<{ date: string; item: Row; name: string; scope: 'study' | 'workouts' | 'tasks' }> = [];
  for (const [date, day] of Object.entries(days)) {
    if (!dateOK(date) || !obj(day)) continue;
    for (const field of fields) {
      const list = field === 'exercises' ? projectedExercises(planner, date) : Array.isArray((day as Row)[field]) ? (day as Row)[field] : [];
      for (const item of list) {
        if (!obj(item)) continue;
        const name = String(item.title || item.name || 'Activity');
        const normalized = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const titleTokens = normalized.split(' ');
        const aliases: Record<string, string[]> = { leg: ['leg', 'legs', 'lower body'], legs: ['leg', 'legs', 'lower body'], workout: ['workout', 'exercise', 'training'], gym: ['gym', 'workout', 'exercise'], study: ['study', 'studying', 'revision', 'learning'] };
        const matchesName = queryTokens.length > 0 && queryTokens.every(token =>
          (aliases[token] || [token]).some(alias => normalized.includes(alias) || titleTokens.includes(alias)));
        if (!hasName || matchesName || normalized.includes(clean)) matches.push({
          date, item, name,
          scope: field === 'studySessions' ? 'study' : field === 'exercises' ? 'workouts' : 'tasks',
        });
      }
    }
  }
  // If this is a bare follow-up, use the previous structured proposal first.
  if (!hasName && proposal && ['add', 'edit'].includes(String(proposal.kind)) &&
      typeof proposal.title === 'string' && dateOK(proposal.from) &&
      ['study', 'workouts', 'tasks'].includes(proposal.scope)) {
    const proposalScope = proposal.scope as 'study' | 'workouts' | 'tasks';
    const proposalField = proposalScope === 'study' ? 'studySessions' : proposalScope === 'workouts' ? 'exercises' : 'tasks';
    const existing = (proposalField === 'exercises' ? projectedExercises(planner, proposal.from) :
      (days[proposal.from] as Row | undefined)?.[proposalField] || []) as Row[];
    const alreadyExists = existing.some(item => obj(item) &&
      String(item.title || item.name || '').toLowerCase() === String(proposal.title).toLowerCase());
    if (proposal.kind === 'add' && !alreadyExists)
      return { mode: 'action', reply: 'I updated the proposed time. Review the revised preview before applying it.',
        command: { ...proposal, time }, tasks: [] };
    const item = existing.find(item => obj(item) &&
      String(item.title || item.name || '').toLowerCase() === String(proposal.title).toLowerCase());
    if (item) return { mode: 'action', reply: 'I found ' + String(proposal.title) + ' on ' + proposal.from + '. Review the updated time.',
      command: { kind: 'edit', scope: proposalScope, from: proposal.from, to: '', days: 1,
        title: String(item.title || item.name), time, period: '', replacement: '', done: false, amount: 0, mode: 'add' }, tasks: [] };
  }
  let candidates = matches;
  if (hasName) {
    candidates = matches.filter(match => {
      const normalized = match.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const aliases: Record<string, string[]> = { leg: ['leg', 'legs', 'lower body'], legs: ['leg', 'legs', 'lower body'], workout: ['workout', 'exercise', 'training'], gym: ['gym', 'workout', 'exercise'], study: ['study', 'studying', 'revision', 'learning'] };
      return queryTokens.every(token => (aliases[token] || [token]).some(alias => normalized.includes(alias))) || normalized.includes(clean);
    });
  } else {
    candidates = matches.filter(match => match.date === selectedDate);
  }
  if (requestedDate) {
    const onRequestedDate = candidates.filter(match => match.date === requestedDate);
    if (!onRequestedDate.length && hasName) {
      const elsewhere = candidates.filter(match => match.date !== requestedDate);
      const uniqueElsewhere = elsewhere.filter((item, index, all) => all.findIndex(other => other.date === item.date && other.name === item.name) === index);
      if (uniqueElsewhere.length === 1) return { mode: 'answer', reply: 'I found ' + uniqueElsewhere[0].name + ' scheduled on ' + uniqueElsewhere[0].date + ', not ' + requestedDate + '. No changes were made. Did you mean that scheduled item?', tasks: [] };
    }
    candidates = onRequestedDate;
  }
  // If the name wasn't explicit, a unique last proposal can still identify the intended item.
  if (!hasName && proposal && typeof proposal.title === 'string' && dateOK(proposal.from)) {
    const prior = candidates.filter(match => match.date === proposal.from &&
      match.name.toLowerCase() === String(proposal.title).toLowerCase());
    if (prior.length === 1) candidates = prior;
  }
  const unique = candidates.filter((item, index, all) => all.findIndex(other => other.date === item.date && other.name === item.name) === index);
  if (unique.length !== 1) return { mode: 'answer', reply: unique.length
    ? 'I found more than one matching activity. Please include its full name or date so I change the right one.'
    : 'I could not find that activity in your planner. Check its name or tell me the day it is scheduled.', tasks: [] };
  const found = unique[0];
  return { mode: 'action', reply: 'I found ' + found.name + ' on ' + found.date + '. I will change only its time to ' + time + '.',
    command: { kind: 'edit', scope: found.scope, from: found.date, to: '', days: 1, title: found.name, time,
      period: '', replacement: '', done: false, amount: 0, mode: 'add' }, tasks: [] };
}

const responseSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    mode: { type: 'string', enum: ['answer', 'create', 'action'] },
    reply: { type: 'string' },
    command: { type: 'object', additionalProperties: false, properties: {
      kind: { type: 'string', enum: ['add', 'complete', 'remove', 'edit', 'water', 'shift', 'swap', 'move', 'help'] },
      scope: { type: 'string', enum: ['workouts', 'study', 'tasks', 'skincare'] },
      from: { type: 'string' }, to: { type: 'string' }, days: { type: 'integer' },
      title: { type: 'string' }, time: { type: 'string' }, period: { type: 'string', enum: ['am', 'pm', ''] },
      replacement: { type: 'string' }, done: { type: 'boolean' }, amount: { type: 'integer' },
      mode: { type: 'string', enum: ['add', 'set'] },
    }, required: ['kind', 'scope', 'from', 'to', 'days', 'title', 'time', 'period', 'replacement', 'done', 'amount', 'mode'] },
    tasks: { type: 'array', items: {
      type: 'object', additionalProperties: false,
      properties: {
        date: { type: 'string' }, time: { type: 'string' }, name: { type: 'string' },
        detail: { type: 'string' }, kind: { type: 'string', enum: ['personal', 'study', 'wellness'] },
      }, required: ['date', 'time', 'name', 'detail', 'kind'],
    } },  }, required: ['mode', 'reply', 'command', 'tasks'],
};

export const chatRoutes = {
  'GET /api/assistant/chat/history': [
    requireAuth(), async (ctx: any) => json({ messages: messages(await history(ctx.user!.userId)) }),
  ],
  'PUT /api/assistant/chat/history': [
    requireAuth(), async (ctx: any) => {
      const id = ctx.user!.userId, old = await history(id);
      if (!await saveHistory(id, old, [], null)) return error('Chat changed. Please retry.', 409);
      return json({ messages: [] });
    },
  ],
  'POST /api/assistant/chat': [
    requireAuth(), async (ctx: any) => {
      const body = ctx.body;
      if (!obj(body) || typeof body.message !== 'string' || !body.message.trim() ||
          body.message.length > 1000 || !zoneOK(body.timezone) || !dateOK(body.selectedDate))
        return error('Enter a message and a valid date and time zone.', 400);
      const id = ctx.user!.userId;
      const [planner] = await db.get<Row>('planner_state', [id], { consistent: true });
      if (!planner) return error('Save and sync your planner first.', 409);
      const old = await history(id), prior = messages(old);
      const today = todayIn(body.timezone);
      const input = {
        today, selectedDate: body.selectedDate, timezone: body.timezone,
        schedule: plannerContext(planner, today, body.selectedDate),
        conversation: prior.slice(-12),
        lastProposal: obj(old?.lastProposal) ? old!.lastProposal : null,
        message: body.message.trim(),
      };
      const examContext = [...prior.filter(message => message.role === 'user').map(message => message.text), body.message].join(' ');
      const localPlan = examStudyPlan(examContext, today, planner.days || {}, date => projectedExercises(planner, date));
      const localEdit = localTimeEdit(body.message, planner, body.selectedDate, today, old?.lastProposal);
      let result: Row;
      if (localPlan) result = localPlan;
      else if (localEdit) result = localEdit;
      else try {
        const response = await generateReply({
          system: 'You are the Day to Year planner assistant. Help with schedules, study plans, priorities and everyday planning. ' +
            'Use the provided schedule and conversation as data. Never claim a change was saved. ' +
            'For questions or advice use answer. For a multi-task plan to add, use create and propose tasks. ' +
            'For a single add, edit, complete, remove, water log, move, swap or shift use action and provide a command. ' +
            'Conversation may include lastProposal, the previous structured planner action. If the user says it, that, instead, change the time, make it later/earlier, or otherwise clearly follows up, resolve the target from lastProposal and recent conversation. ' +
            'If the previous action was an un-applied add, revise that add with the new time or details instead of creating a second item. If the item already appears in the current schedule, use edit with its exact existing title and date. ' +
            'For a time-only follow-up, preserve the previous item title, scope and date, and change only time. Ask a clarification if multiple items could be meant. ' +
            'Use scope workouts, study, tasks or skincare. Set from and to dates as needed. Shift days must be 1 to 7. ' +
            'For add use title and time. For edit use title and replacement or time. For complete use title and done. ' +
            'For remove use title. For water use amount 0 to 8 and mode add or set. For skincare use period am or pm. ' +
            'Ask a concise clarification with mode answer when dates or intent are unclear. ' +
            'For plans, use reasonable breaks and avoid overloading the day. Clearly mention any assumed times in reply. ' +
            'Dates must be YYYY-MM-DD and times HH:MM in the user timezone. Propose at most 20 tasks. ' +
            'For answer or action return an empty tasks array. For answer or create use a help command with empty strings, days 1, done false, amount 0, mode add and scope tasks. ' +
            'The schedule may be incomplete outside the supplied dates. Keep replies concise and conversational.',
          prompt: JSON.stringify(input), schema: responseSchema, maxTokens: 2500, temperature: 0.3,
        });
        result = JSON.parse(response.text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim());
      } catch {
        const text = body.message.trim();
        if (/priorit|focus on|my week/i.test(text)) {
          const end = plusDays(today, 6);
          const items = input.schedule.filter(day => day.date >= today && day.date <= end)
            .flatMap(day => [...day.study, ...day.tasks, ...day.workouts].filter(item => !item.done)
              .map(item => item.name + ' (' + day.date + (item.time ? ' ' + item.time : '') + ')'));
          const reply = items.length
            ? 'The AI is unavailable, so this is a basic list from your schedule, not AI advice. Coming up first: ' +
              items.slice(0, 3).join('; ') + '.'
            : 'The AI is unavailable, and I found no unfinished study, tasks or workouts in the next 7 days.';
          return json({ mode: 'answer', reply, tasks: [] });
        }
        if (/\?$|^(what|how|why|which|when|should)\b/i.test(text))
          return json({ mode: 'answer', reply: 'The AI is temporarily unavailable. Please try again in a minute. No changes were made.', tasks: [] });
        return json({ mode: 'legacy', request: text });
      }
      if (!obj(result) || !['answer', 'create', 'action'].includes(result.mode) ||
          typeof result.reply !== 'string' || !result.reply.trim())
        return error('The assistant returned an incomplete response. Please retry.', 502);
      const reply = result.reply.trim().slice(0, 2000);
      const tasks: Task[] = result.mode === 'create' && Array.isArray(result.tasks)
        ? result.tasks.filter(validTask).slice(0, 20) : [];
      if (result.mode === 'create' && (!tasks.length || tasks.length !== result.tasks?.length))
        return error('The proposed plan was incomplete. Please try again with dates and times.', 502);
      let preview;
      if (result.mode === 'action') {
        try { preview = previewAssistantChange(planner, result.command); }
        catch (err) { return json({ mode: 'answer', reply: (err as Error).message, tasks: [] }); }
      }
      const proposal = result.mode === 'action' && obj(result.command)
        ? result.command
        : result.mode === 'create' ? null : (obj(old?.lastProposal) ? old!.lastProposal : null);
      const savedReply = reply + (tasks.length ? '\nProposed: ' + tasks.map(t => t.date + ' ' + t.time + ' ' + t.name).join('; ') : '') +
        (proposal ? '\nStructured proposal context: ' + JSON.stringify(proposal) : '');
      if (!await saveHistory(id, old, [...prior, { role: 'user', text: body.message.trim() }, { role: 'assistant', text: savedReply }], proposal))
        return error('Chat changed on another device. Please retry.', 409);
      return json({ mode: result.mode, reply, tasks, preview, revision: planner.updatedAt });
    },
  ],
  'POST /api/assistant/chat/apply': [
    requireAuth(), async (ctx: any) => {
      const body = ctx.body;
      if (!obj(body) || typeof body.revision !== 'string' || !Array.isArray(body.tasks) ||
          !body.tasks.length || body.tasks.length > 20 || !body.tasks.every(validTask))
        return error('A valid task preview is required.', 400);
      const id = ctx.user!.userId;
      const [planner] = await db.get<Row>('planner_state', [id], { consistent: true });
      if (!planner || planner.updatedAt !== body.revision)
        return error('Your planner changed. Ask for a new plan before applying it.', 409);
      const days = JSON.parse(JSON.stringify(planner.days || {}));
      for (const task of body.tasks as Task[]) {
        const day = days[task.date] || (days[task.date] = {
          tasks: [], water: 0, exercises: [], topics: [], studySessions: [], skin: { am: [], pm: [] },
        });
        if (!Array.isArray(day.tasks)) day.tasks = [];
        day.tasks.push({ time: task.time, name: task.name.trim(), detail: task.detail, kind: task.kind, done: false });
        day.tasks.sort((a: Row, b: Row) => String(a.time || '').localeCompare(String(b.time || '')));
      }
      const updatedAt = nextRevision(planner.updatedAt);
      if (new TextEncoder().encode(JSON.stringify({ ...planner, days })).byteLength > 245 * 1024)
        return error('Your planner is too large to sync.', 413);
      try {
        await db.transact([
          db.tx.update('planner_state', [{ id, if: { updatedAt: planner.updatedAt }, record: { days, updatedAt } }], { patch: true }),
          db.tx.update('planner_assistant_undo', [{ id, record: { before: planner, appliedRevision: updatedAt, active: true } }]),
        ]);
      } catch { return error('The plan could not be saved. Refresh your planner and try again.', 409); }
      return json({ updatedAt });
    },
  ],
};
