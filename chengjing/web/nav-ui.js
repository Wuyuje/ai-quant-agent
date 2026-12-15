// ═══════════════════════════════════════════════
// 城境 · 导航 / 搜索 / 下单 / 订单追踪 UI
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';
import { ORDER_STATUS, STATUS_LABEL, DELIVERY_MODE, isOpenAt } from './order-system.js';

const $ = (s, root = document) => root.querySelector(s);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const fmt = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TYPE_META = {
  supermarket: { label: '超市', icon: 'M4 7h16l-2 12H6L4 7z' },
  restaurant: { label: '餐馆', icon: 'M8 4v8M12 4v8M16 4v8M6 20h12' },
  pharmacy: { label: '药房', icon: 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z' },
  delivery: { label: '快递', icon: 'M3 8l9-5 9 5v8l-9 5-9-5z' },
  school: { label: '培训', icon: 'M3 8l9-4 9 4-9 4z' },
  bank: { label: '银行', icon: 'M4 10h16v8H4zM8 6l4-2 4 2' },
};

function svgIcon(d, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}

export class NavigatorUI {
  constructor(opts) {
    this.orderSystem = opts.orderSystem;
    this.shops = opts.shops;
    this.nav = opts.nav;
    this.playerRoot = opts.playerRoot;
    this.getPlayerPos = opts.getPlayerPos;
    this.showRoute = opts.showRoute;      // 回调：在地图上画路线
    this.clearRoute = opts.clearRoute;
    this.payment = opts.payment || null;   // 付款 UI
    this.chat = opts.chat || null;         // 聊天 UI
    this.getAddress = opts.getAddress || (() => '当前位置');
    this.onOrderCreated = opts.onOrderCreated || (() => {});
    this.cart = [];                        // 购物车
    this.currentShop = null;
    this.trackingOrder = null;

    this._buildPanel();
    this._bindEvents();
  }

  // ── 构建侧边面板 ──
  _buildPanel() {
    const wrap = el('div', 'nav-panel');
    wrap.id = 'nav-panel';
    wrap.innerHTML = `
      <header class="nav-head">
        <div class="nav-tabs">
          <button class="nav-tab active" data-tab="search">搜索</button>
          <button class="nav-tab" data-tab="orders">订单<span class="nav-badge" id="order-badge" hidden>0</span></button>
          <button class="nav-tab" data-tab="cart">购物车<span class="nav-badge" id="cart-badge" hidden>0</span></button>
        </div>
        <button class="nav-close" id="nav-close" title="关闭">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      </header>
      <div class="nav-body">
        <!-- 搜索 -->
        <section class="nav-page" data-page="search">
          <div class="nav-searchbox">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21" stroke-linecap="round"/></svg>
            <input id="nav-input" type="text" placeholder="搜商家名、街道、商品（如：米线 / 中山路 / 药）" autocomplete="off" />
            <button class="nav-clear" id="nav-clear" hidden>×</button>
          </div>
          <div class="nav-filters" id="nav-filters">
            <button class="nav-chip active" data-type="">全部</button>
            <button class="nav-chip" data-type="supermarket">超市</button>
            <button class="nav-chip" data-type="restaurant">餐馆</button>
            <button class="nav-chip" data-type="pharmacy">药房</button>
            <button class="nav-chip" data-type="delivery">快递</button>
            <button class="nav-chip" data-type="school">培训</button>
            <button class="nav-chip" data-type="bank">银行</button>
          </div>
          <div class="nav-quick" id="nav-quick">
            <button class="quick-item" data-q="米线"><span>米线</span></button>
            <button class="quick-item" data-q="超市"><span>超市</span></button>
            <button class="quick-item" data-q="药"><span>买药</span></button>
            <button class="quick-item" data-q="快递"><span>寄快递</span></button>
          </div>
          <div class="nav-result-meta" id="nav-result-meta"></div>
          <div class="nav-list" id="nav-list"></div>
        </section>

        <!-- 订单 -->
        <section class="nav-page" data-page="orders" hidden>
          <div class="nav-list" id="nav-orders"></div>
        </section>

        <!-- 购物车 -->
        <section class="nav-page" data-page="cart" hidden>
          <div class="cart-shop" id="cart-shop" hidden></div>
          <div class="nav-list" id="cart-list"></div>
          <div class="cart-summary" id="cart-summary" hidden></div>
        </section>
      </div>
    `;
    document.body.appendChild(wrap);

    // 详情面板（店铺详情 + 商品）
    const detail = el('div', 'nav-detail');
    detail.id = 'nav-detail';
    detail.hidden = true;
    detail.innerHTML = `
      <header class="detail-head">
        <button class="detail-back" id="detail-back">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M12 4 6 10l6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          返回
        </button>
        <button class="nav-close" id="detail-close">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      </header>
      <div class="detail-body" id="detail-body"></div>
    `;
    document.body.appendChild(detail);

    // 顶部订单追踪条
    const tracker = el('div', 'order-tracker');
    tracker.id = 'order-tracker';
    tracker.hidden = true;
    document.body.appendChild(tracker);
  }

  _bindEvents() {
    // 标签切换
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        document.querySelectorAll('.nav-page').forEach((p) => {
          p.hidden = p.dataset.page !== btn.dataset.tab;
        });
        if (btn.dataset.tab === 'orders') this.renderOrders();
        if (btn.dataset.tab === 'cart') this.renderCart();
      });
    });

    $('#nav-close').addEventListener('click', () => this.toggle(false));
    $('#detail-close').addEventListener('click', () => this.closeDetail());
    $('#detail-back').addEventListener('click', () => this.closeDetail());

    // 搜索输入
    const input = $('#nav-input');
    input.addEventListener('input', () => {
      $('#nav-clear').hidden = !input.value;
      this.renderResults();
    });
    $('#nav-clear').addEventListener('click', () => {
      input.value = '';
      $('#nav-clear').hidden = true;
      this.renderResults();
    });

    // 类型筛选
    document.querySelectorAll('.nav-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('.nav-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        this._filterType = chip.dataset.type;
        this.renderResults();
      });
    });

    // 快捷搜索
    document.querySelectorAll('.quick-item').forEach((b) => {
      b.addEventListener('click', () => {
        input.value = b.dataset.q;
        $('#nav-clear').hidden = false;
        this.renderResults();
      });
    });
  }

  toggle(show) {
    const p = $('#nav-panel');
    const open = show == null ? p.classList.contains('open') === false : show;
    p.classList.toggle('open', open);
    if (open) {
      this.renderResults();
      setTimeout(() => { const i = $('#nav-input'); if (i) i.focus(); }, 260);
    }
  }

  // ── 搜索结果 ──
  renderResults() {
    const kw = ($('#nav-input') || {}).value || '';
    const list = this.orderSystem.search(kw, {
      type: this._filterType || '',
      openOnly: false,
    });

    const meta = $('#nav-result-meta');
    if (meta) {
      meta.innerHTML = `找到 <b>${list.length}</b> 个商家${kw ? ` · 「${kw}」` : ''}`;
    }

    const box = $('#nav-list');
    if (!box) return;
    if (!list.length) {
      box.innerHTML = `<div class="nav-empty"><b>没找到商家</b>换个关键词，比如「米线」「中山路」「药」</div>`;
      return;
    }

    box.innerHTML = '';
    list.slice(0, 40).forEach((s) => {
      const open = isOpenAt(s, this.orderSystem.gameHour);
      const card = el('button', 'shop-card');
      card.innerHTML = `
        <div class="shop-card-icon">${svgIcon((TYPE_META[s.type] || {}).icon || 'M4 8h16v10H4z', 20)}</div>
        <div class="shop-card-main">
          <div class="shop-card-title">
            <b>${s.name}</b>
            ${open ? '' : '<span class="shop-closed">已打烊</span>'}
          </div>
          <div class="shop-card-sub">
            <span class="shop-rating">★ ${s.rating}</span>
            <span>月售 ${s.monthlySales}</span>
            <span>${s._dist < 1000 ? Math.round(s._dist) + 'm' : (s._dist / 1000).toFixed(1) + 'km'}</span>
          </div>
          <div class="shop-card-addr">${s.address}</div>
        </div>
        <div class="shop-card-go">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M4 10h11M11 5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
      `;
      card.addEventListener('click', () => this.openDetail(s));
      box.appendChild(card);
    });
  }

  // ── 店铺详情 ──
  openDetail(shop) {
    this.currentShop = shop;
    const d = $('#nav-detail');
    d.hidden = false;
    const open = isOpenAt(shop, this.orderSystem.gameHour);
    const p = this.getPlayerPos();
    const dist = Math.hypot(shop.pos.x - p.x, shop.pos.z - p.z);

    const goodsHtml = shop.goods.map((g, i) => `
      <div class="goods-row">
        <div class="goods-name">${g.name}</div>
        <div class="goods-price">${fmt(g.price)}<i>元</i></div>
        <div class="goods-qty">
          <button class="qty-btn" data-minus="${i}">−</button>
          <span data-qty="${i}">0</span>
          <button class="qty-btn" data-plus="${i}">+</button>
        </div>
      </div>
    `).join('');

    $('#detail-body').innerHTML = `
      <div class="detail-hero">
        <div class="detail-icon">${svgIcon((TYPE_META[shop.type] || {}).icon || 'M4 8h16v10H4z', 26)}</div>
        <div>
          <h2>${shop.name}</h2>
          <p class="detail-type">${shop.typeName} · ${open ? '营业中' : '已打烊'}</p>
        </div>
      </div>
      <div class="detail-info">
        <div class="info-row">
          <span class="info-k">地址</span>
          <span class="info-v">${shop.address}</span>
        </div>
        <div class="info-row">
          <span class="info-k">距离</span>
          <span class="info-v">${dist < 1000 ? Math.round(dist) + ' 米' : (dist / 1000).toFixed(2) + ' 公里'} · 步行约 ${Math.max(1, Math.round(dist / 75))} 分钟</span>
        </div>
        <div class="info-row">
          <span class="info-k">电话</span>
          <span class="info-v">${shop.phone}</span>
        </div>
        <div class="info-row">
          <span class="info-k">评分</span>
          <span class="info-v">★ ${shop.rating} · 月售 ${shop.monthlySales}</span>
        </div>
        <div class="info-row">
          <span class="info-k">配送</span>
          <span class="info-v">
            ${shop.deliveryFee > 0 ? `配送费 ${shop.deliveryFee} 元 · ` : '免配送费 · '}
            ${shop.minOrder > 0 ? `起送 ${shop.minOrder} 元 · ` : ''}
            范围 ${(shop.deliveryRadius / 1000).toFixed(1)}km
          </span>
        </div>
      </div>
      <div class="detail-actions">
        <button class="d-btn primary" id="act-nav">
          ${svgIcon('M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z', 16)} 导航过去
        </button>
        <button class="d-btn chat" id="act-chat">
          ${svgIcon('M4 5h16v11H8l-4 3z', 16)} 联系商家
        </button>
      </div>
      <div class="detail-goods">
        <p class="detail-section-title">商品</p>
        ${goodsHtml}
      </div>
      <div class="detail-buybar" id="detail-buybar">
        <div class="buybar-sum">
          <span>已选 <b id="sel-count">0</b> 件</span>
          <b id="sel-total">0.00</b> 元
        </div>
        <button class="d-btn primary" id="act-addcart" disabled>加入购物车</button>
      </div>
    `;
    d.scrollTop = 0;

    // 数量 +/- 
    const qty = shop.goods.map(() => 0);
    const updateSum = () => {
      let cnt = 0, sum = 0;
      qty.forEach((q, i) => { cnt += q; sum += q * shop.goods[i].price; });
      $('#sel-count').textContent = cnt;
      $('#sel-total').textContent = fmt(sum);
      $('#act-addcart').disabled = cnt === 0;
    };
    $('#detail-body').querySelectorAll('[data-plus]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = +b.dataset.plus;
        qty[i]++;
        b.parentElement.querySelector(`[data-qty="${i}"]`).textContent = qty[i];
        updateSum();
      });
    });
    $('#detail-body').querySelectorAll('[data-minus]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = +b.dataset.minus;
        if (qty[i] > 0) qty[i]--;
        b.parentElement.querySelector(`[data-qty="${i}"]`).textContent = qty[i];
        updateSum();
      });
    });

    // 导航
    $('#act-nav').addEventListener('click', () => {
      const path = this.nav.findPath(this.getPlayerPos(), shop.doorPos);
      this.showRoute(path, shop);
      this.closeDetail();
      this.toggle(false);
      this._toast('已开始导航：' + shop.name);
    });
    // 联系商家（聊天）
    $('#act-chat').addEventListener('click', () => {
      if (!this.chat) { this._toast('聊天未就绪', 'warn'); return; }
      this.chat.open(shop.id, shop.name);
    });
    // 加入购物车
    $('#act-addcart').addEventListener('click', () => {
      const items = [];
      qty.forEach((q, i) => {
        if (q > 0) items.push({ ...shop.goods[i], qty: q, shopId: shop.id, shopName: shop.name });
      });
      this.cart.push(...items);
      this.updateCartBadge();
      this.closeDetail();
      this._toast(`已加入购物车：${items.length} 种商品`);
      document.querySelector('.nav-tab[data-tab="cart"]').click();
    });
  }

  closeDetail() { $('#nav-detail').hidden = true; this.currentShop = null; }

  // ── 购物车 ──
  updateCartBadge() {
    const n = this.cart.reduce((s, i) => s + i.qty, 0);
    const b = $('#cart-badge');
    if (b) { b.hidden = n === 0; b.textContent = n; }
  }

  renderCart() {
    const box = $('#cart-list');
    const shopBox = $('#cart-shop');
    const sumBox = $('#cart-summary');
    if (!box) return;

    if (!this.cart.length) {
      box.innerHTML = `<div class="nav-empty"><b>购物车是空的</b>搜索商家，挑点东西吧</div>`;
      shopBox.hidden = true;
      sumBox.hidden = true;
      return;
    }

    // 按店铺分组
    const byShop = {};
    this.cart.forEach((i) => {
      if (!byShop[i.shopId]) byShop[i.shopId] = { name: i.shopName, items: [] };
      byShop[i.shopId].items.push(i);
    });

    shopBox.hidden = false;
    shopBox.innerHTML = Object.keys(byShop).map((sid) => {
      const grp = byShop[sid];
      const shop = this.shops.find((s) => s.id === sid);
      return `
        <div class="cart-group">
          <p class="cart-group-title">${grp.name}<span>${shop ? shop.address : ''}</span></p>
          ${grp.items.map((it) => `
            <div class="cart-item">
              <span class="cart-item-name">${it.name}</span>
              <span class="cart-item-qty">×${it.qty}</span>
              <span class="cart-item-price">${fmt(it.price * it.qty)}</span>
            </div>
          `).join('')}
        </div>
      `;
    }).join('');

    const subtotal = this.cart.reduce((s, i) => s + i.price * i.qty, 0);
    const shopIds = Object.keys(byShop);
    sumBox.hidden = false;
    sumBox.innerHTML = `
      <div class="sum-row"><span>商品小计</span><b>${fmt(subtotal)} 元</b></div>
      <div class="sum-row"><span>商品种类</span><b>${this.cart.length} 种</b></div>
      <div class="sum-actions">
        <button class="d-btn" id="cart-clear">清空</button>
        <button class="d-btn primary" id="cart-checkout">去结算</button>
      </div>
    `;
    $('#cart-clear').addEventListener('click', () => {
      this.cart = [];
      this.updateCartBadge();
      this.renderCart();
    });
    $('#cart-checkout').addEventListener('click', () => this.openCheckout(shopIds));
  }

  // ── 结算 ──
  openCheckout(shopIds) {
    const d = $('#nav-detail');
    d.hidden = false;
    const shops = shopIds.map((id) => this.shops.find((s) => s.id === id)).filter(Boolean);
    const shop = shops[0];
    const subtotal = this.cart.reduce((s, i) => s + i.price * i.qty, 0);
    const p = this.getPlayerPos();
    const dist = Math.hypot(shop.pos.x - p.x, shop.pos.z - p.z);

    $('#detail-body').innerHTML = `
      <div class="detail-hero">
        <div class="detail-icon">${svgIcon('M5 5h14v4H5zM4 9h16v11H4z', 26)}</div>
        <div><h2>确认订单</h2><p class="detail-type">${shops.map((s) => s.name).join(' · ')}</p></div>
      </div>
      <div class="detail-goods">
        ${this.cart.map((i) => `
          <div class="goods-row">
            <div class="goods-name">${i.name}<div class="goods-shopname">${i.shopName}</div></div>
            <div class="goods-price">× ${i.qty}</div>
            <div class="goods-price">${fmt(i.price * i.qty)}</div>
          </div>
        `).join('')}
      </div>
      <p class="detail-section-title">收货方式</p>
      <div class="delivery-modes" id="delivery-modes">
        <button class="mode-card active" data-mode="rider">
          <b>骑手配送</b>
          <span>约 ${Math.max(8, Math.round(dist / 260 + shop.prepMinutes))} 分钟 · 配送费 ${shop.deliveryFee} 元</span>
        </button>
        <button class="mode-card" data-mode="pickup">
          <b>到店自取</b>
          <span>步行 ${Math.max(1, Math.round(dist / 75))} 分钟 · 免配送费</span>
        </button>
        <button class="mode-card" data-mode="express">
          <b>快递邮寄</b>
          <span>1-3 天送达 · 运费 8 元</span>
        </button>
      </div>
      <p class="detail-section-title">收货位置</p>
      <div class="addr-box">
        <div class="addr-cur" id="addr-cur">
          <span class="addr-pin">${svgIcon('M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z', 15)}</span>
          <div class="addr-text">
            <b id="addr-myname">我的位置</b>
            <span id="addr-mydetail">正在定位…</span>
          </div>
          <button class="addr-change" id="addr-change">改</button>
        </div>
        <div class="addr-actions">
          <button class="addr-act" id="addr-pick">
            ${svgIcon('M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z', 14)}
            地图选点
          </button>
          <button class="addr-act" id="addr-save">
            ${svgIcon('M5 3h14v18l-7-4-7 4z', 14)}
            存为常用
          </button>
        </div>
        <div class="addr-book" id="addr-book" hidden></div>
        <input id="addr-input" type="text" value="" placeholder="补充门牌/楼栋（可选）" />
      </div>
      <p class="addr-note" id="addr-note">下单将使用你当前在游戏中的位置作为收货地址</p>
      <div class="detail-buybar">
        <div class="buybar-sum">
          <span>合计</span>
          <b id="checkout-total">${fmt(subtotal + shop.deliveryFee)}</b> 元
        </div>
        <button class="d-btn primary" id="act-place-order">提交订单</button>
      </div>
    `;

    // ── 收货地址：当前位置 / 地图选点 / 地址簿 ──
    let chosenAddr = null;   // { label, detail, full, x, z, source }
    const renderAddr = (info, source) => {
      chosenAddr = { ...info, source };
      const nEl = $('#addr-myname'); const dEl = $('#addr-mydetail');
      if (nEl) nEl.textContent = info.label || '我的位置';
      if (dEl) dEl.textContent = info.detail || '';
      const note = $('#addr-note');
      if (note) {
        note.textContent = source === 'map' ? '已在地图上选点，下单将送到该位置'
          : source === 'book' ? '使用地址簿中的地址'
          : '下单将使用你当前在游戏中的位置';
      }
    };

    // 初始：当前位置
    renderAddr(this.getAddress(), 'current');

    // 地址簿渲染
    const renderBook = () => {
      const box = $('#addr-book');
      if (!box || !this.addressBook) return;
      const list = this.addressBook.list();
      if (!list.length) { box.hidden = true; return; }
      box.hidden = false;
      box.innerHTML = list.map((it) => `
        <button class="addr-book-item" data-id="${it.id}">
          <b>${it.tag || '常用'}</b>
          <span>${it.detail || it.full}</span>
        </button>
      `).join('');
      box.querySelectorAll('.addr-book-item').forEach((b) => {
        b.addEventListener('click', () => {
          const it = this.addressBook.list().find((x) => x.id === b.dataset.id);
          if (!it) return;
          renderAddr({ label: it.label, detail: it.detail, full: it.full, coords: { x: it.x, z: it.z } }, 'book');
          this._toast('已选择：' + (it.tag || it.full));
        });
      });
    };
    renderBook();

    // 改 → 回到当前位置
    if ($('#addr-change')) {
      $('#addr-change').addEventListener('click', () => {
        renderAddr(this.getAddress(), 'current');
        this._toast('已切回当前位置');
      });
    }

    // 地图选点
    if ($('#addr-pick')) {
      $('#addr-pick').addEventListener('click', () => {
        if (!this.mapPicker) { this._toast('地图选点未就绪', 'warn'); return; }
        this.closeDetail();
        this.toggle(false);
        this.mapPicker.onCancel = () => this._toast('已取消选点');
        this.mapPicker.start((pos, info) => {
          this.mapPicker.stop();
          renderAddr(info, 'map');
          // 重新打开结算
          this.openCheckout(shopIds);
          this._toast('已选择：' + info.detail);
        });
        this._toast('点击地面选择收货位置');
      });
    }

    // 存为常用
    if ($('#addr-save')) {
      $('#addr-save').addEventListener('click', () => {
        if (!this.addressBook) { this._toast('地址簿未就绪', 'warn'); return; }
        const info = chosenAddr || this.getAddress();
        const x = info.coords?.x ?? info.x ?? 0;
        const z = info.coords?.z ?? info.z ?? 0;
        const tag = prompt('给这个地址起个名字（如：家 / 公司 / 学校）', '常用');
        if (!tag) return;
        try {
          this.addressBook.add({
            tag, label: info.label, detail: info.detail, full: info.full, x, z,
          });
          this._toast('已保存到地址簿');
          renderBook();
        } catch (e) { this._toast(e.message, 'warn'); }
      });
    }

    let mode = DELIVERY_MODE.RIDER;
    const updateTotal = () => {
      const fee = mode === DELIVERY_MODE.RIDER ? shop.deliveryFee
        : mode === DELIVERY_MODE.EXPRESS ? 8 : 0;
      $('#checkout-total').textContent = fmt(subtotal + fee);
    };
    document.querySelectorAll('.mode-card').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('.mode-card').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        mode = b.dataset.mode;
        updateTotal();
      });
    });

    $('#act-place-order').addEventListener('click', async () => {
      const info = chosenAddr || this.getAddress();
      const extra = $('#addr-input') ? $('#addr-input').value.trim() : '';
      const addr = extra ? `${info.full} ${extra}` : info.full;
      const items = this.cart.map((i) => ({ name: i.name, price: i.price, qty: i.qty }));

      // ① 先在本地系统建单（游戏内动线）
      const res = this.orderSystem.createOrder(shop, items, mode, addr);
      if (!res.ok) { this._toast(res.error, 'warn'); return; }

      this.cart = [];
      this.updateCartBadge();
      this.closeDetail();
      this.toggle(false);

      // ② 生成真实交易单（后端），拿到应付金额与商家收款信息
      let realOrder = null;
      if (this.onOrderCreated) {
        try {
          realOrder = await this.onOrderCreated({
            localOrder: res.order, shop, items, mode, address: addr,
          });
        } catch (e) {
          this._toast('订单创建失败：' + e.message, 'warn');
        }
      }

      // ③ 弹出付款（顾客直接付给商家）
      if (realOrder && this.payment) {
        this.payment.open(realOrder);
        this.trackOrder(res.order);
      } else {
        this._toast('订单已提交，等待商家接单');
        this.trackOrder(res.order);
      }
    });
  }

  // ── 订单列表 ──
  renderOrders() {
    const box = $('#nav-orders');
    if (!box) return;
    const orders = this.orderSystem.orders;
    if (!orders.length) {
      box.innerHTML = `<div class="nav-empty"><b>还没有订单</b>搜索商家下一单试试</div>`;
      return;
    }
    box.innerHTML = '';
    orders.forEach((o) => {
      const card = el('div', 'order-card');
      const st = ORDER_STATUS;
      const isActive = ![st.DONE, st.CANCELLED].includes(o.status);
      card.innerHTML = `
        <div class="order-head">
          <div>
            <b>${o.shop.name}</b>
            <span class="order-id">${o.id}</span>
          </div>
          <span class="order-status ${isActive ? 'active' : 'done'}">${STATUS_LABEL[o.status]}</span>
        </div>
        <div class="order-items">${o.items.map((i) => `${i.name} ×${i.qty}`).join('、')}</div>
        <div class="order-foot">
          <span>${o.mode === 'rider' ? '骑手配送' : o.mode === 'pickup' ? '到店自取' : '快递邮寄'}</span>
          <b>${fmt(o.total)} 元</b>
        </div>
        ${o.rider ? `<div class="order-rider">骑手 ${o.rider.name}（${o.rider.id}）</div>` : ''}
        ${o.status === ORDER_STATUS.DELIVERED ? `<button class="d-btn primary order-confirm" data-oid="${o.id}">确认收货</button>` : ''}
      `;
      if (isActive) {
        card.addEventListener('click', (e) => {
          if (e.target.classList.contains('order-confirm')) return;
          this.trackOrder(o);
          this.toggle(false);
        });
      }
      box.appendChild(card);
    });
    box.querySelectorAll('.order-confirm').forEach((b) => {
      b.addEventListener('click', () => {
        const o = this.orderSystem.orders.find((x) => x.id === b.dataset.oid);
        if (o && this.orderSystem.confirmReceipt(o)) {
          this._toast('已确认收货，感谢使用');
          this.renderOrders();
          this.updateOrderBadge();
          this._hideTrackerIfDone();
        }
      });
    });
  }

  updateOrderBadge() {
    const n = this.orderSystem.getActiveOrders().length;
    const b = $('#order-badge');
    if (b) { b.hidden = n === 0; b.textContent = n; }
  }

  // ── 订单追踪条 ──
  trackOrder(order) {
    this.trackingOrder = order;
    const t = $('#order-tracker');
    t.hidden = false;
    this._renderTracker();
  }

  _renderTracker() {
    const o = this.trackingOrder;
    if (!o) return;
    const t = $('#order-tracker');
    const steps = [
      { s: ORDER_STATUS.PENDING, label: '已提交' },
      { s: ORDER_STATUS.ACCEPTED, label: '商家接单' },
      { s: ORDER_STATUS.READY, label: '备货完成' },
      { s: ORDER_STATUS.RIDING, label: '骑手接单' },
      { s: ORDER_STATUS.PICKED, label: '配送中' },
      { s: ORDER_STATUS.DELIVERED, label: '已送达' },
    ];
    const order_idx = steps.findIndex((x) => x.s === o.status);
    const cur = order_idx < 0 ? 0 : order_idx;

    const stepsHtml = steps.map((st, i) => `
      <div class="track-step ${i <= cur ? 'done' : ''} ${i === cur ? 'current' : ''}">
        <i></i><span>${st.label}</span>
      </div>
    `).join('');

    t.innerHTML = `
      <div class="track-head">
        <div>
          <b>${o.shop.name}</b>
          <span class="track-id">${o.id}</span>
        </div>
        <span class="track-status">${STATUS_LABEL[o.status]}</span>
      </div>
      <div class="track-steps">${stepsHtml}</div>
      ${o.rider ? `<div class="track-rider">骑手 ${o.rider.name} · ${o.rider.id}</div>` : ''}
      <div class="track-foot">
        <span>${fmt(o.total)} 元</span>
        <button class="track-btn" id="track-open">查看详情</button>
        <button class="track-btn ghost" id="track-min" title="收起">−</button>
      </div>
    `;
    $('#track-open').addEventListener('click', () => {
      document.querySelector('.nav-tab[data-tab="orders"]').click();
      this.toggle(true);
    });
    $('#track-min').addEventListener('click', () => {
      t.classList.toggle('min');
    });
  }

  _hideTrackerIfDone() {
    const o = this.trackingOrder;
    if (o && [ORDER_STATUS.DONE, ORDER_STATUS.CANCELLED].includes(o.status)) {
      $('#order-tracker').hidden = true;
      this.trackingOrder = null;
    }
  }

  // 订单状态变化回调
  onOrderUpdate(order) {
    this.updateOrderBadge();
    if (this.trackingOrder && this.trackingOrder.id === order.id) {
      this._renderTracker();
      if ([ORDER_STATUS.DONE, ORDER_STATUS.CANCELLED].includes(order.status)) {
        setTimeout(() => this._hideTrackerIfDone(), 2000);
      }
    }
    if (!$('#nav-orders').closest('[hidden]')) this.renderOrders();
  }

  _toast(msg, kind = '') {
    if (window.__CRToast) window.__CRToast(msg, kind);
  }
}
