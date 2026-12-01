const $ = id => document.getElementById(id);
const KEY = 'study-tracker-v1';
const defaults = () => ({goal:120, subjects:[{id:'a',name:'Data Engineering',c:0},{id:'b',name:'Maths',c:1},{id:'c',name:'Reading',c:2}], slots:[], active:null, _deleted:{subjects:[],slots:[],done:[],events:[],exams:[],sessions:[]}});
/* Carry an unsaved stopwatch from the single-timer version into its own slot */
function migrate(s){
  const t = s.timer;
  if (t && t.sub) { s.slots = [...(s.slots||[]), {id:'m', task:'General study', topic:t.sub, at:'', acc:t.acc, from:t.from, first:t.first}]; s.active = 'm'; }
  delete s.timer; delete s.sel;
  return s;
}
let settings = defaults(), logs = {}, ready = false, tab = 'timer', period = 'week', offset = 0, yearOff = 0, picked = '', armed = null, monthOff = 0, day = null;

const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const color = c => `--c:var(--c${(Number(c)||0)%8})`;
const pad = n => String(n).padStart(2,'0');
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const daysAgo = n => { const d = new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate()-n); return d; };
const dur = s => s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s/60)}m` : `${Math.floor(s/3600)}h ${Math.floor(s%3600/60)}m`;
const sessions = () => Object.values(logs).flatMap(l => l.sessions || []);
const slot = () => settings.slots.find(s => s.id === settings.active) || settings.slots[0];
const elapsed = (s = slot()) => s ? s.acc + (s.from ? Math.max(0, Date.now() - s.from) : 0) : 0;
const topicOf = s => (s && settings.subjects.find(u => u.id === s.topic)) || settings.subjects[0];
const started = s => !!s && (s.from > 0 || s.acc > 0);
const clock = ms => { const s = Math.floor(ms/1000); return `${s>=3600?Math.floor(s/3600)+':':''}${pad(Math.floor(s%3600/60))}:${pad(s%60)}`; };

function toast(msg){ const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 2600); }

/* Storage: everything is saved in the browser */
function persist(){
  try { localStorage.setItem(KEY, JSON.stringify({settings, logs})); } catch { toast('Storage is full or unavailable. Download a backup and free some space.'); }
  dispatchEvent(new Event('qo-saved'));
}
// Deletion markers travel with sync snapshots so an older device cannot resurrect removed data.
function markDeleted(kind, id){
  settings._deleted ||= {};
  settings._deleted[kind] ||= [];
  if (!settings._deleted[kind].includes(String(id))) settings._deleted[kind].push(String(id));
}
function note(msg){ $('note').textContent = msg; $('note').hidden = !msg; }
function local(){
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d) { settings = migrate({...defaults(), ...d.settings}); logs = d.logs || {}; } } catch {}
  ready = true; note('Saved in this browser only.'); render();
}
function boot(){ local(); }

/* Actions */
const pause = s => { if (s.from) { s.g = [...(s.g||[]), {a:s.from, b:Date.now()}]; s.acc = elapsed(s); s.from = 0; } };
function finish(){
  const x = slot(); if (!x) return;
  if (longRun(x)) return toast('Check the long run first');
  if (elapsed(x) >= 1000) save();
  settings.done = [...(settings.done||[]), {t:Date.now(), task:x.task, n:topicOf(x).name}];
  markDeleted('slots', x.id);
  settings.slots = settings.slots.filter(s => s.id !== x.id);
  persist('settings'); render(); toast(`Completed ${x.task}`);
}
/* Only one slot runs at a time; the others keep their own time */
function toggle(s = slot()){
  if (!s) return;
  settings.active = s.id;
  if (s.from) pause(s);
  else {
    settings.slots.forEach(pause); if (!s.acc) s.first = Date.now(); s.from = Date.now();
    if (s.pb == null || s.pb > s.acc) s.pb = s.acc;
    settings.breakUntil = 0; if (pomoOn() && fx().sound) audio();
  }
  persist('settings'); render(); wakeTimerLoop();
}
function clearTimer(){ const s = slot(); if (!s) return; s.acc = s.from = s.first = s.pb = 0; s.g = []; s.ok = []; persist('settings'); render(); }
function save(){
  const x = slot(), sec = Math.floor(elapsed()/1000);
  if (sec < 1) return;
  if (longRun(x)) { renderWarn(); return toast('Check the long run first'); }
  const u = topicOf(x), at = x.first || Date.now(), month = 'log-' + dayKey(at).slice(0,7);
  const g = [...(x.g||[]), ...(x.from ? [{a:x.from, b:Date.now()}] : [])];
  (logs[month] || (logs[month] = {sessions:[]})).sessions.push({id:Date.now().toString(36), n:u.name, k:x.task, c:u.c, t:at, d:sec, g});
  const before = todayTotal() - (dayKey(at) === dayKey(Date.now()) ? sec : 0);
  persist(month); clearTimer(); toast(`Saved ${dur(sec)} on ${x.task}`); celebrate(before);
}
const fx = () => ({bg:true, speed:1, strength:1, glow:true, bounce:true, party:true, slide:true, sound:true, ...settings.fx});
const pomo = () => ({on:false, work:25, brk:5, ...settings.pomo});
const pomoOn = () => pomo().on;
const pomoLeft = x => pomo().work*60000 - (elapsed(x) - Math.min(x.pb || 0, elapsed(x)));
const breakLeft = () => pomoOn() ? Math.max(0, (settings.breakUntil || 0) - Date.now()) : 0;
const todayTotal = () => sessions().filter(s => dayKey(s.t) === dayKey(Date.now())).reduce((n,s) => n+s.d, 0);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let actx = null;
function audio(){ try { actx = actx || new AudioContext(); actx.resume(); } catch {} return actx; }
function beep(){
  if (!fx().sound || !actx) return;
  const o = actx.createOscillator(), v = actx.createGain(), t = actx.currentTime;
  o.frequency.value = 660; v.gain.setValueAtTime(.12, t); v.gain.exponentialRampToValueAtTime(.001, t+.7);
  o.connect(v).connect(actx.destination); o.start(t); o.stop(t+.7);
}
/* End a study block exactly at its length, even if the tab was asleep */
function pomoCheck(){
  if (!ready || !pomoOn()) return;
  const x = settings.slots.find(s => s.from);
  if (x && pomoLeft(x) <= 0) {
    const over = -pomoLeft(x), end = Date.now() - over;
    pause(x); x.acc -= over; x.g[x.g.length-1].b = end; x.pb = x.acc;
    settings.active = x.id; settings.breakUntil = end + pomo().brk*60000;
    beep(); toast('Study block done. Take a break.'); persist('settings'); render();
  } else if (settings.breakUntil && Date.now() >= settings.breakUntil) {
    settings.breakUntil = 0; beep(); toast('Break over. Press Resume.'); persist('settings'); render();
  } else if (breakLeft()) tick();
}
function celebrate(before){
  const goal = settings.goal*60;
  if (before >= goal || todayTotal() < goal) return;
  toast('Daily goal reached');
  if (!fx().party || calm()) return;
  for (let i=0; i<40; i++) {
    const p = document.createElement('i');
    p.className = 'confetti'; p.style.cssText = `left:${innerWidth/2}px;top:${innerHeight*.35}px;background:var(--c${i%8})`;
    document.body.appendChild(p);
    const dx = (Math.random()-.5)*Math.min(innerWidth, 600), dy = -60 - Math.random()*160;
    p.animate([{transform:'translate(0,0)', opacity:1}, {transform:`translate(${dx*.7}px,${dy}px) rotate(180deg)`, opacity:1, offset:.4}, {transform:`translate(${dx}px,${dy+320}px) rotate(420deg)`, opacity:0}], {duration:1500, easing:'ease-out'}).onfinish = () => p.remove();
  }
}

const daysLeft = date => Math.round((new Date(date+'T12:00') - daysAgo(0))/864e5);
let lastPct = 0;
function renderExtras(){
  const f = fx(), p = pomo();
  document.querySelectorAll('[data-mode]').forEach(b => { b.setAttribute('aria-pressed', (b.dataset.mode === 'pomo') === p.on); b.disabled = !ready; });
  $('focus').textContent = document.body.classList.contains('focus') ? 'Exit focus mode' : 'Focus mode';
  if (breakLeft() && !settings.slots.some(s => s.from)) $('status').textContent = 'Break time';

  document.querySelectorAll('[data-fx]').forEach(e => {
    if (e.type === 'checkbox') e.checked = f[e.dataset.fx];
    else if (document.activeElement !== e) e.value = f[e.dataset.fx];
    e.disabled = !ready;
  });
  for (const [id, v] of [['work', p.work], ['brk', p.brk]]) { if (document.activeElement !== $(id)) $(id).value = v; $(id).disabled = !ready; }
  $('formulas').style.display = f.bg ? '' : 'none';

  const exams = [...(settings.exams || [])].sort((a,b) => a.date.localeCompare(b.date));
  const left = d => d === 0 ? 'Today' : d < 0 ? 'Passed' : `${d} day${d===1?'':'s'}`;
  const item = (e, extra) => row(5, e.name, new Date(e.date+'T12:00').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}), `<span class="val">${left(daysLeft(e.date))}</span>${extra}`);
  const coming = exams.filter(e => daysLeft(e.date) >= 0);
  $('examBox').hidden = !coming.length;
  $('examsTop').innerHTML = coming.slice(0,3).map(e => item(e, '')).join('');
  $('examList').innerHTML = exams.map(e => item(e, editBtn('x:'+e.id, e.name) + delBtn('x:'+e.id, e.name))).join('') || '<div class="empty">No countdowns yet.</div>';
  $('examList').querySelectorAll('button').forEach(b => b.disabled = !ready);

  const chosen = $('mTopic').value;
  $('mTopic').innerHTML = settings.subjects.map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('');
  if (settings.subjects.some(u => u.id === chosen)) $('mTopic').value = chosen;
  $('mDate').max = dayKey(Date.now());
  if (!$('mDate').value) $('mDate').value = dayKey(Date.now());

  /* Goal ring fills from its last position */
  const pct = Math.min(1, todayTotal()/(settings.goal*60)), arc = $('goal').querySelectorAll('circle')[1], C = 2*Math.PI*32;
  if (arc && pct !== lastPct && tab === 'timer' && f.slide && !calm()) { arc.animate([{strokeDashoffset:C*(1-lastPct)}, {strokeDashoffset:C*(1-pct)}], {duration:800, easing:'ease-out'}); lastPct = pct; }
}

function setFocus(on){ document.body.classList.toggle('focus', on); render(); scrollTo(0,0); dispatchEvent(new Event('resize')); dispatchEvent(new Event('fxchange')); }
function setMode(on){
  settings.pomo = {...pomo(), on}; settings.breakUntil = 0;
  settings.slots.forEach(s => s.pb = elapsed(s)); persist('settings'); render();
}
async function exportCsv(){
  const all = sessions().sort((a,b) => a.t-b.t);
  if (!all.length) return toast('No sessions to export yet');
  const cell = v => { let s = String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g,'""')}"`; };
  const csv = ['Date,Start,Topic,Task,Minutes', ...all.map(s => [dayKey(s.t), new Date(s.t).toTimeString().slice(0,5), s.n, s.k || '', (s.d/60).toFixed(2)].map(cell).join(','))].join('\n');
  await giveFile(`study-sessions-${dayKey(Date.now())}.csv`, csv, 'text/csv');
}

document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.fx;
  if (!k || !ready) return;
  settings.fx = {...fx(), [k]: e.target.type === 'checkbox' ? e.target.checked : +e.target.value};
});
document.addEventListener('change', e => {
  if (!ready) return;
  if (e.target.dataset.fx) { persist('settings'); render(); dispatchEvent(new Event('fxchange')); }
  if (e.target.id === 'work' || e.target.id === 'brk') {
    const v = Math.min(+e.target.max, Math.max(1, Math.round(+e.target.value) || 1));
    settings.pomo = {...pomo(), [e.target.id]: v}; e.target.value = v; persist('settings'); render();
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('focus')) setFocus(false); });
/* Destructive buttons need a second tap */
function confirmTap(key, fn){
  if (armed === key) { armed = null; fn(); return; }
  armed = key; render();
  clearTimeout(confirmTap.h); confirmTap.h = setTimeout(() => { armed = null; render(); }, 2500);
}

/* Rendering */
function ring(pct){
  const C = 2*Math.PI*32;
  return `<svg viewBox="0 0 76 76" role="img" aria-label="${Math.round(pct*100)}% of daily goal"><circle cx="38" cy="38" r="32" fill="none" stroke="var(--fill)" stroke-width="9"/><circle cx="38" cy="38" r="32" fill="none" stroke="var(--c4)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C*(1-Math.min(pct,1))}" transform="rotate(-90 38 38)" ${pct?'':'opacity="0"'}/></svg>`;
}
const row = (c, name, sub, right) => `<div class="row"><span class="dot" style="${color(c)}"></span><div class="grow">${esc(name)}${sub?`<div class="sub">${esc(sub)}</div>`:''}</div>${right}</div>`;
const delBtn = (key, label) => `<button class="del" data-del="${esc(key)}" aria-label="Delete ${esc(label)}">${armed===key?'Delete?':'✕'}</button>`;

function render(){
  const all = sessions(), todayKey = dayKey(Date.now());
  $('date').textContent = new Date().toLocaleDateString('en-IN', {weekday:'long', day:'numeric', month:'long'});
  $('title').textContent = {timer:'Timer', stats:'Report', plan:'Planner', subjects:'More'}[tab];
  document.querySelector('main').className = tab === 'subjects' ? '' : 'wide';
  $('finish').hidden = !slot();
  $('finish').disabled = !ready;
  $('finish').textContent = armed === 'finish' ? 'Tap again to complete' : 'Mark task done';
  ['timer','stats','plan','subjects'].forEach(v => $('v-'+v).hidden = v !== tab);
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));

  const cur = slot();
  $('toggle').textContent = cur && cur.from ? 'Stop' : started(cur) ? 'Resume' : 'Start';
  $('toggle').className = 'round ' + (cur && cur.from ? 'stop' : 'go');
  $('toggle').disabled = !ready || !cur;
  $('reset').disabled = !ready || !started(cur);
  $('reset').textContent = armed === 'reset' ? 'Sure?' : 'Reset';
  $('save').hidden = !started(cur);
  $('status').textContent = !ready ? 'Loading…' : !cur ? 'Add a task slot below' : cur.from || !cur.acc ? cur.task : `${cur.task} · Stopped`;

  $('slots').innerHTML = settings.subjects.map(u => {
    const list = settings.slots.filter(s => topicOf(s).id === u.id).sort((a,b) => (a.at||'99').localeCompare(b.at||'99'));
    return list.length ? `<div class="topic" style="${color(u.c)}"><span class="dot"></span>${esc(u.name)}</div><div class="card">${list.map(s => `<div class="row${s===cur?' on':''}"><button class="pick" data-pick="${esc(s.id)}">${esc(s.task)}<div class="sub">${s.at?esc(s.at)+' · ':''}${dur(all.filter(x => x.k===s.task && x.n===u.name && dayKey(x.t)===todayKey).reduce((n,x)=>n+x.d,0))} saved today</div></button><span class="val" data-clock="${esc(s.id)}">${clock(elapsed(s))}</span><button class="play${s.from?' stop':''}" data-play="${esc(s.id)}" aria-label="${s.from?'Stop':'Start'} ${esc(s.task)}">${s.from?'■':'▶'}</button>${editBtn('k:'+s.id, s.task)}${delBtn('k:'+s.id, s.task)}</div>`).join('')}</div>` : '';
  }).join('') || '<div class="card empty">No slots yet. Add a task and pick its topic.</div>';
  const chosen = $('taskTopic').value;
  $('taskTopic').innerHTML = settings.subjects.map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('');
  if (settings.subjects.some(u => u.id === chosen)) $('taskTopic').value = chosen;

  const mine = all.filter(s => dayKey(s.t) === todayKey).sort((a,b) => b.t - a.t);
  const total = mine.reduce((n,s) => n + s.d, 0), pct = total / (settings.goal*60);
  $('goal').innerHTML = `${ring(pct)}<div style="flex:1;min-width:0"><b>${dur(total)}</b><div class="sub">of ${dur(settings.goal*60)}${pct>=1?' · Goal reached':''}</div></div><div class="stepper"><button data-goal="-15" aria-label="Lower goal by 15 minutes" ${ready?'':'disabled'}>−</button><button data-goal="15" aria-label="Raise goal by 15 minutes" ${ready?'':'disabled'}>+</button></div>`;
  $('today').innerHTML = mine.length ? mine.map(s => row(s.c, s.k || s.n, (s.k ? s.n+' · ' : '') + new Date(s.t).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'}), `<span class="val">${dur(s.d)}</span>${editBtn('s:'+s.id,'session')}${delBtn('s:'+s.id,'session')}`)).join('') : '<div class="empty">No sessions yet. Start a slot, then Save session.</div>';

  renderStats(all);
  renderPlan();
  renderExtras();
  applyTheme();
  renderReview();
  renderWarn();
  if (document.activeElement !== $('limit')) $('limit').value = settings.limit || 3;
  document.querySelectorAll('#backup,#restore,#limit,[data-edit]').forEach(e => e.disabled = !ready);
  $('subList').innerHTML = settings.subjects.map(s => row(s.c, s.name, '', `<span class="val">${dur(all.filter(x => x.n===s.name).reduce((n,x)=>n+x.d,0))}</span>${true ? editBtn('u:'+s.id, s.name) : ''}${settings.subjects.length>1 && !settings.slots.some(k => k.topic===s.id) ? delBtn('u:'+s.id, s.name) : ''}`)).join('');
  document.querySelectorAll('form input,form button,form select,[data-del],[data-play],[data-pick],[data-complete]').forEach(e => e.disabled = !ready);
  tick();
}

const total = list => list.reduce((n,s) => n+s.d, 0);
const fmt = (d, o) => d.toLocaleDateString('en-IN', o);
/* First day of the chosen period, and the first day after it */
function bounds(kind, off){
  const a = daysAgo(0); a.setHours(0,0,0,0);
  if (kind === 'day') a.setDate(a.getDate()+off);
  if (kind === 'week') a.setDate(a.getDate() - (a.getDay()+6)%7 + off*7);
  if (kind === 'month') a.setMonth(a.getMonth()+off, 1);
  if (kind === 'year') a.setFullYear(a.getFullYear()+off, 0, 1);
  const b = new Date(a);
  if (kind === 'day') b.setDate(b.getDate()+1);
  if (kind === 'week') b.setDate(b.getDate()+7);
  if (kind === 'month') b.setMonth(b.getMonth()+1);
  if (kind === 'year') b.setFullYear(b.getFullYear()+1);
  return [a, b];
}
const within = (all, [a,b]) => all.filter(s => s.t >= a && s.t < b);
const segments = s => s.g && s.g.length ? s.g : [{a:s.t, b:s.t + s.d*1000}];

function bars(values, labels, titles){
  const W = 320, H = 150, step = W/values.length, max = Math.max(1, ...values);
  const top = max < 60 ? `${Math.round(max)}s` : dur(max);
  return `<svg viewBox="0 -16 ${W} ${H+36}" role="img" aria-label="Focus time chart"><text x="0" y="-5">${top}</text><line x1="0" x2="${W}" y1="0" y2="0" stroke="var(--sep)"/>${values.map((v,i) => {
    const x = i*step + step*.18, w = step*.64, h = v/max*H;
    return `<rect x="${x}" y="${H-h}" width="${w}" height="${h}" rx="${Math.min(3,w/2,h/2)}" fill="var(--tint)"><title>${titles[i]}: ${dur(v)}</title></rect><text x="${x+w/2}" y="${H+15}" text-anchor="middle">${labels[i]}</text>`;
  }).join('')}<line x1="0" x2="${W}" y1="${H}" y2="${H}" stroke="var(--sep)"/></svg>`;
}
function breakdown(list, key){
  const groups = {};
  list.forEach(s => { const k = key(s); (groups[k] || (groups[k] = {d:0,c:s.c})).d += s.d; });
  const out = Object.entries(groups).sort((a,b) => b[1].d - a[1].d);
  return out.length ? out.map(([n,g]) => `<div class="row" style="${color(g.c)}"><div class="grow">${esc(n)}<div class="meter"><i style="width:${g.d/out[0][1].d*100}%"></i></div></div><span class="val">${dur(g.d)}</span></div>`).join('') : '<div class="empty">No data for this period.</div>';
}

function renderStats(all){
  document.querySelectorAll('[data-period]').forEach(b => b.setAttribute('aria-pressed', b.dataset.period === period));
  const done = settings.done || [], week = bounds('week',0), today = bounds('day',0);
  const count = ([a,b]) => done.filter(x => x.t >= a && x.t < b).length;
  const byDay = {};
  all.forEach(s => byDay[dayKey(s.t)] = (byDay[dayKey(s.t)]||0) + s.d);
  const tiles = [['Total focus time', dur(total(all))], ['Focus this week', dur(total(within(all,week)))], ['Focus today', dur(total(within(all,today)))], ['Tasks completed', done.length], ['Completed this week', count(week)], ['Completed today', count(today)]];
  $('tiles').innerHTML = tiles.map(([k,v]) => `<div class="card tile"><span class="sub">${k}</span><b>${v}</b></div>`).join('');

  /* One row per day for the last 30 days, blocks placed by clock time */
  const old = $('records').querySelector('.scroll'), top = old ? old.scrollTop : 0;
  const lines = Array.from({length:30}, (_,i) => {
    const day = daysAgo(i); day.setHours(0,0,0,0);
    const end = new Date(day); end.setDate(end.getDate()+1);
    const span = end - day;
    const blocks = all.flatMap(s => segments(s).filter(g => g.b > day && g.a < end).map(g => {
      const a = Math.max(g.a, +day), b = Math.min(g.b, +end);
      return `<i style="${color(s.c)};left:${(a-day)/span*100}%;width:${(b-a)/span*100}%" title="${esc(s.k||s.n)} ${new Date(a).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})}, ${dur((b-a)/1000)}"></i>`;
    })).join('');
    return `<div class="line"><span>${i===0?'Today':i===1?'Yesterday':fmt(day,{day:'numeric',month:'short'})}</span><div class="track">${blocks}</div></div>`;
  }).join('');
  $('records').innerHTML = `<div class="hours">${[0,4,8,12,16,20,24].map(h => `<span>${h}h</span>`).join('')}</div><div class="scroll">${lines}</div>`;
  $('records').querySelector('.scroll').scrollTop = top;

  const [a,b] = bounds(period, offset), inside = within(all,[a,b]);
  const keys = [], labels = [], titles = [], values = [];
  if (period === 'day') {
    for (let h=0; h<24; h++) {
      const from = new Date(a).setHours(h,0,0,0), to = from + 3600000;
      values.push(all.flatMap(segments).reduce((n,g) => n + Math.max(0, Math.min(g.b,to) - Math.max(g.a,from))/1000, 0));
      labels.push(h%4 ? '' : h); titles.push(`${h}:00`);
    }
  } else if (period === 'year') {
    for (let m=0; m<12; m++) {
      const d = new Date(a.getFullYear(), m, 1);
      values.push(total(inside.filter(s => new Date(s.t).getMonth() === m)));
      labels.push(fmt(d,{month:'narrow'})); titles.push(fmt(d,{month:'long'}));
    }
  } else {
    for (const d = new Date(a); d < b; d.setDate(d.getDate()+1)) {
      values.push(byDay[dayKey(d)] || 0);
      labels.push(period === 'week' ? fmt(d,{weekday:'short'}) : d.getDate()%7 === 1 ? d.getDate() : '');
      titles.push(fmt(d,{day:'numeric',month:'short'}));
    }
  }
  const last = new Date(b - 1), short = {day:'numeric',month:'short'};
  $('periodName').textContent = period === 'day' ? fmt(a,{day:'numeric',month:'short',year:'numeric'}) : period === 'week' ? `${fmt(a,short)} – ${fmt(last,short)}` : period === 'month' ? fmt(a,{month:'long',year:'numeric'}) : String(a.getFullYear());
  $('periodTotal').textContent = `Total focus time: ${dur(total(inside))}`;
  $('chart').innerHTML = bars(values, labels, titles);
  $('next').disabled = offset >= 0;
  $('bySub').innerHTML = breakdown(inside, s => s.n);
  $('byTask').innerHTML = breakdown(inside, s => s.k ? `${s.k} (${s.n})` : s.n);

  /* Year grid: one square per day, columns are weeks starting Monday */
  const [ya,yb] = bounds('year', yearOff), blanks = (ya.getDay()+6)%7, cells = [], months = [];
  for (let i=0; i<blanks; i++) cells.push('<span></span>');
  let n = 0;
  for (const d = new Date(ya); d < yb; d.setDate(d.getDate()+1), n++) {
    const k = dayKey(d), sec = byDay[k] || 0, share = sec/(settings.goal*60);
    const level = !sec ? 0 : share < .25 ? 1 : share < .6 ? 2 : share < 1 ? 3 : 4;
    const label = `${fmt(d,{day:'numeric',month:'short'})}: ${dur(sec)}`;
    if (d.getDate() === 1) months.push(`<span style="grid-column:${Math.floor((n+blanks)/7)+1}">${fmt(d,{month:'short'})}</span>`);
    cells.push(`<button class="l${level}" data-cell="${label}" title="${label}" aria-label="${label}"></button>`);
  }
  const scrolled = $('heat').scrollLeft, fresh = $('heat').dataset.year !== String(ya.getFullYear());
  $('heat').innerHTML = `<div class="months">${months.join('')}</div><div class="heat">${cells.join('')}</div>`;
  /* Open on the current week the first time the current year is shown */
  $('heat').scrollLeft = fresh && yearOff === 0 ? Math.max(0, Math.floor((Date.now()-ya)/6048e5)*16 - $('heat').clientWidth + 48) : fresh ? 0 : scrolled;
  if ($('heat').clientWidth) $('heat').dataset.year = ya.getFullYear();
  $('yearName').textContent = ya.getFullYear();
  $('nextYear').disabled = yearOff >= 0;
  const yearList = within(all,[ya,yb]);
  let streak = 0, i = byDay[dayKey(Date.now())] ? 0 : 1;
  while (byDay[dayKey(daysAgo(i))]) { streak++; i++; }
  $('heatInfo').innerHTML = `<div class="key">Less <i></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> More</div>${picked ? esc(picked) : `${dur(total(yearList))} on ${new Set(yearList.map(s => dayKey(s.t))).size} days · Current streak ${streak}`}`;
}

/* Planner: month grid of completed tasks and planned events */
const asDate = k => new Date(k + 'T12:00');
function renderPlan(){
  const [a,b] = bounds('month', monthOff), today = dayKey(Date.now());
  const done = settings.done || [], events = settings.events || [];
  if (!day) day = today;
  const topicName = id => (settings.subjects.find(u => u.id === id) || {name:'No topic'}).name;
  const topicColor = name => (settings.subjects.find(u => u.name === name) || {c:7}).c;
  const nice = k => fmt(asDate(k), {day:'numeric', month:'short'});
  const doneRow = x => row(topicColor(x.n), x.task, `${x.n} · ${nice(dayKey(x.t))}`, `<span class="val ok" style="background:none">✓</span>${delBtn('d:'+x.t, x.task)}`);
  const planRow = e => row(topicColor(topicName(e.topic)), e.title, `${topicName(e.topic)} · ${nice(e.date)}${e.at?' · '+e.at:''}${e.date<today?' · Overdue':''}`, `<button class="tick" data-complete="${esc(e.id)}" aria-label="Complete ${esc(e.title)}">✓</button>${editBtn('e:'+e.id, e.title)}${delBtn('e:'+e.id, e.title)}`);
  const fill = (id, rows, empty) => $(id).innerHTML = rows.join('') || `<div class="empty">${empty}</div>`;
  const byTime = (x,y) => (x.date+(x.at||'99')).localeCompare(y.date+(y.at||'99'));

  $('monthName').textContent = fmt(a, {month:'long', year:'numeric'});
  const cells = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => `<span class="wd">${d}</span>`);
  for (let i=0; i<(a.getDay()+6)%7; i++) cells.push('<span></span>');
  for (const d = new Date(a); d < b; d.setDate(d.getDate()+1)) {
    const k = dayKey(d), ok = done.filter(x => dayKey(x.t) === k).length, due = events.filter(e => e.date === k).length;
    cells.push(`<button data-day="${k}" class="${k===today?'today':''}" aria-pressed="${k===day}" aria-label="${nice(k)}: ${ok} completed, ${due} planned"><b>${d.getDate()}</b>${ok?`<em class="ok">${ok}</em>`:''}${due?`<em class="due">${due}</em>`:''}</button>`);
  }
  $('cal').innerHTML = cells.join('');

  $('dayName').textContent = day === today ? 'Today' : fmt(asDate(day), {weekday:'long', day:'numeric', month:'long'});
  fill('dayList', [...events.filter(e => e.date === day).sort(byTime).map(planRow), ...done.filter(x => dayKey(x.t) === day).map(doneRow)], 'Nothing on this day yet.');
  fill('doneList', done.filter(x => x.t >= a && x.t < b).sort((x,y) => y.t - x.t).map(doneRow), 'No tasks completed this month.');
  const first = dayKey(a), end = dayKey(b);
  fill('planList', events.filter(e => e.date >= first && e.date < end).sort(byTime).map(planRow), 'No events planned this month.');
  const chosen = $('evTopic').value;
  $('evTopic').innerHTML = settings.subjects.map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('');
  if (settings.subjects.some(u => u.id === chosen)) $('evTopic').value = chosen;
}
function completeEvent(id){
  const e = (settings.events || []).find(x => x.id === id); if (!e) return;
  const u = settings.subjects.find(s => s.id === e.topic);
  settings.done = [...(settings.done||[]), {t:Date.now(), task:e.title, n:u ? u.name : 'No topic'}];
  markDeleted('events', id);
  settings.events = settings.events.filter(x => x.id !== id);
  persist('settings'); render(); toast(`Completed ${e.title}`);
}

/* Stopwatch face: 60 ticks that light up with the seconds */
$('dial').innerHTML = Array.from({length:60}, (_,i) => `<line x1="100" y1="5" x2="100" y2="${i%5?13:17}" stroke="var(--fill)" stroke-width="2.4" stroke-linecap="round" transform="rotate(${i*6} 100 100)"/>`).join('');
const ticks = $('dial').children;
function tick(){
  const ms = elapsed(), s = Math.floor(ms/1000), h = Math.floor(s/3600), el = $('time');
  const x = slot(), rest = breakLeft() && !settings.slots.some(k => k.from) ? breakLeft() : pomoOn() && x ? Math.max(0, pomoLeft(x)) : null;
  el.textContent = rest !== null ? clock(rest + 999) : h ? `${h}:${pad(Math.floor(s%3600/60))}:${pad(s%60)}` : `${pad(Math.floor(s/60))}:${pad(s%60)}.${pad(Math.floor(ms%1000/10))}`;
  el.className = h > 9 && rest === null ? 'long' : '';
  const lit = started(slot()) ? s%60 : -1, c = `var(--c${(Number(topicOf(slot()).c)||0)%8})`;
  for (let i=0;i<60;i++) ticks[i].setAttribute('stroke', i<=lit ? c : 'var(--fill)');
  document.querySelectorAll('[data-clock]').forEach(e => { const k = settings.slots.find(x => x.id === e.dataset.clock); if (k) e.textContent = clock(elapsed(k)); });
}
let timerFrame = 0;
function loop(){
  if (settings.slots.some(s => s.from) || breakLeft()) { tick(); timerFrame = requestAnimationFrame(loop); }
  else timerFrame = 0;
}
function wakeTimerLoop(){ if (!timerFrame && (settings.slots.some(s => s.from) || breakLeft())) timerFrame = requestAnimationFrame(loop); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); wakeTimerLoop(); } });

/* Events */
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (b.closest('form')) return;
  if (b.id === 'toggle') toggle();
  else if (b.id === 'reset') confirmTap('reset', clearTimer);
  else if (b.id === 'save') save();
  else if (d.tab) {
    const moved = tab !== d.tab; tab = d.tab; render(); scrollTo(0,0);
    if (moved && fx().slide && !calm()) $('v-'+tab).animate([{opacity:0, transform:'translateX(18px)'}, {opacity:1, transform:'none'}], {duration:280, easing:'ease-out'});
  }
  else if (d.mode) setMode(d.mode === 'pomo');
  else if (b.id === 'focus') setFocus(!document.body.classList.contains('focus'));
  else if (b.id === 'export') exportCsv();
  else if (b.id === 'finish') confirmTap('finish', finish);
  else if (d.period) { period = d.period; offset = 0; render(); }
  else if (d.step) { offset = Math.min(0, offset + +d.step); render(); }
  else if (d.year) { yearOff = Math.min(0, yearOff + +d.year); picked = ''; render(); }
  else if (d.cell) { picked = d.cell; render(); }
  else if (d.month) { monthOff += +d.month; day = monthOff ? dayKey(bounds('month', monthOff)[0]) : null; render(); }
  else if (d.day) { day = d.day; render(); }
  else if (d.complete) completeEvent(d.complete);
  else if (d.pick) { settings.active = d.pick; persist('settings'); render(); }
  else if (d.play) toggle(settings.slots.find(s => s.id === d.play));
  else if (d.goal) { settings.goal = Math.min(960, Math.max(15, settings.goal + +d.goal)); persist('settings'); render(); }
  else if (d.del) confirmTap(d.del, () => {
    const [kind, id] = d.del.split(':');
    if (kind === 'u') { markDeleted('subjects', id); settings.subjects = settings.subjects.filter(s => s.id !== id); persist('settings'); }
    else if (kind === 'd') { markDeleted('done', id); settings.done = settings.done.filter(x => String(x.t) !== id); persist('settings'); }
    else if (kind === 'x') { markDeleted('exams', id); settings.exams = settings.exams.filter(x => x.id !== id); persist('settings'); }
    else if (kind === 'e') { markDeleted('events', id); settings.events = settings.events.filter(x => x.id !== id); persist('settings'); }
    else if (kind === 'k') { markDeleted('slots', id); settings.slots = settings.slots.filter(s => s.id !== id); persist('settings'); }
    else { markDeleted('sessions', id); for (const [m,l] of Object.entries(logs)) if (l.sessions.some(s => s.id === id)) { l.sessions = l.sessions.filter(s => s.id !== id); persist(m); } persist('settings'); }
    render();
  });
});
$('add').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('newSub').value.trim();
  if (!name || !ready) return;
  if (settings.subjects.some(s => s.name.toLowerCase() === name.toLowerCase())) return toast('That topic already exists');
  const used = settings.subjects.map(s => s.c);
  let c = 0; while (c < 7 && used.includes(c)) c++;
  settings.subjects.push({id:Date.now().toString(36), name, c});
  $('newSub').value = ''; persist('settings'); render();
});

$('addSlot').addEventListener('submit', e => {
  e.preventDefault();
  const task = $('taskName').value.trim(), topic = $('taskTopic').value;
  if (!ready) return;
  if (!task) return toast('Type a task name first');
  if (settings.slots.some(s => s.topic === topic && s.task.toLowerCase() === task.toLowerCase())) return toast('That slot already exists');
  const id = Date.now().toString(36);
  settings.slots.push({id, task, topic, at:$('taskAt').value, acc:0, from:0, first:0});
  if (!settings.slots.some(s => started(s))) settings.active = id;
  $('taskName').value = $('taskAt').value = ''; persist('settings'); render();
});

$('addEvent').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('evTitle').value.trim();
  if (!ready) return;
  if (!title) return toast('Type an event title first');
  settings.events = [...(settings.events||[]), {id:Date.now().toString(36), title, date:day, at:$('evAt').value, topic:$('evTopic').value}];
  $('evTitle').value = $('evAt').value = ''; persist('settings'); render();
});

/* Background: algebra, trigonometry, statistics, calculus and physics formulas drifting */
(function backdrop(){
  const list = ['(a+b)² = a² + 2ab + b²','x = (−b ± √(b²−4ac)) / 2a','a² − b² = (a−b)(a+b)','logₐ(xy) = logₐx + logₐy','sin²θ + cos²θ = 1','tan θ = sin θ / cos θ','sin 2θ = 2 sin θ cos θ','c² = a² + b² − 2ab cos C','a/sin A = b/sin B','μ = Σx / n','σ² = Σ(x−μ)² / n','z = (x−μ) / σ','P(A|B) = P(B|A)P(A) / P(B)','ⁿCᵣ = n! / r!(n−r)!','∫xⁿ dx = xⁿ⁺¹/(n+1) + C','d/dx sin x = cos x','e^(iπ) + 1 = 0','Σk = n(n+1)/2','F = ma','E = mc²','v = u + at','s = ut + ½at²','V = IR','E = hf','PV = nRT','F = Gm₁m₂ / r²','λ = h / p','T = 2π√(l/g)','KE = ½mv²','∇·E = ρ/ε₀',
    '(a−b)² = a² − 2ab + b²','a³ + b³ = (a+b)(a²−ab+b²)','aᵐ · aⁿ = aᵐ⁺ⁿ','Sₙ = n/2 [2a + (n−1)d]','Sₙ = a(rⁿ−1) / (r−1)','|z| = √(a² + b²)','det A = ad − bc','y = mx + c',
    '1 + tan²θ = sec²θ','1 + cot²θ = cosec²θ','cos 2θ = cos²θ − sin²θ','sin(A+B) = sin A cos B + cos A sin B','cos(A−B) = cos A cos B + sin A sin B','e^(iθ) = cos θ + i sin θ',
    'x̄ = Σfx / Σf','σ = √(Σ(x−μ)²/n)','E[X] = Σ x·P(x)','Var(X) = E[X²] − (E[X])²','P(A∪B) = P(A) + P(B) − P(A∩B)','P(X=k) = ⁿCₖ pᵏ qⁿ⁻ᵏ','r = Sxy / √(Sxx·Syy)',
    'd/dx eˣ = eˣ','d/dx ln x = 1/x','(uv)′ = u′v + uv′','∫udv = uv − ∫vdu','∫ cos x dx = sin x + C','lim (sin x)/x = 1',
    'p = mv','W = Fd cos θ','P = W / t','v² = u² + 2as','g = GM / r²','F = kq₁q₂ / r²','v = fλ','n₁ sin θ₁ = n₂ sin θ₂','ΔU = Q − W','τ = r × F','F = −kx','ρ = m / V'];
  const cv = $('formulas'), g = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)');
  let W = 0, H = 0, items = [], ink = '', last = 0, next = 0;
  const paint = () => ink = getComputedStyle(document.documentElement).getPropertyValue('--formula').trim();
  function size(){
    const r = Math.min(2, devicePixelRatio || 1);
    W = cv.clientWidth; H = cv.clientHeight; cv.width = W*r; cv.height = H*r; g.setTransform(r,0,0,r,0,0);
    const cols = Math.max(3, Math.round(W/170)), rows = Math.max(12, Math.round(H/56));
    items = Array.from({length:cols*rows}, (_,i) => ({
      text:list[(next++*11) % list.length],
      x:(i%cols + Math.random()*.6) * W/cols, y:(Math.floor(i/cols) + Math.random()*.6) * H/rows,
      px:(W < 600 ? 9 : 10) + Math.random()*3,
      vx:(Math.random() < .5 ? -1 : 1) * (30 + Math.random()*50), vy:-(20 + Math.random()*40),
      tilt:(Math.random()-.5)*.25
    }));
    draw(0);
  }
  function draw(dt){
    g.clearRect(0,0,W,H);
    g.fillStyle = ink.replace(/,\s*([\d.]+)\)$/, (m,a) => `,${Math.min(.7, a*fx().strength)})`);
    for (const f of items) {
      f.x += f.vx*dt; f.y += f.vy*dt;
      if (f.x > W+20) f.x = -220; if (f.x < -220) f.x = W+20; if (f.y < -20) f.y = H+30;
      g.save(); g.translate(f.x, f.y); g.rotate(f.tilt);
      g.font = `500 ${f.px}px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif`;
      g.fillText(f.text, 0, 0); g.restore();
    }
  }
  let raf = 0;
  const shouldAnimate = () => !document.hidden && !still.matches && fx().bg && !document.body.classList.contains('focus');
  function frame(now){
    raf = 0;
    if (!shouldAnimate()) { last = 0; return; }
    const dt = Math.min(.05, (now - last)/1000 || 0); last = now;
    draw(dt * fx().speed);
    raf = requestAnimationFrame(frame);
  }
  function schedule(){ if (shouldAnimate() && !raf) { last = 0; raf = requestAnimationFrame(frame); } else if (!shouldAnimate() && raf) { cancelAnimationFrame(raf); raf = 0; last = 0; } }
  const retheme = () => { paint(); draw(0); };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  still.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  addEventListener('fxchange', () => { if (cv.clientWidth && !W) size(); else draw(0); schedule(); });
  new MutationObserver(retheme).observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
  addEventListener('resize', () => { if (cv.clientWidth && cv.clientWidth !== W || Math.abs(cv.clientHeight - H) > 120) size(); });
  paint(); size(); schedule();
  if (document.fonts) document.fonts.load('500 14px Inter').then(() => draw(0), () => {});
})();

/* Click feedback: glow at the pointer, then bounce the button. Runs in the capture phase so the
   button is measured before the screen redraws, and finds its redrawn copy afterwards. */
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  const effects = fx();
  if (calm() || (b && b.disabled)) return;
  const box = (b || e.target).getBoundingClientRect(), keyed = e.detail === 0;
  const glow = document.createElement('div');
  glow.className = 'glow';
  glow.style.left = (keyed ? box.left + box.width/2 : e.clientX) + 'px';
  glow.style.top = (keyed ? box.top + box.height/2 : e.clientY) + 'px';
  if (effects.glow) document.body.appendChild(glow);
  glow.animate([{transform:'scale(.7)', opacity:0}, {opacity:1, offset:.25}, {transform:'scale(1.1)', opacity:0}], {duration:420, easing:'ease-out'}).onfinish = () => glow.remove();
  if (!b) return;
  const attrs = [...b.attributes].filter(a => a.name.startsWith('data-')).map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  const find = b.id ? '#' + CSS.escape(b.id) : attrs ? 'button' + attrs : '';
  setTimeout(() => {
    const t = b.isConnected ? b : find && document.querySelector(find);
    if (!t) return;
    if (effects.bounce) t.animate([{transform:'scale(1)'}, {transform:'scale(.96)', offset:.3}, {transform:'scale(1.012)', offset:.7}, {transform:'scale(1)'}], {duration:380, easing:'cubic-bezier(.3,.7,.4,1)'});
    if (effects.glow) t.animate([{filter:'drop-shadow(0 0 0 rgba(10,132,255,0))'}, {filter:'drop-shadow(0 0 5px rgba(10,132,255,.22))', offset:.4}, {filter:'drop-shadow(0 0 0 rgba(10,132,255,0))'}], {duration:500, easing:'ease-in-out'});
  }, 0);
}, true);

$('addExam').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('exName').value.trim(), date = $('exDate').value;
  if (!ready) return;
  if (!name || !date) return toast('Add a name and a date');
  settings.exams = [...(settings.exams||[]), {id:Date.now().toString(36), name, date}];
  $('exName').value = $('exDate').value = ''; persist('settings'); render();
});
$('addTime').addEventListener('submit', e => {
  e.preventDefault();
  if (!ready) return;
  const task = $('mTask').value.trim(), date = $('mDate').value, min = Math.round(+$('mMin').value);
  if (!task || !date || !(min >= 1 && min <= 720)) return toast('Add a task, date and 1 to 720 minutes');
  const t = new Date(`${date}T${$('mAt').value || '00:00'}`).getTime(), u = settings.subjects.find(s => s.id === $('mTopic').value);
  if (t + min*60000 > Date.now()) return toast('That time has not finished yet. Check the start time.');
  const month = 'log-' + date.slice(0,7), before = todayTotal();
  (logs[month] || (logs[month] = {sessions:[]})).sessions.push({id:Date.now().toString(36), n:u.name, k:task, c:u.c, t, d:min*60, g:[{a:t, b:t+min*60000}]});
  $('mTask').value = $('mMin').value = $('mAt').value = '';
  persist(month); render(); toast(`Added ${dur(min*60)} of ${task}`); celebrate(before);
});
setInterval(pomoCheck, 500);

/* ---------- Backup and restore ---------- */
const str = (v, n=80) => String(v ?? '').slice(0, n);
const num = (v, d=0) => Number.isFinite(+v) ? +v : d;
const isDay = v => /^\d{4}-\d\d-\d\d$/.test(v);
const clockText = v => /^\d\d:\d\d$/.test(v) ? v : '';
const segs = g => (Array.isArray(g) ? g : []).map(x => ({a:num(x.a), b:num(x.b)})).filter(x => x.a > 0 && x.b >= x.a);
const unite = (mine, theirs, key) => [...new Map([...(mine||[]), ...(theirs||[])].map(x => [x[key], x])).values()];
/* Adds a backup to what is already here. Matching entries take the backup's version. */
function validateBackup(data){
  if (!data || typeof data !== 'object' || Array.isArray(data) || (data.app && data.app !== 'quietorbit') ||
      !data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings) ||
      !data.logs || typeof data.logs !== 'object' || Array.isArray(data.logs)) throw new Error('Invalid backup structure');
  const s = data.settings;
  for (const key of ['subjects','slots','done','events','exams']) if (s[key] !== undefined && !Array.isArray(s[key])) throw new Error('Invalid ' + key);
  const months = Object.keys(data.logs);
  if (months.length > 240) throw new Error('Too many log months');
  for (const [month, log] of Object.entries(data.logs)) {
    if (!/^log-\d{4}-(0[1-9]|1[0-2])$/.test(month) || !log || !Array.isArray(log.sessions) || log.sessions.length > 100000) throw new Error('Invalid session archive');
    for (const session of log.sessions) if (!session || typeof session !== 'object' || !String(session.id || '') || !Number.isFinite(Number(session.t)) || !Number.isFinite(Number(session.d)) || Number(session.d) < 0) throw new Error('Invalid session record');
  }
  if (s._deleted !== undefined && (!s._deleted || typeof s._deleted !== 'object' || Array.isArray(s._deleted))) throw new Error('Invalid deletion history');
  return true;
}
function mergeData(data){
  validateBackup(data);
  const s = data.settings || {}, list = v => Array.isArray(v) ? v : [];
  settings.subjects = unite(settings.subjects, list(s.subjects).map(u => ({id:str(u.id), name:str(u.name,30), c:num(u.c)})), 'id');
  settings.slots = unite(settings.slots, list(s.slots).map(x => ({id:str(x.id), task:str(x.task,60), topic:str(x.topic), at:clockText(x.at), acc:Math.max(0,num(x.acc)), from:0, first:num(x.first), pb:num(x.pb), g:segs(x.g)})), 'id');
  settings.done = unite(settings.done, list(s.done).map(x => ({t:num(x.t), task:str(x.task,60), n:str(x.n,30)})), 't');
  settings.events = unite(settings.events, list(s.events).filter(e => isDay(e.date)).map(e => ({id:str(e.id), title:str(e.title,60), date:e.date, at:clockText(e.at), topic:str(e.topic)})), 'id');
  settings.exams = unite(settings.exams, list(s.exams).filter(e => isDay(e.date)).map(e => ({id:str(e.id), name:str(e.name,40), date:e.date})), 'id');
  if (['system','light','dark'].includes(s.theme)) settings.theme = s.theme;
  if (s.goal) settings.goal = Math.min(960, Math.max(15, num(s.goal,120)));
  if (s.limit) settings.limit = Math.min(12, Math.max(1, num(s.limit,3)));
  if (s.fx) { const f = {}; for (const [k,v] of Object.entries(fx())) f[k] = typeof v === 'boolean' ? !!(s.fx[k] ?? v) : num(s.fx[k], v); settings.fx = f; }
  if (s.pomo) settings.pomo = {on:!!s.pomo.on, work:num(s.pomo.work,25), brk:num(s.pomo.brk,5)};
  if (s.targets) settings.targets = {...settings.targets, ...Object.fromEntries(Object.entries(s.targets).map(([k,v]) => [str(k), num(v)]))};
  settings._deleted ||= {};
  for (const kind of ['subjects','slots','done','events','exams','sessions']) {
    const merged = [...(settings._deleted[kind] || []), ...list(s._deleted && s._deleted[kind]).map(String)];
    settings._deleted[kind] = [...new Set(merged)].slice(-20000);
  }
  for (const [m, l] of Object.entries(data.logs || {})) {
    const incoming = list(l.sessions).map(x => ({id:str(x.id), n:str(x.n,30), k:str(x.k,60), c:num(x.c), t:num(x.t), d:Math.max(0,num(x.d)), g:segs(x.g)}));
    logs[m] = {sessions:unite((logs[m]||{}).sessions, incoming, 'id')};
  }
  // Apply deletion history after unioning records from both devices/backups.
  const dead = settings._deleted;
  for (const key of ['subjects','slots','done','events','exams']) {
    const ids = new Set(dead[key].map(String));
    if (key === 'done') settings.done = (settings.done || []).filter(x => !ids.has(String(x.t)));
    else settings[key] = (settings[key] || []).filter(x => !ids.has(String(x.id)));
  }
  const deadSessions = new Set(dead.sessions.map(String));
  for (const log of Object.values(logs)) log.sessions = (log.sessions || []).filter(x => !deadSessions.has(String(x.id)));
}
const snapshot = () => ({app:'quietorbit', v:2, settings, logs});
async function giveFile(filename, data, type){
  try {
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
      /* The Android app cannot use browser downloads: write the file, then open the share sheet */
      const {Filesystem, Share} = window.Capacitor.Plugins;
      const {uri} = await Filesystem.writeFile({path:filename, data, directory:'CACHE', encoding:'utf8'});
      await Share.share({title:filename, files:[uri]});
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], {type})); a.download = filename; a.click();
    }
  } catch { toast('The file was not saved'); }
}
$('restoreFile').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file || !ready) return;
  if (file.size > 20 * 1024 * 1024) return toast('Backup is too large (20 MB maximum)');
  const before = JSON.stringify({settings, logs});
  try {
    mergeData(JSON.parse(await file.text()));
    persist(); render(); toast('Backup restored');
  } catch { ({settings, logs} = JSON.parse(before)); render(); toast('That file is not a Quiet Orbit backup'); }
});

/* ---------- Forgotten timer ---------- */
const limitMs = () => (settings.limit || 3) * 3600000;
function longRun(x){
  if (!x) return null;
  const all = [...(x.g||[]), ...(x.from ? [{a:x.from, b:Date.now(), live:true}] : [])];
  return all.find(g => g.b - g.a > limitMs() && !(x.ok||[]).includes(g.a)) || null;
}
function renderWarn(){
  const x = settings.slots.find(longRun), g = longRun(x), box = $('warn');
  const key = g ? x.id + g.a : '';
  box.hidden = !g || !ready;
  if (box.hidden || box.dataset.key === key) return;
  box.dataset.key = key;
  box.innerHTML = `<b>Long run on ${esc(x.task)}</b><p>One stretch passed ${dur(limitMs()/1000)}. Did you leave the timer on?</p><div><button data-long="trim">Trim to ${dur(limitMs()/1000)}</button><button data-long="keep">Keep all</button><button data-long="drop">Discard stretch</button></div>`;
}
function fixLong(action){
  const x = settings.slots.find(longRun); if (!x) return;
  const start = longRun(x).a;
  if (action === 'keep') x.ok = [...(x.ok||[]), start];
  else {
    pause(x);
    const g = x.g.find(s => s.a === start), keep = action === 'trim' ? limitMs() : 0;
    x.acc = Math.max(0, x.acc - (g.b - g.a - keep)); g.b = g.a + keep;
    x.g = x.g.filter(s => s.b > s.a); x.pb = x.acc;
  }
  $('warn').dataset.key = ''; persist('settings'); render();
}

/* ---------- Editing ---------- */
function openSheet(title, fields, onSave){
  const form = $('sheetForm');
  form.innerHTML = `<h2>${esc(title)}</h2>` + fields.map(f => `<label>${esc(f.label)}${f.options
    ? `<select name="${f.name}">${f.options.map(([v,t]) => `<option value="${esc(v)}" ${v===f.value?'selected':''}>${esc(t)}</option>`).join('')}</select>`
    : `<input name="${f.name}" type="${f.type||'text'}" value="${esc(f.value ?? '')}" ${f.extra||''}>`}</label>`).join('') + '<div class="acts"><button type="button" id="cancel">Cancel</button><button class="primary">Save changes</button></div>';
  form.onsubmit = e => {
    e.preventDefault();
    const values = Object.fromEntries([...new FormData(form)].map(([k,v]) => [k, v.trim()]));
    const problem = onSave(values);
    if (problem) return toast(problem);
    closeSheet(); render(); toast('Changes saved');
  };
  $('cancel').onclick = closeSheet;
  $('sheet').hidden = false;
}
const closeSheet = () => $('sheet').hidden = true;
const topicOptions = () => settings.subjects.map(u => [u.id, u.name]);
const stamp = t => new Date(t).toTimeString().slice(0,5);
function renameSessions(match, change){
  for (const [m, l] of Object.entries(logs)) {
    const hit = (l.sessions||[]).filter(match);
    if (hit.length) { hit.forEach(s => Object.assign(s, change)); persist(m); }
  }
}
const editors = {
  k(id){
    const x = settings.slots.find(s => s.id === id); if (!x) return;
    openSheet('Edit task', [{label:'Task', name:'task', value:x.task, extra:'maxlength="60"'}, {label:'Topic', name:'topic', value:x.topic, options:topicOptions()}, {label:'Planned time', name:'at', type:'time', value:x.at}], v => {
      if (!v.task) return 'Type a task name';
      const old = topicOf(x), u = settings.subjects.find(s => s.id === v.topic);
      renameSessions(s => s.k === x.task && s.n === old.name, {k:v.task, n:u.name, c:u.c});
      Object.assign(x, {task:v.task, topic:v.topic, at:v.at}); persist('settings');
    });
  },
  s(id){
    const month = Object.keys(logs).find(m => (logs[m].sessions||[]).some(s => s.id === id)); if (!month) return;
    const s = logs[month].sessions.find(x => x.id === id);
    const topic = settings.subjects.find(u => u.name === s.n) || settings.subjects[0];
    const was = {date:dayKey(s.t), at:stamp(s.t), min:String(Math.round(s.d/60*100)/100)};
    openSheet('Edit session', [{label:'Task', name:'task', value:s.k || '', extra:'maxlength="60"'}, {label:'Topic', name:'topic', value:topic.id, options:topicOptions()}, {label:'Date', name:'date', type:'date', value:was.date}, {label:'Start time', name:'at', type:'time', value:was.at}, {label:'Minutes', name:'min', type:'number', value:was.min, extra:'min="0.01" max="1440" step="any"'}], v => {
      const min = +v.min, u = settings.subjects.find(x => x.id === v.topic);
      if (!v.task || !v.date || !v.at || !(min > 0 && min <= 1440)) return 'Fill in every field';
      const next = {...s, k:v.task, n:u.name, c:u.c};
      if (v.date !== was.date || v.at !== was.at || v.min !== was.min) {
        next.t = new Date(`${v.date}T${v.at}`).getTime(); next.d = Math.round(min*60); next.g = [{a:next.t, b:next.t + next.d*1000}];
        if (next.t + next.d*1000 > Date.now()) return 'That time is in the future';
      }
      const target = 'log-' + dayKey(next.t).slice(0,7);
      logs[month].sessions = logs[month].sessions.filter(x => x.id !== id);
      (logs[target] || (logs[target] = {sessions:[]})).sessions.push(next);
      persist(month); if (target !== month) persist(target);
    });
  },
  e(id){
    const x = (settings.events||[]).find(e => e.id === id); if (!x) return;
    openSheet('Edit event', [{label:'Title', name:'title', value:x.title, extra:'maxlength="60"'}, {label:'Topic', name:'topic', value:x.topic, options:topicOptions()}, {label:'Date', name:'date', type:'date', value:x.date}, {label:'Time', name:'at', type:'time', value:x.at}], v => {
      if (!v.title || !v.date) return 'Add a title and a date';
      Object.assign(x, v); persist('settings');
    });
  },
  x(id){
    const x = (settings.exams||[]).find(e => e.id === id); if (!x) return;
    openSheet('Edit countdown', [{label:'Name', name:'name', value:x.name, extra:'maxlength="40"'}, {label:'Date', name:'date', type:'date', value:x.date}], v => {
      if (!v.name || !v.date) return 'Add a name and a date';
      Object.assign(x, v); persist('settings');
    });
  },
  u(id){
    const u = settings.subjects.find(s => s.id === id); if (!u) return;
    openSheet('Edit topic', [{label:'Name', name:'name', value:u.name, extra:'maxlength="30"'}, {label:'Weekly target (hours)', name:'target', type:'number', value:(settings.targets||{})[id] || '', extra:'min="0" max="100" step="0.5"'}], v => {
      if (!v.name) return 'Type a topic name';
      if (settings.subjects.some(s => s.id !== id && s.name.toLowerCase() === v.name.toLowerCase())) return 'That topic already exists';
      renameSessions(s => s.n === u.name, {n:v.name});
      (settings.done||[]).forEach(d => { if (d.n === u.name) d.n = v.name; });
      u.name = v.name; settings.targets = {...settings.targets, [id]:Math.max(0, +v.target || 0)}; persist('settings');
    });
  }
};
const editBtn = (key, label) => `<button class="edit" data-edit="${esc(key)}" aria-label="Edit ${esc(label)}">Edit</button>`;

/* ---------- Weekly review and session history ---------- */
function renderReview(){
  const all = sessions(), now = within(all, bounds('week',0)), last = within(all, bounds('week',-1));
  const diff = total(now) - total(last), targets = settings.targets || {};
  $('review').innerHTML = `<div class="row"><div class="grow">This week<div class="sub">${last.length ? `${dur(Math.abs(diff))} ${diff >= 0 ? 'more' : 'less'} than all of last week` : 'No sessions last week to compare'}</div></div><b class="val">${dur(total(now))}</b></div>` + settings.subjects.map(u => {
    const got = total(now.filter(s => s.n === u.name)), want = (targets[u.id] || 0) * 3600;
    return `<div class="row" style="${color(u.c)}"><div class="grow">${esc(u.name)}<div class="sub">${want ? (got >= want ? 'Target met' : `${dur(want-got)} to go`) : 'No target set'}</div>${want ? `<div class="meter"><i style="width:${Math.min(100, got/want*100)}%"></i></div>` : ''}</div><span class="val">${dur(got)}${want ? ' / ' + dur(want) : ''}</span>${editBtn('u:'+u.id, u.name+' target')}</div>`;
  }).join('');
  const recent = [...all].sort((a,b) => b.t - a.t).slice(0, shown);
  $('history').innerHTML = recent.map(s => row(s.c, s.k || s.n, `${s.n} · ${new Date(s.t).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})}`, `<span class="val">${dur(s.d)}</span>${editBtn('s:'+s.id, 'session')}${delBtn('s:'+s.id, 'session')}`)).join('') || '<div class="empty">Saved sessions will show up here.</div>';
  $('older').hidden = all.length <= shown;
}
let shown = 15;
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.edit) { const [kind, id] = b.dataset.edit.split(':'); editors[kind](id); }
  else if (b.dataset.long) fixLong(b.dataset.long);
  else if (b.id === 'backup') giveFile(`quietorbit-backup-${dayKey(Date.now())}.json`, JSON.stringify(snapshot()), 'application/json');
  else if (b.id === 'restore') $('restoreFile').click();
  else if (b.id === 'older') { shown += 30; render(); }
});
$('limit').addEventListener('change', () => {
  if (!ready) return;
  settings.limit = Math.min(12, Math.max(1, Math.round(+$('limit').value) || 3)); persist('settings'); render();
});
setInterval(renderWarn, 1000);

/* Appearance. "System" hands the page back to whatever it started with. */
const hostTheme = document.documentElement.getAttribute('data-theme');
const THEME_KEY = 'quietorbit-theme';
function paintTheme(choice){
  const root = document.documentElement, want = choice === 'light' || choice === 'dark' ? choice : hostTheme;
  if (root.getAttribute('data-theme') === want) return;
  if (want) root.setAttribute('data-theme', want); else root.removeAttribute('data-theme');
}
function applyTheme(){
  if (!ready) return;
  const choice = settings.theme || 'system';
  paintTheme(choice);
  try { localStorage.setItem(THEME_KEY, choice); } catch {}
  document.querySelectorAll('[data-look]').forEach(b => b.setAttribute('aria-pressed', b.dataset.look === choice));
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-look]');
  if (b && ready) { settings.theme = b.dataset.look; persist('settings'); render(); }
});
try { paintTheme(localStorage.getItem(THEME_KEY)); } catch {}

/* Mini widget */
let floating = null;
function paintWidget(root){
  const x = slot(), u = topicOf(x), goal = settings.goal*60, done = todayTotal();
  const rest = breakLeft() && !settings.slots.some(k => k.from);
  const ms = rest ? breakLeft()+999 : pomoOn() && x ? Math.max(0, pomoLeft(x))+999 : elapsed(x);
  if (!root.querySelector('.tile-w')) {
    root.innerHTML = '<div class="tile-w"><div class="who"><span class="dot"></span><span></span></div><div></div><div class="big"></div><div class="meter"><i></i></div><div class="sub"></div><button class="go-w"></button></div>';
    root.querySelector('.go-w').onclick = () => { if (ready && slot()) { toggle(); paintWidget(root); } };
  }
  const tile = root.firstElementChild, [who, task, big, meter, info, go] = tile.children;
  tile.style.setProperty('--c', `var(--c${(Number(u.c)||0)%8})`);
  who.lastChild.textContent = u.name;
  task.textContent = !x ? 'Add a task first' : rest ? 'Break time' : x.task;
  big.textContent = clock(ms);
  meter.firstChild.style.width = Math.min(100, done/goal*100) + '%';
  info.textContent = `${dur(done)} saved today of ${dur(goal)}`;
  go.textContent = x && x.from ? 'Stop' : started(x) ? 'Resume' : 'Start';
  go.className = 'go-w' + (x && x.from ? ' stop' : '');
  go.disabled = !ready || !x;
}
function fullWidget(){
  const w = $('widget');
  w.innerHTML = '<div></div><button class="close-w">Close widget</button>';
  w.lastChild.onclick = () => { w.hidden = true; w.innerHTML = ''; if (location.hash === '#widget') history.replaceState(null, '', location.pathname); };
  w.hidden = false; paintWidget(w.firstChild);
}
async function openWidget(){
  if (floating) return floating.focus();
  if (!window.documentPictureInPicture) return fullWidget();
  try {
    const win = await documentPictureInPicture.requestWindow({width:300, height:290});
    floating = win;
    document.querySelectorAll('style,link[rel="stylesheet"]').forEach(n => win.document.head.appendChild(n.cloneNode(true)));
    const theme = document.documentElement.getAttribute('data-theme');
    if (theme) win.document.documentElement.setAttribute('data-theme', theme);
    win.document.body.className = 'pip';
    const root = win.document.createElement('div'); root.style.width = '100%';
    win.document.body.appendChild(root); paintWidget(root);
    const timer = setInterval(() => paintWidget(root), 500);
    win.addEventListener('pagehide', () => { clearInterval(timer); floating = null; });
  } catch { fullWidget(); }
}
$('mini').addEventListener('click', openWidget);
setInterval(() => { if (!$('widget').hidden) paintWidget($('widget').firstChild); }, 500);
if (location.hash === '#widget') fullWidget();

boot(); wakeTimerLoop();
