# Arkie Toy System · 阿奇 AI 玩具分配系统

用户转入 15 ARK，系统按实时价自动分流：
- **成本部分** → 成本池（后续换 USDT 付给厂家）
- **剩余部分** → 质押金库

质押收益用于：返还客户 12 ARK（分 12 期）+ 4 人分润 + 推广奖励。

---

## 目录结构

```
arkie-toy-system/
├── contracts/
│   ├── ArkieVault.sol          金库：收款 + 实时折算 + 自动分流
│   ├── ArkieDistribution.sol   分配：返还 + 分润 + 推广
│   └── MockARK.sol             测试用假币
├── app/
│   ├── server.js               后端服务（零依赖）
│   ├── admin.html              后台管理页
│   └── data/                   订单 / 质押 / 返还数据
├── scripts/
│   ├── compile.js              编译合约 → artifacts
│   ├── deploy.js               BSC 测试网部署
│   └── test-flow.js            完整流程测试
└── docs/
    ├── 架构.md
    └── 部署.md
```

---

## 快速开始

### 1. 编译合约

```bash
npm install solc ethers
node scripts/compile.js
```

产物输出到 `scripts/artifacts/`。

### 2. 启动后端

```bash
cd app
PORT=10500 node server.js
```

接口：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET | `/api/price` | 实时 ARK 价格 + 成本折算 |
| GET | `/api/orders` | 订单列表 |
| POST | `/api/order` | 提交订单 |
| POST | `/api/order/verify` | 核对单笔链上到账 |
| POST | `/api/orders/verify-all` | 批量核对 |
| POST | `/api/order/ship` | 标记发货 |
| GET | `/api/track?key=` | 用户查询订单 |
| GET | `/api/export` | 导出工厂 CSV |
| POST | `/api/stake` | 录入质押记录 |
| POST | `/api/payout/generate` | 生成返还清单 |
| POST | `/api/profit/calc` | 计算 4 人分润 |
| GET | `/admin` | 后台管理页 |

### 3. 部署测试网

```bash
PRIVATE_KEY=0x... node scripts/deploy.js
PRIVATE_KEY=0x... node scripts/test-flow.js
```

---

## 核心逻辑

### 成本折算

```
成本(¥315) → USD = 315 ÷ 7.1 = $44.37
USD → ARK = 44.37 ÷ 6.44 = 6.89 ARK
加 1% 滑点缓冲 → 6.96 ARK
```

### 分流

```
15 ARK
  ├─ 6.96 ARK → 成本池
  └─ 8.04 ARK → 质押金库
```

### 安全设计

| 层 | 措施 |
|---|---|
| 合约 | 白名单、单笔限额、每日限额、24h TimeLock、Pausable |
| 后端 | **不持有私钥**，只算不签 |
| 执行 | 管理员手动签名 / 多签 |
| 测试模式 | `setTestMode(true, price)`，主网必须关闭 |

---

## 当前状态

| 模块 | 状态 |
|---|---|
| 合约编写 | ✅ |
| 合约编译 | ✅ 通过 |
| 后端服务 | ✅ 跑通 |
| 后台管理页 | ✅ 跑通 |
| 返还引擎 | ✅ |
| 分润引擎 | ✅ |
| CSV 导出 | ✅ |
| 测试网连通 | ✅ chainId 97 |
| 测试网部署 | ⏸ 待测试钱包私钥 |

---

## 待办

- [ ] BSC 测试网实际部署
- [ ] 完整流程测试（9 项）
- [ ] 合约审计（主网前必做）
- [ ] 多签钱包配置
- [ ] 确认 4 位合伙人地址与比例
- [ ] ARK 官方质押合约自动化（需官方 ABI）

---

## 已知限制

1. **自动质押尚未实现** —— ARK 官方质押合约无公开 ABI，目前靠人工操作 + 后台记录
2. **后端不持有私钥** —— 所有链上转账需人工/多签签名
3. **成本出金** —— ARK → USDT → 人民币 → 厂家，法币环节必须人工

---

## 免责声明

本项目代码仅供技术参考。涉及真实资金前，**必须完成智能合约审计**，并明确法律主体与用户协议。