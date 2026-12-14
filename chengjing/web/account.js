// ═══════════════════════════════════════════════
// 城境 · 账号 / 档案 / 钱包 前端
//   连接 user-server（同源 /api 或指定 base）
//   隐私：不索取、不保存私钥或助记词
// ═══════════════════════════════════════════════
const $ = (s) => document.querySelector(s);

const API_BASE = (() => {
  // API 地址：
  //   1. window.__CR_API__ 显式指定（开发调试用）
  //   2. file:// 或本地静态服务器 → 直连本机后端
  //   3. 其他 → 同源 /api（Nginx 反代到 user-server）
  if (window.__CR_API__) return window.__CR_API__;
  const h = location.hostname;
  const isLocal = h === '127.0.0.1' || h === 'localhost';
  if (isLocal) return 'http://' + h + ':' + (window.__CR_API_PORT__ || '10004');
  return '';
})();

const TOKEN_KEY = 'cr_token_v1';

export class Account {
  constructor(opts = {}) {
    this.token = localStorage.getItem(TOKEN_KEY) || null;
    this.user = null;
    this.onChange = opts.onChange || (() => {});
    this.onToast = opts.onToast || (() => {});
    this._bindUI();
  }

  // ── HTTP ──
  async api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (this.token) headers.Authorization = 'Bearer ' + this.token;
    const res = await fetch(API_BASE + path, { ...opts, headers });
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok || (data && data.ok === false)) {
      const msg = (data && data.error) || ('请求失败 (' + res.status + ')');
      throw new Error(msg);
    }
    return data;
  }

  async loadMe() {
    if (!this.token) { this.user = null; this.onChange(null); return null; }
    try {
      const d = await this.api('/api/me');
      this.user = d.user;
      this.onChange(this.user);
      return this.user;
    } catch (e) {
      // token 失效
      this.token = null;
      localStorage.removeItem(TOKEN_KEY);
      this.user = null;
      this.onChange(null);
      return null;
    }
  }

  async register(username, password, displayName) {
    const d = await this.api('/api/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    this.token = d.token;
    localStorage.setItem(TOKEN_KEY, this.token);
    this.user = d.user;
    if (displayName) await this.updateProfile({ displayName });
    this.onChange(this.user);
    return this.user;
  }

  async login(username, password) {
    const d = await this.api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    this.token = d.token;
    localStorage.setItem(TOKEN_KEY, this.token);
    this.user = d.user;
    this.onChange(this.user);
    return this.user;
  }

  async logout() {
    try { await this.api('/api/logout', { method: 'POST' }); } catch (e) {}
    this.token = null;
    localStorage.removeItem(TOKEN_KEY);
    this.user = null;
    this.onChange(null);
  }

  async updateProfile(patch) {
    const d = await this.api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    this.user = d.user;
    this.onChange(this.user);
    return this.user;
  }

  // ── 钱包绑定（两步签名，不接触私钥）──
  async bindWallet(address, signerFn) {
    // 1. 拿 nonce 和待签消息
    const { message } = await this.api('/api/wallet/nonce', {
      method: 'POST',
      body: JSON.stringify({ address }),
    });
    // 2. 由用户钱包签名（signerFn 由外部注入，如 MetaMask）
    const signature = await signerFn(message);
    // 3. 提交验证
    const d = await this.api('/api/wallet/bind', {
      method: 'POST',
      body: JSON.stringify({ address, signature }),
    });
    this.user = d.user;
    this.onChange(this.user);
    return this.user;
  }

  async unbindWallet(address) {
    const d = await this.api('/api/wallet/' + encodeURIComponent(address), { method: 'DELETE' });
    this.user = d.user;
    this.onChange(this.user);
    return this.user;
  }

  // ── UI 绑定 ──
  _bindUI() {
    // 账号按钮
    $('#btn-user').addEventListener('click', () => {
      if (this.user) this.openProfile();
      else this.openAuth();
    });

    // 登录/注册标签
    document.querySelectorAll('.auth-tab').forEach((t) => {
      t.addEventListener('click', () => {
        document.querySelectorAll('.auth-tab').forEach((x) => x.classList.remove('active'));
        t.classList.add('active');
        document.querySelectorAll('.auth-pane').forEach((p) => {
          p.hidden = p.dataset.apane !== t.dataset.atab;
        });
      });
    });

    $('#auth-close').addEventListener('click', () => this.closeAuth());
    $('#auth-modal').addEventListener('click', (e) => {
      if (e.target === $('#auth-modal')) this.closeAuth();
    });
    $('#profile-close').addEventListener('click', () => this.closeProfile());
    $('#profile-modal').addEventListener('click', (e) => {
      if (e.target === $('#profile-modal')) this.closeProfile();
    });

    // 登录
    $('#login-submit').addEventListener('click', async () => {
      const u = $('#login-user').value.trim();
      const p = $('#login-pass').value;
      const err = $('#login-err');
      err.hidden = true;
      if (!u || !p) { err.textContent = '请输入用户名和密码'; err.hidden = false; return; }
      const btn = $('#login-submit');
      btn.disabled = true; btn.textContent = '登录中…';
      try {
        await this.login(u, p);
        this.closeAuth();
        this.onToast('欢迎回来，' + (this.user.profile.displayName || this.user.username));
      } catch (e) {
        err.textContent = e.message; err.hidden = false;
      } finally {
        btn.disabled = false; btn.textContent = '登录';
      }
    });
    // 回车登录
    ['#login-user', '#login-pass'].forEach((sel) => {
      $(sel).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') $('#login-submit').click();
      });
    });

    // 注册
    $('#reg-submit').addEventListener('click', async () => {
      const u = $('#reg-user').value.trim();
      const p = $('#reg-pass').value;
      const n = $('#reg-name').value.trim();
      const err = $('#reg-err');
      err.hidden = true;
      if (!u || !p) { err.textContent = '请填写用户名和密码'; err.hidden = false; return; }
      if (p.length < 8) { err.textContent = '密码至少 8 位'; err.hidden = false; return; }
      const btn = $('#reg-submit');
      btn.disabled = true; btn.textContent = '注册中…';
      try {
        await this.register(u, p, n);
        this.closeAuth();
        this.onToast('注册成功，欢迎来到镇雄');
      } catch (e) {
        err.textContent = e.message; err.hidden = false;
      } finally {
        btn.disabled = false; btn.textContent = '注册并进入';
      }
    });

    // 退出
    $('#logout-btn').addEventListener('click', async () => {
      await this.logout();
      this.closeProfile();
      this.onToast('已退出登录');
    });

    // 性别选择
    $('#seg-gender').addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || !this.user) return;
      document.querySelectorAll('#seg-gender button').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      try { await this.updateProfile({ gender: b.dataset.v }); this.onToast('已保存'); } catch (err) { this.onToast(err.message, 'warn'); }
    });

    // 年龄段选择
    $('#seg-age').addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || !this.user) return;
      document.querySelectorAll('#seg-age button').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      try { await this.updateProfile({ ageBand: b.dataset.v }); this.onToast('已保存'); } catch (err) { this.onToast(err.message, 'warn'); }
    });

    // 钱包绑定
    $('#wallet-bind').addEventListener('click', () => this._handleBindWallet());
  }

  // ── 钱包绑定：优先用 MetaMask，否则提示 ──
  async _handleBindWallet() {
    const input = $('#wallet-addr');
    const addr = input.value.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) {
      this.onToast('请输入有效的钱包地址（0x 开头 42 位）', 'warn');
      return;
    }
    if (!window.ethereum) {
      this.onToast('未检测到浏览器钱包。请安装 MetaMask 或使用支持钱包的浏览器。', 'warn');
      return;
    }
    try {
      await window.ethereum.request({ method: 'eth_requestAccounts' });
      const provider = new window.ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const signerAddr = await signer.getAddress();
      if (signerAddr.toLowerCase() !== addr.toLowerCase()) {
        this.onToast('钱包账户与填写的地址不一致，请切换账户', 'warn');
        return;
      }
      const btn = $('#wallet-bind');
      btn.disabled = true; btn.textContent = '等待签名…';
      await this.bindWallet(addr, (msg) => signer.signMessage(msg));
      input.value = '';
      this.onToast('钱包绑定成功');
      this._renderWallets();
    } catch (e) {
      this.onToast(e.message || '绑定失败', 'warn');
    } finally {
      const btn = $('#wallet-bind');
      btn.disabled = false; btn.textContent = '验证绑定';
    }
  }

  // ── 弹层 ──
  openAuth() { $('#auth-modal').hidden = false; }
  closeAuth() { $('#auth-modal').hidden = true; $('#login-err').hidden = true; $('#reg-err').hidden = true; }

  openProfile() {
    if (!this.user) return this.openAuth();
    $('#profile-modal').hidden = false;
    this._renderProfile();
  }
  closeProfile() { $('#profile-modal').hidden = true; }

  _renderProfile() {
    const u = this.user;
    if (!u) return;
    const name = u.profile.displayName || u.username;
    $('#profile-name').textContent = name;
    $('#profile-username').textContent = '@' + u.username;
    $('#profile-avatar').textContent = name.slice(0, 1).toUpperCase();

    // 性别
    document.querySelectorAll('#seg-gender button').forEach((b) => {
      b.classList.toggle('active', b.dataset.v === u.profile.gender);
    });
    // 年龄段
    document.querySelectorAll('#seg-age button').forEach((b) => {
      b.classList.toggle('active', b.dataset.v === u.profile.ageBand);
    });

    this._renderWallets();

    // 收益
    const e = u.economy || {};
    $('#econ-grid').innerHTML = `
      <div class="econ-cell"><span>余额（元）</span><b>${(e.arkBalance || 0).toFixed(2)}</b></div>
      <div class="econ-cell"><span>待结算</span><b>${(e.pendingEarnings || 0).toFixed(2)}</b></div>
      <div class="econ-cell"><span>累计收入</span><b>${(e.totalEarned || 0).toFixed(2)}</b></div>
      <div class="econ-cell"><span>累计支出</span><b>${(e.totalSpent || 0).toFixed(2)}</b></div>
    `;
    $('#econ-hint').innerHTML = e.withdrawable
      ? '可提现至已绑定钱包。'
      : '<b>链上提现将在 P1 开放。</b>当前为游戏内记账，绑定的钱包地址已登记，届时可直接提现。';
  }

  _renderWallets() {
    const box = $('#wallet-list');
    const list = (this.user && this.user.wallets) || [];
    if (!list.length) {
      box.innerHTML = `<p class="profile-hint" style="margin:0 0 10px">还没有绑定钱包。</p>`;
      return;
    }
    box.innerHTML = list.map((w) => `
      <div class="wallet-item">
        <span class="w-addr">${w.address}</span>
        ${w.primary ? '<span class="w-tag">主钱包</span>' : ''}
        <button data-unbind="${w.address}">解绑</button>
      </div>
    `).join('');
    box.querySelectorAll('[data-unbind]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await this.unbindWallet(b.dataset.unbind);
          this.onToast('已解绑');
          this._renderWallets();
        } catch (e) { this.onToast(e.message, 'warn'); }
      });
    });
  }

  // ── 供外部调用：让玩家角色匹配档案 ──
  avatarOptions() {
    const p = (this.user && this.user.profile) || {};
    const gender = p.gender === 'female' ? 'f' : p.gender === 'male' ? 'm' : (Math.random() < 0.5 ? 'm' : 'f');
    let age = 'adult';
    if (p.ageBand === 'under18') age = 'child';
    else if (p.ageBand === '65plus') age = 'elder';
    return { gender, age };
  }

  get displayName() {
    return (this.user && (this.user.profile.displayName || this.user.username)) || '游客';
  }
}
