/* Laurelshield motion and interaction layer. Plain JavaScript, no dependencies.
   Kinetic headlines, drifting statement lines, click-to-view pricing, pointer glow and zoom-toward-pointer.
   Respects prefers-reduced-motion. Uses addEventListener only, so it works under the site's CSP. */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  /* ================================================================
     1. Click-to-view pricing
     ================================================================ */
  function openGate(pg) {
    var val = pg.querySelector('.pg-val'), btn = pg.querySelector('.pg-btn');
    if (!val || !val.hidden) { return; }
    val.hidden = false; btn.hidden = true; btn.setAttribute('aria-expanded', 'true'); pg.classList.add('is-open');
    var hide = pg.querySelector('.pg-hide');
    if (!hide) {
      hide = document.createElement('button');
      hide.type = 'button'; hide.className = 'pg-hide'; hide.setAttribute('aria-label', 'Hide pricing'); hide.textContent = 'Hide';
      pg.appendChild(hide);
    } else { hide.hidden = false; }
  }
  function closeGate(pg) {
    var val = pg.querySelector('.pg-val'), btn = pg.querySelector('.pg-btn'), hide = pg.querySelector('.pg-hide');
    if (val) { val.hidden = true; }
    if (btn) { btn.hidden = false; btn.setAttribute('aria-expanded', 'false'); btn.focus(); }
    if (hide) { hide.hidden = true; }
    pg.classList.remove('is-open');
  }
  function setAllLabel(btn, open) {
    var label = btn.querySelector('span');
    if (label) { label.textContent = open ? 'Hide all pricing' : 'Reveal all pricing'; }
    btn.setAttribute('aria-pressed', open ? 'true' : 'false');
  }
  function toggleAll(btn) {
    var scope = btn.closest('section') || document;
    var open = btn.getAttribute('aria-pressed') !== 'true';
    $$('[data-pg]', scope).forEach(function (pg) { if (open) { openGate(pg); } else if (pg.classList.contains('is-open')) { var v = pg.querySelector('.pg-val'), b = pg.querySelector('.pg-btn'), h = pg.querySelector('.pg-hide'); v.hidden = true; b.hidden = false; b.setAttribute('aria-expanded', 'false'); if (h) { h.hidden = true; } pg.classList.remove('is-open'); } });
    $$('[data-pg-all]', scope).forEach(function (b) { setAllLabel(b, open); });
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    var btn = t.closest && t.closest('.pg-btn');
    if (btn) {
      if (btn.hasAttribute('data-pg-all')) { toggleAll(btn); return; }
      var pg = btn.closest('[data-pg]');
      if (pg) { e.preventDefault(); openGate(pg); }
      return;
    }
    var hide = t.closest && t.closest('.pg-hide');
    if (hide) { closeGate(hide.closest('[data-pg]')); return; }
    var link = t.closest && t.closest('[data-reveal-all]');
    if (link) {
      var sec = document.getElementById(link.getAttribute('data-reveal-all'));
      if (sec) { $$('[data-pg]', sec).forEach(openGate); $$('[data-pg-all]', sec).forEach(function (b) { setAllLabel(b, true); }); }
    }
  });

  /* ================================================================
     2. Kinetic headlines
     ================================================================ */
  function splitWords(el) {
    if (el.getAttribute('data-split') === '1') { return; }
    el.setAttribute('data-split', '1');
    // The split words are hidden from screen readers, so the heading keeps its full text as its name.
    var heading = el.closest('h1, h2, h3, h4');
    if (heading && !heading.hasAttribute('aria-label') && !el.closest('[aria-hidden="true"]')) {
      heading.setAttribute('aria-label', heading.textContent.replace(/\s+/g, ' ').trim());
    }
    var idx = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (child) {
        if (child.nodeType === 3) {
          var frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) { return; }
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            var w = document.createElement('span'); w.className = 'w'; w.setAttribute('aria-hidden', 'true');
            var wi = document.createElement('span'); wi.className = 'wi'; wi.style.setProperty('--i', String(idx++)); wi.textContent = part;
            w.appendChild(wi); frag.appendChild(w);
          });
          node.replaceChild(frag, child);
        } else if (child.nodeType === 1 && !child.matches('br, .sr-only, .w')) { walk(child); }
      });
    })(el);
    el.classList.add('js-split');
  }

  var splitTargets = [
    '.hero-headline > span[aria-hidden="true"]', '.fp-h', '.stmt-line', '.story-head h2', '.feat-body h3', '.swarm-inner h3',
    '.ofr-banner h2', '.contact-info h2', '.hero.hero-ph h1', '.section-head h2'
  ].join(',');
  if (!reduce && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { threshold: 0.3, rootMargin: '0px 0px -8% 0px' });
    $$(splitTargets).forEach(function (el) {
      splitWords(el);
      // headings already on screen at load (the hero) play straight away
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.9) { window.setTimeout(function () { el.classList.add('is-in'); }, 250); } else { io.observe(el); }
    });
  }

  /* ================================================================
     3. Statement lines drift sideways as you scroll
     ================================================================ */
  var drifters = $$('[data-drift]');
  var ticking = false;
  function drift() {
    ticking = false;
    var vh = window.innerHeight;
    drifters.forEach(function (el) {
      var host = el.closest('section') || el.parentElement; var r = host.getBoundingClientRect();
      if (r.bottom < -100 || r.top > vh + 100) { return; }
      var d = ((r.top + r.height / 2) - vh / 2) / vh; // -1 .. 1 across the viewport
      d = Math.max(-1.2, Math.min(1.2, d));
      el.style.setProperty('--dx', (parseFloat(el.getAttribute('data-drift')) * d * 70).toFixed(1) + 'px');
    });
  }
  if (!reduce && drifters.length) {
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; window.requestAnimationFrame(drift); } }, { passive: true });
    window.addEventListener('resize', drift);
    drift();
  }

  /* ================================================================
     4. Pointer glow on cards and zoom toward the pointer on photographs
     ================================================================ */
  if (finePointer && !reduce) {
    $$('.asm-card, .card, .solution-card, .model, .off-card, .region, .ofr-tile').forEach(function (el) {
      var g = document.createElement('span'); g.className = 'spot-glow'; g.setAttribute('aria-hidden', 'true');
      el.insertBefore(g, el.firstChild); el.classList.add('has-glow');
    });
    var raf = 0, last = null;
    document.addEventListener('pointermove', function (e) { last = e; if (!raf) { raf = window.requestAnimationFrame(apply); } }, { passive: true });
    var photoHosts = '.ph-card, .card-ph, .off-img, .feat, .band, .swarm, .fp-ph, .ofr-banner, .stmt-ph, .cta-ph';
    function apply() {
      raf = 0; if (!last) { return; }
      var t = last.target;
      var card = t.closest && t.closest('.has-glow');
      if (card) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (last.clientX - r.left).toFixed(0) + 'px'); card.style.setProperty('--my', (last.clientY - r.top).toFixed(0) + 'px');
      }
      var host = t.closest && t.closest(photoHosts);
      if (host) {
        var hr = host.getBoundingClientRect();
        host.style.setProperty('--origin', (((last.clientX - hr.left) / hr.width) * 100).toFixed(0) + '% ' + (((last.clientY - hr.top) / hr.height) * 100).toFixed(0) + '%');
      }
    }
  }
})();
