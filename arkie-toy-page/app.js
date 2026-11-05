/* 阿奇 AI 智能布娃娃 · 极简版
 * 功能：钱包连接 / 地址复制 / 表单校验 / 订单登记 / 订单查询
 * 数据：localStorage 本地保存（无后端）
 */

const CFG = {
  chainId: 56,
  chainIdHex: '0x38',
  payTo: '0x1b9f458773d18B4e1AAf5b896721697215C4a68b',
  priceArk: 15,
  storeKey: 'aqi_orders_v1'
};

const $ = (id) => document.getElementById(id);

/* ── Toast ── */
let toastTimer = null;
function toast(msg, ms = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/* ── 订单存储 ── */
function loadOrders() {
  try {
    return JSON.parse(localStorage.getItem(CFG.storeKey) || '[]');
  } catch (e) {
    return [];
  }
}
function saveOrder(order) {
  const list = loadOrders();
  list.push(order);
  localStorage.setItem(CFG.storeKey, JSON.stringify(list));
}
function findOrder(key) {
  const k = String(key || '').trim().toLowerCase();
  if (!k) return null;
  return loadOrders().find(o =>
    String(o.orderId).toLowerCase() === k ||
    String(o.wallet).toLowerCase() === k
  ) || null;
}

/* ── 钱包 ── */
function setWallet(addr) {
  $('walletInput').value = addr;
  const hint = $('walletHint');
  hint.textContent = '已连接：' + addr.slice(0, 6) + '…' + addr.slice(-4);
  hint.classList.add('ok');
}

async function connectWallet() {
  const eth = window.ethereum;
  if (!eth) {
    toast('未检测到钱包，请安装 MetaMask 或 TokenPocket');
    return;
  }
  try {
    const chainId = await eth.request({ method: 'eth_chainId' });
    if (chainId !== CFG.chainIdHex) {
      try {
        await eth.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: CFG.chainIdHex }]
        });
      } catch (e) {
        toast('请手动切换到 BSC 网络');
        return;
      }
    }
    const accounts = await eth.request({ method: 'eth_requestAccounts' });
    if (accounts && accounts[0]) {
      setWallet(accounts[0]);
      toast('钱包已连接');
    }
  } catch (e) {
    if (e && e.code === 4001) toast('你取消了连接');
    else toast('连接失败，请重试');
  }
}

/* ── 复制地址 ── */
async function copyAddr() {
  const txt = CFG.payTo;
  try {
    await navigator.clipboard.writeText(txt);
    toast('地址已复制');
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = txt;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    toast('地址已复制');
  }
}

/* ── 表单提交 ── */
function genOrderId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `AQI${stamp}${rand}`;
}

function validAddr(a) {
  return /^0x[0-9a-fA-F]{40}$/.test(String(a || '').trim());
}

function submitOrder(e) {
  e.preventDefault();

  const wallet = $('walletInput').value.trim();
  const name = $('nameInput').value.trim();
  const phone = $('phoneInput').value.trim();
  const addr = $('addrInput').value.trim();
  const note = $('noteInput').value.trim();
  const agree = $('agreeCheck').checked;

  if (!validAddr(wallet)) return toast('请填写正确的钱包地址（0x 开头 42 位）');
  if (!name) return toast('请填写收货人姓名');
  if (!/^[\d+\-\s()]{6,20}$/.test(phone)) return toast('请填写正确的手机号');
  if (addr.length < 8) return toast('请填写完整的收货地址');
  if (!agree) return toast('请先确认信息无误');

  const order = {
    orderId: genOrderId(),
    wallet: wallet,
    name: name,
    phone: phone,
    address: addr,
    note: note,
    amountArk: CFG.priceArk,
    payTo: CFG.payTo,
    createdAt: new Date().toISOString(),
    status: '待核对到账',
    express: ''
  };

  saveOrder(order);

  $('doneOrder').textContent = order.orderId;
  $('orderForm').hidden = true;
  $('payBox').hidden = true;
  $('formDone').hidden = false;
  $('formDone').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetForm() {
  $('orderForm').reset();
  $('orderForm').hidden = false;
  $('payBox').hidden = false;
  $('formDone').hidden = true;
}

/* ── 订单查询 ── */
function trackOrder() {
  const key = $('trackInput').value.trim();
  if (!key) return toast('请输入订单号或钱包地址');

  const o = findOrder(key);
  const box = $('trackResult');

  if (!o) {
    box.hidden = true;
    $('trackHint').textContent = '未查询到该订单。请确认订单号或钱包地址，或联系客服。';
    $('trackHint').classList.remove('ok');
    return toast('未找到订单');
  }

  $('trStatus').textContent = o.status;
  $('trName').textContent = o.name;
  $('trExpress').textContent = o.express || '未发货';
  $('trTime').textContent = new Date(o.createdAt).toLocaleString('zh-CN');
  box.hidden = false;
  $('trackHint').textContent = '订单已登记，我们会核对链上到账后安排发货。';
  $('trackHint').classList.add('ok');
}

/* ── 初始化 ── */
document.addEventListener('DOMContentLoaded', () => {
  // 显示收款地址
  $('payAddr').textContent = CFG.payTo;

  // 绑定事件
  $('navConnect').addEventListener('click', connectWallet);
  $('connectBtn').addEventListener('click', connectWallet);
  $('copyAddr').addEventListener('click', copyAddr);
  $('orderForm').addEventListener('submit', submitOrder);
  $('doneAgain').addEventListener('click', resetForm);
  $('trackBtn').addEventListener('click', trackOrder);
  $('trackInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') trackOrder();
  });

  // 两个 CTA
  $('heroBtn').addEventListener('click', () => {
    $('join').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('queryBtn').addEventListener('click', () => {
    $('track').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // 钱包已连接则自动填入
  if (window.ethereum && window.ethereum.selectedAddress) {
    setWallet(window.ethereum.selectedAddress);
  }

  // 钱包账户变化
  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on('accountsChanged', (accs) => {
      if (accs && accs[0]) setWallet(accs[0]);
      else {
        $('walletInput').value = '';
        const hint = $('walletHint');
        hint.textContent = '连接钱包自动填入，或手动粘贴地址';
        hint.classList.remove('ok');
      }
    });
  }
});
