/* The deck's printable PDF, built in the browser. Ported from print.js in KAOPUNnawit/ns-peer-tutoring at ff3df6e
   (same units, parts and class names, so print.css applies). print.js learns its page numbers from a PDF it printed
   earlier. A browser cannot do that, so this script packs the content into A4 page containers (.pg) itself and reads
   each page number off its own layout. The Tutor PDF adds its branches on PRINT.kind. */
(() => {
  const LET = 'ABCDEFGH';
  const S = CVS.sections.filter((s) => s.items.some((it) => it.t === 'c'));
  const THAI_Q = window.THAI_Q, THAI_CONCEPT = window.THAI_CONCEPT, THAI_EXPLAIN = window.THAI_EXPLAIN;
  const root = document.querySelector('.sheet');

  /* ---------- the deck as units: a concept page, then the quiz on that concept ---------- */
  const units = [];
  S.forEach((s) => {
    let cur;
    s.items.forEach((it) => {
      if (it.t === 'c') units.push((cur = { s, c: it, qs: [], first: s.items[0] === it }));
      else if (cur) cur.qs.push(it);
      else throw new Error(it.id + ' comes before any concept');
    });
  });
  const nC = units.length, nQ = units.reduce((n, u) => n + u.qs.length, 0);

  /* Cloze blanks become numbered empty boxes sized to their answer; the answers go to the back. */
  const BLANKS = {};
  function blankify(h, id) {
    const open = '<span class="cz">', ans = [];
    let out = '', i = 0, k;
    while ((k = h.indexOf(open, i)) >= 0) {
      const re = /<span\b|<\/span>/g;
      let d = 1, m;
      re.lastIndex = k + open.length;
      while (d && (m = re.exec(h))) d += m[0] === '</span>' ? -1 : 1;
      if (!m) throw new Error('unclosed blank in ' + id);
      const inner = h.slice(k + open.length, m.index);
      ans.push(inner);
      const chars = inner.replace(/<[^>]+>/g, '').replace(/&[^;]+;/g, 'x').length;
      const w = Math.min(16, Math.max(2.4, 0.52 * chars + 1.3)).toFixed(1);
      out += h.slice(i, k) + `<span class="czb" style="width:${w}em"><i>${ans.length}</i></span>`;
      i = m.index + 7;
    }
    BLANKS[id] = ans;
    return out + h.slice(i);
  }
  /* Slides that reveal answers print open, like the rest of the lecture figures. */
  const forPrint = (h) => String(h).replace(/ loading="lazy"/g, '').replace(/<details class="figans">[\s\S]*?<\/summary>([\s\S]*?)<\/details>/g, '$1');
  units.forEach((u) => (u.body = blankify(forPrint(u.c.html), u.c.id)));
  const nB = Object.values(BLANKS).reduce((n, a) => n + a.length, 0);

  const ansLine = (it) => {
    if (it.t === 'q') {
      const A = [].concat(it.a);
      return A.map((i) => `<span class="alet">${LET[i]}</span>`).join(' ') + ` <span class="atxt">${A.map((i) => it.o[i]).join(' / ')}</span>`;
    }
    if (it.t === 'tf') return `<span class="alet">${it.a ? 'T' : 'F'}</span> <span class="atxt">${it.a ? 'True' : 'False'}</span>`;
    return '<span class="atxt">Model answer</span>';
  };
  const qBlock = (it) => {
    const body = it.t === 'q'
      ? `<ol class="popt">${it.o.map((o, i) => `<li><span class="L">${LET[i]}</span><span>${o}</span></li>`).join('')}</ol>`
      : it.t === 'tf'
        ? '<div class="ptf"><span><span class="L">T</span>True</span><span><span class="L">F</span>False</span></div>'
        : '<div class="plines"><i></i><i></i><i></i><i></i></div>';
    return `<div class="pq"><div class="pqh"><b>${it.id}</b>${it.src ? `<span class="src">${it.src}</span>` : ''}${it.core ? '<span class="chip core">core</span>' : ''}${it.t === 'tf' ? '<span class="src">True / False</span>' : ''}</div><div class="pstem">${it.q}</div>${body}</div>`;
  };

  /* ---------- the parts, each built from the page numbers known so far (pn) ---------- */
  const coverTop = () => {
    const qrs = DECK.links.map((l) => `<a class="qrlink" href="${l.href}"><small class="qrcap">${l.caption}</small><img src="data:image/svg+xml,${encodeURIComponent(l.svg)}" alt="QR code"><span>${l.label}</span></a>`).join('');
    return `<section class="cover"><div class="eyebrow"><span class="chip kind">${DECK.brand}</span><span class="chip">${DECK.course}</span><span class="chip">${PRINT.label}</span></div><h1>${DECK.title}</h1><div class="coverline"><div class="counts"><div><b>${nC}</b><span>concepts</span></div><div><b>${nQ}</b><span>questions</span></div></div>${qrs ? `<div class="qrs">${qrs}</div>` : ''}</div></section>`;
  };
  const contents = (pn) => ({
    open: (more) => `<h3 class="minih">Contents${more ? ' · continued' : ''}</h3><table class="toc"><thead><tr><th>Section</th><th>Starts</th><th>Concepts · questions</th><th>Quiz answers</th><th>Blank answers</th><th>Thai concept explanations</th></tr></thead><tbody>`,
    close: '</tbody></table><p class="legend"><span class="chip core">core</span> done in the video</p>',
    items: S.map((s) => `<tr><td><span class="tid">${s.id}</span>${s.title}</td><td>p. ${pn('s-' + s.id)}</td><td>${s.items.filter((it) => it.t === 'c').length} · ${s.items.filter((it) => it.t !== 'c').length}</td><td>p. ${pn('a-' + s.id)}</td><td>p. ${pn('b-' + s.id)}</td><td>p. ${pn('x-' + s.id)}</td></tr>`),
  });
  const conceptPage = (u, pn) => {
    const { s, c } = u, n = BLANKS[c.id].length;
    return `<section class="cpage" data-id="${c.id}" data-mark="k-${c.id}${u.first ? ' s-' + s.id : ''}"><div class="cfit concept">${u.first ? `<div class="secband"><span class="chip kind">${s.kind}</span><span class="id">Section ${s.id}</span><b>${s.title}</b><span class="muted">${s.blurb}</span></div>` : ''}<div class="eyebrow"><span class="id">${c.id}</span><span class="chip kind">Concept</span>${c.src ? `<span class="chip">${c.src}</span>` : ''}<span class="sp"></span><span>${s.title}</span></div><h2>${c.title}</h2><div class="cbody">${u.body}</div><p class="cfoot">${n ? `${n} blanks · answers p. ${pn('b-' + s.id)} · ` : ''}Thai explanation of this concept: p. ${pn('x-' + s.id)}</p></div></section>`;
  };
  const quiz = (u, pn) => ({
    open: (more) => `<section class="quiz" data-for="${u.c.id}"${more ? '' : ` data-mark="z-${u.c.id}"`}><header class="quizh"><span class="id">Quiz · ${u.c.id} ·</span><b>${u.c.title}</b><span class="sp"></span><span class="muted">${u.qs.length} ${u.qs.length === 1 ? 'question' : 'questions'} · answers p. ${pn('a-' + u.s.id)}${more ? ' · continued' : ''}</span></header><div class="qcols">`,
    close: '</div></section>',
    items: u.qs.map(qBlock),
  });
  /* A section of the back matter: a header over two columns of items. */
  const MARK = { aksec: 'a', bksec: 'b', xsec: 'x' };
  const backSection = (cls, s, label, cols, items, note) => ({
    open: (more) => `<section class="${cls}"${more ? '' : ` data-mark="${MARK[cls]}-${s.id}"`}><header class="akhead"><span class="id">${label} · Section ${s.id}</span><b>${s.title}</b>${note ? `<span class="muted">${note}</span>` : ''}${more ? '<span class="muted">continued</span>' : ''}</header><div class="${cols}">`,
    close: '</div></section>',
    items,
  });
  const thaiList = (cls, lines) => (lines && lines.length ? `<ul${cls ? ` class="${cls}"` : ''}>${lines.map((x) => `<li>${x}</li>`).join('')}</ul>` : '');
  const answerKey = (pn) => S.map((s) => {
    let lead = '';
    const items = [];
    s.items.forEach((it) => {
      if (it.t === 'c') {
        lead = units.find((u) => u.c === it).qs.length ? `<div class="akc"><b>${it.id}</b>${it.title} <span class="muted">· quiz p. ${pn('z-' + it.id)}</span></div>` : '';
        return;
      }
      const tb = THAI_Q[it.id];
      items.push(`${lead}<div class="ak"><div class="akq"><b>${it.id}</b>${ansLine(it)}</div>${it.t === 'open' && it.ans ? `<p class="model">${it.ans}</p>` : ''}${tb && tb.length ? thaiList('', tb) : it.ex ? `<p>${it.ex}</p>` : ''}${it.flag ? `<div class="flag"><b>Recall note:</b> ${it.flag}</div>` : ''}</div>`);
      lead = '';
    });
    return backSection('aksec', s, 'Answer key', 'acols', items, `section starts p. ${pn('s-' + s.id)}`);
  });
  const blanks = (pn) => S.map((s) => backSection('bksec', s, 'Concept blanks', 'bkcols', s.items.filter((it) => it.t === 'c' && BLANKS[it.id].length).map((it) =>
    `<div class="bk"><div class="bkh"><b>${it.id}</b>${it.title} <span class="muted">· p. ${pn('k-' + it.id)}</span></div><p class="bkl">${BLANKS[it.id].map((a, i) => `<span class="bka"><i>${i + 1}</i>${a}</span>`).join(' ')}</p></div>`)));
  const thai = (pn) => S.map((s) => backSection('xsec', s, 'Thai explanations', 'xcols', s.items.filter((it) => it.t === 'c').map((it) =>
    `<div class="xc"><div class="xch"><b>${it.id}</b>${it.title} <span class="muted">· p. ${pn('k-' + it.id)}</span></div>${thaiList('xkp', THAI_CONCEPT[it.id])}${thaiList('xtx', THAI_EXPLAIN[it.id])}</div>`)));
  const partTitle = (chip, h1, lede) => `<section class="part"><div class="eyebrow"><span class="chip kind">${chip}</span></div><h1>${h1}</h1><p class="lede">${lede}</p></section>`;

  /* ---------- paginator: packs the parts into explicit A4 pages and counts them ---------- */
  let pages = [];
  const cur = () => pages[pages.length - 1];
  const newPage = () => {
    const el = document.createElement('div');
    el.className = 'pg';
    root.append(el);
    pages.push(el);
  };
  const fits = (pg) => pg.scrollHeight <= pg.clientHeight;
  /* Adds html to a page and gives back the function that takes it off again. */
  const put = (pg, html) => {
    const n = pg.childNodes.length;
    pg.insertAdjacentHTML('beforeend', html);
    return () => [...pg.childNodes].slice(n).forEach((x) => x.remove());
  };

  /* A table wider than its column is scaled down; the grids it sits in stack first so it keeps room (print.js unclip). */
  function unclip(sec) {
    const wraps = [...sec.querySelectorAll('.tblwrap')];
    const wide = (w) => w.scrollWidth > w.clientWidth + 1;
    wraps.forEach((w) => {
      let g = w;
      while (wide(w) && (g = g.parentElement.closest('.two, .cols2, .cols3, .figpair')) && sec.contains(g)) g.classList.add('tstack');
    });
    wraps.filter(wide).forEach((w) => (w.style.zoom = Math.floor((w.clientWidth / w.scrollWidth) * 1000) / 1000));
    const clipped = wraps.filter(wide).length;
    if (clipped) sec.setAttribute('data-tclip', clipped);
  }
  /* A concept page is never split: its card shrinks (CSS zoom, binary search) until the page holds it. */
  function fit(sec) {
    const pg = sec.parentElement, inner = sec.firstElementChild;
    inner.style.zoom = 1;
    unclip(sec);
    if (fits(pg)) return 1;
    let lo = 0.35, hi = 1;
    for (let i = 0; i < 12; i++) {
      const m = (lo + hi) / 2;
      inner.style.zoom = m;
      if (fits(pg)) lo = m;
      else hi = m;
    }
    inner.style.zoom = lo;
    sec.setAttribute('data-zoom', lo.toFixed(3));
    return lo;
  }

  /* Pours a flow (a header over a list of items) onto the current page and the pages after it. A page takes as many
     items as fit, and its header comes along onto the next page, marked continued. A header is never left on a page
     without its first item. With `whole`, a flow that does not fit in the room left starts the next page instead. */
  function flow(f, whole) {
    let rest = f.items, more = false;
    for (;;) {
      const pg = cur(), fresh = !pg.firstChild;
      const html = (k) => f.open(more) + rest.slice(0, k).join('') + f.close;
      const fitsK = (k) => {
        const undo = put(pg, html(k));
        const ok = fits(pg);
        undo();
        return ok;
      };
      let k = 0;
      if (whole && !fresh) k = fitsK(rest.length) ? rest.length : 0;
      else if (fitsK(1)) {
        let lo = 1, hi = rest.length;
        while (lo < hi) {
          const m = (lo + hi + 1) >> 1;
          if (fitsK(m)) lo = m;
          else hi = m - 1;
        }
        k = lo;
      }
      if (!k && !fresh) {
        newPage();
        continue;
      }
      put(pg, html(k || 1));
      rest = rest.slice(k || 1);
      more = true;
      if (!rest.length) return;
      newPage();
    }
  }

  function layout(pn) {
    root.textContent = '';
    pages = [];
    newPage();
    put(cur(), coverTop());
    flow(contents(pn));
    units.forEach((u) => {
      newPage();
      put(cur(), conceptPage(u, pn));
      const zoom = fit(cur().lastElementChild);
      if (u.qs.length) {
        if (zoom < 1) newPage();
        flow(quiz(u, pn), true);
      }
    });
    [
      ['Answer key', 'เฉลยและคำอธิบาย', `Answers and Thai explanations for all ${nQ} questions, grouped by the concept quiz they belong to.`, answerKey],
      ['Concept blanks', 'เฉลยช่องว่างใน concept', `The ${nB} numbered blanks on the concept pages, concept by concept.`, blanks],
      ['Concepts in Thai', 'อธิบาย concept เป็นภาษาไทย', `The key points and Thai explanation of each of the ${nC} concept pages, in the same order.`, thai],
    ].forEach(([chip, h1, lede, sections]) => {
      newPage();
      put(cur(), partTitle(chip, h1, lede));
      sections(pn).forEach((f) => flow(f));
    });
  }

  /* Where each marked part landed: concept k-<id>, quiz z-<id>, section start s-<sec>, answer key a-, blanks b-, Thai x-. */
  const marks = () => {
    const out = {};
    root.querySelectorAll('[data-mark]').forEach((el) => {
      const n = pages.indexOf(el.closest('.pg')) + 1;
      el.dataset.mark.split(' ').forEach((k) => (out[k] ??= n));
    });
    return out;
  };
  const loaded = () =>
    document.fonts.ready.then(() => Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((done) => (i.onload = i.onerror = done)))));

  /* Lay out, read the page numbers, print them into the references, and repeat until the numbers stop moving. */
  async function run() {
    let known = {}, settled = false;
    for (let pass = 0; pass < 3 && !settled; pass++) {
      layout((k) => String(known[k] ?? '00'));
      await loaded();
      const next = marks();
      settled = JSON.stringify(next) === JSON.stringify(known);
      known = next;
    }
    /* Measured last, with the fonts and images in: a page whose content still does not fit is marked. */
    pages.forEach((pg) => pg.toggleAttribute('data-overflow', !fits(pg)));
    document.documentElement.toggleAttribute('data-unsettled', !settled);
    document.documentElement.setAttribute('data-fitted', '1');
  }
  run();
})();
