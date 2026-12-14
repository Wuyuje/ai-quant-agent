/**
 * 城境 · 玩家与商家聊天（买卖沟通）
 *
 * 设计：
 *   - 会话（conversation）：顾客 ⇄ 商家，一对一
 *   - 消息（message）：文本 / 图片（实物照片）/ 系统消息
 *   - 轮询获取新消息（P0 简化，P1 可换 WebSocket）
 *
 * 隐私：
 *   - 不放商家真实手机号给顾客（用会话内聊天代替）
 *   - 消息保留 90 天，之后清理
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_MESSAGES_PER_CONV = 500;
const RETENTION_DAYS = 90;

// 视频看货请求状态
const VIDEO_REQ = {
  PENDING: 'pending',     // 顾客发起，等商家响应
  ACCEPTED: 'accepted',   // 商家接了，正在录/直播
  UPLOADED: 'uploaded',   // 商家已上传视频
  DECLINED: 'declined',   // 商家忙，拒绝了
  CLOSED: 'closed',
};

class ChatStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'chat.json');
    this.uploadDir = path.join(dir, 'uploads');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(this.uploadDir)) fs.mkdirSync(this.uploadDir, { recursive: true });
    this.data = this._load();
    this._timer = null;
    this._cleanup();
  }

  _load() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      return { conversations: {}, messages: {} };
    }
  }

  _save() {
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    }, 80);
  }

  saveNow() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  // 会话 ID：顾客 + 商家 → 稳定 key（同一对只有一个会话）
  convId(customerId, merchantId) {
    const raw = `${customerId}::${merchantId}`;
    return 'c_' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16);
  }

  getOrCreateConv(customerId, customerName, merchantId, merchantName) {
    const id = this.convId(customerId, merchantId);
    if (!this.data.conversations[id]) {
      this.data.conversations[id] = {
        id,
        customerId,
        customerName,
        merchantId,
        merchantName,
        createdAt: Date.now(),
        lastMessageAt: Date.now(),
        lastPreview: '',
        unreadCustomer: 0,
        unreadMerchant: 0,
        // 看实物流
        videoRequests: [],     // 历史请求
        activeVideo: null,     // 当前进行中的请求
      };
      this.data.messages[id] = [];
      this._save();
    }
    const c = this.data.conversations[id];
    // 兼容旧数据结构
    if (!Array.isArray(c.videoRequests)) c.videoRequests = [];
    if (c.activeVideo === undefined) c.activeVideo = null;
    return c;
  }

  // 发消息
  send(convId, from, text, attachments = []) {
    const conv = this.data.conversations[convId];
    if (!conv) throw new Error('会话不存在');
    const list = this.data.messages[convId] || (this.data.messages[convId] = []);
    if (list.length >= MAX_MESSAGES_PER_CONV) {
      list.splice(0, list.length - MAX_MESSAGES_PER_CONV + 100);
    }
    const msg = {
      id: 'm_' + crypto.randomBytes(6).toString('hex'),
      convId,
      from,                        // 'customer' | 'merchant' | 'system'
      text: String(text || '').slice(0, 2000),
      attachments,                 // [{ type:'image', url, w, h }]
      ts: Date.now(),
    };
    list.push(msg);
    conv.lastMessageAt = msg.ts;
    conv.lastPreview = (msg.text || (attachments.length ? '[图片]' : '')).slice(0, 40);
    if (from === 'customer') conv.unreadMerchant++;
    if (from === 'merchant') conv.unreadCustomer++;
    this._save();
    return msg;
  }

  // 系统消息（订单状态等）
  sendSystem(convId, text) {
    return this.send(convId, 'system', text, []);
  }

  // 获取消息（支持增量：since 时间戳）
  getMessages(convId, since = 0) {
    const list = this.data.messages[convId] || [];
    return since > 0 ? list.filter((m) => m.ts > since) : list.slice();
  }

  markRead(convId, role) {
    const conv = this.data.conversations[convId];
    if (!conv) return;
    if (role === 'customer') conv.unreadCustomer = 0;
    if (role === 'merchant') conv.unreadMerchant = 0;
    this._save();
  }

  // 某用户的所有会话
  listForCustomer(customerId) {
    return Object.values(this.data.conversations)
      .filter((c) => c.customerId === customerId)
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  }
  listForMerchant(merchantId) {
    return Object.values(this.data.conversations)
      .filter((c) => c.merchantId === merchantId)
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  }

  // ── 视频看货请求 ──
  requestVideo(convId, customerId, note) {
    const conv = this.data.conversations[convId];
    if (!conv) throw new Error('会话不存在');
    if (conv.customerId !== customerId) throw new Error('无权操作');

    // 兼容早期会话（缺字段）
    if (!Array.isArray(conv.videoRequests)) conv.videoRequests = [];
    if (conv.activeVideo === undefined) conv.activeVideo = null;

    // 已有进行中的请求，直接返回
    if (conv.activeVideo && [VIDEO_REQ.PENDING, VIDEO_REQ.ACCEPTED].includes(conv.activeVideo.status)) {
      return conv.activeVideo;
    }
    const req = {
      id: 'v_' + crypto.randomBytes(6).toString('hex'),
      convId,
      note: String(note || '').slice(0, 200),
      status: VIDEO_REQ.PENDING,
      createdAt: Date.now(),
      respondedAt: null,
      videoUrl: null,
      thumbnail: null,
      duration: null,
    };
    conv.activeVideo = req;
    conv.videoRequests.push(req);
    if (conv.videoRequests.length > 30) conv.videoRequests.shift();

    // 同时发一条系统消息
    this.sendSystem(convId, '顾客请求看实物视频');
    this._save();
    return req;
  }

  respondVideo(convId, merchantId, action, payload = {}) {
    const conv = this.data.conversations[convId];
    if (!conv) throw new Error('会话不存在');
    if (conv.merchantId !== merchantId) throw new Error('无权操作');
    const req = conv.activeVideo;
    if (!req) throw new Error('没有进行中的视频请求');

    if (action === 'accept') {
      req.status = VIDEO_REQ.ACCEPTED;
      req.respondedAt = Date.now();
      // 通知顾客（P1 可在此触发 WebRTC 信令）
      this.sendSystem(convId, '商家已接单，正在准备实物视频');
    } else if (action === 'decline') {
      req.status = VIDEO_REQ.DECLINED;
      req.respondedAt = Date.now();
      this.sendSystem(convId, '商家暂时不方便拍摄，可稍后再试');
    } else if (action === 'upload') {
      req.status = VIDEO_REQ.UPLOADED;
      req.respondedAt = Date.now();
      req.videoUrl = payload.url || null;
      req.thumbnail = payload.thumbnail || null;
      req.duration = payload.duration || null;
      // 作为一条消息推送
      this.send(convId, 'merchant', payload.text || '这是实物视频', [
        { type: 'video', url: req.videoUrl, thumbnail: req.thumbnail, duration: req.duration },
      ]);
    } else if (action === 'close') {
      req.status = VIDEO_REQ.CLOSED;
    }
    this._save();
    return req;
  }

  // 清理过期消息
  _cleanup() {
    const cutoff = Date.now() - RETENTION_DAYS * 24 * 3600e3;
    let changed = false;
    for (const cid of Object.keys(this.data.messages)) {
      const before = this.data.messages[cid].length;
      this.data.messages[cid] = this.data.messages[cid].filter((m) => m.ts > cutoff);
      if (this.data.messages[cid].length !== before) changed = true;
    }
    for (const cid of Object.keys(this.data.conversations)) {
      if (this.data.conversations[cid].lastMessageAt < cutoff) {
        delete this.data.conversations[cid];
        delete this.data.messages[cid];
        changed = true;
      }
    }
    if (changed) this.saveNow();
  }
}

// ═══════════════════════════════════════════════
// 注册聊天 API
// ═══════════════════════════════════════════════
function mountChat(app, opts) {
  const { authRequired, fail, ok, DATA_DIR, express, upload, videoUpload } = opts;
  const chat = new ChatStore(DATA_DIR);

  // 与某商家开启/获取会话
  app.post('/api/chat/open', authRequired, (req, res) => {
    const { merchantId, merchantName } = req.body || {};
    if (!merchantId || !merchantName) return fail(res, 400, '缺少商家信息');
    const conv = chat.getOrCreateConv(
      req.user.id,
      req.user.profile.displayName || req.user.username,
      merchantId, merchantName
    );
    ok(res, { conversation: conv });
  });

  // 我的会话列表（顾客视角）
  app.get('/api/chat/conversations', authRequired, (req, res) => {
    ok(res, { conversations: chat.listForCustomer(req.user.id) });
  });

  // 商家视角：我的会话列表
  app.get('/api/chat/merchant/:merchantId/conversations', (req, res) => {
    ok(res, { conversations: chat.listForMerchant(req.params.merchantId) });
  });

  // 会话消息（增量拉取）
  app.get('/api/chat/:convId/messages', authRequired, (req, res) => {
    const conv = chat.data.conversations[req.params.convId];
    if (!conv) return fail(res, 404, '会话不存在');
    if (conv.customerId !== req.user.id) {
      // 商家端通过 merchantId 校验（P0 简化）
      if (req.query.merchantId !== conv.merchantId) return fail(res, 403, '无权查看');
    }
    const since = Number(req.query.since) || 0;
    const msgs = chat.getMessages(req.params.convId, since);
    chat.markRead(req.params.convId, req.query.merchantId ? 'merchant' : 'customer');
    ok(res, { messages: msgs, conversation: conv });
  });

  // 发消息
  app.post('/api/chat/:convId/messages', authRequired, (req, res) => {
    const conv = chat.data.conversations[req.params.convId];
    if (!conv) return fail(res, 404, '会话不存在');
    const role = req.body.role === 'merchant' && req.query.merchantId === conv.merchantId
      ? 'merchant' : 'customer';
    if (role === 'customer' && conv.customerId !== req.user.id) return fail(res, 403, '无权发送');
    const { text, attachments } = req.body || {};
    if ((!text || !text.trim()) && (!attachments || !attachments.length)) {
      return fail(res, 400, '消息不能为空');
    }
    const msg = chat.send(req.params.convId, role, text, attachments || []);
    ok(res, { message: msg });
  });

  // 上传实物照片（商家发给顾客看货）
  app.post('/api/chat/upload', authRequired, upload.single('photo'), (req, res) => {
    if (!req.file) return fail(res, 400, '没有收到图片');
    const url = '/uploads/' + req.file.filename;
    ok(res, { url, size: req.file.size, mime: req.file.mimetype });
  });

  // ── 视频看货：顾客发起请求 ──
  app.post('/api/chat/:convId/video/request', authRequired, (req, res) => {
    const conv = chat.data.conversations[req.params.convId];
    if (!conv) return fail(res, 404, '会话不存在');
    try {
      const r = chat.requestVideo(req.params.convId, req.user.id, req.body.note);
      ok(res, { request: r });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 视频看货：商家响应（接单 / 拒绝 / 上传）──
  app.post('/api/chat/:convId/video/respond', (req, res) => {
    const conv = chat.data.conversations[req.params.convId];
    if (!conv) return fail(res, 404, '会话不存在');
    const { merchantId, action, url, thumbnail, duration, text } = req.body || {};
    try {
      const r = chat.respondVideo(req.params.convId, merchantId, action, { url, thumbnail, duration, text });
      ok(res, { request: r });
    } catch (e) { fail(res, 400, e.message); }
  });

  // ── 视频看货：查询当前状态（顾客轮询）──
  app.get('/api/chat/:convId/video/status', authRequired, (req, res) => {
    const conv = chat.data.conversations[req.params.convId];
    if (!conv) return fail(res, 404, '会话不存在');
    if (conv.customerId !== req.user.id && req.query.merchantId !== conv.merchantId) {
      return fail(res, 403, '无权查看');
    }
    ok(res, { request: conv.activeVideo || null, requests: (conv.videoRequests || []).slice(-5) });
  });

  // ── 上传实物视频（商家）──
  app.post('/api/chat/upload-video', authRequired, videoUpload.single('video'), (req, res) => {
    if (!req.file) return fail(res, 400, '没有收到视频');
    const url = '/uploads/' + req.file.filename;
    ok(res, { url, size: req.file.size, mime: req.file.mimetype, duration: req.body.duration || null });
  });

  // ── 实时视频：WebRTC 信令中转（P1，先预留接口）──
  const signals = {};   // convId → [signals]
  app.post('/api/chat/:convId/rtc/signal', authRequired, (req, res) => {
    const { to, type, payload } = req.body || {};
    const key = req.params.convId;
    if (!signals[key]) signals[key] = [];
    signals[key].push({ from: req.user.id, to, type, payload, ts: Date.now() });
    if (signals[key].length > 200) signals[key].splice(0, 50);
    ok(res, {});
  });
  app.get('/api/chat/:convId/rtc/signal', authRequired, (req, res) => {
    const key = req.params.convId;
    const since = Number(req.query.since) || 0;
    const list = (signals[key] || []).filter((s) => s.ts > since && s.to === req.user.id);
    ok(res, { signals: list, serverTime: Date.now() });
  });

  // 静态提供上传的图片
  app.use('/uploads', express.static(chat.uploadDir, {
    maxAge: '7d',
    setHeaders: (r) => r.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  }));

  return { chat };
}

module.exports = { ChatStore, mountChat, VIDEO_REQ };
