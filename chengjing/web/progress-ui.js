// ═══════════════════════════════════════════════
// 城境 · 进度面板（等级 / 任务 / 收集）
// ═══════════════════════════════════════════════
const $ = (s) => document.querySelector(s);

export class ProgressUI {
  constructor(opts = {}) {
    this.progress = opts.progress;
    this.onToast = opts.onToast || (() => {});
    this._build();
    this._bind();
    this.refresh();
  }

  _build() {
    // 等级卡片（右上角，常驻）
    const lv = document.createElement('div');
    lv.className = 'lv-card';
    lv.id = 'lv-card';
    lv.innerHTML = `
      <div class="lv-badge" id="lv-badge">1</div>
      <div class="lv-main">
        <div class="lv-row">
          <b id="lv-title">外来人</b>
          <span id="lv-exp">0 / 100</span>
        </div>
        <div class="lv-bar"><i id="lv-bar"></i></div>
      </div>
      <button class="lv-open" id="lv-open" title="查看任务">
        <svg viewBox="0 0 20 20" width="14" height="14"><path d="M4 10h12M10 4v12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      </button>
    `;
    document.body.appendChild(lv);

    // 面板
    const panel = document.createElement('div');
    panel.className = 'prog-panel';
    panel.id = 'prog-panel';
    panel.hidden = true;
    panel.innerHTML = `
      <header class="prog-head">
        <div>
          <b>今日目标</b>
          <span id="prog-sub">完成任务升级</span>
        </div>
        <button class="prog-close" id="prog-close">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      </header>
      <div class="prog-body">
        <div class="prog-tasks" id="prog-tasks"></div>
        <p class="prog-section">收集进度</p>
        <div class="prog-collect" id="prog-collect"></div>
      </div>
    `;
    document.body.appendChild(panel);
  }

  _bind() {
    $('#prog-close').addEventListener('click', () => { $('#prog-panel').hidden = true; });
    $('#lv-open').addEventListener('click', () => {
      $('#prog-panel').hidden = !$('#prog-panel').hidden;
      if (!$('#prog-panel').hidden) this.renderPanel();
    });
    // 进度系统回调
    if (this.progress) {
      this.progress.onTaskUpdate = () => this.renderPanel();
      this.progress.onExp = (amount, reason) => {
        this.refresh();
        if (reason) this.onToast(`+${amount} 经验 · ${reason}`);
      };
      this.progress.onLevelUp = (lv, L) => {
        this.onToast(`🎉 升级到 ${lv} 级 · ${L.title}`, 'ok');
        this._celebrate();
      };
    }
    // 每 30 秒检查每日任务重置
    setInterval(() => { this.progress.ensureDaily(); this.refresh(); }, 30000);
  }

  refresh() {
    if (!this.progress) return;
    const info = this.progress.levelInfo();
    const badge = $('#lv-badge');
    const title = $('#lv-title');
    const expEl = $('#lv-exp');
    const bar = $('#lv-bar');
    if (!badge) return;
    badge.textContent = info.level;
    title.textContent = info.title;
    expEl.textContent = info.nextExp ? `${info.exp} / ${info.nextExp}` : `${info.exp} 满级`;
    bar.style.width = (info.progress * 100).toFixed(1) + '%';
  }

  renderPanel() {
    const d = this.progress.dailyTasks();
    $('#prog-tasks').innerHTML = d.tasks.map((t) => `
      <div class="prog-task ${t.done ? 'done' : ''} ${t.claimed ? 'claimed' : ''}">
        <div class="pt-main">
          <b>${t.name}</b>
          <span>${t.desc}</span>
          <div class="pt-bar"><i style="width:${Math.min(100, t.progress / t.target * 100)}%"></i></div>
          <small>${t.progress} / ${t.target}</small>
        </div>
        <div class="pt-right">
          <span class="pt-reward">+${t.exp} 经验 · +${t.reward} 元</span>
          ${t.done && !t.claimed
            ? `<button class="pt-claim" data-task="${t.id}">领取</button>`
            : t.claimed ? '<span class="pt-claimed">已领</span>' : ''}
        </div>
      </div>
    `).join('');

    $('#prog-tasks').querySelectorAll('.pt-claim').forEach((b) => {
      b.addEventListener('click', () => {
        const r = this.progress.claimTask(b.dataset.task);
        if (r) {
          this.onToast(`领取成功：+${r.exp} 经验 · +${r.coins} 元`, 'ok');
          this.refresh();
          this.renderPanel();
        }
      });
    });

    const c = this.progress.collectionStats();
    $('#prog-collect').innerHTML = `
      <div class="pc-item"><b>${c.shops}</b><span>到过的店</span></div>
      <div class="pc-item"><b>${c.roads}</b><span>走过的街</span></div>
      <div class="pc-item"><b>${c.landmarks}</b><span>去过的地标</span></div>
      <div class="pc-item"><b>${c.dishes}</b><span>吃过的菜</span></div>
      <div class="pc-item"><b>${c.orders}</b><span>买过的单</span></div>
      <div class="pc-item"><b>${c.rides}</b><span>坐过的车</span></div>
    `;
  }

  _celebrate() {
    const el = document.createElement('div');
    el.className = 'lv-celebrate';
    el.textContent = '升级！';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2000);
  }
}
