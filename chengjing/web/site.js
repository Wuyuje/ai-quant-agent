// 城境 · 镇雄 — 落地页交互
(function () {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── 1. 区块进场 ── */
  const revealTargets = [
    '.sec-head', '.fact', '.fact-strip', '.play-card',
    '.econ-item', '.econ-warn', '.mono-step', '.event-card',
    '.closer h2', '.closer-lead', '.closer-actions', '.roadmap'
  ];
  const nodes = document.querySelectorAll(revealTargets.join(','));
  nodes.forEach(function (n) { n.classList.add('reveal'); });

  if ('IntersectionObserver' in window && !reduceMotion) {
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        const el = e.target;
        const siblings = Array.prototype.slice.call(el.parentElement.children);
        const idx = siblings.indexOf(el);
        el.style.transitionDelay = Math.min(idx, 5) * 70 + 'ms';
        el.classList.add('in');
        io.unobserve(el);
      });
    }, { threshold: 0.14, rootMargin: '0px 0px -8% 0px' });
    nodes.forEach(function (n) { io.observe(n); });
  } else {
    nodes.forEach(function (n) { n.classList.add('in'); });
  }

  /* ── 2. 数字滚动 ── */
  const numerics = [
    { sel: '.hero-meta dd', mode: 'passive' }
  ];
  // 海拔数字滚动（1,600）
  const elevEl = document.querySelectorAll('.fact-v');
  if (elevEl.length > 1 && !reduceMotion) {
    const target = elevEl[1].querySelector('span') ? elevEl[1] : null;
    const el = elevEl[1];
    const m = el.innerText.match(/([\d,]+)/);
    if (m) {
      const finalNum = parseInt(m[1].replace(/,/g, ''), 10);
      const unitHtml = el.innerHTML.replace(/^[\s\S]*?([<][^>]*>[\s\S]*)$/, '$1');
      let started = false;
      const io2 = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting || started) return;
        started = true;
        const dur = 1100, t0 = performance.now();
        (function tick(now) {
          const p = Math.min((now - t0) / dur, 1);
          const eased = 1 - Math.pow(1 - p, 3);
          const val = Math.round(finalNum * eased);
          el.innerHTML = val.toLocaleString('en-US') + unitHtml;
          if (p < 1) requestAnimationFrame(tick);
          else el.innerHTML = finalNum.toLocaleString('en-US') + unitHtml;
        })(t0);
        io2.disconnect();
      }, { threshold: 0.5 });
      io2.observe(el);
    }
  }

  /* ── 3. 导航高亮当前区块 ── */
  const sections = ['facts', 'play', 'economy', 'monopoly']
    .map(function (id) { return document.getElementById(id); })
    .filter(Boolean);
  const navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav-links a'));

  if ('IntersectionObserver' in window && sections.length) {
    const ioNav = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        const id = '#' + e.target.id;
        navLinks.forEach(function (a) {
          const on = a.getAttribute('href') === id;
          a.style.color = on ? 'var(--ink)' : '';
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(function (s) { ioNav.observe(s); });
  }

  /* ── 4. 主视觉轻微视差 ── */
  if (!reduceMotion && window.matchMedia('(min-width: 1025px)').matches) {
    const plate = document.querySelector('.plate');
    const scene = document.querySelector('.plate-scene');
    if (plate && scene) {
      let raf = null;
      window.addEventListener('mousemove', function (e) {
        if (raf) return;
        raf = requestAnimationFrame(function () {
          const cx = (e.clientX / window.innerWidth - 0.5);
          const cy = (e.clientY / window.innerHeight - 0.5);
          scene.style.transform = 'translate3d(' + (cx * -14) + 'px,' + (cy * -10) + 'px,0) scale(1.03)';
          raf = null;
        });
      }, { passive: true });
    }
  }

  /* ── 5. 事件卡轻微浮动（装饰） ── */
  if (!reduceMotion) {
    document.querySelectorAll('.event-card').forEach(function (card, i) {
      card.addEventListener('mouseenter', function () {
        card.style.transitionDelay = '0ms';
      });
    });
  }
})();
