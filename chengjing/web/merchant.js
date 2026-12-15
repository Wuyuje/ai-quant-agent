// ═══════════════════════════════════════════════
// 城境 · 商家中心
// ═══════════════════════════════════════════════
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const API = (() => {
  if (window.__CR_API__) return window.__CR_API__;
  return '';
})();

const TOKEN_KEY = 'cr_token_v1';
let token = localStorage.getItem(TOKEN_KEY) || null;
let user = null;
let merchant = null;
let goodsList = [];
let adSlots = [];
let adPackages = [];
let myAds = [];
let selectedSlot = null;

const fmt = (n) => Number(n || 0).toFixed(2).replace(/\.00$/, '');

// ── HTTP ──
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers['X-CR-Token'] = token;
  const res = await fetch(API + path, { ...opts, headers });
  let d = null;
  try { d = await res.json(); } catch (e) {}
  if (!res.ok || (d && d.ok === false)) {
    throw new Error((d && d.error) || ('请求失败 ' + res.status));
  }
  return d;
}

function toast(msg, kind = '') {
  let el = document.getElementById('mch-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mch-toast';
    el.style.cssText = `position:fixed;left:50%;top:86px;transform:translateX(-50%);
      z-index:900;padding:11px 20px;border-radius:3px;font-size:.84rem;
      background:rgba(20,32,38,.95);color:#e8e4dc;
      box-shadow:0 16px 40px -18px rgba(0,0,0,.8);transition:opacity .3s;
      border:1px solid rgba(232,228,220,.16);`;
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.borderColor = kind === 'warn' ? 'rgba(217,86,58,.5)' : 'rgba(0,211,167,.45)';
  el.style.color = kind === 'warn' ? '#f2b797' : '#8ff3d9';
  el.style.opacity = '1';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.opacity = '0'; }, 2600);
}

// ── 登录态 ──
async function loadMe() {
  if (!token) return null;
  try {
    const d = await api('/api/me');
    user = d.user;
    $('#mch-user-name').textContent = user.profile.displayName || user.username;
    return user;
  } catch (e) {
    token = null;
    localStorage.removeItem(TOKEN_KEY);
    return null;
  }
}

async function login(username, password) {
  const d = await api('/api/login', {
    method: 'POST', body: JSON.stringify({ username, password }),
  });
  token = d.token;
  localStorage.setItem(TOKEN_KEY, token);
  user = d.user;
  return user;
}

async function register(username, password) {
  const d = await api('/api/register', {
    method: 'POST', body: JSON.stringify({ username, password }),
  });
  token = d.token;
  localStorage.setItem(TOKEN_KEY, token);
  user = d.user;
  return user;
}

// ── 路由 ──
function showPage(id) {
  $$('.mch-page').forEach((p) => { p.hidden = p.id !== 'page-' + id; });
  $$('.mch-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === id));
}

function switchTab(tab) {
  if (!merchant) {
    if (!token) { showPage('apply'); return; }
    showPage('apply');
    return;
  }
  if (merchant.status === 'pending') { showPage('pending'); return; }
  if (tab === 'overview') { renderOverview(); showPage('overview'); }
  else if (tab === 'goods') { renderGoods(); showPage('goods'); }
  else if (tab === 'ads') { renderAds(); showPage('ads'); }
  else if (tab === 'orders') { showPage('orders'); }
}

// ── 启动 ──
async function boot() {
  const u = await loadMe();

  if (!u) {
    // 未登录 → 显示入驻页（提交时会提示登录）
    showPage('apply');
    return;
  }

  // 查是否已入驻
  try {
    const d = await api('/api/merchant/me');
    merchant = d.merchant;
  } catch (e) { merchant = null; }

  if (!merchant) {
    showPage('apply');
    return;
  }

  $('#mch-user-name').textContent = (u.profile.displayName || u.username) + ' · ' + merchant.shopName;

  if (merchant.status === 'pending') {
    $('#pending-shop').textContent = merchant.shopName + ' · ' + merchant.shopTypeName;
    showPage('pending');
    return;
  }

  if (merchant.status === 'suspended') {
    showPage('pending');
    $('.mch-center h2').textContent = '店铺已暂停';
    $('#pending-shop').textContent = merchant.shopName;
    return;
  }

  await Promise.all([loadGoods(), loadAds()]);
  renderOverview();
  showPage('overview');
}

// ── 概览 ──
function renderOverview() {
  if (!merchant) return;
  $('#ov-name').textContent = merchant.shopName;
  $('#ov-meta').textContent =
    `${merchant.shopTypeName} · ${merchant.address} · 服务费 ${(merchant.commissionRate * 100)}%`;

  const s = merchant.stats || {};
  $('#ov-stats').innerHTML = `
    <div class="mch-stat"><span>累计订单</span><b>${s.orderCount || 0}</b><small>单</small></div>
    <div class="mch-stat"><span>累计销售额</span><b>${fmt(s.totalSales)}</b><small>元</small></div>
    <div class="mch-stat"><span>待结服务费</span><b>${fmt(s.pendingFee)}</b><small>元</small></div>
    <div class="mch-stat"><span>已结服务费</span><b>${fmt(s.settledFee)}</b><small>元</small></div>
  `;

  const tog = $('#ov-toggle');
  tog.classList.toggle('on', !!merchant.isOpen);
  $('#ov-open-text').textContent = merchant.isOpen ? '营业中' : '休息中';
  $('#ov-open').value = merchant.openHour ?? 8;
  $('#ov-close').value = merchant.closeHour ?? 21;
  $('#ov-announce').value = merchant.announcement || '';
  if (merchant.payInfo) {
    $('#pay-channel').value = merchant.payInfo.channel || 'wechat';
    $('#pay-name').value = merchant.payInfo.accountName || '';
  }
}

// ── 商品 ──
async function loadGoods() {
  try {
    const d = await api('/api/merchant/goods');
    goodsList = d.goods || [];
  } catch (e) { goodsList = []; }
}

function renderGoods() {
  const box = $('#goods-list');
  if (!goodsList.length) {
    box.innerHTML = `<div class="mch-card mch-center">
      <p class="mch-lead">还没有商品</p>
      <p class="mch-note">点击右上角「+ 新增商品」开始上架</p>
    </div>`;
    return;
  }
  box.innerHTML = goodsList.map((g) => `
    <div class="mch-good ${g.onSale ? '' : 'off'}">
      <div class="mch-good-main">
        <b>${esc(g.name)}</b>
        <span>${esc(g.desc || '无描述')} · 库存 ${g.stock}${esc(g.unit)}</span>
      </div>
      <div class="mch-good-price">¥${fmt(g.price)}<small>/${esc(g.unit)}</small></div>
      <div class="mch-good-actions">
        <button data-edit="${g.id}">编辑</button>
        <button data-toggle="${g.id}">${g.onSale ? '下架' : '上架'}</button>
        <button class="danger" data-del="${g.id}">删除</button>
      </div>
    </div>
  `).join('');

  box.querySelectorAll('[data-edit]').forEach((b) => {
    b.addEventListener('click', () => openGoodsModal(goodsList.find((g) => g.id === b.dataset.edit)));
  });
  box.querySelectorAll('[data-toggle]').forEach((b) => {
    b.addEventListener('click', async () => {
      const g = goodsList.find((x) => x.id === b.dataset.toggle);
      try {
        await api('/api/merchant/goods/' + g.id, {
          method: 'POST', body: JSON.stringify({ onSale: !g.onSale }),
        });
        await loadGoods();
        renderGoods();
        toast(g.onSale ? '已下架' : '已上架');
      } catch (e) { toast(e.message, 'warn'); }
    });
  });
  box.querySelectorAll('[data-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('确认删除这个商品？')) return;
      try {
        await api('/api/merchant/goods/' + b.dataset.del + '/delete', { method: 'POST' });
        await loadGoods();
        renderGoods();
        toast('已删除');
      } catch (e) { toast(e.message, 'warn'); }
    });
  });
}

let editingGoods = null;
function openGoodsModal(g) {
  editingGoods = g || null;
  $('#gm-title').textContent = g ? '编辑商品' : '新增商品';
  $('#gm-name').value = g ? g.name : '';
  $('#gm-price').value = g ? g.price : '';
  $('#gm-unit').value = g ? g.unit : '份';
  $('#gm-stock').value = g ? g.stock : 10;
  $('#gm-desc').value = g ? g.desc : '';
  $('#gm-err').hidden = true;
  $('#goods-modal').hidden = false;
}

// ── 广告位 ──
async function loadAds() {
  try {
    const [slots, pkgs] = await Promise.all([
      api('/api/ads/slots'),
      api('/api/ads/packages'),
    ]);
    adSlots = slots.slots || [];
    adPackages = pkgs.packages || [];
  } catch (e) {
    adSlots = [];
    adPackages = [];
  }
  if (merchant) {
    try {
      const d = await api('/api/ads/my?merchantId=' + merchant.id);
      myAds = d.bookings || [];
    } catch (e) { myAds = []; }
  }
}

function renderAds() {
  // 套餐
  $('#ad-packages').innerHTML = adPackages.map((p) => `
    <div class="mch-pkg">
      <b>${p.name}</b>
      <div class="price">¥${p.price}</div>
      <small>${p.days} 天</small>
    </div>
  `).join('');

  // 我的广告
  const active = myAds.filter((b) => b.status === 'active');
  $('#ad-mine').innerHTML = active.length ? active.map((b) => {
    const days = Math.max(0, Math.ceil((b.expiresAt - Date.now()) / 86400000));
    return `
      <div class="mch-ad-item">
        <div class="mch-ad-preview" style="background:${b.adContent.bgColor || '#2c6b8a'}">
          ${esc(b.adContent.title || '广告')}
        </div>
        <div class="mch-ad-info">
          <b>${esc(b.slotName)}</b>
          <span>${esc(b.adContent.subtitle || '')} · ${b.packageName}</span>
        </div>
        <div class="mch-ad-days">
          剩余 <b>${days}</b> 天
        </div>
      </div>
    `;
  }).join('') : `<p class="mch-note">还没有投放广告</p>`;

  // 可选广告位
  $('#ad-slots').innerHTML = adSlots.map((s) => {
    const taken = s.status !== 'available';
    return `
      <div class="mch-slot ${taken ? 'taken' : ''}">
        <div class="mch-slot-head">
          <b>${esc(s.name)}</b>
          <span class="mch-slot-tag ${taken ? 'taken' : ''}">${taken ? '已售出' : '可购买'}</span>
        </div>
        <div class="mch-slot-meta">
          ${s.kind === 'screen' ? '大屏' : '灯箱'} · ${s.size === 'large' ? '大' : s.size === 'medium' ? '中' : '小'} · 基准价 ¥${s.basePrice}
        </div>
        <button data-slot="${s.id}" ${taken ? 'disabled' : ''}>
          ${taken ? '已被占用' : '购买'}
        </button>
      </div>
    `;
  }).join('');

  $('#ad-slots').querySelectorAll('[data-slot]').forEach((b) => {
    b.addEventListener('click', () => openAdModal(b.dataset.slot));
  });
}

function openAdModal(slotId) {
  selectedSlot = adSlots.find((s) => s.id === slotId);
  if (!selectedSlot) return;
  $('#am-slot-name').textContent = selectedSlot.name + ' · ' + (selectedSlot.kind === 'screen' ? '大屏' : '灯箱');
  $('#am-package').innerHTML = adPackages.map((p) =>
    `<option value="${p.key}">${p.name}（${p.days}天 · ¥${p.price}）</option>`).join('');
  $('#am-title').value = merchant.shopName || '';
  $('#am-subtitle').value = merchant.address || '';
  $('#am-phone').value = merchant.phone || '';
  $('#am-color').value = '#c4543a';
  $('#am-err').hidden = true;
  $('#ad-modal').hidden = false;
}

// ═══════════════════════════════════════════════
// 事件绑定
// ═══════════════════════════════════════════════
$$('.mch-tab').forEach((t) => {
  t.addEventListener('click', () => switchTab(t.dataset.tab));
});

$('#mch-logout').addEventListener('click', () => {
  token = null;
  localStorage.removeItem(TOKEN_KEY);
  location.reload();
});

// 入驻提交
$('#ap-submit').addEventListener('click', async () => {
  const err = $('#ap-err');
  err.hidden = true;

  if (!token) {
    // 需要先登录
    $('#login-modal').hidden = false;
    return;
  }

  const body = {
    shopName: $('#ap-name').value.trim(),
    shopType: $('#ap-type').value,
    address: $('#ap-addr').value.trim(),
    phone: $('#ap-phone').value.trim(),
    ownerName: $('#ap-owner').value.trim(),
    businessLicense: $('#ap-license').value.trim() || null,
  };

  if (!body.shopName || !body.address) {
    err.textContent = '请填写店铺名称和地址';
    err.hidden = false;
    return;
  }

  const btn = $('#ap-submit');
  btn.disabled = true;
  btn.textContent = '提交中…';
  try {
    await api('/api/merchant/apply', { method: 'POST', body: JSON.stringify(body) });
    toast('入驻申请已提交，等待审核');
    await boot();
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = '提交入驻申请';
  }
});

// 营业开关
$('#ov-toggle').addEventListener('click', async () => {
  const next = !merchant.isOpen;
  try {
    await api('/api/merchant/shop', {
      method: 'POST', body: JSON.stringify({ isOpen: next }),
    });
    merchant.isOpen = next;
    renderOverview();
    toast(next ? '已开始营业' : '已切换为休息');
  } catch (e) { toast(e.message, 'warn'); }
});

// 保存设置
$('#ov-save').addEventListener('click', async () => {
  try {
    await api('/api/merchant/shop', {
      method: 'POST',
      body: JSON.stringify({
        openHour: +$('#ov-open').value,
        closeHour: +$('#ov-close').value,
        announcement: $('#ov-announce').value,
      }),
    });
    toast('设置已保存');
  } catch (e) { toast(e.message, 'warn'); }
});

// 保存收款信息
$('#pay-save').addEventListener('click', async () => {
  try {
    await api('/api/merchant/shop', {
      method: 'POST',
      body: JSON.stringify({
        payInfo: {
          channel: $('#pay-channel').value,
          accountName: $('#pay-name').value.trim(),
        },
      }),
    });
    toast('收款信息已保存');
  } catch (e) { toast(e.message, 'warn'); }
});

// 商品弹窗
$('#goods-add').addEventListener('click', () => openGoodsModal(null));
$('#gm-cancel').addEventListener('click', () => { $('#goods-modal').hidden = true; });
$('#gm-save').addEventListener('click', async () => {
  const err = $('#gm-err');
  err.hidden = true;
  const body = {
    name: $('#gm-name').value.trim(),
    price: +$('#gm-price').value,
    unit: $('#gm-unit').value.trim() || '份',
    stock: +$('#gm-stock').value || 0,
    desc: $('#gm-desc').value.trim(),
  };
  if (!body.name || !(body.price > 0)) {
    err.textContent = '请填写商品名称和价格';
    err.hidden = false;
    return;
  }
  try {
    if (editingGoods) {
      await api('/api/merchant/goods/' + editingGoods.id, { method: 'POST', body: JSON.stringify(body) });
    } else {
      await api('/api/merchant/goods', { method: 'POST', body: JSON.stringify(body) });
    }
    $('#goods-modal').hidden = true;
    await loadGoods();
    renderGoods();
    toast(editingGoods ? '已更新' : '已上架');
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
});

// 广告弹窗
$('#am-cancel').addEventListener('click', () => { $('#ad-modal').hidden = true; });
$('#am-buy').addEventListener('click', async () => {
  const err = $('#am-err');
  err.hidden = true;
  const title = $('#am-title').value.trim();
  if (!title) {
    err.textContent = '请填写广告标题';
    err.hidden = false;
    return;
  }
  const btn = $('#am-buy');
  btn.disabled = true;
  btn.textContent = '处理中…';
  try {
    await api('/api/ads/book', {
      method: 'POST',
      body: JSON.stringify({
        merchantId: merchant.id,
        merchantName: merchant.shopName,
        slotId: selectedSlot.id,
        packageKey: $('#am-package').value,
        adContent: {
          title,
          subtitle: $('#am-subtitle').value.trim(),
          phone: $('#am-phone').value.trim(),
          bgColor: $('#am-color').value,
        },
      }),
    });
    $('#ad-modal').hidden = true;
    await loadAds();
    renderAds();
    toast('广告已投放');
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = '确认购买';
  }
});

// 登录弹窗
$('#lg-submit').addEventListener('click', async () => {
  const err = $('#lg-err');
  err.hidden = true;
  try {
    await login($('#lg-user').value.trim(), $('#lg-pass').value);
    $('#login-modal').hidden = true;
    await boot();
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
});
$('#lg-reg').addEventListener('click', async () => {
  const err = $('#lg-err');
  err.hidden = true;
  const u = $('#lg-user').value.trim();
  const p = $('#lg-pass').value;
  if (!u || p.length < 8) {
    err.textContent = '用户名 2-20 位，密码至少 8 位';
    err.hidden = false;
    return;
  }
  try {
    await register(u, p);
    $('#login-modal').hidden = true;
    toast('注册成功');
    await boot();
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
});

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

boot();
