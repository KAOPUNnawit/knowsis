// Study layer for the published handouts. Tape targets, flowchart boxes and answers start hidden; a tap reveals one,
// "Reveal next" steps through them in page order, and what you revealed is saved in this browser until "Reset progress".
(() => {
  const KEY = 'gi-study:' + location.pathname.split('/').pop();
  let saved;
  try { saved = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { saved = new Set(); }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify([...saved])); } catch (e) {} };
  const root = document.documentElement;
  const pages = [...document.querySelectorAll('.page')];
  const all = () => [...document.querySelectorAll('.cz')];

  function mark(el, id) {
    el.classList.add('cz');
    el.dataset.sid = id;
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'button');
    if (saved.has(id)) el.classList.add('on');
  }

  // An answer line "<b>3. C</b> reason" keeps "3." visible and hides the letter and reason.
  function splitAnswer(p) {
    const b = p.querySelector('b');
    const m = b && b.textContent.match(/^\s*(\d+\.)\s*(.*)$/);
    const wrap = document.createElement('span');
    wrap.append(...p.childNodes);
    const num = document.createElement('b');
    num.className = 'qn';
    if (m) { num.textContent = m[1]; b.textContent = m[2]; if (!m[2]) b.remove(); }
    p.append(num, wrap);
    p.dataset.letters = m ? (m[2].match(/\b[A-F]\b/g) || []).join('') : '';
    return wrap;
  }

  pages.forEach((page, n) => {
    page.querySelectorAll('.concept .k').forEach((el, i) => mark(el, n + 'k' + i));
    page.querySelectorAll('.key p').forEach((p, i) => mark(splitAnswer(p), n + 'a' + i));
  });

  function markDiagrams() {
    pages.forEach((page, n) => {
      page.querySelectorAll('.diagram g.node, .diagram g.edgeLabel').forEach((g, i) => {
        if (g.textContent.trim() && !g.classList.contains('cz')) mark(g, n + 'f' + i);
      });
    });
    update();
  }

  const bar = document.createElement('div');
  bar.className = 'sbar';
  bar.innerHTML = '<span class="st"></span><span class="sprog"><span class="snum"></span><span class="strack"><i></i></span></span>' +
    '<button type="button" class="sbtn primary" data-act="next">Reveal next</button>' +
    '<button type="button" class="sbtn" data-act="all">Show all</button>' +
    '<button type="button" class="sbtn" data-act="reset">Reset progress</button>' +
    '<p class="shint">Tap a hidden term, flowchart box or answer to reveal it. Tap an option to check it. Space reveals the next one. Progress is saved in this browser.</p>';
  bar.querySelector('.st').textContent = document.title;
  document.body.prepend(bar);
  root.classList.add('study');

  function update() {
    const items = all(), done = items.filter(e => e.classList.contains('on')).length;
    bar.querySelector('.snum').textContent = done + ' / ' + items.length;
    bar.querySelector('.strack i').style.width = (items.length ? 100 * done / items.length : 0) + '%';
    const left = items.length - done, next = bar.querySelector('[data-act="next"]');
    next.textContent = left ? 'Reveal next · ' + left + ' left' : 'All revealed';
    next.disabled = !left;
  }

  function set(el, on) {
    el.classList.toggle('on', on);
    if (on) saved.add(el.dataset.sid); else saved.delete(el.dataset.sid);
    persist();
    update();
  }

  function revealNext() {
    const hidden = all().filter(e => !e.classList.contains('on'));
    const top = bar.getBoundingClientRect().bottom;
    const el = hidden.find(e => e.getBoundingClientRect().bottom > top) || hidden[0];
    if (!el) return;
    set(el, true);
    const r = el.getBoundingClientRect();
    if (r.top < top || r.bottom > innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('ping');
    setTimeout(() => el.classList.remove('ping'), 700);
  }

  function pickOption(span) {
    const li = span.closest('li'), ol = span.closest('ol.qs'), page = span.closest('.page');
    if (!li || !ol || !page) return;
    const key = page.querySelectorAll('.key p')[[...ol.children].indexOf(li)];
    if (!key) return;
    const letter = (span.textContent.match(/^\s*([A-F])\./) || [])[1];
    li.querySelectorAll('.opts span').forEach(s => s.classList.remove('right', 'wrong'));
    if (letter && key.dataset.letters) span.classList.add(key.dataset.letters.includes(letter) ? 'right' : 'wrong');
    const ans = key.querySelector('.cz');
    if (ans) set(ans, true);
  }

  document.addEventListener('click', e => {
    const act = e.target.closest('.sbar [data-act]');
    if (act) {
      if (act.dataset.act === 'next') revealNext();
      if (act.dataset.act === 'all') act.textContent = root.classList.toggle('showall') ? 'Hide unrevealed' : 'Show all';
      if (act.dataset.act === 'reset' && confirm('Reset progress for this handout? Every hidden term, flowchart box and answer will be hidden again.')) {
        saved.clear();
        try { localStorage.removeItem(KEY); } catch (err) {}
        all().forEach(el => el.classList.remove('on'));
        document.querySelectorAll('.opts span').forEach(s => s.classList.remove('right', 'wrong'));
        update();
      }
      return;
    }
    const spot = e.target.closest('.spot');
    if (spot) return spot.classList.toggle('big');
    const opt = e.target.closest('.opts span');
    if (opt) return pickOption(opt);
    const cz = e.target.closest('.cz');
    if (cz) set(cz, !cz.classList.contains('on'));
  });

  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); revealNext(); }
    else if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('cz')) { e.preventDefault(); set(e.target, !e.target.classList.contains('on')); }
  });

  // A4 pages are 210 mm wide; shrink them to fit narrow screens instead of scrolling sideways.
  const fitWidth = () => root.style.setProperty('--sz', Math.min(1, (root.clientWidth - 8) / 816).toFixed(3));
  addEventListener('resize', fitWidth);
  fitWidth();

  if (document.querySelector('.diagram')) {
    const done = () => document.body.dataset.diagrams === 'yes';
    if (done()) markDiagrams();
    else new MutationObserver((_, obs) => { if (done()) { obs.disconnect(); markDiagrams(); } })
      .observe(document.body, { attributes: true, attributeFilter: ['data-diagrams'] });
  }
  update();
})();
