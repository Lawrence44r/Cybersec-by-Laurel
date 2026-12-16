/* Laurelshield photography effects. Plain JavaScript, no dependencies.
   Respects prefers-reduced-motion and only runs pointer effects on fine pointers. */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  function $(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  document.documentElement.classList.add('ph-armed');

  /* ---- 1. Image load state: fade each photograph in once it has decoded ---- */
  var imgs = $('.ph img, .fp-bg img, .hero-photo img, .cta-bg img, .stmt-bg img, .ofr-bg img, .hero-slide img');
  imgs.forEach(function (img) {
    function done() { img.classList.add('is-loaded'); }
    if (img.complete && img.naturalWidth) { done(); }
    else { img.addEventListener('load', done); img.addEventListener('error', done); }
  });
  // safety net: never leave a photograph invisible if an event is missed
  window.setTimeout(function () { imgs.forEach(function (i) { i.classList.add('is-loaded'); }); }, 6000);

  /* ---- 2. Scroll progress bar ---- */
  var bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);

  /* ---- 3. Parallax + progress, one rAF-throttled scroll handler ---- */
  var par = $('[data-speed]');
  var heroSlides = document.querySelector('.hero-slides');
  var ticking = false;
  function update() {
    ticking = false;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var vh = window.innerHeight;
    var max = document.documentElement.scrollHeight - vh;
    bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, y / max) : 0).toFixed(4) + ')';
    if (reduce) { return; }
    par.forEach(function (el) {
      var host = el.parentElement;
      var r = host.getBoundingClientRect();
      if (r.bottom < -240 || r.top > vh + 240) { return; }
      var speed = parseFloat(el.getAttribute('data-speed')) || 0.08;
      var d = (r.top + r.height / 2) - vh / 2;
      var lim = Math.max(0, (el.offsetHeight - host.offsetHeight) / 2 - 1);
      var py = Math.max(-lim, Math.min(lim, -d * speed));
      el.style.setProperty('--py', py.toFixed(1) + 'px');
    });
    if (heroSlides && y < vh * 1.3) { heroSlides.style.setProperty('--hy', (y * 0.14).toFixed(1) + 'px'); }
  }
  function onScroll() { if (!ticking) { ticking = true; window.requestAnimationFrame(update); } }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();

  /* ---- 4. Hero: crossfading photographs linked to the offering tiles ---- */
  var slides = $('.hero-slide');
  if (slides.length) {
    var tiles = $('.ofr-tile[data-slide]');
    var dots = $('.hero-slide-label i');
    var hero = document.getElementById('hero');
    var cur = 0, paused = false, timer = null, heroVisible = true;

    // load the later slides only after the page itself has finished loading
    function loadRest() {
      slides.forEach(function (s) {
        var im = s.querySelector('img[data-srcset]');
        if (im) { im.srcset = im.getAttribute('data-srcset'); im.removeAttribute('data-srcset'); }
      });
    }
    if (document.readyState === 'complete') { window.setTimeout(loadRest, 800); }
    else { window.addEventListener('load', function () { window.setTimeout(loadRest, 800); }); }

    function show(i) {
      cur = i;
      slides.forEach(function (s, k) { s.classList.toggle('is-active', k === i); });
      tiles.forEach(function (t) { t.classList.toggle('is-lit', parseInt(t.getAttribute('data-slide'), 10) === i); });
      dots.forEach(function (d, k) { d.classList.toggle('on', k === i); });
    }
    function next() { if (!paused && heroVisible && !document.hidden) { show((cur + 1) % slides.length); } }
    function start() { if (!reduce && !timer) { timer = window.setInterval(next, 7000); } }

    tiles.forEach(function (t) {
      var idx = parseInt(t.getAttribute('data-slide'), 10);
      t.addEventListener('mouseenter', function () { paused = true; show(idx); });
      t.addEventListener('mouseleave', function () { paused = false; });
      t.addEventListener('focusin', function () { paused = true; show(idx); });
      t.addEventListener('focusout', function () { paused = false; });
    });
    if (hero && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { heroVisible = es[0].isIntersecting; }, { threshold: 0.05 }).observe(hero);
    }
    show(0);
    start();

    // pointer spotlight
    if (hero && finePointer && !reduce) {
      var raf = 0, px = 50, py = 30;
      hero.addEventListener('pointermove', function (e) {
        var r = hero.getBoundingClientRect();
        px = ((e.clientX - r.left) / r.width) * 100; py = ((e.clientY - r.top) / r.height) * 100;
        if (!raf) { raf = window.requestAnimationFrame(function () { raf = 0; hero.style.setProperty('--mx', px.toFixed(1) + '%'); hero.style.setProperty('--my', py.toFixed(1) + '%'); }); }
      });
    }
  }

  /* ---- 5. 3D tilt on photo cards (mouse only) ---- */
  if (finePointer && !reduce) {
    $('.ph-tilt').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        el.classList.add('is-tilting');
        el.style.setProperty('--ry', (x * 7).toFixed(2) + 'deg');
        el.style.setProperty('--rx', (-y * 7).toFixed(2) + 'deg');
      });
      el.addEventListener('pointerleave', function () {
        el.classList.remove('is-tilting');
        el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg');
      });
    });
  }

  /* ---- 6. Count-up numbers ---- */
  var counters = $('[data-count]');
  if (counters.length && 'IntersectionObserver' in window && !reduce) {
    var cio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) { return; }
        cio.unobserve(e.target);
        var el = e.target, end = parseInt(el.getAttribute('data-count'), 10), t0 = null;
        function step(t) {
          if (t0 === null) { t0 = t; }
          var p = Math.min(1, (t - t0) / 1100);
          el.textContent = String(Math.round(end * (1 - Math.pow(1 - p, 3))));
          if (p < 1) { window.requestAnimationFrame(step); }
        }
        el.textContent = '0';
        window.requestAnimationFrame(step);
      });
    }, { threshold: 0.6 });
    counters.forEach(function (c) { cio.observe(c); });
  }

  /* ---- 7. Reveal fallback for pages that do not run their own observer ---- */
  var rev = $('.reveal:not(.revealed)');
  if (rev.length) {
    if ('IntersectionObserver' in window) {
      var rio = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('revealed'); rio.unobserve(e.target); } });
      }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
      rev.forEach(function (el) { rio.observe(el); });
    } else { rev.forEach(function (el) { el.classList.add('revealed'); }); }
  }
})();
