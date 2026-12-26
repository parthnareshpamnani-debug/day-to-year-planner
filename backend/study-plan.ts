type Task = { date: string; time: string; name: string; detail: string; kind: 'study' };
type Plan = { mode: 'create' | 'answer'; reply: string; tasks: Task[] };
const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const monthPattern = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
function addDays(date: string, count: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
function examDate(text: string, today: string): { date: string; raw: string } | null {
  const dayFirst = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(' + monthPattern + ')(?:[ ,]+(\\d{4}))?\\b', 'i');
  const monthFirst = new RegExp('\\b(' + monthPattern + ')\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[ ,]+(\\d{4}))?\\b', 'i');
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) {
    const d = new Date(iso[1] + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso[1] ? { date: iso[1], raw: iso[0] } : null;
  }
  const a = text.match(dayFirst), b = a ? null : text.match(monthFirst);
  if (!a && !b) return null;
  const day = Number(a ? a[1] : b![2]), month = months.findIndex(m => m.startsWith((a ? a[2] : b![1]).toLowerCase().slice(0, 3)));
  const explicitYear = a ? a[3] : b![3];
  if (month < 0 || day < 1 || day > 31) return null;
  let year = explicitYear ? Number(explicitYear) : Number(today.slice(0, 4));
  for (let i = 0; i < (explicitYear ? 1 : 5); i++, year++) {
    const date = String(year).padStart(4, '0') + '-' + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    const d = new Date(date + 'T00:00:00Z');
    if (Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === date && (explicitYear || date >= today))
      return { date, raw: (a || b)![0] };
  }
  return null;
}
function titleCase(s: string) {
  return s.trim().replace(/\bpython\b/gi, 'Python').replace(/\bnumpy\b/gi, 'NumPy')
    .replace(/\bpandas\b/gi, 'pandas').replace(/\bsql\b/gi, 'SQL')
    .replace(/^([a-z])/, c => c.toUpperCase());
}
function timeMinutes(value: unknown): number | null {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}
function freeSlot(day: any, reserved: number[]): number | null {
  const items = [...(Array.isArray(day?.tasks) ? day.tasks : []),
    ...(Array.isArray(day?.studySessions) ? day.studySessions : []),
    ...(Array.isArray(day?.exercises) ? day.exercises : [])];
  const occupied = [...reserved, ...items.map(x => timeMinutes(x?.time)).filter((n): n is number => n !== null)];
  for (const start of [...Array.from({length: 9}, (_, i) => 960 + i * 30),
    ...Array.from({length: 16}, (_, i) => 480 + i * 30)]) {
    if (start + 45 <= 1260 && occupied.every(t => t + 45 <= start || start + 45 <= t)) return start;
  }
  return null;
}
export function examStudyPlan(message: string, today: string, days: Record<string, any>, projected?: (date: string) => any[]): Plan | null {
  const text = message.replace(/[’]/g, "'").trim();
  if (!/\b(?:exam(?:ination)?|test)\b/i.test(text)) return null;
  const exam = examDate(text, today);
  if (!exam) return null;
  const subjectAfter = text.match(/\b(?:exam(?:ination)?|test)\s+(?:of|in|for)\s+([a-z][a-z0-9+# .-]{0,45}?)(?=\s+(?:on|is|in|at|for|\d+|one|two|three|four|five|six|seven|a\s+day|before|tomorrow)\b|[,;.!?]|$)/i);
  const subjectBefore = text.match(/\b(?:my\s+)?([a-z][a-z0-9+#-]*)\s+(?:exam(?:ination)?|test)\b/i);
  const subject = titleCase(subjectAfter?.[1] || (subjectBefore && !['my','the','an','a'].includes(subjectBefore[1].toLowerCase()) ? subjectBefore[1] : ''));
  const hasStudyRequest = /\b(?:learn|study|revise|review|practice|practise|cover|plan|prepare|preparation|get ready)\b/i.test(text);
  if (!hasStudyRequest) {
    const examName = (subject ? subject + ' ' : '') + 'Exam';
    return { mode: 'create', reply: 'I found your ' + examName + ' date: ' + exam.date + '. I prepared an exam reminder for your planner. The time is a placeholder at 12:00 because you did not specify an exam time. Review the preview and apply it to save. Tell me the subject and topics if you also want a revision plan.', tasks: [{ date: exam.date, time: '12:00', name: examName, detail: 'Exam reminder. 12:00 is a placeholder; edit to the actual exam time.', kind: 'study' }] };
  }
  const learn = text.match(/\b(?:learn|study|revise|review|practice|practise|cover)\s+(.+)/i);
  if (!learn) {
    const availableDays: string[] = [];
    for (let date = today; date < exam.date && availableDays.length < 14; date = addDays(date, 1)) availableDays.push(date);
    if (!availableDays.length) return { mode: 'answer', reply: 'Your exam date is today or has passed. Tell me the next exam date and I can make a revision plan.', tasks: [] };
    const tasks: Task[] = [], reservedByDate: Record<string, number[]> = {};
    for (let i = 0; i < availableDays.length; i++) {
      const date = availableDays[i];
      const slot = freeSlot(projected ? { ...days[date], exercises: projected(date) } : days[date], reservedByDate[date] || []);
      if (slot === null) continue;
      reservedByDate[date] = [slot];
      const time = String(Math.floor(slot / 60)).padStart(2, '0') + ':' + String(slot % 60).padStart(2, '0');
      tasks.push({ date, time, name: (subject ? subject + ' · ' : '') + 'Exam preparation ' + (i + 1),
        detail: '45-minute revision session. Add your subject and topics to make this plan more specific.', kind: 'study' });
    }
    if (!tasks.length) return { mode: 'answer', reply: 'I found your exam date, but there are no open study slots before it. Free up a time or choose a shorter session.', tasks: [] };
    tasks.push({ date: exam.date, time: '12:00', name: (subject ? subject + ' ' : '') + 'Exam',
      detail: 'Exam reminder. 12:00 is a placeholder; edit to the actual exam time.', kind: 'study' });
    return { mode: 'create', reply: 'Here is a starter revision plan for your ' + (subject ? subject + ' ' : '') + 'exam on ' + exam.date + ': one 45-minute preparation session on each of the next ' + tasks.length - 1 + ' available days, plus an exam-day reminder. The topics are generic because you have not shared your syllabus yet. Review the preview, then apply it to add the sessions. Tell me your subjects and topics and I can tailor the plan.', tasks };
  }
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, a: 1 };
  const offset = text.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|a)\s+days?\s+before\b/i);
  if (!offset && !/\b(?:day before|eve of)\b/i.test(text)) return null;
  const count = offset ? (words[offset[1].toLowerCase()] || Number(offset[1])) : 1;
  if (count < 1 || count > 30) return null;
  if (!learn) return null;
  const topicText = learn[1]
    .replace(/\b(?:please\s+)?(?:add|schedule|put|save)\s+(?:that|it|this|them|to my planner|in my planner)\b.*$/i, '')
    .replace(/\b(?:\d{1,2}|one|two|three|four|five|six|seven|a)\s+days?\s+before\b.*$/i, '')
    .replace(/\b(?:the\s+)?day before\b.*$/i, '').replace(/[.!?]+$/, '').trim();
  const topics = topicText.split(/\s*,\s*|\s+and\s+/i).map(s => s.trim().replace(/[.!?]+$/, '')).filter(Boolean);
  if (!topics.length || topics.length > 10 || topics.some(t => t.length > 80)) return null;
  const studyDate = addDays(exam.date, -count);
  const reserved: number[] = [], tasks: Task[] = [];
  for (const topic of topics) {
    const slot = freeSlot(projected ? { ...days[studyDate], exercises: projected(studyDate) } : days[studyDate], reserved);
    if (slot === null) return { mode: 'answer', reply: 'That study day is full. Which time or another date should I use?', tasks: [] };
    reserved.push(slot);
    const time = String(Math.floor(slot / 60)).padStart(2, '0') + ':' + String(slot % 60).padStart(2, '0');
    tasks.push({ date: studyDate, time, name: ((subject ? subject + ' · ' : '') + titleCase(topic)).slice(0, 120),
      detail: 'Study for 45 minutes' + (subject ? ' for the ' + subject + ' exam' : ''), kind: 'study' });
  }
  tasks.push({ date: exam.date, time: '12:00', name: (subject ? subject + ' ' : '') + 'Exam',
    detail: 'Exam date. 12:00 is a placeholder; edit to the actual exam time.', kind: 'study' });
  return { mode: 'create', reply: 'I prepared ' + topics.length + ' study session' + (topics.length === 1 ? '' : 's') +
    ' for ' + studyDate + ' and an exam reminder for ' + exam.date +
    '. Study slots are 45 minutes. The exam time is a placeholder at 12:00. Review before adding.', tasks };
}
