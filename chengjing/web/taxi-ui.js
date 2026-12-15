// ═══════════════════════════════════════════════
// 城境 · 打车界面
//   叫车面板 → 司机接单 → 行程追踪 → 付款
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';
import { TAXI_TYPES, RIDE_STATE, RIDE_STATE_LABEL, calcFare } from './taxi-system.js';

const $ = (s) => document.querySelector(s);
const fmt = (n) => Number(n || 0).toFixed(2).replace(/\.00$/, '');

function svgIcon(d, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}

const ICONS = {
  car: 'M5 17h14M6 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 17v-5l2-5h14l2 5v5',
  trike: 'M4 17h10M5 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 17h5v-6l-3-4H6',
  moto: 'M5 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0M9 17h6M12 12l-2-5h5',
  pin: 'M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  star: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
};

export class TaxiUI {
  constructor(opts = {}) {
    this.taxi = opts.taxi;
    this.getPlayerPos = opts.getPlayerPos;
    this.getAddress = opts.getAddress;
    this.onToast = opts.onToast || (() => {});
    this.onPay = opts.onPay || (() => {});
    this.panel = null;
    this.rideTimer = null;
    this._build();
  }

  _build() {
    const d = document.createElement('div');
    d.className = 'taxi-panel';
    d.id = 'taxi-panel';
    d.hidden = true;
    d.innerHTML = `
      <header class="taxi-head">
        <div class="taxi-title">
          <b>打车 · 镇雄</b>
          <span id="taxi-sub">选择车型叫车</span>
        </div>
        <button class="taxi-close" id="taxi-close">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      </header>

      <div class="taxi-body" id="taxi-body"></div>
    `;
    document.body.appendChild(d);
    this.panel = d;

    $('#taxi-close').addEventListener('click', () => this.close());
    d.addEventListener('click', (e) => {
      if (e.target === d) this.close();
    });
  }

  open() {
    this.panel.hidden = false;
    this._renderCall();
  }

  close() {
    this.panel.hidden = true;
    this._stopRideTimer();
  }

  // ── 叫车界面 ──
  _renderCall() {
    const from = this.getPlayerPos();
    const addr = this.getAddress();
    // 目的地：默认给几个候选（镇雄常见地点）
    const destinations = this._getDestinations();

    const types = Object.values(TAXI_TYPES);

    $('#taxi-sub').textContent = '选择车型叫车';
    $('#taxi-body').innerHTML = `
      <div class="tx-loc">
        <div class="tx-loc-row">
          <span class="tx-dot start"></span>
          <div class="tx-loc-text">
            <b>${addr.label}</b>
            <span>${addr.detail}</span>
          </div>
        </div>
        <div class="tx-loc-line"></div>
        <div class="tx-loc-row">
          <span class="tx-dot end"></span>
          <div class="tx-loc-text">
            <select id="tx-dest">
              ${destinations.map((d, i) => `<option value="${d.x},${d.z}">${d.name}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="tx-types" id="tx-types">
        ${types.map((t, i) => `
          <button class="tx-type ${i === 0 ? 'active' : ''}" data-type="${t.key}">
            <div class="tx-type-icon">${svgIcon(ICONS[t.icon], 22)}</div>
            <div class="tx-type-main">
              <b>${t.name}</b>
              <span>${t.desc}</span>
            </div>
            <div class="tx-type-price">
              <b id="tx-fare-${t.key}">--</b>
              <span id="tx-eta-${t.key}">--</span>
            </div>
          </button>
        `).join('')}
      </div>

      <div class="tx-foot">
        <div class="tx-total">
          <span>预计车费</span>
          <b id="tx-total-fare">--</b>
        </div>
        <button class="tx-call" id="tx-call-btn">呼叫车辆</button>
      </div>
    `;

    // 计算各车型费用
    const toPos = new THREE.Vector3();
    let selectedType = 'taxi';
    const updateFares = () => {
      const sel = $('#tx-dest');
      const [x, z] = sel.value.split(',').map(Number);
      toPos.set(x, 0, z);
      const distKm = Math.hypot(x - from.x, z - from.z) / 1000;

      types.forEach((t) => {
        const fare = calcFare(t.key, distKm);
        const eta = Math.max(1, Math.round(distKm * 60 / t.speedKmh));
        const fEl = document.getElementById('tx-fare-' + t.key);
        const eEl = document.getElementById('tx-eta-' + t.key);
        if (fEl) fEl.textContent = '¥' + fmt(fare);
        if (eEl) eEl.textContent = eta + ' 分钟';
      });

      const t = TAXI_TYPES[selectedType];
      const fare = calcFare(selectedType, distKm);
      $('#tx-total-fare').textContent = '¥' + fmt(fare);
    };

    const sel = $('#tx-dest');
    if (sel) sel.addEventListener('change', updateFares);

    document.querySelectorAll('.tx-type').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('.tx-type').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        selectedType = b.dataset.type;
        updateFares();
      });
    });

    updateFares();

    const callBtn = $('#tx-call-btn');
    if (callBtn) {
      callBtn.addEventListener('click', async () => {
        const s = $('#tx-dest');
        const [x, z] = s.value.split(',').map(Number);
        const dest = new THREE.Vector3(x, 0, z);
        callBtn.disabled = true;
        callBtn.textContent = '呼叫中…';

        const res = this.taxi.call(selectedType, from, dest, {
          isNight: this._isNight(),
          isRain: this._isRain(),
        });
        if (!res.ok) {
          this.onToast(res.error, 'warn');
          callBtn.disabled = false;
          callBtn.textContent = '呼叫车辆';
          return;
        }
        this._renderRide();
      });
    }
  }

  _getDestinations() {
    // 优先用城市地标，加几个常见地点
    return [
      { name: '镇雄县人民医院', x: 250, z: -300 },
      { name: '镇雄一中', x: -300, z: -420 },
      { name: '乌峰山公园', x: -480, z: -550 },
      { name: '镇雄客运站', x: 420, z: 420 },
      { name: '县政府', x: 60, z: -80 },
      { name: '中山路商业街', x: 0, z: 60 },
      { name: '南大街', x: 200, z: 60 },
      { name: '以勒大道', x: -300, z: 320 },
    ];
  }

  _isNight() {
    const h = new Date().getHours();
    return h >= 22 || h < 6;
  }
  _isRain() {
    const w = window.__CR && window.__CR.rtWeather;
    if (!w) return false;
    const c = w.weather.code;
    return (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
  }

  // ── 行程界面 ──
  _renderRide() {
    const ride = this.taxi.ride;
    if (!ride) return;
    const state = this.taxi.state;

    const stateInfo = {
      calling: { text: '正在寻找附近司机…', cls: 'wait' },
      assigned: { text: `司机正在赶来 · 约 ${ride.etaMin} 分钟`, cls: 'ing' },
      arrived: { text: '司机已到达，请上车', cls: 'done' },
      boarding: { text: '正在上车…', cls: 'ing' },
      in_trip: { text: '行程中', cls: 'ing' },
      arrived_dest: { text: '已到达目的地', cls: 'done' },
      paid: { text: '行程完成', cls: 'done' },
    }[state] || { text: RIDE_STATE_LABEL[state], cls: '' };

    $('#taxi-sub').textContent = stateInfo.text;
    $('#taxi-body').innerHTML = `
      <div class="tx-status ${stateInfo.cls}">
        <div class="tx-status-dot"></div>
        <b>${stateInfo.text}</b>
      </div>

      <div class="tx-driver">
        <div class="tx-driver-avatar">${ride.driver.name.slice(0, 1)}</div>
        <div class="tx-driver-info">
          <b>${ride.driver.name}</b>
          <span>${ride.driver.plate} · ${ride.typeName}</span>
          <span class="tx-rating">★ ${ride.driver.rating}</span>
        </div>
        <div class="tx-driver-fare">
          <b>¥${fmt(ride.fare)}</b>
          <span>${ride.distanceKm} km</span>
        </div>
      </div>

      <div class="tx-route">
        <div class="tx-route-row">
          <span class="tx-dot start"></span>
          <span>${this.getAddress().label}</span>
        </div>
        <div class="tx-route-row">
          <span class="tx-dot end"></span>
          <span>目的地</span>
        </div>
      </div>

      <div class="tx-actions" id="tx-actions"></div>
    `;

    this._renderActions(state, ride);
    this._startRideTimer();
  }

  _renderActions(state, ride) {
    const box = $('#tx-actions');
    if (!box) return;

    if (state === 'calling') {
      box.innerHTML = `<button class="tx-btn ghost" id="tx-cancel">取消叫车</button>`;
      $('#tx-cancel').addEventListener('click', () => this._cancel());
    } else if (state === 'assigned') {
      box.innerHTML = `
        <button class="tx-btn primary" id="tx-wait">继续等待</button>
        <button class="tx-btn ghost" id="tx-cancel">取消</button>
      `;
      $('#tx-cancel').addEventListener('click', () => this._cancel());
    } else if (state === 'arrived') {
      box.innerHTML = `<button class="tx-btn primary" id="tx-board">上车</button>`;
      $('#tx-board').addEventListener('click', () => {
        this.taxi.board();
        this._renderRide();
      });
    } else if (state === 'in_trip') {
      box.innerHTML = `<div class="tx-tip">行程进行中，请系好安全带</div>`;
    } else if (state === 'arrived_dest') {
      box.innerHTML = `
        <div class="tx-pay-tip">车费 <b>¥${fmt(ride.fare)}</b></div>
        <button class="tx-btn primary" id="tx-pay">付款给司机</button>
      `;
      $('#tx-pay').addEventListener('click', () => {
        const res = this.taxi.pay();
        if (res.ok) {
          this.onPay(res.fare, ride);
          this._renderRide();
        }
      });
    } else if (state === 'paid') {
      box.innerHTML = `<div class="tx-tip done">行程完成，感谢乘坐</div>`;
    }
  }

  _cancel() {
    const res = this.taxi.cancel();
    if (res.ok) {
      this.onToast('已取消叫车');
      this.close();
    } else {
      this.onToast(res.error, 'warn');
    }
  }

  _startRideTimer() {
    this._stopRideTimer();
    this.rideTimer = setInterval(() => {
      if (!this.taxi.ride) {
        this._stopRideTimer();
        return;
      }
      // 状态变化时重绘
      const state = this.taxi.state;
      if (this._lastState !== state) {
        this._lastState = state;
        this._renderRide();
      }
      // 行程中更新计时
      if (state === 'in_trip' && this.taxi.ride.tripStart) {
        const sec = Math.floor((Date.now() - this.taxi.ride.tripStart) / 1000);
        const mm = String(Math.floor(sec / 60)).padStart(2, '0');
        const ss = String(sec % 60).padStart(2, '0');
        const sub = $('#taxi-sub');
        if (sub) sub.textContent = `行程中 · ${mm}:${ss}`;
      }
    }, 500);
  }

  _stopRideTimer() {
    if (this.rideTimer) {
      clearInterval(this.rideTimer);
      this.rideTimer = null;
    }
  }
}
