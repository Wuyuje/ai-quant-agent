// ═══════════════════════════════════════════════
// 城境 · 收集 + 成长系统（借鉴动物森友会 / 星露谷）
//   ① 每日任务：有目标，有奖励
//   ② 收集图鉴：逛店、吃过的菜、见过的地标
//   ③ 等级成长：经验、解锁
//   ④ 街坊关系：经常去的店会认识你
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

// ── 等级配置 ──
export const LEVELS = [
  { lv: 1, exp: 0, title: '外来人', desc: '刚到镇雄' },
  { lv: 2, exp: 40, title: '街坊', desc: '开始认路' },
  { lv: 3, exp: 120, title: '熟客', desc: '店家记得你' },
  { lv: 4, exp: 280, title: '本地人', desc: '哪条巷子都熟' },
  { lv: 5, exp: 600, title: '老镇雄', desc: '能给人指路' },
  { lv: 6, exp: 1200, title: '城里人', desc: '人人都认识你' },
];

// ── 每日任务池 ──
const DAILY_TASKS = [
  { id: 'visit3', name: '逛三家店', desc: '今天走进 3 家不同的店', target: 3, exp: 40, reward: 15 },
  { id: 'eat1', name: '吃一顿饭', desc: '在餐馆买一份吃的', target: 1, exp: 30, reward: 12 },
  { id: 'ride1', name: '坐一次车', desc: '打车或坐摩的', target: 1, exp: 20, reward: 5 },
  { id: 'landmark2', name: '看看地标', desc: '走到 2 个地标附近', target: 2, exp: 35, reward: 12 },
  { id: 'buy5', name: '买点东西', desc: '今天买满 5 件商品', target: 5, exp: 30, reward: 12 },
  { id: 'tour1', name: '空中看看', desc: '坐一次直升机观光', target: 1, exp: 40, reward: 15 },
  { id: 'photo3', name: '走走看看', desc: '走过 3 条不同的街', target: 3, exp: 20, reward: 5 },
];

// ─────────────────────────────────────────────
export class ProgressSystem {
  constructor(opts = {}) {
    this.onExp = opts.onExp || (() => {});
    this.onLevelUp = opts.onLevelUp || (() => {});
    this.onTaskUpdate = opts.onTaskUpdate || (() => {});
    this.onCollect = opts.onCollect || (() => {});

    this.data = this._load();
    this.ensureDaily();
  }

  _load() {
    try {
      const raw = localStorage.getItem('cr_progress_v1');
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return {
      exp: 0,
      level: 1,
      visitedShops: {},     // { shopId: 次数 }
      visitedRoads: {},     // { roadName: true }
      visitedLandmarks: {}, // { name: true }
      eatenDishes: {},      // { dishName: true }
      totalOrders: 0,
      totalRides: 0,
      totalTours: 0,
      daily: null,          // { date, tasks: [{id,done}], claimed }
      coins: 1000,
    };
  }

  _save() {
    try { localStorage.setItem('cr_progress_v1', JSON.stringify(this.data)); } catch (e) {}
  }

  // 每日任务重置
  ensureDaily() {
    const today = new Date().toISOString().slice(0, 10);
    if (!this.data.daily || this.data.daily.date !== today) {
      // 随机抽 3 个任务
      const pool = DAILY_TASKS.slice().sort(() => Math.random() - 0.5);
      this.data.daily = {
        date: today,
        tasks: pool.slice(0, 3).map((t) => ({
          id: t.id, name: t.name, desc: t.desc,
          target: t.target, exp: t.exp, reward: t.reward,
          progress: 0, done: false, claimed: false,
        })),
        allDone: false,
      };
      this._save();
      this.onTaskUpdate(this.data.daily);
    }
    return this.data.daily;
  }

  // ── 事件上报 ──
  reportVisitShop(shop) {
    this.data.visitedShops[shop.id] = (this.data.visitedShops[shop.id] || 0) + 1;
    this._bump('visit3', 1);
    // 首次到店有经验
    if (this.data.visitedShops[shop.id] === 1) {
      this._addExp(12, `第一次到「${shop.name}」`);
      this.onCollect('shop', shop.name);
    }
    this._save();
  }

  reportVisitRoad(roadName) {
    if (!roadName) return;
    if (!this.data.visitedRoads[roadName]) {
      this.data.visitedRoads[roadName] = true;
      this._bump('photo3', 1);
      this._addExp(8);
      this._save();
    }
  }

  reportVisitLandmark(name) {
    if (!name) return;
    if (!this.data.visitedLandmarks[name]) {
      this.data.visitedLandmarks[name] = true;
      this._bump('landmark2', 1);
      this._addExp(20, `到了${name}`);
      this.onCollect('landmark', name);
      this._save();
    }
  }

  reportEat(dishName) {
    this.data.eatenDishes[dishName] = (this.data.eatenDishes[dishName] || 0) + 1;
    this._bump('eat1', 1);
    if (this.data.eatenDishes[dishName] === 1) {
      this._addExp(15, `第一次吃「${dishName}」`);
      this.onCollect('dish', dishName);
    }
    this._save();
  }

  reportRide() {
    this.data.totalRides++;
    this._bump('ride1', 1);
    this._addExp(12);
    this._save();
  }

  reportTour() {
    this.data.totalTours++;
    this._bump('tour1', 1);
    this._addExp(30);
    this._save();
  }

  reportOrder(count = 1) {
    this.data.totalOrders += count;
    this._bump('buy5', count);
    this._save();
  }

  // ── 内部 ──
  _bump(taskId, amount) {
    const d = this.data.daily;
    if (!d) return;
    const t = d.tasks.find((x) => x.id === taskId);
    if (!t || t.done) return;
    t.progress = Math.min(t.target, t.progress + amount);
    if (t.progress >= t.target) {
      t.done = true;
    }
    if (d.tasks.every((x) => x.done)) d.allDone = true;
    this._save();
    this.onTaskUpdate(d);
  }

  claimTask(taskId) {
    const d = this.data.daily;
    const t = d.tasks.find((x) => x.id === taskId);
    if (!t || !t.done || t.claimed) return null;
    t.claimed = true;
    this._addExp(t.exp, `完成任务：${t.name}`);
    this.data.coins += t.reward;
    this._save();
    this.onTaskUpdate(d);
    return { exp: t.exp, coins: t.reward };
  }

  _addExp(amount, reason) {
    this.data.exp += amount;
    const before = this.data.level;
    // 重算等级
    let lv = 1;
    for (const L of LEVELS) {
      if (this.data.exp >= L.exp) lv = L.lv;
    }
    this.data.level = lv;
    this._save();
    this.onExp(amount, reason, this.data.exp);
    if (lv > before) {
      const L = LEVELS.find((x) => x.lv === lv);
      this.onLevelUp(lv, L);
    }
  }

  // ── 查询 ──
  levelInfo() {
    const cur = LEVELS.find((L) => L.lv === this.data.level) || LEVELS[0];
    const next = LEVELS.find((L) => L.lv === this.data.level + 1);
    const curExp = cur.exp;
    const nextExp = next ? next.exp : cur.exp;
    const progress = next
      ? Math.min(1, (this.data.exp - curExp) / (nextExp - curExp))
      : 1;
    return {
      level: cur.lv,
      title: cur.title,
      exp: this.data.exp,
      nextExp: next ? next.exp : null,
      progress,
    };
  }

  collectionStats() {
    return {
      shops: Object.keys(this.data.visitedShops).length,
      roads: Object.keys(this.data.visitedRoads).length,
      landmarks: Object.keys(this.data.visitedLandmarks).length,
      dishes: Object.keys(this.data.eatenDishes).length,
      orders: this.data.totalOrders,
      rides: this.data.totalRides,
      tours: this.data.totalTours,
    };
  }

  dailyTasks() {
    return this.ensureDaily();
  }
}
