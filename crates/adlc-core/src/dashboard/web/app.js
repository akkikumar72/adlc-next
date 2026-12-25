// ADLC dashboard: the page draws what the core's snapshot says and sends clicks back to it.
'use strict';
(() => {
  const TOKEN_KEY = 'adlc-dashboard-token';
  const S = {
    token: null,
    snap: null,
    view: localStorage.getItem('adlc-view') === 'board' ? 'board' : 'list',
    detail: localStorage.getItem('adlc-detail') === '1',
    nav: 'all',
    repo: null,
    q: '',
    cur: null,
    sel: new Set(),
    exp: new Set(),
    msg: null,
    bar: null,
    drawer: null,
    sheet: null,
    chats: new Map(),
    unclamped: new Set(),
    conn: 'connecting',
  };

  // ---------- small helpers ----------
  const THEME_KEY = 'adlc-theme';
  const THEMES = ['auto', 'light', 'dark'];
  const themeMode = () => {
    try {
      const mode = localStorage.getItem(THEME_KEY);
      return THEMES.includes(mode) ? mode : 'auto';
    } catch (_) {
      return 'auto';
    }
  };
  const isDark = () => {
    const mode = themeMode();
    return mode === 'dark' || (mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  };
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const ago = (at) => {
    if (!at) return '';
    const s = Math.max(0, Math.round((Date.now() - at) / 1000));
    if (s < 60) return 'now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };
  const I = {
    plus: '<path d="M8 3v10M3 8h10"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>',
    list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/>',
    hand: '<path d="M5 8V4.5a1 1 0 0 1 2 0V7M7 7V3.5a1 1 0 0 1 2 0V7M9 7V4.5a1 1 0 0 1 2 0V9c0 2.5-1.5 4.5-4 4.5-2 0-3-1-4-3L2 8.5a1 1 0 0 1 1.7-1L5 9"/>',
    play: '<path d="M5 3.5v9l7-4.5-7-4.5Z"/>',
    pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
    check: '<path d="m3 8.5 3 3 7-7"/>',
    repo: '<path d="M4 2.5h8v11l-4-2.5-4 2.5v-11Z"/>',
    stop: '<rect x="4" y="4" width="8" height="8" rx="1.5"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
    msg: '<path d="M3 3.5h10v7H7l-3 2.5v-2.5H3v-7Z"/>',
    down: '<path d="M8 3v7M5 7.5 8 10.5l3-3M3.5 13h9"/>',
    open: '<path d="M9 3h4v4M13 3 7.5 8.5M11.5 9.5V13H3V4.5h3.5"/>',
    term: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="m5 7 2 1.5L5 10M8.5 10.5H11"/>',
    chat: '<path d="M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H7l-3 3v-3h0a2 2 0 0 1-1.5-2v-4Z"/>',
    more: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
    bulb: '<path d="M6 12h4M6.5 14h3M8 2a4 4 0 0 0-2.4 7.2c.5.4.9 1 .9 1.6V11h3v-.2c0-.6.4-1.2.9-1.6A4 4 0 0 0 8 2Z"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
    history: '<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.5H5M8 5v3l2 1.5"/>',
    board: '<rect x="2" y="3" width="3.5" height="10" rx="1"/><rect x="6.25" y="3" width="3.5" height="7" rx="1"/><rect x="10.5" y="3" width="3.5" height="5" rx="1"/>',
    back: '<path d="M10 3 5 8l5 5"/>',
    send: '<path d="M3 8h10M9 4l4 4-4 4"/>',
    chevron: '<path d="m4 6 4 4 4-4"/>',
    sun: '<circle cx="8" cy="8" r="2.7"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/>',
    moon: '<path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5Z"/>',
    auto: '<circle cx="8" cy="8" r="5"/><path d="M8 3a5 5 0 0 0 0 10Z" fill="currentColor" stroke="none"/>',
  };
  const ic = (name) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[name]}</svg>`;
  const CHECK = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2.5 6.2 2.3 2.3 4.7-4.8"/></svg>';
  const LOGO = '<svg viewBox="0 0 803.87 676.39" width="30" height="25" role="img" aria-label="Mentimeter"><path d="M739.215 0V669.43H469.129C469.129 550.498 416.924 443.718 334.086 370.204V267.863H469.129V133.886H604.172V0H739.215Z" fill="#5769E7"/><path d="M469.053 669.423C469.053 447.635 287.704 267.84 64 267.84V669.423H469.053Z" fill="#FF7471"/><path d="M333.849 370.007C262.328 306.605 167.997 267.977 64.5425 267.848H64V0H199.043L334.086 267.863V370.204C334.017 370.143 333.926 370.075 333.849 370.007Z" fill="currentColor"/></svg>';
  const marker = (run) => {
    switch (run.marker) {
      case 'ask': return '<span class="mk ask" aria-label="Needs you">?</span>';
      case 'fail': return `<span class="mk fail" aria-label="${esc(run.label)}">!</span>`;
      case 'work': return `<span class="mk work" aria-label="${esc(run.label)}"></span>`;
      case 'idle': return '<span class="mk idle" aria-label="Quiet"><i></i></span>';
      case 'done': return `<span class="mk done" aria-label="Done">${CHECK}</span>`;
      default: return `<span class="mk stop" aria-label="${esc(run.label)}"><i></i></span>`;
    }
  };
  const badge = (run) => `<span class="badge b-${esc(run.marker)}">${esc(run.label)}</span>`;
  const name = (run) => run.title || run.request || run.run;
  const phaseLine = (run) => {
    if (run.marker === 'done') return '<span class="pp">Done</span>';
    if (run.placeholder) return `<span class="pp">${esc(run.placeholder)}</span>`;
    const bits = [];
    if (run.phase) bits.push(esc(run.phase));
    if (run.percent != null) bits.push(`${run.percent}%`);
    if (!bits.length) return run.phaseName ? `<span class="pp">${esc(run.phaseName)}</span>` : '';
    const bar = run.percent != null ? `<span class="prog"><b style="width:${Math.min(100, run.percent)}%"></b></span>` : '';
    return `<span class="pp" title="${esc(run.phaseName || '')}">${bar}${bits.join(' • ')}</span>`;
  };
  const statusText = (run) => {
    if (run.marker === 'done') return `Done in ${run.runTime}`;
    const parts = [`${run.label}${run.phaseName ? ` in ${run.phaseName}` : ''}`, run.runTime];
    if (run.inStep && run.inStep !== '--' && run.inStep !== 'session gone') parts.push(`${run.inStep} in this step`);
    if (run.session && run.session.gone) parts.push('session gone');
    return parts.join(' · ');
  };

  // ---------- groups and filters ----------
  const GROUPS = [
    { id: 'needs', name: 'Needs you', ids: ['waiting', 'stalled-failed'], icon: 'hand' },
    { id: 'active', name: 'In progress', ids: ['active'], icon: 'play' },
    { id: 'stopped', name: 'Stopped', ids: ['stopped'], icon: 'pause' },
    { id: 'done', name: 'Done', ids: ['done'], icon: 'check' },
    { id: 'abandoned', name: 'Abandoned', ids: ['abandoned'], icon: 'history' },
  ];
  const groupOf = (run) => GROUPS.find((g) => g.ids.includes(run.group)) || GROUPS[1];
  const runs = () => (S.snap && S.snap.runs) || [];
  const recent = () => (S.snap && S.snap.recent) || [];
  const byId = (id) => runs().find((r) => r.run === id) || recent().find((r) => r.run === id);
  const matches = (run) => {
    if (S.nav !== 'all' && groupOf(run).id !== S.nav) return false;
    if (S.repo && run.commonDir !== S.repo) return false;
    if (S.q) {
      const hay = `${run.repo} ${run.branch || ''} ${run.request} ${run.title || ''} #${run.n}`.toLowerCase();
      if (!hay.includes(S.q.toLowerCase())) return false;
    }
    return true;
  };
  const visible = () => runs().filter(matches);
  const targets = () => {
    const chosen = runs().filter((r) => S.sel.has(r.run));
    if (chosen.length) return chosen;
    const cur = byId(S.cur);
    return cur ? [cur] : [];
  };

  // ---------- address: the section, repository, search and open run live in the URL ----------
  const VIEWS = ['all', 'needs', 'active', 'stopped', 'done', 'abandoned'];
  // A repository shows in the address by its name. Two repositories with the same name get a
  // short mark from their folder, such as adlc-next~k3f9.
  const mark = (text) => {
    let hash = 5381;
    for (const ch of text) hash = ((hash * 33) ^ ch.charCodeAt(0)) >>> 0;
    return hash.toString(36).slice(0, 4);
  };
  function repoKey(dir) {
    const repos = (S.snap && S.snap.repos) || [];
    const repo = repos.find((r) => r.commonDir === dir);
    if (!repo) return dir;
    const twins = repos.filter((r) => r.name === repo.name).length;
    return twins > 1 ? `${repo.name}~${mark(dir)}` : repo.name;
  }
  function repoFromKey(key) {
    const repos = (S.snap && S.snap.repos) || [];
    const match = repos.find((r) => r.commonDir === key || repoKey(r.commonDir) === key)
      || repos.find((r) => r.name === key);
    return match ? match.commonDir : null;
  }
  function urlFor(state) {
    const params = new URLSearchParams();
    if (state.nav && state.nav !== 'all') params.set('view', state.nav);
    if (state.repo) params.set('repo', repoKey(state.repo));
    if (state.q) params.set('q', state.q);
    if (state.run) params.set('run', state.run);
    const text = params.toString();
    return `${location.pathname}${text ? `?${text}` : ''}`;
  }
  const here = () => urlFor({ nav: S.nav, repo: S.repo, q: S.q, run: S.drawer });
  function writeUrl(push) {
    const url = here();
    if (url === location.pathname + location.search) return;
    if (push) history.pushState(null, '', url); else history.replaceState(null, '', url);
  }
  function readUrl() {
    const params = new URLSearchParams(location.search);
    const view = params.get('view');
    S.nav = VIEWS.includes(view) ? view : 'all';
    // The name resolves to a folder once the snapshot names the repositories.
    S.wantRepo = params.get('repo') || null;
    S.repo = S.snap ? repoFromKey(S.wantRepo) : null;
    if (S.snap) S.wantRepo = null;
    S.q = params.get('q') || '';
    S.wantRun = params.get('run') || null;
  }
  readUrl();

  // ---------- API ----------
  async function api(path, options = {}) {
    const headers = Object.assign({ Authorization: `Bearer ${S.token}` }, options.headers || {});
    if (options.body && typeof options.body !== 'string') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }
    let response = await fetch(path, Object.assign({}, options, { headers }));
    if (response.status === 401) {
      // Another tab may have signed in after a restart of the server: use its token.
      const stored = localStorage.getItem(TOKEN_KEY);
      if (stored && stored !== S.token) {
        S.token = stored;
        headers.Authorization = `Bearer ${S.token}`;
        response = await fetch(path, Object.assign({}, options, { headers }));
      }
    }
    if (response.status === 401) {
      signedOut();
      throw new Error('signed out');
    }
    return response;
  }
  const apiJson = async (path, options) => (await api(path, options)).json();

  function signedOut(text) {
    // Forget only this page's own token, never a newer one that another tab stored.
    if (S.token && localStorage.getItem(TOKEN_KEY) === S.token) localStorage.removeItem(TOKEN_KEY);
    S.token = null;
    $('#app').innerHTML = `<div class="signin"><h1>Open the dashboard from its link</h1><p>${esc(text || 'This page is not signed in.')}</p><p class="muted">In the terminal that runs <code>adlc-next dashboard</code>, type <code>o</code> and Enter. That opens a new link in your browser.</p></div>`;
  }

  async function signIn() {
    const match = location.hash.match(/code=([0-9a-f]+)/);
    if (match) {
      history.replaceState(null, '', location.pathname + location.search);
      const response = await fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: match[1] }) });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.token) {
        localStorage.setItem(TOKEN_KEY, body.token);
      } else if (!localStorage.getItem(TOKEN_KEY)) {
        signedOut(body.error);
        return false;
      }
    }
    S.token = localStorage.getItem(TOKEN_KEY);
    if (!S.token) {
      signedOut();
      return false;
    }
    return true;
  }

  async function stream() {
    for (;;) {
      try {
        const response = await api('/api/events');
        if (!response.ok || !response.body) throw new Error('no stream');
        S.conn = 'live';
        drawConn();
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let end;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const chunk = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = chunk.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
            if (data) {
              try { setSnap(JSON.parse(data)); } catch (_) { /* a broken event waits for the next */ }
            }
          }
        }
      } catch (error) {
        if (!S.token) return;
      }
      S.conn = 'off';
      drawConn();
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }

  function setSnap(snap) {
    if (!snap || !snap.ok) return;
    S.snap = snap;
    if (S.pendingAll != null && snap.all === S.pendingAll) { S.pendingAll = null; say(null); }
    if (S.wantRepo) { S.repo = repoFromKey(S.wantRepo); S.wantRepo = null; writeUrl(false); }
    // A repository without runs sends the owner back to all runs, also from an old address.
    if (S.repo && !runs().some((r) => r.commonDir === S.repo)) { S.repo = null; writeUrl(false); }
    if (S.nav !== 'all' && !runs().some((r) => groupOf(r).id === S.nav)) { S.nav = 'all'; writeUrl(false); }
    const ids = new Set(runs().concat(recent()).map((r) => r.run));
    for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id);
    for (const id of [...S.exp]) if (!ids.has(id)) S.exp.delete(id);
    if (!S.cur || !ids.has(S.cur)) S.cur = (visible()[0] || runs()[0] || {}).run || null;
    if (S.drawer && !ids.has(S.drawer)) closeDrawer();
    draw();
    if (S.wantRun) {
      const id = S.wantRun;
      S.wantRun = null;
      if (ids.has(id)) openDrawer(id, true);
      else writeUrl(false);
    }
  }

  // ---------- chat ----------
  function chatOf(id) {
    if (!S.chats.has(id)) S.chats.set(id, { messages: [], older: null, loaded: 0, loading: false, error: null });
    return S.chats.get(id);
  }
  async function loadChat(id, force) {
    const run = byId(id);
    if (!run) return;
    const chat = chatOf(id);
    if (chat.loading) return;
    const open = run.status === 'open';
    if (!force && chat.loaded && (!open || Date.now() - chat.loaded < 3500)) return;
    chat.loading = true;
    try {
      const page = await apiJson(`/api/chat?run=${encodeURIComponent(id)}&limit=30`);
      chat.error = page.error || null;
      if (!page.error) {
        // Keep older pages that the owner loaded: replace only the newest part.
        const fresh = page.messages || [];
        const firstId = fresh.length ? fresh[0].id : null;
        const keepUntil = firstId ? chat.messages.findIndex((m) => m.id === firstId) : -1;
        chat.messages = keepUntil > 0 ? chat.messages.slice(0, keepUntil).concat(fresh) : fresh;
        if (keepUntil <= 0) chat.older = page.older || null;
      }
      chat.loaded = Date.now();
    } catch (_) {
      chat.error = 'The chat could not load.';
    }
    chat.loading = false;
    drawChats(id);
  }
  async function loadOlder(id) {
    const chat = chatOf(id);
    if (!chat.older || chat.loading) return;
    chat.loading = true;
    try {
      const page = await apiJson(`/api/chat?run=${encodeURIComponent(id)}&limit=30&cursor=${encodeURIComponent(chat.older)}`);
      const known = new Set(chat.messages.map((m) => m.id));
      chat.messages = (page.messages || []).filter((m) => !known.has(m.id)).concat(chat.messages);
      chat.older = page.messages && page.messages.length ? page.older : null;
    } catch (_) { /* the button stays */ }
    chat.loading = false;
    const thread = $('#thread');
    const before = thread ? thread.scrollHeight - thread.scrollTop : 0;
    drawChats(id);
    if (thread) thread.scrollTop = thread.scrollHeight - before;
  }
  setInterval(() => {
    const wanted = new Set(S.exp);
    if (S.drawer) wanted.add(S.drawer);
    for (const id of wanted) loadChat(id);
  }, 4000);

  // ---------- Markdown: escape first, then a fixed subset ----------
  function inline(text) {
    let out = esc(text);
    const codes = [];
    out = out.replace(/`([^`\n]+)`/g, (_, code) => { codes.push(code); return `\u0000${codes.length - 1}\u0000`; });
    out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`);
    out = out.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, lead, url) => `${lead}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
    out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
    out = out.replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
    return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
  }
  function markdown(text) {
    const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const html = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.match(/^\s*```/);
      if (fence) {
        const code = [];
        i += 1;
        while (i < lines.length && !/^\s*```/.test(lines[i])) { code.push(lines[i]); i += 1; }
        i += 1;
        html.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
        continue;
      }
      if (!line.trim()) { i += 1; continue; }
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) { html.push(`<h4>${inline(heading[2])}</h4>`); i += 1; continue; }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const head = cells(line);
        i += 2;
        const body = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { body.push(cells(lines[i])); i += 1; }
        html.push(`<table><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`);
        continue;
      }
      if (/^\s*>/.test(line)) {
        const quote = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, '')); i += 1; }
        html.push(`<blockquote>${inline(quote.join(' '))}</blockquote>`);
        continue;
      }
      const bullet = /^\s*[-*+]\s+/;
      const ordered = /^\s*\d+[.)]\s+/;
      if (bullet.test(line) || ordered.test(line)) {
        const kind = bullet.test(line) ? 'ul' : 'ol';
        const pattern = kind === 'ul' ? bullet : ordered;
        const items = [];
        while (i < lines.length && (pattern.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
          if (pattern.test(lines[i])) items.push(lines[i].replace(pattern, ''));
          else items[items.length - 1] += ` ${lines[i].trim()}`;
          i += 1;
        }
        html.push(`<${kind}>${items.map((it) => `<li>${inline(it)}</li>`).join('')}</${kind}>`);
        continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^\s*```/.test(lines[i]) && !bullet.test(lines[i]) && !ordered.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !/^\s*>/.test(lines[i])) {
        para.push(lines[i]);
        i += 1;
      }
      html.push(`<p>${para.map(inline).join('<br>')}</p>`);
    }
    return html.join('');
  }

  // ---------- drawing ----------
  function shell() {
    $('#app').innerHTML = `
      <div class="shell">
        <aside class="side" id="side"></aside>
        <main class="main">
          <div class="top">
            <label class="search">${ic('search')}<input id="q" type="search" placeholder="Search runs, repositories and branches" autocomplete="off"></label>
            <span class="spacer"></span>
            <span class="conn" id="conn"></span>
            <button class="ib ghost theme" id="theme" type="button"></button>
          </div>
          <div class="chips" id="chips"></div>
          <div id="warnings"></div>
          <div id="bar"></div>
          <div class="msg" id="msg" role="status"></div>
          <div id="view"></div>
        </main>
      </div>
      <button class="pill pri fab" data-act="new" id="fab">${ic('plus')}New</button>
      <div id="drawer-root"></div>
      <div id="sheet-root"></div>`;
    $('#q').value = S.q;
    $('#q').addEventListener('input', (e) => { S.q = e.target.value; writeUrl(false); drawView(); drawSide(); });
  }

  function draw() {
    if (!$('#view')) shell();
    drawSide();
    drawChips();
    drawWarnings();
    drawMsg();
    drawView();
    drawDrawer();
    drawTitle();
    drawTheme();
    const fab = $('#fab');
    if (fab) { fab.disabled = !canStart(); fab.title = canStart() ? '' : NO_HARNESS; }
    drawConn();
  }

  function drawTheme() {
    const el = $('#theme');
    if (!el) return;
    const mode = themeMode();
    const label = { auto: 'Auto', light: 'Light', dark: 'Dark' }[mode];
    const next = { auto: 'light', light: 'dark', dark: 'auto' }[mode];
    el.innerHTML = ic(mode === 'light' ? 'sun' : mode === 'dark' ? 'moon' : 'auto');
    el.title = `Theme: ${label}. Switch to ${next}`;
    el.setAttribute('aria-label', el.title);
  }

  function setTheme(mode) {
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch (_) {}
    document.documentElement.dataset.theme = mode;
    drawTheme();
    drawTitle();
  }

  function drawConn() {
    const el = $('#conn');
    if (!el) return;
    el.className = `conn${S.conn === 'live' ? '' : ' off'}`;
    el.innerHTML = `<i></i>${S.conn === 'live' ? 'Live' : S.conn === 'off' ? 'Reconnecting…' : 'Connecting…'}`;
  }

  function counts() {
    const all = runs();
    const out = { all: all.length };
    for (const g of GROUPS) out[g.id] = all.filter((r) => groupOf(r).id === g.id).length;
    return out;
  }

  function drawSide() {
    const side = $('#side');
    if (!side || !S.snap) return;
    const c = counts();
    const nav = (id, icon, label) => (id !== 'all' && !c[id]
      ? `<span class="nav off" aria-disabled="true">${ic(icon)}${label}<span class="ct">0</span></span>`
      : `<a class="nav${S.nav === id && !S.repo ? ' on' : ''}" data-nav="${id}" href="${esc(urlFor({ nav: id }))}">${ic(icon)}${label}<span class="ct">${c[id] ?? ''}</span></a>`);
    const logo = S.snap.logo === 'custom' ? '<img src="/logo" alt="">' : S.snap.logo === 'none' ? '' : LOGO;
    const repos = (S.snap.repos || []).filter((r) => r.found && !r.temporary);
    const hidden = S.snap.hidden || {};
    const older = (hidden.done || 0) + (hidden.stopped || 0) + (hidden.abandoned || 0);
    side.innerHTML = `
      <div class="logo">${logo}<span>ADLC</span></div>
      <button class="pill pri" data-act="new" ${newAttrs()} style="align-self:flex-start;margin:0 0 16px">New request ${ic('plus')}</button>
      ${nav('all', 'list', 'All runs')}
      ${GROUPS.filter((g) => g.id !== 'abandoned' || c.abandoned).map((g) => nav(g.id, g.icon, g.name)).join('')}
      ${repos.length > 1 ? `<div class="lab">Repositories</div>${repos.map((r) => (() => {
        const count = runs().filter((x) => x.commonDir === r.commonDir).length;
        return count
          ? `<a class="nav${S.repo === r.commonDir ? ' on' : ''}" data-repo="${esc(r.commonDir)}" href="${esc(urlFor({ repo: r.commonDir }))}">${ic('repo')}${esc(r.name)}<span class="ct">${count}</span></a>`
          : `<span class="nav off" aria-disabled="true">${ic('repo')}${esc(r.name)}<span class="ct">0</span></span>`;
      })()).join('')}` : ''}
      <div class="foot">
        <div class="nav" data-act="older">${ic('history')}${S.snap.all ? 'Hide older runs' : `Show older runs${older ? ` <span class="ct">${older}</span>` : ''}`}</div>
      </div>`;
  }

  function drawChips() {
    const el = $('#chips');
    if (!el || !S.snap) return;
    const c = counts();
    el.innerHTML = [['all', 'All'], ...GROUPS.filter((g) => g.id !== 'abandoned' || c.abandoned).map((g) => [g.id, g.name])]
      .map(([id, label]) => `<button data-nav="${id}" aria-pressed="${S.nav === id}" ${id !== 'all' && !c[id] ? 'disabled' : ''}>${label} ${c[id]}</button>`).join('');
  }

  function drawWarnings() {
    const el = $('#warnings');
    if (!el || !S.snap) return;
    el.innerHTML = (S.snap.warnings || []).map((w) => `<div class="warn">${esc(w.message)} ${esc(w.next || '')}</div>`).join('');
  }

  // While the conversation panel is open, results and questions show in the panel, where the
  // owner looks. Otherwise they show above the list.
  function drawMsg() {
    for (const [id, extra] of [['#msg', ''], ['#dmsg', ' dside']]) {
      const el = $(id);
      if (!el) continue;
      const here = (id === '#dmsg') === !!S.drawer;
      el.className = `msg${extra}${S.msg && S.msg.err ? ' err' : ''}`;
      el.textContent = here && S.msg ? S.msg.text : '';
      if (here && S.msg && S.msg.link) {
        const a = document.createElement('a');
        a.className = 'pill sm msg-link';
        a.href = S.msg.link.href;
        a.innerHTML = `${ic('open')}${esc(S.msg.link.label)}`;
        el.append(' ', a);
      }
    }
  }
  function say(text, err, link) {
    S.msg = text ? { text, err: !!err, link: link || null } : null;
    drawMsg();
  }

  function actionButtons(list, opts = {}) {
    const n = (count) => (opts.counts && count ? ` ${count}` : '');
    const msg = list.filter((r) => r.canMessage).length;
    const stop = list.filter((r) => r.canStop).length;
    const resume = list.length === 1 && list[0].canResume;
    const del = list.filter((r) => r.canDelete).length;
    const exp = list.filter((r) => r.canExport).length;
    const label = (text) => (opts.icons ? '' : text);
    return [
      `<button class="pill sm" data-act="message" ${msg ? '' : 'disabled'} title="Message (m)">${ic('msg')}${label('Message')}${n(msg)}</button>`,
      `<button class="pill sm" data-act="stop" ${stop ? '' : 'disabled'} title="Stop (x)">${ic('stop')}${label('Stop')}${n(stop)}</button>`,
      `<button class="pill sm" data-act="resume" ${resume ? '' : 'disabled'} title="Resume (r)">${ic('play')}${label('Resume')}</button>`,
      `<button class="pill sm" data-act="export" ${exp ? '' : 'disabled'} title="Export JSON (s)">${ic('down')}${label('Export')}${n(exp)}</button>`,
      `<button class="pill sm${opts.dark ? '' : ' neg'}" data-act="delete" ${del ? '' : 'disabled'} title="Delete (d)">${ic('trash')}${label('Delete')}${n(del)}</button>`,
    ].join('');
  }

  function drawView() {
    const el = $('#view');
    if (!el || !S.snap) return;
    const list = visible();
    const navName = S.repo ? ((S.snap.repos || []).find((r) => r.commonDir === S.repo) || {}).name : S.nav === 'all' ? (S.view === 'board' ? 'Board' : 'Runs') : (GROUPS.find((g) => g.id === S.nav) || {}).name;
    const selected = runs().filter((r) => S.sel.has(r.run));
    let html = `<div class="hd"><div class="grow"><h1 class="title">${esc(navName || 'Runs')}</h1><div class="sub">${list.length === runs().length ? plural(list.length, 'run', 'runs') : `${list.length} of ${runs().length} runs`}</div></div>
      <div class="seg" role="group" aria-label="View"><button data-viewmode="list" aria-pressed="${S.view === 'list'}">List</button><button data-viewmode="board" aria-pressed="${S.view === 'board'}">Board</button></div></div>`;
    if (selected.length) {
      html += `<div class="selbar">${selected.length} selected<span class="spacer"></span>${actionButtons(selected, { counts: true, dark: true })}<button class="pill sm" data-act="clear" title="Clear (Esc)">${ic('close')}</button></div>`;
    }
    if (!list.length) {
      html += runs().length || S.q || S.repo || S.nav !== 'all' ? '<div class="empty">No run matches.</div>' : quiet();
    } else if (S.view === 'board') {
      html += board(list);
    } else {
      html += listView(list);
      html += '<div class="kh">Keys: <span class="kbd">j</span> <span class="kbd">k</span> move · <span class="kbd">Enter</span> expand · <span class="kbd">o</span> conversation · <span class="kbd">space</span> select · <span class="kbd">m</span> message · <span class="kbd">x</span> stop · <span class="kbd">r</span> resume · <span class="kbd">d</span> delete · <span class="kbd">s</span> export · <span class="kbd">n</span> new · <span class="kbd">/</span> search</div>';
    }
    if (html === S.lastView) return;
    // A redraw keeps where the owner scrolled: the board sideways, and each column.
    const board = el.querySelector('.board');
    const left = board ? board.scrollLeft : 0;
    const cols = [...el.querySelectorAll('.col')].map((col) => col.scrollTop);
    S.lastView = html;
    el.innerHTML = html;
    const fresh = el.querySelector('.board');
    if (fresh) fresh.scrollLeft = left;
    el.querySelectorAll('.col').forEach((col, i) => { if (cols[i]) col.scrollTop = cols[i]; });
    fixClamps(el);
  }

  // Nothing is recent: say so, and show the newest older runs so the page is never blank.
  function quiet() {
    const hidden = S.snap.hidden || {};
    const older = (hidden.done || 0) + (hidden.stopped || 0) + (hidden.abandoned || 0);
    const when = (run) => (run.times && (run.times.finished || run.times.stopped || run.times.lastEvent)) || 0;
    const what = (run) => (run.marker === 'done' ? `done in ${run.runTime}` : `${run.label.toLowerCase()}${run.phaseName ? ` in ${run.phaseName}` : ''}`);
    const rows = recent().map((run) => `<div class="qrow" data-card="${esc(run.run)}">${marker(run)}<span class="nm"><b>${esc(name(run))}</b><small>${esc(run.repo)} · ${esc(what(run))}</small></span><span class="sub">${esc(ago(when(run)))}</span></div>`).join('');
    return `<div class="quiet">
      <div class="qh">All quiet</div>
      <div class="qd">No run is working or waiting for you.${rows ? ' Your latest runs:' : ''}</div>
      ${rows ? `<div class="qrows">${rows}</div>` : ''}
      <div class="qacts"><button class="pill pri" data-act="new" ${newAttrs()}>${ic('plus')}New request</button>${older ? `<button class="more" data-act="older">Show all ${older} older runs</button>` : ''}</div>
    </div>`;
  }

  function listView(list) {
    let html = '';
    for (const g of GROUPS) {
      const rows = list.filter((r) => groupOf(r).id === g.id);
      if (!rows.length) continue;
      html += `<div class="grp"><h2 class="group">${g.name}</h2><span class="sub">${rows.length}</span></div>
        <div class="th"><span></span><span>Name</span><span class="st">Status</span><span class="ph">Phase</span><span>Time</span></div>`;
      for (const run of rows) {
        const open = S.exp.has(run.run);
        html += `<div class="tr${run.run === S.cur ? ' cur' : ''}${S.sel.has(run.run) ? ' chk' : ''}" data-row="${esc(run.run)}">
          <span class="cb">${marker(run)}<input type="checkbox" data-check="${esc(run.run)}" ${S.sel.has(run.run) ? 'checked' : ''} aria-label="Select run ${run.n}"></span>
          <span class="nm"><b>${esc(name(run))}</b><small>${esc(run.repo)}${run.branch ? ` · ${esc(run.branch)}` : ''}${run.n ? ` · #${run.n}` : ''}</small></span>
          <span class="st">${badge(run)}</span>
          <span class="ph">${phaseLine(run)}</span>
          <span class="num">${esc(run.runTime)}</span>
        </div>`;
        if (open) html += `<div class="det" id="det-${esc(run.run)}">${details(run)}</div>`;
      }
    }
    return html;
  }

  function previewMessages(run) {
    const chat = chatOf(run.run);
    if (!chat.loaded) return '<span class="muted">Loading the chat…</span>';
    if (chat.error) return `<span class="muted">${esc(chat.error)}</span>`;
    const last = chat.messages.slice(-6);
    if (!last.length) return '<span class="muted">No messages yet.</span>';
    return `<div class="pv">${last.map((m) => `
      <div class="pm"><span class="who ${m.speaker}">${m.speaker === 'you' ? 'You' : 'Agent'}<span class="when">${esc(ago(m.at))}</span></span>
        <div><div class="md${S.unclamped.has(m.id) ? '' : ' clamp'}" data-clamp="${esc(m.id)}">${markdown(m.text) || (m.summary ? '' : '<span class="muted">Working…</span>')}</div>
        <button class="more" data-more ${S.unclamped.has(m.id) ? '' : 'hidden'}>${S.unclamped.has(m.id) ? 'Show less' : 'Show more'}</button>
        ${m.summary ? `<div class="did${/failed/.test(m.summary) ? ' bad' : ''}">${esc(m.summary)}</div>` : ''}</div></div>`).join('')}</div>`;
  }

  function openButtons(run) {
    let html = '';
    if (run.openchamber) html += `<a class="pill sm" href="${esc(run.openchamber)}">${ic('open')}OpenChamber</a>`;
    if (run.opencodeApp) html += `<a class="pill sm" href="${esc(run.opencodeApp)}">${ic('open')}OpenCode</a>`;
    if (run.openWith) html += `<button class="pill sm out" data-act="open" data-run="${esc(run.run)}" title="Open a terminal window that runs ${run.openWith === 'Claude' ? 'claude --resume' : 'opencode --session'} in the run's folder">${ic('term')}${run.opencodeApp || run.openchamber ? 'Terminal' : esc(run.openWith)}</button>`;
    return html;
  }

  function details(run) {
    const asks = (run.questions || []).map((q) => `<div>${esc(q.text)}</div>`).join('');
    return `<dl class="dl">
      <dt>Request</dt><dd>${esc(run.request)}</dd>
      <dt>Status</dt><dd>${esc(statusText(run))}</dd>
      ${asks ? `<dt>Asks</dt><dd>${asks}</dd>` : ''}
      <dt>Chat</dt><dd class="chat-preview" data-chat="${esc(run.run)}">${previewMessages(run)}</dd>
      <dt>Session</dt><dd>${run.session && run.session.open ? `<code>${esc(run.session.open)}</code> · ${run.harness === 'claude-code' ? 'Claude Code' : 'OpenCode'}` : '<span class="muted">none</span>'}</dd>
      ${run.branch ? `<dt>Branch</dt><dd>${run.branchUrl ? `<a href="${esc(run.branchUrl)}" target="_blank" rel="noopener noreferrer">${esc(run.branch)}</a>` : esc(run.branch)}</dd>` : ''}
      ${run.folder ? `<dt>Folder</dt><dd><code>${esc(run.folder)}</code></dd>` : ''}
    </dl>
    <div class="acts"><button class="pill sm pri" data-act="conversation" data-run="${esc(run.run)}">${ic('chat')}Open conversation</button>${openButtons(run)}${actionButtons([run])}</div>`;
  }

  function board(list) {
    return `<div class="board">${GROUPS.filter((g) => g.id !== 'abandoned' || list.some((r) => groupOf(r).id === 'abandoned')).map((g) => {
      const rows = list.filter((r) => groupOf(r).id === g.id);
      return `<div class="col"><h3>${g.name}<span>${rows.length}</span></h3>${rows.map(card).join('') || '<div class="nothing">Nothing here</div>'}</div>`;
    }).join('')}</div>`;
  }

  function card(run) {
    const ask = (run.questions || [])[0];
    return `<div class="card${run.run === S.cur ? ' cur' : ''}${S.sel.has(run.run) ? ' chk' : ''}" data-card="${esc(run.run)}">
      <div class="row1">${marker(run)}<span class="repo">${esc(run.repo)}</span><input type="checkbox" data-check="${esc(run.run)}" ${S.sel.has(run.run) ? 'checked' : ''} aria-label="Select run ${run.n}"></div>
      <div class="t">${esc(name(run))}</div>
      ${ask ? `<div class="ask">${esc(ask.text)}</div>` : ''}
      <div class="row3">${phaseLine(run) || '<span></span>'}<span class="num">${esc(run.runTime)}</span></div>
    </div>`;
  }

  function fixClamps(root) {
    if (!root) return;
    for (const box of root.querySelectorAll('[data-clamp].clamp')) {
      const more = box.nextElementSibling;
      if (more && more.matches('[data-more]')) more.hidden = box.scrollHeight <= box.clientHeight + 2;
    }
  }

  function drawChats(id) {
    const preview = document.querySelector(`.chat-preview[data-chat="${CSS.escape(id)}"]`);
    const run = byId(id);
    if (preview && run) {
      preview.innerHTML = previewMessages(run);
      fixClamps(preview);
    }
    if (S.drawer === id) drawThread();
  }

  // ---------- conversation panel ----------
  function openDrawer(id, fromUrl) {
    S.drawer = id;
    S.cur = id;
    if (!fromUrl) writeUrl(true);
    const root = $('#drawer-root');
    root.innerHTML = `<div class="scrim" data-act="close-drawer"></div>
      <section class="drawer${S.detail ? '' : ' hide-detail'}" id="drawer" role="dialog" aria-label="Conversation">
        <div class="dh" id="dh"></div>
        <div class="dside" id="dbar"></div>
        <div class="msg dside" id="dmsg" role="status"></div>
        <div class="thread" id="thread"></div>
        <div id="composer"></div>
      </section>`;
    drawDrawer();
    if (S.bar) setBar(S.bar);
    drawMsg();
    loadChat(id, true);
    drawView();
  }
  function closeDrawer(fromUrl) {
    S.drawer = null;
    if (!fromUrl) writeUrl(true);
    const root = $('#drawer-root');
    if (root) root.innerHTML = '';
    if (S.bar) setBar(null);
    drawMsg();
  }

  function models(chat) {
    const seen = new Map();
    for (const m of chat.messages) if (m.speaker === 'agent' && m.model) seen.set(`${m.agent || 'agent'}|${m.model}`, m);
    return [...seen.values()].map((m) => `<span class="mb"><b>${esc(cap(m.agent || 'Agent'))}</b> ${esc(m.model)}</span>`).join('');
  }
  const cap = (text) => String(text).charAt(0).toUpperCase() + String(text).slice(1);

  function drawDrawer() {
    if (!S.drawer) return;
    const run = byId(S.drawer);
    const head = $('#dh');
    if (!run || !head) return;
    const chat = chatOf(run.run);
    const narrow = matchMedia('(max-width: 760px)').matches;
    head.innerHTML = `<div class="r">
        ${narrow ? `<button class="ib ghost" data-act="close-drawer" aria-label="Back">${ic('back')}</button>` : ''}
        <div style="flex:1;min-width:0">${badge(run)}<h2>${esc(name(run))}</h2>
          <div class="sub">${esc([run.repo, run.branch, run.phaseName, run.runTime, run.harness === 'claude-code' ? 'Claude Code' : 'OpenCode'].filter(Boolean).join(' · '))}</div></div>
        <button class="ib ghost" data-act="detail" aria-pressed="${S.detail}" title="${S.detail ? 'Hide' : 'Show'} thinking and models">${ic('bulb')}</button>
        ${narrow ? `<button class="ib ghost" data-act="sheet" aria-label="Actions">${ic('more')}</button>` : `<button class="ib" data-act="close-drawer" aria-label="Close">${ic('close')}</button>`}
      </div>
      <div class="models">${models(chat)}</div>
      ${narrow ? '' : `<div class="acts">${openButtons(run)}${actionButtons([run])}</div>`}`;
    const composer = $('#composer');
    if (composer && composer.dataset.run !== run.run + String(run.canMessage)) {
      composer.dataset.run = run.run + String(run.canMessage);
      composer.innerHTML = run.canMessage
        ? `<div class="comp"><textarea id="say" rows="1" placeholder="Message the agent"></textarea><button class="pill pri" data-act="send" disabled>${ic('send')}Send</button></div><div class="foot-note">Enter sends · Shift+Enter adds a line</div>`
        : run.messageSkip ? `<div class="foot-note" style="padding-top:10px">${esc(cap(run.messageSkip.replace(/^#\d+ /, 'This run ')))}.</div>` : '';
    }
    drawThread();
  }

  document.addEventListener('input', (event) => {
    if (event.target.id === 'say') {
      const go = document.querySelector('[data-act="send"]');
      if (go) go.disabled = !event.target.value.trim();
      event.target.style.height = 'auto';
      event.target.style.height = `${Math.min(event.target.scrollHeight, 160)}px`;
    }
  });

  function drawThread() {
    const thread = $('#thread');
    const run = byId(S.drawer);
    if (!thread || !run) return;
    const chat = chatOf(run.run);
    const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
    const first = !thread.dataset.drawn;
    let html = '';
    if (chat.older) html += `<button class="older" data-act="older-chat">Load earlier messages</button>`;
    if (!chat.loaded) html += '<div class="muted">Loading the chat…</div>';
    else if (chat.error) html += `<div class="muted">${esc(chat.error)}</div>`;
    else if (!chat.messages.length) html += '<div class="muted">No messages yet.</div>';
    for (const m of chat.messages) {
      if (m.speaker === 'you') {
        html += `<div class="m you"><div class="av you">You</div><div class="bub"><div class="meta">${esc(ago(m.at))}</div><div class="body md">${markdown(m.text)}</div></div></div>`;
      } else {
        const thinking = (m.thinking || []).filter((t) => t.text && t.text.trim()).map((t) => `<div class="think"><small>${t.ms != null ? `Thought for ${Math.max(1, Math.round(t.ms / 1000))}s` : 'Thinking'}</small>${esc(t.text)}</div>`).join('');
        html += `<div class="m agent"><div class="av agent">AI</div><div class="bub">
          <div class="meta"><span class="role">${esc(cap(m.agent || 'Agent'))}</span>${m.model ? `<span class="model">${esc(m.model)}</span>` : ''}<span>· ${esc(ago(m.at))}</span></div>
          ${thinking}
          ${m.text && m.text.trim() ? `<div class="body md">${markdown(m.text)}</div>` : ''}
          ${m.summary ? `<div class="did${/failed/.test(m.summary) ? ' bad' : ''}" title="${esc((m.tools || []).map((t) => `${t.name} ${t.detail}`).join('\n'))}">${esc(m.summary)}</div>` : ''}
        </div></div>`;
      }
    }
    const last = chat.messages[chat.messages.length - 1];
    if (run.marker === 'work' && (!last || last.speaker === 'you' || last.working)) html += '<div class="typing"><span class="mk work"></span>Agent is working</div>';
    thread.innerHTML = html;
    thread.dataset.drawn = '1';
    if (first || atBottom) thread.scrollTop = thread.scrollHeight;
  }

  // ---------- bottom sheet (narrow screens) ----------
  function openSheet() {
    const run = byId(S.drawer || S.cur);
    if (!run) return;
    const act = (name, icon, label, on, cls = '') => `<button class="act ${cls}" data-act="${name}" ${on ? '' : 'disabled'}>${ic(icon)}${label}</button>`;
    $('#sheet-root').innerHTML = `<div class="sheet-scrim" data-act="close-sheet"></div><div class="sheet"><div class="grab"></div>
      <div style="font-weight:600;margin:0 10px">${esc(name(run))}</div><div class="sub" style="margin:0 10px 8px">#${run.n} · ${esc(run.repo)}${run.branch ? ` · ${esc(run.branch)}` : ''}</div>
      ${run.openchamber ? `<a class="act" href="${esc(run.openchamber)}">${ic('open')}Open in OpenChamber</a>` : ''}
      ${run.opencodeApp ? `<a class="act" href="${esc(run.opencodeApp)}">${ic('open')}Open in OpenCode</a>` : ''}
      ${act('message', 'msg', 'Message', run.canMessage)}
      ${act('stop', 'stop', 'Stop', run.canStop)}
      ${act('resume', 'play', 'Resume', run.canResume)}
      ${act('export', 'down', 'Export JSON', run.canExport)}
      ${act('delete', 'trash', 'Delete', run.canDelete, 'neg')}
    </div>`;
  }
  const closeSheet = () => { $('#sheet-root').innerHTML = ''; };

  // ---------- the request field's hint: 120 lines, two a day ----------
  // Each half day (until 12:00 and until midnight, local time) shows one line. The order is a
  // shuffle that a 60-day cycle seeds, so every tab agrees and no line repeats for 60 days.
  const HINTS = [
    "What should change?",
    "Add a dark mode toggle",
    "Fix the flaky login test",
    "Show a spinner while loading",
    "Export the report to CSV",
    "Fix the typo in the welcome email",
    "Rename a confusing function",
    "Test the date parser",
    "Let people undo a delete",
    "Remember the last search",
    "Add a search shortcut",
    "Improve the empty state",
    "Make errors say what to do",
    "Speed up the dashboard",
    "Remove a stale feature flag",
    "Add alt text to images",
    "Sort the table by date",
    "Warn when config is missing",
    "Replace a deprecated library",
    "Retry failed payments",
    "Split the big settings file",
    "Show times in local time",
    "Paginate the activity feed",
    "Close the menu after a tap",
    "Confirm before deleting",
    "Translate onboarding to Spanish",
    'Say "Copied" on copy',
    "Add a health check",
    "Cache avatar images",
    "Keep form values after errors",
    "Document how to run tests",
    "Show who edited last",
    "Cap uploads at 10 MB",
    "Show focus outlines",
    "Fix charts in dark mode",
    'Add "last updated" to pages',
    "Remove unused CSS",
    "Start weeks on Monday",
    "Rate-limit signups",
    "Badge unread notifications",
    "Open comment links in new tabs",
    "Test the empty cart",
    "Return 404 for missing items",
    'Add "copy link" to sharing',
    "Wrap long names",
    "Add a dry-run flag",
    "Show import progress",
    "Make logout easier to find",
    "Validate the invite form",
    "Keep toasts longer",
    "Index the orders query",
    "Show the app version",
    "Make the sidebar collapsible",
    "Update the changelog",
    "Run tests in parallel",
    'Add "resend code" to login',
    "Remove stray console logs",
    "Stick the table header",
    "Filter archived items",
    "Brand the 500 page",
    "Time out slow webhooks",
    "Preview before publishing",
    "Let people skip onboarding",
    "Test the leap year bug",
    "Show the right currency",
    "Paste a GitHub issue link",
    "Paste a Linear key, like ABC-12",
    "Fix what bugged you today",
    "Make the flaky test behave",
    "Rename the squinty function",
    "Describe the bug to a friend",
    "Make Friday easier",
    "Turn a TODO into a PR",
    "Delete some code",
    "Make an error less scary",
    "Pay off a little tech debt",
    "Make a slow page snappier",
    "Fix the bug you work around",
    "Make onboarding feel welcoming",
    "Make a lying test honest",
    "What did users ask for twice?",
    "Make a button say what it does",
    "Tidy the file nobody opens",
    "Make the happy path happier",
    "Teach the app a new shortcut",
    "Make empty states less lonely",
    "Fix the warning we all ignore",
    "Make something delightfully fast",
    "Write the test you wish existed",
    "Make the logs useful",
    "Remove a step from a workflow",
    "Make dark mode darker",
    "Fix that one edge case",
    "Make the error page kinder",
    "One free afternoon: fix what?",
    "Make the README true again",
    "Shave a second off the build",
    "Name that magic number",
    "Make loading worth the wait",
    "Leave it nicer than you found it",
    "Paste a pull request link",
    "Add an offline banner",
    "Debounce the search input",
    "Lazy-load heavy images",
    "Show a password strength meter",
    "Add a print style for invoices",
    "Trim whitespace in form fields",
    "Log slow database queries",
    "Add a 'mark all as read' button",
    "Make tables work on phones",
    "Retry the flaky upload",
    "Fix the tab order in forms",
    "Make the 404 page helpful",
    "Unbreak the build on Windows",
    "Make the docs search find things",
    "Hug a legacy module gently",
    "Make the cache forget stale data",
    "Give the CLI a --help that helps",
    "Make the first run feel magic",
    "Ship the tiny fix you postponed",
  ];
  function hintNow(date = new Date()) {
    const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
    const slot = day * 2 + (date.getHours() >= 12 ? 1 : 0);
    const cycle = Math.floor(slot / HINTS.length);
    let seed = (cycle * 2654435761) >>> 0;
    const random = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const order = HINTS.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return HINTS[order[slot % HINTS.length]];
  }

  // ---------- confirmation and input bars ----------
  function setBar(bar) {
    S.bar = bar;
    for (const id of ['#bar', '#dbar']) { const other = $(id); if (other) other.innerHTML = ''; }
    const el = S.drawer && $('#dbar') ? $('#dbar') : $('#bar');
    if (!el) return;
    if (!bar) return;
    // A new question replaces the result of the last action.
    say(null);
    const ids = bar.runs.map((r) => `#${r.n}`).join(', ');
    const one = bar.runs.length === 1 ? bar.runs[0] : null;
    if (bar.kind === 'delete') {
      el.innerHTML = `<div class="bar warnbar"><span class="text">Delete ${one ? `#${one.n} in ${esc(one.repo)}${one.branch ? ` on ${esc(one.branch)}` : ''}` : `${bar.runs.length} runs (${ids})`}? This removes ${one ? 'its worktree, branch and run folder' : 'their worktrees, branches and run folders'}.</span><button class="pill sm negf" data-act="yes">Delete</button><button class="pill sm" data-act="no">Keep</button></div>`;
    } else if (bar.kind === 'stop') {
      el.innerHTML = `<div class="bar warnbar"><span class="text">Stop ${one ? `#${one.n}${one.branch ? ` on ${esc(one.branch)}` : ''}` : `${bar.runs.length} runs (${ids})`}? You can resume later.</span><button class="pill sm pri" data-act="yes">Stop</button><button class="pill sm" data-act="no">Keep running</button></div>`;
    } else if (bar.kind === 'resume') {
      el.innerHTML = `<div class="bar warnbar"><span class="text">Resume #${one.n}${one.branch ? ` on ${esc(one.branch)}` : ''}? The step it stopped at opens again, and its checks run again in full.</span><button class="pill sm pri" data-act="yes">Resume</button><button class="pill sm" data-act="no">Cancel</button></div>`;
    } else if (bar.kind === 'message') {
      el.innerHTML = `<div class="bar"><label class="prefixed"><textarea id="bar-input" rows="1" placeholder="Message ${esc(ids)}…" aria-label="Message"></textarea></label><button class="pill sm pri" data-act="yes" disabled>Send</button><button class="pill sm" data-act="no">Cancel</button></div>`;
    } else if (bar.kind === 'new') {
      const repos = (S.snap.repos || []).filter((r) => r.found && !r.temporary);
      el.innerHTML = `<div class="bar"><span class="selwrap"><select class="sel" id="bar-repo" aria-label="Repository">${repos.map((r) => `<option value="${esc(r.commonDir)}" ${r.commonDir === bar.repo ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>${ic('chevron')}</span>${harnessPicker()}<label class="prefixed" title="Starts a fresh session in main, fast-forwarding main to the latest origin default branch when it can, then receives /adlc-next followed by your text"><span class="prefix">/adlc-next</span><textarea id="bar-input" rows="1" placeholder="${esc(hintNow())}" aria-label="Request for /adlc-next"></textarea></label><button class="pill sm pri" data-act="yes" disabled>Start</button><button class="pill sm" data-act="no">Cancel</button></div>`;
    }
    const input = $('#bar-input');
    if (input) {
      // Send and Start stay off until there is text to send.
      const go = el.querySelector('[data-act="yes"]');
      // The field grows with its text: Shift+Enter adds a line, Enter sends.
      const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 240)}px`; };
      input.addEventListener('input', () => { go.disabled = !input.value.trim(); grow(); });
      input.focus();
    }
    else el.querySelector('[data-act="yes"]')?.focus();
  }

  // New requests need a harness on this computer. Without one, the buttons stay off.
  const NO_HARNESS = 'Install OpenChamber, OpenCode or Claude Code to start requests from here.';
  const canStart = () => !!(S.snap && (S.snap.harnesses || []).length);
  const newAttrs = () => (canStart() ? '' : `disabled title="${esc(NO_HARNESS)}"`);

  // The harness that starts a new request. The choice stays in this browser. The native select
  // keeps its text-only options; the closed field overlays the selected harness icon as a mask.
  function harnessPicker() {
    const list = S.snap.harnesses || [];
    if (!list.length) return '';
    const saved = localStorage.getItem('adlc-harness');
    const chosen = list.some((h) => h.id === saved) ? saved : list[0].id;
    return `<span class="selwrap harness" data-harness="${esc(chosen)}"><select class="sel" id="bar-harness" aria-label="Start in">${list.map((h) => `<option value="${esc(h.id)}" ${h.id === chosen ? 'selected' : ''}>${esc(h.label)}</option>`).join('')}</select><span class="harness-icon" aria-hidden="true"></span>${ic('chevron')}</span>`;
  }
  document.addEventListener('change', (event) => {
    if (event.target.id === 'bar-harness') {
      localStorage.setItem('adlc-harness', event.target.value);
      const wrap = event.target.closest('.selwrap');
      if (wrap) wrap.dataset.harness = event.target.value;
    }
  });

  async function post(body) {
    try {
      const reply = await apiJson('/api/action', { method: 'POST', body });
      const app = reply.open ? (reply.open.startsWith('openchamber:') ? 'OpenChamber' : reply.open.startsWith('claude') ? 'Claude Code' : 'OpenCode') : null;
      say(reply.message, !reply.ok, reply.open ? { href: reply.open, label: `Open in ${app}` } : null);
      // Open the new session in its app. A browser that wants a click for it keeps the button.
      if (reply.ok && reply.open) {
        const a = document.createElement('a');
        a.href = reply.open;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      return reply.ok;
    } catch (_) {
      say('The action did not reach the dashboard. Check that adlc-next dashboard still runs.', true);
      return false;
    }
  }

  async function confirmBar() {
    const bar = S.bar;
    if (!bar) return;
    const text = ($('#bar-input') || {}).value || '';
    const runIds = bar.runs.map((r) => r.run);
    if ((bar.kind === 'message' || bar.kind === 'new') && !text.trim()) { $('#bar-input').focus(); return; }
    setBar(null);
    say(bar.kind === 'new' ? 'Starting the request…' : bar.kind === 'message' ? 'Sending…' : 'Working…');
    const body = { action: bar.kind, runs: runIds, text };
    if (bar.kind === 'new') {
      body.repo = ($('#bar-repo') || {}).value || bar.repo;
      body.harness = ($('#bar-harness') || {}).value || 'opencode';
    }
    const ok = await post(body);
    if (ok && (bar.kind === 'stop' || bar.kind === 'delete')) for (const id of runIds) S.sel.delete(id);
    if (ok && bar.kind === 'message') for (const id of runIds) loadChat(id, true);
    drawView();
  }

  async function exportRuns(list) {
    const chosen = list.filter((r) => r.canExport);
    if (!chosen.length) { say('Nothing to export: the run has no session.', true); return; }
    say(`Exporting ${plural(chosen.length, 'run', 'runs')}…`);
    let saved = 0;
    for (const run of chosen) {
      try {
        const response = await api(`/api/export?run=${encodeURIComponent(run.run)}`);
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          say(`#${run.n}: ${body.error || 'The export failed.'}`, true);
          continue;
        }
        const disposition = response.headers.get('Content-Disposition') || '';
        const file = (disposition.match(/filename="([^"]+)"/) || [])[1] || `adlc-${run.run}.json`;
        const url = URL.createObjectURL(await response.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download = file;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        saved += 1;
      } catch (_) { /* reported below */ }
    }
    if (saved) say(`Downloaded ${plural(saved, 'JSON export', 'JSON exports')}.`);
  }

  function act(kind, list) {
    list = list || targets();
    if (kind === 'new') {
      if (!canStart()) { say(NO_HARNESS, true); return; }
      const cur = byId(S.cur);
      const usable = (S.snap.repos || []).filter((r) => r.found && !r.temporary);
      const pick = [S.repo, cur && cur.commonDir].find((dir) => dir && usable.some((r) => r.commonDir === dir));
      setBar({ kind: 'new', runs: [], repo: pick || (usable[0] || {}).commonDir });
      return;
    }
    if (!list.length) { say('Choose a run first.', true); return; }
    if (kind === 'export') { exportRuns(list); return; }
    if (kind === 'open') { post({ action: 'open', runs: [list[0].run] }); return; }
    if (kind === 'conversation') { openDrawer(list[0].run); return; }
    const fit = {
      message: (r) => r.canMessage,
      stop: (r) => r.canStop,
      delete: (r) => r.canDelete,
      resume: (r) => r.canResume,
    }[kind];
    const chosen = list.filter(fit);
    if (kind === 'resume' && chosen.length !== 1) { say('Choose one stopped run to resume.', true); return; }
    if (!chosen.length) {
      const why = {
        message: list.length === 1 && list[0].messageSkip ? `No message to send: ${list[0].messageSkip}.` : 'No chosen run takes a message.',
        stop: 'No chosen run is open, so there is nothing to stop.',
        delete: 'No saved run to delete.',
      }[kind];
      say(why, true);
      return;
    }
    if (kind === 'message' && S.drawer && chosen.length === 1 && chosen[0].run === S.drawer && $('#say')) { $('#say').focus(); return; }
    setBar({ kind, runs: chosen });
  }

  // ---------- title and icon ----------
  function drawTitle() {
    const all = runs();
    const asks = all.filter((r) => r.marker === 'ask').length;
    const fails = all.filter((r) => r.marker === 'fail').length;
    document.title = asks ? `${asks} need${asks === 1 ? 's' : ''} you · ADLC` : fails ? `${fails} failed · ADLC` : 'ADLC';
    const dark = isDark();
    const [fill, glyph, char] = asks ? ['#FFD56A', dark ? '#120D0A' : '#101010', '?'] : fails ? [dark ? '#D86A69' : '#C74E4C', dark ? '#120D0A' : '#FFFFFF', '!'] : [null];
    const svg = fill
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="${fill}"/><text x="16" y="22.5" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="19" fill="${glyph}">${char}</text></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 803.87 676.39"><path d="M739.215 0V669.43H469.129C469.129 550.498 416.924 443.718 334.086 370.204V267.863H469.129V133.886H604.172V0H739.215Z" fill="#5769E7"/><path d="M469.053 669.423C469.053 447.635 287.704 267.84 64 267.84V669.423H469.053Z" fill="#FF7471"/><path d="M333.849 370.007C262.328 306.605 167.997 267.977 64.5425 267.848H64V0H199.043L334.086 267.863V370.204C334.017 370.143 333.926 370.075 333.849 370.007Z" fill="${dark ? '#F3F0EC' : '#000000'}"/></svg>`;
    const link = $('#favicon');
    const href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    if (link && link.getAttribute('href') !== href) link.setAttribute('href', href);
  }

  // ---------- events ----------
  document.addEventListener('click', (event) => {
    const t = event.target;
    if (t.closest('#theme')) {
      setTheme({ auto: 'light', light: 'dark', dark: 'auto' }[themeMode()]);
      return;
    }
    const check = t.closest('[data-check]');
    if (check) {
      event.stopPropagation();
      const id = check.dataset.check;
      if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
      drawView();
      return;
    }
    const more = t.closest('[data-more]');
    if (more) {
      const box = more.previousElementSibling;
      const clamped = box.classList.toggle('clamp');
      if (clamped) S.unclamped.delete(box.dataset.clamp); else S.unclamped.add(box.dataset.clamp);
      more.textContent = clamped ? 'Show more' : 'Show less';
      return;
    }
    const el = t.closest('[data-act],[data-nav],[data-repo],[data-viewmode],[data-row],[data-card]');
    if (!el) return;
    if ((el.dataset.nav || el.dataset.repo) && (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1)) return;
    if (el.dataset.nav) { event.preventDefault(); S.nav = el.dataset.nav; S.repo = null; writeUrl(true); draw(); return; }
    if (el.dataset.repo) {
      event.preventDefault();
      S.repo = S.repo === el.dataset.repo ? null : el.dataset.repo;
      S.nav = 'all';
      writeUrl(true);
      draw();
      // An empty new request follows the repository that the owner picks in the sidebar.
      const picker = $('#bar-repo');
      if (S.repo && S.bar && S.bar.kind === 'new' && picker && !($('#bar-input') || {}).value) {
        picker.value = S.repo;
        S.bar.repo = S.repo;
      }
      return;
    }
    if (el.dataset.viewmode) { S.view = el.dataset.viewmode; localStorage.setItem('adlc-view', S.view); drawView(); return; }
    if (el.dataset.row) {
      if (t.closest('a,button')) return;
      const id = el.dataset.row;
      if (matchMedia('(max-width: 760px)').matches) { openDrawer(id); return; }
      if (S.cur === id && S.exp.has(id)) S.exp.delete(id);
      else { S.exp.add(id); loadChat(id); }
      S.cur = id;
      drawView();
      fixClamps($('#view'));
      return;
    }
    if (el.dataset.card) { if (!t.closest('a,button')) openDrawer(el.dataset.card); return; }
    const a = el.dataset.act;
    const run = el.dataset.run ? byId(el.dataset.run) : null;
    const scope = run ? [run] : S.drawer && el.closest('#drawer, .sheet') ? [byId(S.drawer)] : null;
    switch (a) {
      case 'new': act('new'); break;
      case 'older': S.pendingAll = !S.snap.all; apiJson('/api/prefs', { method: 'POST', body: { all: S.pendingAll } }).catch(() => {}); say(S.snap.all ? 'Hiding older runs…' : 'Showing older runs…'); break;
      case 'clear': S.sel.clear(); drawView(); break;
      case 'yes': confirmBar(); break;
      case 'no': setBar(null); say(null); break;
      case 'close-drawer': closeDrawer(); break;
      case 'detail':
        S.detail = !S.detail;
        localStorage.setItem('adlc-detail', S.detail ? '1' : '0');
        $('#drawer')?.classList.toggle('hide-detail', !S.detail);
        drawDrawer();
        break;
      case 'older-chat': loadOlder(S.drawer); break;
      case 'send': sendFromComposer(); break;
      case 'sheet': openSheet(); break;
      case 'close-sheet': closeSheet(); break;
      default:
        closeSheet();
        act(a, scope || undefined);
    }
  });

  async function sendFromComposer() {
    const box = $('#say');
    const run = byId(S.drawer);
    if (!box || !run || !box.value.trim()) return;
    const text = box.value;
    box.value = '';
    const go = document.querySelector('[data-act="send"]');
    if (go) go.disabled = true;
    say('Sending…');
    if (await post({ action: 'message', runs: [run.run], text })) loadChat(run.run, true);
  }

  document.addEventListener('keydown', (event) => {
    const t = event.target;
    if (t.id === 'say' && event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendFromComposer(); return; }
    if (t.id === 'bar-input' && event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); confirmBar(); return; }
    if (event.key === 'Escape') {
      if ($('#sheet-root').innerHTML) { closeSheet(); return; }
      if (S.bar) { setBar(null); say(null); return; }
      if (S.drawer) { closeDrawer(); return; }
      if (t.matches('input,textarea,select')) { t.blur(); return; }
      if (S.sel.size) { S.sel.clear(); drawView(); return; }
      if (S.q) { S.q = ''; $('#q').value = ''; writeUrl(false); drawView(); }
      return;
    }
    if (t.matches('input,textarea,select') || event.metaKey || event.ctrlKey || event.altKey) return;
    if (S.drawer && !['m', 'x', 'r', 'd', 's'].includes(event.key)) return;
    const list = visible();
    const order = S.view === 'board' ? list : GROUPS.flatMap((g) => list.filter((r) => groupOf(r).id === g.id));
    const i = order.findIndex((r) => r.run === S.cur);
    const keys = {
      j: () => { if (order[i + 1]) S.cur = order[i + 1].run; },
      ArrowDown: () => { if (order[i + 1]) S.cur = order[i + 1].run; },
      k: () => { if (i > 0) S.cur = order[i - 1].run; },
      ArrowUp: () => { if (i > 0) S.cur = order[i - 1].run; },
      Enter: () => { if (!S.cur) return; if (S.exp.has(S.cur)) openDrawer(S.cur); else { S.exp.add(S.cur); loadChat(S.cur); } },
      ArrowRight: () => { if (S.cur) { S.exp.add(S.cur); loadChat(S.cur); } },
      ArrowLeft: () => { if (S.cur) S.exp.delete(S.cur); },
      e: () => { if (!S.cur) return; if (S.exp.has(S.cur)) S.exp.delete(S.cur); else { S.exp.add(S.cur); loadChat(S.cur); } },
      o: () => { if (S.cur) openDrawer(S.cur); },
      ' ': () => { if (!S.cur) return; if (S.sel.has(S.cur)) S.sel.delete(S.cur); else S.sel.add(S.cur); if (order[i + 1]) S.cur = order[i + 1].run; },
      m: () => act('message'),
      x: () => act('stop'),
      r: () => act('resume'),
      d: () => act('delete'),
      s: () => act('export'),
      n: () => act('new'),
      '/': () => $('#q').focus(),
      a: () => {
        const ids = list.filter((r) => groupOf(r).id === 'active' || groupOf(r).id === 'needs').map((r) => r.run);
        const all = ids.length && ids.every((id) => S.exp.has(id));
        for (const id of ids) { if (all) S.exp.delete(id); else { S.exp.add(id); loadChat(id); } }
      },
      v: () => { S.view = S.view === 'list' ? 'board' : 'list'; localStorage.setItem('adlc-view', S.view); },
    };
    const fn = keys[event.key];
    if (!fn) return;
    event.preventDefault();
    fn();
    if (!S.drawer) {
      drawView();
      fixClamps($('#view'));
      document.querySelector('.tr.cur, .card.cur')?.scrollIntoView({ block: 'nearest' });
    }
  });

  window.addEventListener('popstate', () => {
    readUrl();
    if ($('#q')) $('#q').value = S.q;
    const want = S.wantRun;
    S.wantRun = null;
    if (want && byId(want)) { if (S.drawer !== want) openDrawer(want, true); }
    else if (S.drawer) closeDrawer(true);
    draw();
  });
  setInterval(() => { if (S.drawer) drawThread(); }, 30000);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', drawTitle);

  // ---------- start ----------
  document.documentElement.dataset.theme = themeMode();
  (async () => {
    if (!(await signIn())) return;
    try {
      const response = await api('/api/snapshot');
      setSnap(await response.json());
    } catch (_) {
      if (!S.token) return;
    }
    if (!S.snap) shell();
    stream();
  })();
})();
