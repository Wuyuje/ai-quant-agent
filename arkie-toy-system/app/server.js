/**
 * Arkie Toy System · 后端服务
 * 零依赖（只用 Node 内置模块），无需 npm install
 *
 * 职责：
 *   1. 接收订单（钱包 + 收货信息 + 订单金额）
 *   2. 链上监听：自动核对用户是否真的转了 15 ARK
 *   3. 质押记录：管理员录入人工质押信息
 *   4. 返还引擎：定时算收益 → 生成返还清单
 *   5. 分润引擎：算 4 人分润 → 生成分润清单
 *   6. 工厂对接：导出订单 CSV
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ═══════════════ 配置 ═══════════════ */

const CONFIG = {
  port: Number(process.env.PORT || 10500),
  arkToken: '0xCae117ca6Bc8A341D2E7207F30E180f0e5618B9D',
  arkPair:  '0xCAaF3c41a40103a23Eeaa4BbA468AF3cF5b0e0D8',
  usdt:     '0x55d398326f99059fF775485246999027B3197955',
  payTo:    process.env.PAY_TO || '0x1b9f458773d18B4e1AAf5b896721697215C4a68b',
  priceArk: 15,
  toyCostCny: 31500,           // 分：¥315.00（玩具 300 + 邮费 15）
  cnyPerUsdt: 7.1,             // 人民币/美元汇率
  slippageBps: 100,            // 1%
  rpc: [
    'https://bsc.blockrazor.xyz',
    'https://bsc.publicnode.com',
    'https://bsc-mainnet.public.blastapi.io',
    'https://1rpc.io/bnb'
  ],
  // 链上确认：一笔订单匹配到账金额的容差（ARK）
  amountTolerance: 0.05
};

// 4 位合伙人（部署前按实际地址修改）
const PARTNERS = [
  { name: '合伙人 A', addr: '0x0000000000000000000000000000000000000001', share: 2500 },
  { name: '合伙人 B', addr: '0x0000000000000000000000000000000000000002', share: 2500 },
  { name: '合伙人 C', addr: '0x0000000000000000000000000000000000000003', share: 2500 },
  { name: '合伙人 D', addr: '0x0000000000000000000000000000000000000004', share: 2500 }
];

const DATA_DIR = path.join(__dirname, 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const PAYOUTS_FILE = path.join(DATA_DIR, 'payouts.json');
const STAKES_FILE = path.join(DATA_DIR, 'stakes.json');

/* ═══════════════ 存储层 ═══════════════ */

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function readJSON(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

let writeQueue = Promise.resolve();
function writeJSON(file, data) {
  writeQueue = writeQueue.then(() => new Promise((resolve) => {
    const tmp = file + '.tmp';
    fs.writeFile(file + '.tmp', JSON.stringify(data, null, 2), (err) => {
      if (!err) fs.renameSync(tmp, file);
      resolve();
    });
  }));
  return writeQueue;
}

/* ═══════════════ RPC ═══════════════ */

let rpcIdx = 0;

function rpcCall(method, params) {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const tryNext = () => {
      if (attempt >= CONFIG.rpc.length) return reject(new Error('all rpc failed'));
      const url = CONFIG.rpc[(rpcIdx + attempt) % CONFIG.rpc.length];
      attempt++;
      const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
      const u = new URL(url);
      const req = require('https').request({
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
        timeout: 15000
      }, (res) => {
        let buf = '';
        res.on('data', (c) => buf += c);
        res.on('end', () => {
          try {
            const j = JSON.parse(buf);
            if (j.error) return tryNext();
            rpcIdx = (rpcIdx + attempt - 1) % CONFIG.rpc.length;
            resolve(j.result);
          } catch (e) { tryNext(); }
        });
      });
      req.on('error', tryNext);
      req.on('timeout', () => { req.destroy(); tryNext(); });
      req.write(body);
      req.end();
    };
    tryNext();
  });
}

/* ═══════════════ 链上读取 ═══════════════ */

async function getArkPrice() {
  const res = await rpcCall('eth_call', [
    { to: CONFIG.arkPair, data: '0x0902f1ac' }, 'latest'
  ]);
  if (!res || res.length < 130) return null;
  const h = res.slice(2);
  const r0 = Number(BigInt('0x' + h.slice(0, 64))) / 1e18;
  const r1 = Number(BigInt('0x' + h.slice(64, 128))) / 1e18;
  // token0 = USDT, token1 = ARK（实测）
  const usdtIn = Math.max(r0, r1);
  const arkIn = Math.min(r0, r1);
  if (!arkIn) return null;
  return usdtIn / arkIn;
}

/**
 * 计算当前成本需要多少 ARK
 * cost = (315元 / ARK价格) * (1 + 滑点)
 */
async function calcCostArk() {
  const price = await getArkPrice();
  if (!price) return null;
  const costCny = CONFIG.toyCostCny / 100;                    // 元
  const costUsdt = costCny / CONFIG.cnyPerUsdt;               // 元 → USDT
  let costArk = costUsdt / price;                             // USDT → ARK
  costArk = costArk * (1 + CONFIG.slippageBps / 10000);       // 加滑点
  return {
    price, cnyPerUsdt: CONFIG.cnyPerUsdt, costCny,
    costUsdt: +costUsdt.toFixed(4),
    costArk: +costArk.toFixed(6),
    stakeArk: +(CONFIG.priceArk - costArk).toFixed(6)
  };
}

/**
 * 查某个地址在最近 N 个区块内，是否向收款地址转过 amount 个 ARK
 * 返回 { found, txHash, amount, block }
 */
async function findIncomingTransfer(fromAddr, amount, lookbackBlocks = 200000) {
  const latest = await rpcCall('eth_blockNumber', []);
  if (!latest) return { found: false, error: 'no latest block' };
  const latestNum = parseInt(latest, 16);
  const from = Math.max(0, latestNum - lookbackBlocks);

  const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const fromTopic = '0x' + fromAddr.replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const toTopic = '0x' + CONFIG.payTo.replace(/^0x/, '').toLowerCase().padStart(64, '0');

  const CHUNK = 45000;
  for (let start = latestNum; start > from; start -= CHUNK) {
    const end = start;
    const begin = Math.max(from, start - CHUNK);
    try {
      const logs = await rpcCall('eth_getLogs', [{
        fromBlock: '0x' + begin.toString(16),
        toBlock: '0x' + end.toString(16),
        address: CONFIG.arkToken,
        topics: [TRANSFER_TOPIC, fromTopic, toTopic]
      }]);
      if (logs && logs.length) {
        for (const lg of logs) {
          const val = Number(BigInt(lg.data)) / 1e18;
          if (Math.abs(val - amount) <= CONFIG.amountTolerance || val >= amount) {
            return {
              found: true,
              txHash: lg.transactionHash,
              amount: val,
              block: parseInt(lg.blockNumber, 16)
            };
          }
        }
      }
    } catch (e) { /* 继续往前找 */ }
  }
  return { found: false };
}

/* ═══════════════ 订单 ═══════════════ */

function genOrderId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `AQI${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

const ORDER_STATUS = {
  PENDING: '待核对到账',
  VERIFIED: '已确认到账',
  SHIPPED: '已发货',
  DONE: '已完成',
  FAILED: '异常'
};

/* ═══════════════ HTTP 服务 ═══════════════ */

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let buf = '';
    req.on('data', (c) => { buf += c; if (buf.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(JSON.parse(buf || '{}')); } catch (e) { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (req.method === 'OPTIONS') return sendJSON(res, 200, {});

  try {
    /* ── 健康检查 ── */
    if (p === '/api/health') {
      return sendJSON(res, 200, { ok: true, ts: Date.now() });
    }

    /* ── 实时价格 + 成本折算 ── */
    if (p === '/api/price') {
      const c = await calcCostArk();
      if (!c) return sendJSON(res, 502, { error: 'price unavailable' });
      return sendJSON(res, 200, c);
    }

    /* ── 订单列表（后台） ── */
    if (p === '/api/orders') {
      const orders = readJSON(ORDERS_FILE, []);
      const status = url.searchParams.get('status');
      const list = status ? orders.filter(o => o.status === status) : orders;
      return sendJSON(res, 200, { total: orders.length, orders: list });
    }

    /* ── 提交订单 ── */
    if (p === '/api/order' && req.method === 'POST') {
      const b = await readBody(req);
      const wallet = String(b.wallet || '').trim();
      const name = String(b.name || '').trim();
      const phone = String(b.phone || '').trim();
      const address = String(b.address || '').trim();
      const note = String(b.note || '').trim();
      const referrer = String(b.referrer || '').trim();

      if (!/^0x[0-9a-fA-F]{40}$/.test(wallet))
        return sendJSON(res, 400, { error: '钱包地址格式不正确' });
      if (!name) return sendJSON(res, 400, { error: '请填写收件人姓名' });
      if (!/^[\d+\-\s()]{6,20}$/.test(phone)) return sendJSON(res, 400, { error: '手机号格式不正确' });
      if (address.length < 8) return sendJSON(res, 400, { error: '收货地址不完整' });

      const orders = readJSON(ORDERS_FILE, []);
      const dup = orders.find(o => o.wallet.toLowerCase() === wallet.toLowerCase());
      if (dup) return sendJSON(res, 409, { error: '该钱包已登记过订单', orderId: dup.orderId });

      const c = await calcCostArk().catch(() => null);

      const order = {
        orderId: genOrderId(),
        wallet,
        name, phone, address, note, referrer,
        amountArk: CONFIG.priceArk,
        arkPriceAtOrder: c ? c.price : null,
        costArk: c ? c.costArk : null,
        stakeArk: c ? c.stakeArk : null,
        status: ORDER_STATUS.PENDING,
        txHash: '',
        verifiedAt: 0,
        shippedAt: 0,
        expressNo: '',
        createdAt: Date.now()
      };
      orders.push(order);
      await writeJSON(ORDERS_FILE, orders);

      return sendJSON(res, 200, { ok: true, orderId: order.orderId, order });
    }

    /* ── 核对链上到账（手动触发或定时） ── */
    if (p === '/api/order/verify' && req.method === 'POST') {
      const b = await readBody(req);
      const orderId = String(b.orderId || '');
      const orders = readJSON(ORDERS_FILE, []);
      const idx = orders.findIndex(o => o.orderId === orderId);
      if (idx < 0) return sendJSON(res, 404, { error: '订单不存在' });

      const o = orders[idx];
      const r = await findIncomingTransfer(o.wallet, o.amountArk);
      if (r.found) {
        o.status = ORDER_STATUS.VERIFIED;
        o.txHash = r.txHash;
        o.verifiedAt = Date.now();
        o.receivedArk = r.amount;
        await writeJSON(ORDERS_FILE, orders);
        return sendJSON(res, 200, { ok: true, verified: true, txHash: r.txHash, amount: r.amount });
      }
      return sendJSON(res, 200, { ok: true, verified: false, message: '未找到匹配的链上转账' });
    }

    /* ── 批量核对 ── */
    if (p === '/api/orders/verify-all' && req.method === 'POST') {
      const orders = readJSON(ORDERS_FILE, []);
      let verified = 0;
      for (const o of orders) {
        if (o.status !== ORDER_STATUS.PENDING) continue;
        try {
          const r = await findIncomingTransfer(o.wallet, o.amountArk);
          if (r.found) {
            o.status = ORDER_STATUS.VERIFIED;
            o.txHash = r.txHash;
            o.verifiedAt = Date.now();
            o.receivedArk = r.amount;
            verified++;
          }
        } catch (e) {}
      }
      await writeJSON(ORDERS_FILE, orders);
      return sendJSON(res, 200, { ok: true, verified });
    }

    /* ── 标记发货 ── */
    if (p === '/api/order/ship' && req.method === 'POST') {
      const b = await readBody(req);
      const orders = readJSON(ORDERS_FILE, []);
      const idx = orders.findIndex(o => o.orderId === String(b.orderId || ''));
      if (idx < 0) return sendJSON(res, 404, { error: '订单不存在' });
      orders[idx].status = ORDER_STATUS.SHIPPED;
      orders[idx].expressNo = String(b.expressNo || '');
      orders[idx].shippedAt = Date.now();
      await writeJSON(ORDERS_FILE, orders);
      return sendJSON(res, 200, { ok: true, order: orders[idx] });
    }

    /* ── 查询订单（用户端） ── */
    if (p === '/api/track') {
      const key = String(url.searchParams.get('key') || '').trim().toLowerCase();
      if (!key) return sendJSON(res, 400, { error: '请输入订单号或钱包地址' });
      const orders = readJSON(ORDERS_FILE, []);
      const o = orders.find(x =>
        x.orderId.toLowerCase() === key ||
        x.wallet.toLowerCase() === key
      );
      if (!o) return sendJSON(res, 404, { error: '未找到订单' });
      return sendJSON(res, 200, {
        orderId: o.orderId,
        status: o.status,
        name: o.name,
        expressNo: o.expressNo,
        createdAt: o.createdAt
      });
    }

    /* ── 导出工厂订单 CSV ── */
    if (p === '/api/export') {
      const orders = readJSON(ORDERS_FILE, [])
        .filter(o => o.status === ORDER_STATUS.VERIFIED || o.status === ORDER_STATUS.SHIPPED);
      const esc = (s) => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
      const head = ['订单号', '收件人', '手机号', '收货地址', '备注', '登记时间'];
      const rows = orders.map(o => [
        o.orderId, o.name, o.phone, o.address, o.note,
        new Date(o.createdAt).toLocaleString('zh-CN')
      ].map(esc).join(','));
      const csv = '\uFEFF' + [head.map(esc).join(','), ...rows].join('\r\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="factory-orders-${Date.now()}.csv"`
      });
      return res.end(csv);
    }

    /* ── 质押记录（管理员人工录入） ── */
    if (p === '/api/stake' && req.method === 'POST') {
      const b = await readBody(req);
      const stakes = readJSON(STAKES_FILE, []);
      const rec = {
        id: 'STK' + Date.now(),
        amountArk: Number(b.amountArk || 0),
        txHash: String(b.txHash || ''),
        note: String(b.note || ''),
        createdAt: Date.now()
      };
      stakes.push(rec);
      await writeJSON(STAKES_FILE, stakes);
      return sendJSON(res, 200, { ok: true, record: rec });
    }

    if (p === '/api/stakes') {
      return sendJSON(res, 200, { stakes: readJSON(STAKES_FILE, []) });
    }

    /* ── 返还清单 ── */
    if (p === '/api/payouts') {
      return sendJSON(res, 200, { payouts: readJSON(PAYOUTS_FILE, []) });
    }

    if (p === '/api/payout/generate' && req.method === 'POST') {
      const b = await readBody(req);
      const perPeriod = Number(b.perPeriod || 1);
      const orders = readJSON(ORDERS_FILE, []);
      const payouts = readJSON(PAYOUTS_FILE, []);
      const active = orders.filter(o =>
        o.status === ORDER_STATUS.VERIFIED || o.status === ORDER_STATUS.SHIPPED || o.status === ORDER_STATUS.DONE
      );
      const items = [];
      for (const o of active) {
        const paid = payouts
          .filter(x => x.type === '客户返还' && x.target === o.wallet)
          .reduce((s, x) => s + x.amount, 0);
        const remain = CONFIG.priceArk - paid;
        if (remain <= 0) continue;
        const amount = Math.min(perPeriod, remain);
        const rec = {
          id: 'PO' + Date.now() + Math.random().toString(36).slice(2, 6),
          type: '客户返还', target: o.wallet, orderId: o.orderId,
          amount: +amount.toFixed(6), status: '待执行', createdAt: Date.now()
        };
        payouts.push(rec); items.push(rec);
      }
      await writeJSON(PAYOUTS_FILE, payouts);
      return sendJSON(res, 200, { ok: true, count: items.length, items });
    }

    if (p === '/api/profit/calc' && req.method === 'POST') {
      const b = await readBody(req);
      const total = Number(b.total || 0);
      if (!total || total <= 0) return sendJSON(res, 400, { error: '金额需大于 0' });
      const shares = PARTNERS.map(pt => ({
        name: pt.name, addr: pt.addr, share: pt.share / 10000,
        amount: +(total * pt.share / 10000).toFixed(6)
      }));
      return sendJSON(res, 200, { total, shares });
    }

    if (p === '/api/profit/distribute' && req.method === 'POST') {
      const b = await readBody(req);
      const total = Number(b.total || 0);
      if (!total || total <= 0) return sendJSON(res, 400, { error: '金额需大于 0' });
      const payouts = readJSON(PAYOUTS_FILE, []);
      const items = [];
      for (const pt of PARTNERS) {
        const amount = +(total * pt.share / 10000).toFixed(6);
        if (amount <= 0) continue;
        const rec = {
          id: 'PO' + Date.now() + Math.random().toString(36).slice(2, 6),
          type: '合伙人分润', target: pt.addr, name: pt.name,
          amount, status: '待执行', createdAt: Date.now()
        };
        payouts.push(rec); items.push(rec);
      }
      await writeJSON(PAYOUTS_FILE, payouts);
      return sendJSON(res, 200, { ok: true, items });
    }

    if (p === '/api/payout/execute' && req.method === 'POST') {
      const b = await readBody(req);
      const payouts = readJSON(PAYOUTS_FILE, []);
      const rec = payouts.find(x => x.id === String(b.id || ''));
      if (!rec) return sendJSON(res, 404, { error: '记录不存在' });
      rec.status = '已执行';
      rec.executedAt = Date.now();
      rec.txHash = String(b.txHash || '');
      await writeJSON(PAYOUTS_FILE, payouts);
      return sendJSON(res, 200, { ok: true, record: rec });
    }

    /* ── 后台页面 ── */
    if (p === '/admin' || p === '/admin.html') {
      const file = path.join(__dirname, 'admin.html');
      if (fs.existsSync(file)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(file));
      }
    }

    /* ── 统计概览 ── */
    if (p === '/api/stats') {
      const orders = readJSON(ORDERS_FILE, []);
      const stakes = readJSON(STAKES_FILE, []);
      const totalArk = orders.reduce((s, o) => s + (o.receivedArk || 0), 0);
      const stakedArk = stakes.reduce((s, x) => s + x.amountArk, 0);
      return sendJSON(res, 200, {
        orders: orders.length,
        pending: orders.filter(o => o.status === ORDER_STATUS.PENDING).length,
        verified: orders.filter(o => o.status === ORDER_STATUS.VERIFIED).length,
        shipped: orders.filter(o => o.status === ORDER_STATUS.SHIPPED).length,
        totalArkIn: totalArk,
        totalStakedArk: stakedArk,
        costPoolArk: totalArk - stakedArk
      });
    }

    return sendJSON(res, 404, { error: 'not found' });
  } catch (e) {
    return sendJSON(res, 500, { error: String(e.message || e) });
  }
});

server.listen(CONFIG.port, '0.0.0.0', () => {
  console.log(`[arkie-toy] 后端服务启动 http://0.0.0.0:${CONFIG.port}`);
  console.log(`[arkie-toy] 收款地址: ${CONFIG.payTo}`);
});

/* ═══════════════ 定时任务 ═══════════════ */

// 每 5 分钟自动核对一次待处理订单
setInterval(async () => {
  const orders = readJSON(ORDERS_FILE, []);
  const pend = orders.filter(o => o.status === ORDER_STATUS.PENDING);
  if (!pend.length) return;
  let n = 0;
  for (const o of pend) {
    try {
      const r = await findIncomingTransfer(o.wallet, o.amountArk);
      if (r.found) {
        o.status = ORDER_STATUS.VERIFIED;
        o.txHash = r.txHash;
        o.verifiedAt = Date.now();
        o.receivedArk = r.amount;
        n++;
      }
    } catch (e) {}
  }
  if (n) {
    await writeJSON(ORDERS_FILE, orders);
    console.log(`[arkie-toy] 自动核对完成，新确认 ${n} 单`);
  }
}, 5 * 60 * 1000);