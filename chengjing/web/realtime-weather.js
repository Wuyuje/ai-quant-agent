// ═══════════════════════════════════════════════
// 城境 · 真实时间与天气系统
//   时间：按 Asia/Shanghai 真实时区，天色跟随真实日出日落
//   天气：Open-Meteo 免费 API，按镇雄真实经纬度
//   效果：光照强度/色温、雾、雨雪粒子、雨声、地面湿度
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

const rnd = (a, b) => a + Math.random() * (b - a);

// WMO 天气代码 → 中文描述
export const WMO_CODES = {
  0: { text: '晴', icon: 'sun' },
  1: { text: '晴间多云', icon: 'sun-cloud' },
  2: { text: '多云', icon: 'cloud' },
  3: { text: '阴', icon: 'cloud' },
  45: { text: '雾', icon: 'fog' },
  48: { text: '雾凇', icon: 'fog' },
  51: { text: '小毛毛雨', icon: 'drizzle' },
  53: { text: '毛毛雨', icon: 'drizzle' },
  55: { text: '大毛毛雨', icon: 'drizzle' },
  56: { text: '冻毛毛雨', icon: 'drizzle' },
  57: { text: '强冻毛毛雨', icon: 'drizzle' },
  61: { text: '小雨', icon: 'rain' },
  63: { text: '中雨', icon: 'rain' },
  65: { text: '大雨', icon: 'rain' },
  66: { text: '冻雨', icon: 'rain' },
  67: { text: '强冻雨', icon: 'rain' },
  71: { text: '小雪', icon: 'snow' },
  73: { text: '中雪', icon: 'snow' },
  75: { text: '大雪', icon: 'snow' },
  77: { text: '米雪', icon: 'snow' },
  80: { text: '阵雨', icon: 'rain' },
  81: { text: '强阵雨', icon: 'rain' },
  82: { text: '暴雨', icon: 'rain' },
  85: { text: '阵雪', icon: 'snow' },
  86: { text: '强阵雪', icon: 'snow' },
  95: { text: '雷阵雨', icon: 'thunder' },
  96: { text: '雷阵雨伴冰雹', icon: 'thunder' },
  99: { text: '强雷雨伴冰雹', icon: 'thunder' },
};

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export class RealTimeWeather {
  constructor(opts = {}) {
    this.lat = opts.lat ?? 27.4340;
    this.lon = opts.lon ?? 104.8678;
    this.scene = opts.scene;
    this.sun = opts.sun;
    this.hemi = opts.hemi;
    this.skyUniforms = opts.getSkyUniforms ? opts.getSkyUniforms : () => null;
    this.sound = opts.sound;

    // 当前状态
    this.weather = {
      code: 0, text: '晴', temp: 15, feelsLike: 15, humidity: 60,
      wind: 5, cloud: 0, precip: 0, isDay: 1, loaded: false,
    };
    this.sunTimes = { sunrise: '07:00', sunset: '18:30' };
    this.now = new Date();
    this.lastFetch = 0;
    this.fetchInterval = 10 * 60 * 1000;   // 10 分钟刷新一次

    // 派生效果
    this.lightFactor = 1;      // 光照强度系数 0.15~1.15
    this.rainIntensity = 0;    // 0~1
    this.snowIntensity = 0;
    this.fogFar = 1500;

    // 粒子系统
    this.rainSystem = null;
    this.snowSystem = null;
    this._initParticles();

    // 天气历史（用于"今天比昨天冷"这类提示）
    this.yesterdayTemp = null;
  }

  // ── 拉取真实天气 ──
  async fetch() {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${this.lat}&longitude=${this.lon}`
      + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,'
      + 'weather_code,cloud_cover,wind_speed_10m'
      + '&daily=sunrise,sunset&timezone=Asia%2FShanghai&forecast_days=1';
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const d = await res.json();
      const c = d.current || {};
      this.weather = {
        code: c.weather_code ?? 0,
        text: (WMO_CODES[c.weather_code] || { text: '未知' }).text,
        temp: c.temperature_2m ?? 15,
        feelsLike: c.apparent_temperature ?? 15,
        humidity: c.relative_humidity_2m ?? 60,
        wind: c.wind_speed_10m ?? 5,
        cloud: c.cloud_cover ?? 0,
        precip: c.precipitation ?? 0,
        isDay: c.is_day ?? 1,
        loaded: true,
      };
      if (d.daily && d.daily.sunrise && d.daily.sunset) {
        this.sunTimes = {
          sunrise: (d.daily.sunrise[0] || '').slice(11, 16) || '07:00',
          sunset: (d.daily.sunset[0] || '').slice(11, 16) || '18:30',
        };
      }
      this.lastFetch = Date.now();
      this._applyWeatherEffects();
      console.log('[Weather] 真实天气已同步：', this.weather.text, this.weather.temp + '°C',
        `日出${this.sunTimes.sunrise} 日落${this.sunTimes.sunset}`);
      return this.weather;
    } catch (e) {
      console.warn('[Weather] 拉取失败，使用默认天气', e.message);
      return null;
    }
  }

  _applyWeatherEffects() {
    const w = this.weather;
    // 雨/雪强度
    const code = w.code;
    let rain = 0, snow = 0;
    if (code >= 51 && code <= 67) rain = 0.35;
    if (code >= 80 && code <= 82) rain = 0.7;
    if (code >= 95) rain = 0.9;
    if (code >= 71 && code <= 77) snow = 0.5;
    if (code >= 85 && code <= 86) snow = 0.8;
    this.rainIntensity = rain;
    this.snowIntensity = snow;
    if (this.rainSystem) this.rainSystem.visible = rain > 0;
    if (this.snowSystem) this.snowSystem.visible = snow > 0;
  }

  // ── 粒子：雨 ──
  _initParticles() {
    if (!this.scene) return;
    // 雨
    const RAIN_N = 2600;
    const rg = new THREE.BufferGeometry();
    const rpos = new Float32Array(RAIN_N * 3);
    const rvel = new Float32Array(RAIN_N);
    for (let i = 0; i < RAIN_N; i++) {
      rpos[i * 3] = rnd(-120, 120);
      rpos[i * 3 + 1] = rnd(0, 90);
      rpos[i * 3 + 2] = rnd(-120, 120);
      rvel[i] = rnd(38, 58);
    }
    rg.setAttribute('position', new THREE.BufferAttribute(rpos, 3));
    const rm = new THREE.PointsMaterial({
      color: 0xaecfe0, size: 0.42, transparent: true, opacity: 0.55,
      sizeAttenuation: true, depthWrite: false,
    });
    this.rainSystem = new THREE.Points(rg, rm);
    this.rainSystem.frustumCulled = false;
    this.rainSystem.visible = false;
    this.rainVel = rvel;
    this.scene.add(this.rainSystem);

    // 雪
    const SNOW_N = 1400;
    const sg = new THREE.BufferGeometry();
    const spos = new Float32Array(SNOW_N * 3);
    for (let i = 0; i < SNOW_N; i++) {
      spos[i * 3] = rnd(-110, 110);
      spos[i * 3 + 1] = rnd(0, 80);
      spos[i * 3 + 2] = rnd(-110, 110);
    }
    sg.setAttribute('position', new THREE.BufferAttribute(spos, 3));
    const sm = new THREE.PointsMaterial({
      color: 0xffffff, size: 0.7, transparent: true, opacity: 0.85,
      sizeAttenuation: true, depthWrite: false,
    });
    this.snowSystem = new THREE.Points(sg, sm);
    this.snowSystem.frustumCulled = false;
    this.snowSystem.visible = false;
    this.scene.add(this.snowSystem);
  }

  // ── 真实时间 ──
  // 用 Asia/Shanghai 时区拿到当前小时（小数）
  realHour() {
    const fmt = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const parts = fmt.formatToParts(new Date());
    const h = +(parts.find((p) => p.type === 'hour')?.value || 12);
    const m = +(parts.find((p) => p.type === 'minute')?.value || 0);
    return h + m / 60;
  }

  dateInfo() {
    const fmt = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const parts = fmt.formatToParts(new Date());
    const g = (t) => parts.find((p) => p.type === t)?.value || '';
    const wd = g('weekday');
    const wdIdx = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'].indexOf(wd);
    return {
      year: +g('year'), month: +g('month'), day: +g('day'),
      weekday: wdIdx >= 0 ? wdIdx : new Date().getDay(),
      weekdayText: WEEKDAYS[wdIdx >= 0 ? wdIdx : new Date().getDay()],
      hour: g('hour'), minute: g('minute'),
      isWeekend: wdIdx === 0 || wdIdx === 6,
    };
  }

  _parseTime(str) {
    const [h, m] = (str || '07:00').split(':').map(Number);
    return h + m / 60;
  }

  // ── 计算当前时刻的光照参数（跟随真实日出日落）──
  computeLighting() {
    const h = this.realHour();
    const sunrise = this._parseTime(this.sunTimes.sunrise);
    const sunset = this._parseTime(this.sunTimes.sunset);
    const noon = (sunrise + sunset) / 2;
    const dayLen = sunset - sunrise;

    let sunInt, hemiInt, fogC, skyTop, skyMid, skyBot, lightF;

    if (h < sunrise - 0.6 || h > sunset + 0.6) {
      // 深夜
      sunInt = 0.06; hemiInt = 0.2;
      fogC = 0x16222a; skyTop = 0x070d13; skyMid = 0x16222a; skyBot = 0x22303a;
      lightF = 0.15;
    } else if (h < sunrise + 1.2) {
      // 日出
      const t = Math.max(0, (h - (sunrise - 0.6)) / 1.8);
      sunInt = 0.06 + t * 1.5; hemiInt = 0.2 + t * 0.85;
      fogC = lerpHex(0x1e2b33, 0xc9a983, t);
      skyTop = lerpHex(0x101a22, 0x5a7a8f, t);
      skyMid = lerpHex(0x1e2b33, 0xc9b39a, t);
      skyBot = lerpHex(0x2a3a42, 0xe8c49a, t);
      lightF = 0.15 + t * 0.7;
    } else if (h < noon) {
      // 上午
      const t = (h - (sunrise + 1.2)) / Math.max(0.5, (noon - sunrise - 1.2));
      sunInt = 1.56 + t * 0.5; hemiInt = 1.05 + t * 0.3;
      fogC = 0xc0cdc9; skyTop = 0x5a7a8f; skyMid = 0xc0cdc9; skyBot = 0xe8dcc6;
      lightF = 0.85 + t * 0.25;
    } else if (h < sunset - 1.4) {
      // 下午
      sunInt = 2.06; hemiInt = 1.35;
      fogC = 0xc0cdc9; skyTop = 0x5a7a8f; skyMid = 0xc0cdc9; skyBot = 0xe8dcc6;
      lightF = 1.1;
    } else if (h < sunset + 0.6) {
      // 黄昏
      const t = (h - (sunset - 1.4)) / 2.0;
      sunInt = 2.06 - t * 1.85; hemiInt = 1.35 - t * 0.9;
      fogC = lerpHex(0xc0cdc9, 0xc08a62, t);
      skyTop = lerpHex(0x5a7a8f, 0x3a4a58, t);
      skyMid = lerpHex(0xc0cdc9, 0xb8875e, t);
      skyBot = lerpHex(0xe8dcc6, 0xd08a4a, t);
      lightF = 1.1 - t * 0.75;
    } else {
      sunInt = 0.06; hemiInt = 0.2;
      fogC = 0x16222a; skyTop = 0x070d13; skyMid = 0x16222a; skyBot = 0x22303a;
      lightF = 0.15;
    }

    // 天气修正：阴天/雨天显著压暗
    const cloudF = 1 - Math.min(0.62, (this.weather.cloud / 100) * 0.62);
    const rainF = 1 - this.rainIntensity * 0.35;
    const snowF = 1 - this.snowIntensity * 0.2;
    sunInt *= cloudF * rainF * snowF;
    hemiInt *= (0.72 + (1 - this.weather.cloud / 100) * 0.28) * rainF;

    // 雨雪雾天：雾更近，颜色更灰
    let fogNear = 420, fogFar = 1500;
    if (this.rainIntensity > 0) { fogNear = 180; fogFar = 780; }
    if (this.snowIntensity > 0) { fogNear = 140; fogFar = 640; }
    if (this.weather.code === 45 || this.weather.code === 48) { fogNear = 60; fogFar = 340; }

    return { h, sunInt, hemiInt, fogC, skyTop, skyMid, skyBot, lightF, fogNear, fogFar };
  }

  // ── 每帧更新 ──
  update(dt, playerPos) {
    // 定时刷新天气
    if (Date.now() - this.lastFetch > this.fetchInterval) {
      this.lastFetch = Date.now();
      this.fetch();
    }

    const L = this.computeLighting();
    this.lightFactor = L.lightF;

    // 平滑过渡光照
    if (this.sun) {
      this.sun.intensity += (L.sunInt - this.sun.intensity) * Math.min(1, dt * 2.2);
    }
    if (this.hemi) {
      this.hemi.intensity += (L.hemiInt - this.hemi.intensity) * Math.min(1, dt * 2.2);
    }
    if (this.scene && this.scene.fog) {
      const tgt = new THREE.Color(L.fogC);
      this.scene.fog.color.lerp(tgt, Math.min(1, dt * 1.4));
      this.scene.fog.near += (L.fogNear - this.scene.fog.near) * Math.min(1, dt * 1.4);
      this.scene.fog.far += (L.fogFar - this.scene.fog.far) * Math.min(1, dt * 1.4);
      if (this.scene.background) this.scene.background.lerp(tgt, Math.min(1, dt * 1.4));
    }
    const su = this.skyUniforms && this.skyUniforms();
    if (su) {
      su.top.value.lerp(new THREE.Color(L.skyTop), Math.min(1, dt * 1.4));
      su.mid.value.lerp(new THREE.Color(L.skyMid), Math.min(1, dt * 1.4));
      su.bot.value.lerp(new THREE.Color(L.skyBot), Math.min(1, dt * 1.4));
    }

    // 雨雪粒子跟随玩家
    const px = playerPos ? playerPos.x : 0;
    const pz = playerPos ? playerPos.z : 0;
    this._updateRain(dt, px, pz);
    this._updateSnow(dt, px, pz);
  }

  _updateRain(dt, px, pz) {
    if (!this.rainSystem || !this.rainSystem.visible) return;
    const pos = this.rainSystem.geometry.attributes.position;
    const arr = pos.array;
    const n = pos.count;
    const speed = 1 + this.rainIntensity * 0.6;
    for (let i = 0; i < n; i++) {
      arr[i * 3 + 1] -= this.rainVel[i] * dt * speed;
      if (arr[i * 3 + 1] < 0) {
        arr[i * 3 + 1] = 85 + rnd(0, 10);
        arr[i * 3] = rnd(-120, 120);
        arr[i * 3 + 2] = rnd(-120, 120);
      }
    }
    pos.needsUpdate = true;
    this.rainSystem.position.set(px, 0, pz);
  }

  _updateSnow(dt, px, pz) {
    if (!this.snowSystem || !this.snowSystem.visible) return;
    const pos = this.snowSystem.geometry.attributes.position;
    const arr = pos.array;
    const n = pos.count;
    const t = performance.now() / 1000;
    for (let i = 0; i < n; i++) {
      arr[i * 3 + 1] -= 2.6 * dt;
      arr[i * 3] += Math.sin(t * 0.8 + i) * 0.32 * dt;
      if (arr[i * 3 + 1] < 0) {
        arr[i * 3 + 1] = 75 + rnd(0, 8);
        arr[i * 3] = rnd(-110, 110);
        arr[i * 3 + 2] = rnd(-110, 110);
      }
    }
    pos.needsUpdate = true;
    this.snowSystem.position.set(px, 0, pz);
  }

  // 供 UI 显示
  snapshot() {
    const d = this.dateInfo();
    return {
      ...this.weather,
      ...this.sunTimes,
      date: d,
      clock: `${d.hour}:${d.minute}`,
      isNight: this.realHour() < this._parseTime(this.sunTimes.sunrise)
            || this.realHour() > this._parseTime(this.sunTimes.sunset),
    };
  }
}

const _c1 = new THREE.Color(), _c2 = new THREE.Color();
function lerpHex(a, b, t) {
  _c1.setHex(a); _c2.setHex(b);
  _c1.lerp(_c2, Math.max(0, Math.min(1, t)));
  return _c1.getHex();
}
