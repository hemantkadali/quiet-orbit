/* Optional sync between devices through your own Supabase project. */
(async function () {
  const cfg = window.QO_SYNC || {};
  const box = document.getElementById('syncBox');
  box.hidden = false;
  const show = html => box.innerHTML = '<h2>Sync</h2><div class="card">' + html + '</div>';
  if (!cfg.url || !cfg.key) return show('<div class="empty">Sync is off. Add your project details in config.js.</div>');
  if (!window.supabase) return show('<div class="empty">Sync could not load. Check your connection and reload.</div>');

  const client = window.supabase.createClient(cfg.url, cfg.key);
  const META = 'quietorbit-sync';
  const meta = () => { try { return JSON.parse(localStorage.getItem(META)) || {}; } catch { return {}; } };
  const setMeta = m => { try { localStorage.setItem(META, JSON.stringify({ ...meta(), ...m })); } catch {} };
  let user = null, busy = false, again = false, applying = false, timer = null, retryAfterWrite = false;

  const hasRecords = () => settings.slots.length > 0 || sessions().length > 0 ||
    ['done', 'events', 'exams'].some(k => (settings[k] || []).length > 0) ||
    Object.values(settings._deleted || {}).some(ids => Array.isArray(ids) && ids.length > 0);

  function store(data) {
    applying = true;
    settings = { ...defaults(), ...data.settings };
    logs = data.logs || {};
    persist('settings');
    applying = false;
    render();
  }

  async function sync() {
    if (!user) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const { data: row, error } = await client.from('study_data').select('data,updated_at').eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      const m = meta();
      const switched = m.user && m.user !== user.id;
      const firstTime = m.user !== user.id;
      const remoteChanged = !!row && (firstTime || row.updated_at !== m.seen);
      let push = !row || (!switched && !!m.dirty);

      if (switched) {
        // Another account used this browser: never mix its records into this one.
        store(row ? row.data : { settings: defaults(), logs: {} });
        push = !row;
      } else if (remoteChanged && (m.dirty || (firstTime && hasRecords()))) {
        // Both sides have changes: keep records from both. A newly joined device defers to the
        // account for matching entries; otherwise this device's newer edit wins.
        const running = settings.slots.filter(x => x.from);
        const mine = JSON.parse(JSON.stringify({ settings, logs }));
        const [base, extra] = firstTime ? [mine, row.data] : [row.data, mine];
        settings = { ...defaults(), ...JSON.parse(JSON.stringify(base.settings)) };
        logs = JSON.parse(JSON.stringify(base.logs || {}));
        mergeData(extra);
        running.forEach(r => Object.assign(settings.slots.find(x => x.id === r.id) || {}, r));
        store({ settings, logs });
        push = true;
      } else if (remoteChanged) {
        store(row.data);
        push = false;
      }

      let seen = row && row.updated_at;
      if (push) {
        setMeta({ dirty: false });
        const { data: saved, error: failed } = await client.from('study_data')
          .upsert({ user_id: user.id, data: { settings, logs }, updated_at: new Date().toISOString() })
          .select('updated_at').single();
        if (failed) { setMeta({ dirty: true }); throw failed; }
        seen = saved.updated_at;
        // Detect a concurrent device write that landed immediately after our upsert.
        const { data: latest, error: verifyError } = await client.from('study_data')
          .select('data,updated_at').eq('user_id', user.id).maybeSingle();
        if (verifyError) throw verifyError;
        if (latest && latest.updated_at !== saved.updated_at) {
          mergeData(latest.data);
          persist('settings');
          setMeta({ dirty: true });
          retryAfterWrite = true;
          seen = latest.updated_at;
        }
      }
      setMeta({ user: user.id, seen });
      status(retryAfterWrite ? 'Merging a change from another device…' : 'Synced at ' + new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }));
    } catch {
      status('Not synced. It will retry when you are online.');
    }
    busy = false;
    if (retryAfterWrite) { retryAfterWrite = false; clearTimeout(timer); timer = setTimeout(sync, 700); }
    if (again) { again = false; sync(); }
  }

  function status(text) { const el = document.getElementById('syncStatus'); if (el) el.textContent = text; }

  function draw() {
    if (user) {
      show('<div class="row"><div class="grow">' + esc(user.email) + '<div class="sub" id="syncStatus">Syncing…</div></div></div><button class="row action" id="syncNow">Sync now</button><button class="row action" id="signOut">Sign out</button>');
      document.getElementById('syncNow').onclick = sync;
      document.getElementById('signOut').onclick = () => client.auth.signOut();
    } else {
      show('<form id="authForm" class="slotform"><input id="authMail" type="email" class="wide" placeholder="Email" autocomplete="email" required><input id="authPass" type="password" class="wide" placeholder="Password (6+ characters)" autocomplete="current-password" minlength="6" required><button value="in">Sign in</button><button value="up">Create account</button></form>');
      document.getElementById('authForm').onsubmit = async e => {
        e.preventDefault();
        const creds = { email: document.getElementById('authMail').value.trim(), password: document.getElementById('authPass').value };
        const up = e.submitter && e.submitter.value === 'up';
        const { data, error } = up ? await client.auth.signUp(creds) : await client.auth.signInWithPassword(creds);
        if (error) toast(error.message);
        else if (up && !data.session) toast('Check your email to confirm, then sign in');
      };
    }
  }

  addEventListener('qo-saved', () => {
    if (applying) return;
    setMeta({ dirty: true });
    clearTimeout(timer);
    timer = setTimeout(sync, 1500);
  });
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  client.auth.onAuthStateChange((_event, session) => {
    const next = session ? session.user : null;
    if ((next && next.id) === (user && user.id) && box.querySelector('#authForm, #syncNow')) return;
    user = next;
    draw();
    setTimeout(sync, 0);
  });
  draw();
})();
