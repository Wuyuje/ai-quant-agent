// ═══════════════════════════════════════════════
// 城境 · 声音与人物对话系统
//   环境音：风声/鸟鸣/远处车流
//   事件音：车辆驶过/摩托/喇叭/脚步声/进店铃
//   人物对话：头顶气泡文字（中文方言味）
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

// ─────────────────────────────────────────────
// 1. 程序化音效（WebAudio，无外部素材）
// ─────────────────────────────────────────────
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = false;
    this.ambientNodes = [];
    this.volume = 0.55;
  }

  // 必须在用户交互后初始化（浏览器策略）
  async init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.enabled = true;
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return true;
    } catch (e) {
      console.warn('[Sound] 初始化失败', e);
      return false;
    }
  }

  // 通用噪声缓冲（用于风声/引擎/人群）
  _noiseBuffer(duration = 2) {
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr * duration, sr);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;   // 布朗噪声，更自然
      d[i] = last * 3.2;
    }
    return buf;
  }

  // 环境音：风 + 远处车流底噪 + 偶尔鸟鸣
  startAmbient() {
    if (!this.enabled || this.ambientNodes.length) return;
    const ctx = this.ctx;

    // 风声（低通滤波的布朗噪声）
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this._noiseBuffer(4);
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 420;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.055;
    windSrc.connect(windFilter).connect(windGain).connect(this.master);
    windSrc.start();
    // 风强缓慢起伏
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.03;
    lfo.connect(lfoGain).connect(windGain.gain);
    lfo.start();

    // 远处城市底噪（高频滚降）
    const citySrc = ctx.createBufferSource();
    citySrc.buffer = this._noiseBuffer(4);
    citySrc.loop = true;
    const cityFilter = ctx.createBiquadFilter();
    cityFilter.type = 'bandpass';
    cityFilter.frequency.value = 260;
    cityFilter.Q.value = 0.6;
    const cityGain = ctx.createGain();
    cityGain.gain.value = 0.028;
    citySrc.connect(cityFilter).connect(cityGain).connect(this.master);
    citySrc.start();

    this.ambientNodes.push(windSrc, lfo, citySrc);
    this._scheduleBirds();
  }

  // 偶尔一声鸟鸣（西南山城清晨/傍晚）
  _scheduleBirds() {
    if (!this.enabled) return;
    this._birdTimer = setTimeout(() => {
      this.birdChirp();
      this._scheduleBirds();
    }, 4000 + Math.random() * 9000);
  }

  birdChirp() {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const t0 = ctx.currentTime + i * (0.09 + Math.random() * 0.05);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const base = 1800 + Math.random() * 900;
      osc.frequency.setValueAtTime(base, t0);
      osc.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.35), t0 + 0.05);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.035, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
      osc.connect(g).connect(this.master);
      osc.start(t0);
      osc.stop(t0 + 0.1);
    }
  }

  // 车辆驶过（基于距离和速度的多普勒感）
  carPass(distance = 30) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const vol = Math.max(0.012, Math.min(0.09, 1.2 / Math.max(distance, 6)));
    const t0 = ctx.currentTime;

    // 引擎：锯齿 + 低通
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const baseF = 62 + Math.random() * 30;
    osc.frequency.setValueAtTime(baseF * 1.25, t0);
    osc.frequency.exponentialRampToValueAtTime(baseF, t0 + 0.35);
    osc.frequency.exponentialRampToValueAtTime(baseF * 1.2, t0 + 0.9);

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(700, t0);
    filt.frequency.exponentialRampToValueAtTime(240, t0 + 0.9);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.12);
    g.gain.setValueAtTime(vol, t0 + 0.45);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.1);

    osc.connect(filt).connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + 1.2);
  }

  // 摩托车（高亢突突声）
  motoPass(distance = 30) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const vol = Math.max(0.01, Math.min(0.07, 1.0 / Math.max(distance, 6)));
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(120 + Math.random() * 40, t0);
    osc.frequency.exponentialRampToValueAtTime(88, t0 + 0.6);
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 420;
    filt.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.7);
    osc.connect(filt).connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + 0.8);
  }

  // 汽车喇叭（滴滴）
  horn(distance = 30) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const vol = Math.max(0.015, Math.min(0.1, 1.6 / Math.max(distance, 8)));
    const t0 = ctx.currentTime;
    [0, 0.22].forEach((offset) => {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = 415;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0 + offset);
      g.gain.linearRampToValueAtTime(vol, t0 + offset + 0.02);
      g.gain.setValueAtTime(vol, t0 + offset + 0.1);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + offset + 0.16);
      osc.connect(g).connect(this.master);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.18);
    });
  }

  // 脚步声
  footstep() {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.12);
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + 0.1);
  }

  // 进店铃声（便利店门铃：叮-咚）
  shopBell() {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const st = t0 + i * 0.13;
      osc.frequency.value = f;
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.06, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.42);
      osc.connect(g).connect(this.master);
      osc.start(st);
      osc.stop(st + 0.45);
    });
  }

  // 收银成功（叮，上行三音）
  purchase() {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    [660, 880, 1100].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const st = t0 + i * 0.075;
      osc.frequency.value = f;
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.055, st + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.26);
      osc.connect(g).connect(this.master);
      osc.start(st);
      osc.stop(st + 0.28);
    });
  }

  // 市场吆喝（人群嘈杂声，靠近集市时）
  crowdMurmur(duration = 3) {
    if (!this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer(duration);
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 400 + Math.random() * 500;
      filt.Q.value = 2.2;
      const g = ctx.createGain();
      const st = t0 + i * 0.25;
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.012, st + 0.3);
      g.gain.setValueAtTime(0.012, st + duration * 0.6);
      g.gain.exponentialRampToValueAtTime(0.001, st + duration);
      src.connect(filt).connect(g).connect(this.master);
      src.start(st);
      src.stop(st + duration);
    }
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  setNight(isNight) {
    // 夜里鸟少、车少（通过外部调度控制）
    this.isNight = isNight;
  }

  dispose() {
    if (this._birdTimer) clearTimeout(this._birdTimer);
    this.ambientNodes.forEach((n) => { try { n.stop(); } catch (e) {} });
    this.ambientNodes = [];
    if (this.ctx) this.ctx.close();
  }
}

// ─────────────────────────────────────────────
// 2. 人物对话气泡（3D 世界里的中文对白）
// ─────────────────────────────────────────────
const DIALOGUES = {
  greeting: [
    '吃了吗？', '早啊！', '今天天气不错', '赶集去啊？', '走，喝碗米线',
    '你家娃考得怎么样', '最近生意好不好', '这条路修好了好走多了',
  ],
  market: [
    '这个便宜点嘛', '老板，称两斤', '新鲜的！今早才摘的',
    '一块五一斤，不讲价', '来来来，尝一口', '这个怎么卖的？',
  ],
  street: [
    '让一让，让一让', '师傅，停一下', '今天的菜贵了',
    '晚上去广场跳舞不', '听说要修路了', '楼上那家新开的味道不错',
  ],
  work: [
    '今天的活干完了没', '这个还得再搬两趟', '老板说中午加餐',
    '月底结工钱', '这活路累得很',
  ],
  shop: [
    '欢迎光临！', '要买点啥子？', '这个有货', '满一百送鸡蛋',
    '最近搞活动，便宜点给你',
  ],
  night: [
    '这么晚还没睡', '夜宵走起', '明天还要早起', '今天月亮好圆',
  ],
  weather: [
    '要下雨了', '这太阳晒得很', '风好大', '冷得很，多穿点',
  ],
};

const BUBBLE_CACHE = new Map();
function makeBubbleTexture(text, type = 'normal') {
  const key = type + '|' + text;
  if (BUBBLE_CACHE.has(key)) return BUBBLE_CACHE.get(key);

  const PAD = 22;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  const font = '600 44px "Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif';
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  cv.width = Math.ceil(tw + PAD * 2);
  cv.height = 96;

  const c = cv.getContext('2d');
  // 气泡底色
  const bg = type === 'shop' ? '#fdf6e3' : type === 'market' ? '#fff4d8' : '#ffffff';
  const border = type === 'shop' ? '#c99a4a' : type === 'market' ? '#c9a54a' : '#b8b8b0';
  c.fillStyle = bg;
  c.strokeStyle = border;
  c.lineWidth = 3;
  const r = 18;
  const W = cv.width, H = 84;
  // 圆角矩形 + 下方小三角
  c.beginPath();
  c.moveTo(r, 3);
  c.lineTo(W - r, 3);
  c.quadraticCurveTo(W - 3, 3, W - 3, r);
  c.lineTo(W - 3, H - r);
  c.quadraticCurveTo(W - 3, H - 3, W - r, H - 3);
  c.lineTo(W / 2 + 12, H - 3);
  c.lineTo(W / 2, H + 9);         // 小尾巴
  c.lineTo(W / 2 - 12, H - 3);
  c.lineTo(r, H - 3);
  c.quadraticCurveTo(3, H - 3, 3, H - r);
  c.lineTo(3, r);
  c.quadraticCurveTo(3, 3, r, 3);
  c.closePath();
  c.fill();
  c.stroke();

  // 文字
  c.fillStyle = '#22252a';
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, W / 2, 44);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const ratio = cv.width / cv.height;
  BUBBLE_CACHE.set(key, { tex, ratio });
  return { tex, ratio };
}

export class DialogueSystem {
  constructor(scene, camera, options = {}) {
    this.scene = scene;
    this.camera = camera;
    this.bubbles = [];
    this.maxBubbles = options.maxBubbles ?? 8;
    this.cooldown = 0;
    this.enabled = true;
  }

  // 在某个 3D 位置气泡显示一句话
  show(text, worldPos, type = 'normal', duration = 3.2) {
    if (!this.enabled) return;
    if (this.bubbles.length >= this.maxBubbles) {
      // 移除最老的
      const old = this.bubbles.shift();
      this.scene.remove(old.sprite);
      if (old.sprite.material.map) old.sprite.material.map.dispose?.();
      old.sprite.material.dispose();
    }

    const { tex, ratio } = makeBubbleTexture(text, type);
    const mat = new THREE.SpriteMaterial({
      map: tex, transparent: true, depthTest: true, depthWrite: false,
      sizeAttenuation: true,
    });
    const sprite = new THREE.Sprite(mat);
    const h = 1.6;
    sprite.scale.set(h * ratio, h, 1);
    sprite.position.copy(worldPos);
    sprite.position.y += 2.5;
    sprite.renderOrder = 10;
    this.scene.add(sprite);

    this.bubbles.push({
      sprite,
      life: duration,
      maxLife: duration,
      baseY: sprite.position.y,
    });
  }

  update(dt) {
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.sprite);
        if (b.sprite.material.map) b.sprite.material.map = null;
        b.sprite.material.dispose();
        this.bubbles.splice(i, 1);
        continue;
      }
      const t = b.life / b.maxLife;
      // 淡入淡出 + 轻微上升
      b.sprite.material.opacity = Math.min(1, t * 3) * Math.min(1, (1 - t) * 6 + 0.4);
      b.sprite.position.y = b.baseY + (1 - t) * 0.55;
    }
  }

  randomPhrase(kind = 'street') {
    const arr = DIALOGUES[kind] || DIALOGUES.street;
    return arr[Math.floor(Math.random() * arr.length)];
  }
}

// ─────────────────────────────────────────────
// 3. 调度器：让行人/店铺/车辆定期说话
// ─────────────────────────────────────────────
export class StreetLifeAudio {
  constructor(streetLife, sound, dialogue, options = {}) {
    this.sl = streetLife;
    this.sound = sound;
    this.dialogue = dialogue;
    this.playerPos = options.playerPos;   // Vector3 引用
    this.talkTimer = 0;
    this.carTimer = 0;
    this.hornTimer = 0;
    this.hour = 9;
    this.night = false;
  }

  update(dt, hour, playerPos) {
    this.hour = hour;
    this.night = hour < 6.5 || hour > 19;
    if (!this.sl) return;

    // ── 行人对白（每 ~2.5 秒随机一个附近行人的气泡）──
    this.talkTimer -= dt;
    if (this.talkTimer <= 0) {
      this.talkTimer = 1.8 + Math.random() * 2.6;
      this._maybePedTalk(playerPos);
    }

    // ── 车辆驶过音效（按玩家附近车辆触发）──
    this.carTimer -= dt;
    if (this.carTimer <= 0) {
      this.carTimer = 2.2 + Math.random() * 4.5;
      this._maybeCarSound(playerPos);
    }

    // ── 偶尔喇叭 ──
    this.hornTimer -= dt;
    if (this.hornTimer <= 0) {
      this.hornTimer = 12 + Math.random() * 25;
      this._maybeHorn(playerPos);
    }
  }

  _maybePedTalk(playerPos) {
    if (!this.sl.peds.length || !this.dialogue) return;
    // 找一个距离玩家 8~45m 的行人
    const cands = [];
    for (const p of this.sl.peds) {
      const d = Math.hypot(p.obj.position.x - playerPos.x, p.obj.position.z - playerPos.z);
      if (d > 8 && d < 45) cands.push({ p, d });
    }
    if (!cands.length) return;
    const { p } = cands[Math.floor(Math.random() * cands.length)];

    // 选择话题
    let kind = 'street';
    if (this.night) kind = Math.random() < 0.5 ? 'night' : 'street';
    else if (Math.random() < 0.3) kind = 'greeting';
    else if (Math.random() < 0.2) kind = 'weather';

    const text = this.dialogue.randomPhrase(kind);
    this.dialogue.show(text, p.obj.position.clone(), 'normal', 2.8 + Math.random() * 1.4);
  }

  _maybeCarSound(playerPos) {
    if (!this.sound.enabled || !this.sl.vehicles.length) return;
    let best = null, bd = 1e9;
    for (const v of this.sl.vehicles) {
      const d = Math.hypot(v.obj.position.x - playerPos.x, v.obj.position.z - playerPos.z);
      if (d < bd) { bd = d; best = v; }
    }
    if (!best || bd > 70) return;
    const isMoto = best.obj.userData.len < 2.2;
    if (isMoto) this.sound.motoPass(bd);
    else this.sound.carPass(bd);
  }

  _maybeHorn(playerPos) {
    if (!this.sound.enabled) return;
    // 找一个附近的车
    for (const v of this.sl.vehicles) {
      const d = Math.hypot(v.obj.position.x - playerPos.x, v.obj.position.z - playerPos.z);
      if (d < 40 && v.obj.userData.len > 3) {
        this.sound.horn(d);
        return;
      }
    }
  }
}

// ─────────────────────────────────────────────
// 4. 店铺吆喝（玩家靠近店铺时）
// ─────────────────────────────────────────────
export class ShopCaller {
  constructor(shops, dialogue, sound) {
    this.shops = shops;
    this.dialogue = dialogue;
    this.sound = sound;
    this.lastShop = null;
    this.timer = 0;
  }

  update(dt, playerPos) {
    this.timer -= dt;
    if (this.timer > 0) return;

    // 找 12m 内最近的店铺
    let nearest = null, nd = 1e9;
    for (const s of this.shops) {
      const d = Math.hypot(s.pos.x - playerPos.x, s.pos.z - playerPos.z);
      if (d < nd) { nd = d; nearest = s; }
    }
    if (!nearest || nd > 12) { this.lastShop = null; return; }

    // 换店 或 每 8 秒吆喝一次
    if (this.lastShop !== nearest) {
      this.lastShop = nearest;
      this.timer = 1.2;
      const phrase = this.dialogue.randomPhrase('shop');
      this.dialogue.show(phrase, nearest.pos.clone(), 'shop', 3.4);
      return;
    }
    this.timer = 8 + Math.random() * 6;
    const phrase = this.dialogue.randomPhrase('shop');
    this.dialogue.show(phrase, nearest.pos.clone(), 'shop', 3.2);
  }
}
