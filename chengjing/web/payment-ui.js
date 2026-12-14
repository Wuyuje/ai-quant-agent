// ═══════════════════════════════════════════════
// 城境 · 真实付款 UI（模式 A：顾客直接付给商家）
//   生成收款码 → 顾客扫码付款 → 提交凭证 → 商家确认
// ═══════════════════════════════════════════════
const $ = (s) => document.querySelector(s);
const fmt = (n) => Number(n || 0).toFixed(2);

/**
 * 生成一个"支付二维码"的占位图（P0 用 canvas 绘制）
 * 真实生产环境：调用微信/支付宝「Native 支付」接口生成 code_url，
 * 或用商家自己的收款码图片。
 */
function drawPayQR(canvas, opts) {
  const { channel = 'wechat', amount = 0, merchant = '', orderId = '' } = opts;
  const ctx = canvas.getContext('2d');
  const S = canvas.width;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, S, S);

  // 底色标识：微信绿 / 支付宝蓝
  const brand = channel === 'alipay' ? '#1677ff' : '#07c160';
  ctx.fillStyle = brand;
  ctx.fillRect(0, 0, S, 8);
  ctx.fillRect(0, S - 8, S, 8);

  // 二维码伪图案（可扫描区用真实 QR 库替换）
  const N = 25, cell = (S - 40) / N;
  ctx.fillStyle = '#1a1a1a';
  let seed = 0;
  for (let i = 0; i < orderId.length; i++) seed = (seed * 31 + orderId.charCodeAt(i)) & 0x7fffffff;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      // 三个角定位块
      const corner = (x < 7 && y < 7) || (x > N - 8 && y < 7) || (x < 7 && y > N - 8);
      let on;
      if (corner) {
        const cx = x < 7 ? x : x - (N - 7);
        const cy = y < 7 ? y : y - (N - 7);
        on = !(cx >= 2 && cx <= 4 && cy >= 2 && cy <= 4) && (cx === 0 || cx === 6 || cy === 0 || cy === 6 || (cx >= 2 && cx <= 4 && cy >= 2 && cy <= 4));
      } else {
        on = rand() > 0.52;
      }
      if (on) ctx.fillRect(20 + x * cell, 20 + y * cell, cell - 0.6, cell - 0.6);
    }
  }

  // 中央标识
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = brand;
  ctx.font = 'bold 15px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(channel === 'alipay' ? '支付宝' : '微信', S / 2, S / 2 - 5);
  ctx.font = 'bold 13px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('¥' + fmt(amount), S / 2, S / 2 + 13);
}

export class PaymentUI {
  constructor(opts) {
    this.onPay = opts.onPay || (() => {});       // 顾客提交付款凭证
    this.onCancel = opts.onCancel || (() => {});
    this._build();
  }

  _build() {
    const wrap = document.createElement('div');
    wrap.className = 'pay-modal';
    wrap.id = 'pay-modal';
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="pay-card">
        <button class="pay-close" id="pay-close">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
        <header class="pay-head">
          <p class="pay-kicker">向商家付款</p>
          <h2 id="pay-merchant">商家</h2>
          <p class="pay-shopinfo" id="pay-shopinfo"></p>
        </header>

        <div class="pay-channel" id="pay-channel">
          <button class="pay-ch active" data-ch="wechat">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8.7 3C4.9 3 1.9 5.5 1.9 8.6c0 1.8 1 3.4 2.6 4.4l-.7 2.1 2.4-1.2c.8.2 1.6.4 2.5.4h.6c-.1-.4-.2-.9-.2-1.3 0-2.9 2.8-5.2 6.2-5.2h.5C15.2 4.9 12.3 3 8.7 3zm-2.3 3.1c.5 0 .9.4.9.9s-.4.9-.9.9-.9-.4-.9-.9.4-.9.9-.9zm4.7 0c.5 0 .9.4.9.9s-.4.9-.9.9-.9-.4-.9-.9.4-.9.9-.9z"/><path d="M22.1 13c0-2.6-2.5-4.7-5.6-4.7s-5.6 2.1-5.6 4.7 2.5 4.7 5.6 4.7c.7 0 1.3-.1 1.9-.3l2.1 1.1-.6-1.8c1.3-.8 2.2-2.1 2.2-3.7zm-7.4-1.5c.4 0 .7.3.7.7s-.3.7-.7.7-.7-.3-.7-.7.3-.7.7-.7zm3.7 0c.4 0 .7.3.7.7s-.3.7-.7.7-.7-.3-.7-.7.3-.7.7-.7z"/></svg>
            微信
          </button>
          <button class="pay-ch" data-ch="alipay">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M19.5 2h-15C3.1 2 2 3.1 2 4.5v15C2 20.9 3.1 22 4.5 22h15c1.4 0 2.5-1.1 2.5-2.5v-15C22 3.1 20.9 2 19.5 2zM14 15.5c-1.2-1.9-2.6-3.6-4.2-5.1-.3.6-.5 1.2-.6 1.9h3.1v1.3H8.9c0 .3.1.6.2.9H12v1.3H9.6c.5 1.1 1.3 2.1 2.3 2.9 1.1-.4 2-1.1 2.1-3.2zm4.4-7.4h-2.6V6.9h-1.3v1.2H9.9V6.9H8.6v1.2H6.3v1.3h9.6c.5 1.1 1 2.2 1.3 3.4.2-.4.4-.9.6-1.3h1.4c-.4 1-.8 1.9-1.4 2.8.5.6 1.1 1.2 1.7 1.7-.3.5-.7.9-1.2 1.2-.5-.5-1-1.1-1.4-1.6-.6.7-1.4 1.2-2.3 1.6.6.5 1.2.9 1.9 1.2-.5.4-1.1.7-1.8.8-4.6-2.1-8.2-5.5-10-9.9h1.4c1.6 4 4.7 7.3 8.8 9.3 1.2-.3 2.2-1 2.9-1.9-.7-.5-1.3-1.1-1.8-1.8h-1.1c.4.6.9 1.2 1.4 1.7-.6.5-1.3.9-2.1 1.1-1-.7-1.8-1.6-2.4-2.6h3.4c0-.3 0-.6-.1-.9h-3.5c-.1-.3-.1-.6-.2-.9h3.7v-1.3h-3.1c.1-.4.3-.8.5-1.2h3.6v-1.3h-2.8c.3 1.2.7 2.4 1.3 3.5.5-.9.9-1.9 1.2-2.9.2.4.4.7.6 1.1.4-.8.8-1.6 1.1-2.5h1.2c-.2.8-.4 1.6-.7 2.4h1.5v1.3z"/></svg>
            支付宝
          </button>
        </div>

        <div class="pay-qrwrap">
          <canvas id="pay-qr" width="240" height="240"></canvas>
          <p class="pay-amount"><span>应付</span> <b id="pay-amount">¥0.00</b></p>
          <p class="pay-tip" id="pay-tip">请用手机扫一扫付款</p>
        </div>

        <div class="pay-breakdown" id="pay-breakdown"></div>

        <div class="pay-proof">
          <label class="pay-proof-label">
            <span>付款后填交易号或留空直接点「我已付款」</span>
            <input id="pay-proof-input" type="text" placeholder="如：4200002xxxxxxxx" />
          </label>
        </div>

        <div class="pay-actions">
          <button class="pay-btn ghost" id="pay-cancel">取消订单</button>
          <button class="pay-btn primary" id="pay-done">我已付款</button>
        </div>

        <p class="pay-foot">
          款项直接支付给商家，平台不代收。<br />
          平台仅向商家收取服务费。
        </p>
      </div>
    `;
    document.body.appendChild(wrap);

    wrap.querySelectorAll('.pay-ch').forEach((b) => {
      b.addEventListener('click', () => {
        wrap.querySelectorAll('.pay-ch').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        this.channel = b.dataset.ch;
        this._redrawQR();
      });
    });
    $('#pay-close').addEventListener('click', () => this.close(false));
    $('#pay-cancel').addEventListener('click', () => this.close(true));
    $('#pay-done').addEventListener('click', () => {
      const proof = $('#pay-proof-input').value.trim();
      this.onPay({ proof: proof || null, channel: this.channel });
      this.close(false);
    });
  }

  open(order) {
    this.order = order;
    this.channel = order.payChannel || 'wechat';
    $('#pay-modal').hidden = false;
    $('#pay-merchant').textContent = order.merchant.name;
    $('#pay-shopinfo').textContent = order.merchant.payInfo?.accountName || '';
    $('#pay-amount').textContent = '¥' + fmt(order.fees.totalPay);
    $('#pay-proof-input').value = '';

    // 渠道按钮状态
    document.querySelectorAll('.pay-ch').forEach((b) => {
      b.classList.toggle('active', b.dataset.ch === this.channel);
    });

    // 费用明细
    const f = order.fees;
    $("#pay-breakdown").innerHTML = `
      <div class="pb-row"><span>商品</span><b>¥${fmt(f.subtotal)}</b></div>
      ${f.riderFee > 0 ? `<div class="pb-row"><span>骑手跑腿费</span><b>¥${fmt(f.riderFee)}</b></div>` : ''}
      ${f.expressFee > 0 ? `<div class="pb-row"><span>快递费</span><b>¥${fmt(f.expressFee)}</b></div>` : ''}
      <div class="pb-row total"><span>实付</span><b>¥${fmt(f.totalPay)}</b></div>
      <p class="pb-note">其中商家实收 ¥${fmt(f.merchantReceives)}，平台服务费 ¥${fmt(f.platformFee)} 由商家承担</p>
    `;

    this._redrawQR();
  }

  _redrawQR() {
    const c = $('#pay-qr');
    if (!c || !this.order) return;
    drawPayQR(c, {
      channel: this.channel,
      amount: this.order.fees.totalPay,
      merchant: this.order.merchant.name,
      orderId: this.order.id,
    });
    const tip = $('#pay-tip');
    tip.textContent = this.channel === 'alipay'
      ? '打开支付宝扫一扫付款'
      : '打开微信扫一扫付款';
  }

  close(cancel) {
    $('#pay-modal').hidden = true;
    if (cancel) this.onCancel(this.order);
    this.order = null;
  }
}
