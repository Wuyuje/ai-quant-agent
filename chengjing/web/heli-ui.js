// ═══════════════════════════════════════════════
// 城境 · 直升机观光 UI
// ═══════════════════════════════════════════════
import { TOURS, TOUR_STATE } from './helicopter.js';

const $ = (s) => document.querySelector(s);

const ICONS = {
  city: 'M3 21h18M5 21V9l7-6 7 6v12M9 21v-6h6v6',
  mountain: 'M3 20l6-12 4 7 3-5 5 10z',
  river: 'M3 8c3 0 3 2 6 2s3-2 6-2 3 2 6 2M3 14c3 0 3 2 6 2s3-2 6-2 3 2 6 2M3 20c3 0 3 2 6 2s3-2 6-2 3 2 6 2',
  night: 'M20 14a8 8 0 1 1-8-10 6 6 0 0 0 8 10z',
};

function svg(d, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}

export class HeliUI {
  constructor(opts = {}) {
    this.heli = opts.heli;
    this.onToast = opts.onToast || (() => {});
    this.onPay = opts.onPay || (() => {});
    this._build();
    this.heli.onState = (state, tour, progress) => this._renderState(state, tour, progress);
    this.heli.onNote = (note) => this._showNote(note);
    this.heli.onFinish = (tour) => this._onFinish(tour);
  }

  _build() {
    const d = document.createElement('div');
    d.className = 'heli-panel';
    d.id = 'heli-panel';
    d.hidden = true;
    d.innerHTML = `
      <header class="heli-head">
        <div>
          <b>直升机观光</b>
          <span id="heli-sub">选一条航线，从空中看镇雄</span>
        </div>
        <button class="heli-close" id="heli-close">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      </header>
      <div class="heli-body" id="heli-body"></div>
    `;
    document.body.appendChild(d);

    $('#heli-close').addEventListener('click', () => {
      if (this.heli.state === TOUR_STATE.FLYING) {
        if (!confirm('观光还没结束，确定要中止吗？')) return;
        this.heli.cancel();
      }
      this.close();
    });
  }

  open() {
    $('#heli-panel').hidden = false;
    this._renderList();
  }

  close() {
    $('#heli-panel').hidden = true;
    const note = document.getElementById('heli-note');
    if (note) note.remove();
  }

  // 航线列表
  _renderList() {
    const h = new Date().getHours();
    const isNight = h >= 18 || h < 6;
    $('#heli-sub').textContent = '选一条航线，从空中看镇雄';

    const list = Object.values(TOURS).map((t) => {
      const disabled = t.onlyNight && !isNight;
      return `
        <button class="heli-tour ${disabled ? 'disabled' : ''}" data-tour="${t.key}" ${disabled ? 'disabled' : ''}>
          <div class="heli-tour-icon">${svg(ICONS[t.icon] || ICONS.city, 22)}</div>
          <div class="heli-tour-main">
            <b>${t.name}</b>
            <span>${t.desc}</span>
            <span class="heli-tour-dur">约 ${Math.round(t.duration / 60 * 10) / 10} 分钟${disabled ? ' · 仅夜间' : ''}</span>
          </div>
          <div class="heli-tour-price">
            <b>¥${t.price}</b>
            <span>每人</span>
          </div>
        </button>
      `;
    }).join('');

    $('#heli-body').innerHTML = `
      <div class="heli-list">${list}</div>
      <p class="heli-note">全程在高空俯瞰，沿途有景点讲解</p>
    `;

    document.querySelectorAll('.heli-tour:not(.disabled)').forEach((b) => {
      b.addEventListener('click', () => this._startTour(b.dataset.tour));
    });
  }

  _startTour(key) {
    const res = this.heli.start(key);
    if (!res.ok) {
      this.onToast(res.error, 'warn');
      return;
    }
    this.onPay(res.tour.price, res.tour);
    this._renderFlying(res.tour);
  }

  // 飞行中界面
  _renderFlying(tour) {
    $('#heli-sub').textContent = tour.name + ' · 飞行中';
    $('#heli-body').innerHTML = `
      <div class="heli-flying">
        <div class="heli-progress">
          <div class="heli-progress-bar"><i id="heli-bar" style="width:0%"></i></div>
          <span id="heli-pct">0%</span>
        </div>
        <div class="heli-actions">
          <button class="heli-btn" id="heli-abort">中止观光</button>
        </div>
      </div>
    `;
    $('#heli-abort').addEventListener('click', () => {
      this.heli.cancel();
      this._renderList();
    });
  }

  _renderState(state, tour, progress) {
    if (state === TOUR_STATE.FLYING && progress != null) {
      const bar = document.getElementById('heli-bar');
      const pct = document.getElementById('heli-pct');
      if (bar) bar.style.width = Math.round(progress * 100) + '%';
      if (pct) pct.textContent = Math.round(progress * 100) + '%';
    }
    if (state === TOUR_STATE.BOARDING && tour) {
      this._renderFlying(tour);
    }
  }

  _showNote(text) {
    let el = document.getElementById('heli-note');
    if (!el) {
      el = document.createElement('div');
      el.id = 'heli-note';
      el.className = 'heli-note-toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 4200);
  }

  _onFinish(tour) {
    this.onToast('观光结束，共 ' + tour.name + ' · ¥' + tour.price);
    this._renderList();
    setTimeout(() => this.close(), 1200);
  }
}
