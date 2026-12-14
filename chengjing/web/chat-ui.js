// ═══════════════════════════════════════════════
// 城境 · 聊天面板（顾客 ⇄ 商家）
//   文字 + 图片（看实物）+ 快捷话术
//   轮询拉取新消息
// ═══════════════════════════════════════════════
const $ = (s) => document.querySelector(s);

const QUICK_PHRASES = [
  '这个有货吗？',
  '能便宜点吗？',
  '可以看下实物照片吗？',
  '现在下单多久能送到？',
  '能送到中山路吗？',
  '有没有其他规格？',
];

export class ChatUI {
  constructor(opts = {}) {
    this.apiBase = opts.apiBase || '';
    this.token = opts.getToken || (() => null);
    this.conv = null;
    this.pollTimer = null;
    this.lastTs = 0;
    this._build();
  }

  async api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (!(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const t = this.token();
    if (t) headers.Authorization = 'Bearer ' + t;
    const res = await fetch(this.apiBase + path, { ...opts, headers });
    let d = null;
    try { d = await res.json(); } catch (e) {}
    if (!res.ok || (d && d.ok === false)) throw new Error((d && d.error) || '请求失败');
    return d;
  }

  _build() {
    const wrap = document.createElement('div');
    wrap.className = 'chat-panel';
    wrap.id = 'chat-panel';
    wrap.hidden = true;
    wrap.innerHTML = `
      <header class="chat-head">
        <div class="chat-avatar" id="chat-avatar">店</div>
        <div class="chat-title">
          <b id="chat-name">商家</b>
          <span id="chat-sub">在线 · 通常几分钟内回复</span>
        </div>
        <button class="chat-close" id="chat-close">
          <svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      </header>

      <div class="chat-body" id="chat-body">
        <div class="chat-empty" id="chat-empty">
          <p>直接问商家：有没有货、能不能便宜、要实物照片</p>
        </div>
      </div>

      <div class="chat-quick" id="chat-quick"></div>

      <div class="chat-input-row">
        <button class="chat-img-btn" id="chat-img-btn" title="看实物">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-4 4-2-2-4 4"/>
          </svg>
        </button>
        <input id="chat-input" type="text" placeholder="输入消息…" maxlength="500" autocomplete="off" />
        <button class="chat-send" id="chat-send">发送</button>
      </div>
      <input type="file" id="chat-file" accept="image/*" hidden />
    `;
    document.body.appendChild(wrap);

    // 快捷话术
    const q = $('#chat-quick');
    q.innerHTML = QUICK_PHRASES.map((p) => `<button class="quick-phrase">${p}</button>`).join('');
    q.querySelectorAll('.quick-phrase').forEach((b) => {
      b.addEventListener('click', () => {
        $('#chat-input').value = b.textContent;
        $('#chat-input').focus();
      });
    });

    $('#chat-close').addEventListener('click', () => this.close());
    $('#chat-send').addEventListener('click', () => this.send());
    $('#chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.send(); }
    });
    $('#chat-img-btn').addEventListener('click', () => this.requestVideo());
    // 商家端可用：上传图片
    $('#chat-file').addEventListener('change', (e) => this._uploadPhoto(e.target.files[0]));
  }

  // 打开与某商家的会话
  async open(merchantId, merchantName) {
    try {
      const d = await this.api('/api/chat/open', {
        method: 'POST',
        body: JSON.stringify({ merchantId, merchantName }),
      });
      this.conv = d.conversation;
      this.lastTs = 0;
      this._renderedIds = new Set();
      $('#chat-name').textContent = merchantName;
      $('#chat-avatar').textContent = merchantName.slice(0, 1);
      $('#chat-body').innerHTML = '';
      $('#chat-panel').hidden = false;
      await this.loadMessages();
      this.startPoll();
      setTimeout(() => $('#chat-input').focus(), 200);
      return true;
    } catch (e) {
      if (window.__CRToast) window.__CRToast('打开聊天失败：' + e.message, 'warn');
      return false;
    }
  }

  close() {
    $('#chat-panel').hidden = true;
    this.stopPoll();
    this.stopVideoPoll();
    this.conv = null;
  }

  async loadMessages() {
    if (!this.conv) return;
    try {
      const d = await this.api(`/api/chat/${this.conv.id}/messages?since=${this.lastTs}`);
      if (d.messages && d.messages.length) {
        $('#chat-empty') && $('#chat-empty').remove();
        if (!this._renderedIds) this._renderedIds = new Set();
        d.messages.forEach((m) => {
          if (this._renderedIds.has(m.id)) return;   // 已渲染过就跳过
          this._renderedIds.add(m.id);
          this._render(m);
          this.lastTs = Math.max(this.lastTs, m.ts);
        });
        this._scrollBottom();
      }
    } catch (e) { /* 静默重试 */ }
  }

  _render(m) {
    const body = $('#chat-body');
    const el = document.createElement('div');
    if (m.from === 'system') {
      el.className = 'chat-msg system';
      el.textContent = m.text;
    } else {
      const mine = m.from === 'customer';
      el.className = 'chat-msg ' + (mine ? 'mine' : 'theirs');
      const t = new Date(m.ts);
      const hh = String(t.getHours()).padStart(2, '0');
      const mm = String(t.getMinutes()).padStart(2, '0');
      el.innerHTML = `
        <div class="bubble">
          ${m.text ? `<p>${this._esc(m.text)}</p>` : ''}
          ${(m.attachments || []).map((a) => {
            if (a.type === 'image') return `<img src="${a.url}" alt="实物照片" loading="lazy" />`;
            if (a.type === 'video') return `
              <div class="video-msg">
                <video src="${a.url}" controls playsinline preload="metadata"
                       ${a.thumbnail ? `poster="${a.thumbnail}"` : ''}></video>
                ${a.duration ? `<span class="video-dur">${a.duration}</span>` : ''}
              </div>`;
            return '';
          }).join('')}
        </div>
        <span class="chat-time">${hh}:${mm}</span>
      `;
    }
    body.appendChild(el);
  }

  _esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  _scrollBottom() {
    const body = $('#chat-body');
    if (body) body.scrollTop = body.scrollHeight;
  }

  async send() {
    if (!this.conv) return;
    const input = $('#chat-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    try {
      const d = await this.api(`/api/chat/${this.conv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text, role: 'customer' }),
      });
      if (this._renderedIds) this._renderedIds.add(d.message.id);
      this._render(d.message);
      this.lastTs = Math.max(this.lastTs, d.message.ts);
      this._scrollBottom();
      // 模拟商家自动回复（P0 演示用；接入真实商家后台后移除）
      this._autoReply(text);
    } catch (e) {
      if (window.__CRToast) window.__CRToast('发送失败：' + e.message, 'warn');
    }
  }

  // 商家自动回复（演示）
  _autoReply(text) {
    const replies = [
      { test: /有货|在吗/, reply: '有货的，现在就可以下单。' },
      { test: /便宜|优惠|少点/, reply: '满 50 减 5，已经很实惠了。' },
      { test: /照片|实物|看看/, reply: '好的，我拍张照片给你看。', photo: true },
      { test: /多久|送到|配送/, reply: '3 公里内一般 30 分钟送到。' },
      { test: /规格|别的|其他/, reply: '还有一个大包装的，要不要看看？' },
    ];
    let picked = null;
    for (const r of replies) { if (r.test.test(text)) { picked = r; break; } }
    if (!picked) picked = { reply: '收到，马上给你看。' };

    setTimeout(async () => {
      if (!this.conv) return;
      try {
        if (picked.photo) {
          // 演示：生成一张"实物照片"占位图
          const img = this._makeDemoPhoto();
          const d = await this.api(`/api/chat/${this.conv.id}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              text: '这是刚拍的，新鲜得很。',
              role: 'merchant',
              attachments: [{ type: 'image', url: img }],
            }),
          });
          if (this._renderedIds) this._renderedIds.add(d.message.id);
          this._render(d.message);
        } else {
          const d = await this.api(`/api/chat/${this.conv.id}/messages`, {
            method: 'POST',
            body: JSON.stringify({ text: picked.reply, role: 'merchant' }),
          });
          if (this._renderedIds) this._renderedIds.add(d.message.id);
          this._render(d.message);
        }
        this.lastTs = Date.now();
        this._scrollBottom();
      } catch (e) {}
    }, 1200 + Math.random() * 800);
  }

  // ── 看实物：向商家发起视频请求 ──
  async requestVideo(note) {
    if (!this.conv) return;
    try {
      const d = await this.api(`/api/chat/${this.conv.id}/video/request`, {
        method: 'POST',
        body: JSON.stringify({ note: note || '我想看看实物' }),
      });
      this.activeVideo = d.request;
      this._renderVideoCard(d.request);
      this._scrollBottom();
      this.startVideoPoll();
      // 演示：模拟商家 2 秒后接单
      this._demoMerchantVideoFlow(d.request);
    } catch (e) {
      if (window.__CRToast) window.__CRToast('发起看实物失败：' + e.message, 'warn');
    }
  }

  // 视频请求卡片（显示状态）
  _renderVideoCard(req) {
    const body = $('#chat-body');
    const el = document.createElement('div');
    el.className = 'chat-video-card';
    el.id = 'video-card-' + req.id;
    el.innerHTML = this._videoCardHtml(req);
    body.appendChild(el);
    return el;
  }

  _videoCardHtml(req) {
    const S = {
      pending: { label: '等待商家响应', cls: 'wait' },
      accepted: { label: '商家正在拍摄', cls: 'ing' },
      uploaded: { label: '视频已发送', cls: 'done' },
      declined: { label: '商家暂时不方便', cls: 'no' },
      closed: { label: '已结束', cls: 'no' },
    }[req.status] || { label: req.status, cls: '' };
    return `
      <div class="vc-inner">
        <div class="vc-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3z"/>
          </svg>
        </div>
        <div class="vc-main">
          <b>看实物</b>
          <span>${req.note || '我想看看实物'}</span>
        </div>
        <span class="vc-status ${S.cls}">${S.label}</span>
      </div>
    `;
  }

  _updateVideoCard(req) {
    const el = document.getElementById('video-card-' + req.id);
    if (el) el.innerHTML = this._videoCardHtml(req);
  }

  startVideoPoll() {
    this.stopVideoPoll();
    this.videoPollTimer = setInterval(async () => {
      if (!this.conv) return;
      try {
        const d = await this.api(`/api/chat/${this.conv.id}/video/status`);
        if (d.request) {
          this.activeVideo = d.request;
          this._updateVideoCard(d.request);
          if (d.request.status === 'uploaded') this.stopVideoPoll();
        }
      } catch (e) {}
    }, 3000);
  }
  stopVideoPoll() {
    if (this.videoPollTimer) { clearInterval(this.videoPollTimer); this.videoPollTimer = null; }
  }

  // 演示：商家接单 → 上传视频（P1 换成真实商家操作）
  _demoMerchantVideoFlow(req) {
    if (!this.conv) return;
    setTimeout(async () => {
      if (!this.conv) return;
      try {
        // 接单
        await fetch(this.apiBase + `/api/chat/${this.conv.id}/video/respond`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ merchantId: this.conv.merchantId, action: 'accept' }),
        });
        await this.loadMessages();
        this._scrollBottom();
      } catch (e) {}

      // 3 秒后上传演示视频
      setTimeout(async () => {
        if (!this.conv) return;
        try {
          const demoVideo = await this._makeDemoVideo();
          const resp = await fetch(this.apiBase + `/api/chat/${this.conv.id}/video/respond`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              merchantId: this.conv.merchantId,
              action: 'upload',
              url: demoVideo.url,
              thumbnail: '/media/poster.jpg',
              duration: demoVideo.duration,
              text: '这是刚拍的实物，看看合不合适',
            }),
          });
          if (!resp.ok) {
            const t = await resp.text();
            throw new Error('上传响应 ' + resp.status + ': ' + t.slice(0, 100));
          }
          await this.loadMessages();
          this._scrollBottom();
          this.stopVideoPoll();
        } catch (e) {
          console.warn('[Chat] 视频上传/发送失败:', e && e.message);
        }
      }, 3200);
    }, 2000);
  }

  // 演示用实物视频（预生成的 webm，放在 web/media/）
  //   真实场景：商家用手机拍摄后上传（_uploadVideo 走同一接口）
  async _makeDemoVideo() {
    if (this._cachedDemoVideo) return this._cachedDemoVideo;
    // 直接用 web/media 下的预置视频，无需客户端录制
    const url = '/media/demo-goods.webm';
    // 校验文件可访问
    try {
      const head = await fetch(url, { method: 'HEAD' });
      if (!head.ok) throw new Error('视频文件不存在');
    } catch (e) {
      console.warn('[Chat] 演示视频不可用:', e.message);
      return { url: '', duration: '0:04' };
    }
    this._cachedDemoVideo = { url, duration: '0:04' };
    return this._cachedDemoVideo;
  }

  // 演示用"实物照片"（canvas 生成，P1 换真实上传）
  _makeDemoPhoto() {
    const cv = document.createElement('canvas');
    cv.width = 320; cv.height = 240;
    const c = cv.getContext('2d');
    const g = c.createLinearGradient(0, 0, 0, 240);
    g.addColorStop(0, '#e8dcc8'); g.addColorStop(1, '#c8b89c');
    c.fillStyle = g; c.fillRect(0, 0, 320, 240);
    // 画个货架感
    c.fillStyle = '#8a6a48';
    c.fillRect(0, 190, 320, 50);
    // 商品堆
    for (let i = 0; i < 5; i++) {
      c.fillStyle = ['#d8a860', '#c87848', '#e8c878', '#a86848', '#e8b878'][i];
      c.beginPath();
      c.roundRect ? c.roundRect(30 + i * 55, 130 + (i % 2) * 15, 46, 60, 6)
        : c.rect(30 + i * 55, 130 + (i % 2) * 15, 46, 60);
      c.fill();
    }
    c.fillStyle = '#4a3a2a';
    c.font = 'bold 16px "Noto Sans SC", sans-serif';
    c.fillText('实物拍摄', 20, 30);
    return cv.toDataURL('image/jpeg', 0.85);
  }

  async _uploadPhoto(file) {
    if (!file || !this.conv) return;
    try {
      const fd = new FormData();
      fd.append('photo', file);
      const d = await this.api('/api/chat/upload', { method: 'POST', body: fd });
      const m = await this.api(`/api/chat/${this.conv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          text: '',
          attachments: [{ type: 'image', url: d.url }],
        }),
      });
      this._render(m.message);
      this._scrollBottom();
    } catch (e) {
      if (window.__CRToast) window.__CRToast('上传失败：' + e.message, 'warn');
    }
  }

  startPoll() {
    this.stopPoll();
    this.pollTimer = setInterval(() => this.loadMessages(), 3500);
  }
  stopPoll() {
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
  }
}
