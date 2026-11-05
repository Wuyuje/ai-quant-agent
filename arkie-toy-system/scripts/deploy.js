/**
 * BSC 测试网部署脚本
 * 纯 ethers.js（不依赖 Hardhat），零编译复杂度
 *
 * 使用方式：
 *   1. npm install ethers
 *   2. 设置环境变量 PRIVATE_KEY（测试钱包私钥，不要用主钱包！）
 *   3. node deploy.js
 *
 * 部署顺序：
 *   1. MockARK（测试币）
 *   2. 给测试钱包 mint 一批 mARK
 *   3. 部署 ArkieVault（testMode 开启，固定价 $6.44）
 *   4. 部署 ArkieDistribution
 */

const { ethers } = require('ethers');
const fs = require('fs');
const path = require('path');

/* ═══════════════ 配置 ═══════════════ */

const NETWORK = {
  name: 'BSC Testnet',
  rpc: 'https://data-seed-prebsc-1-s1.binance.org:8545',
  chainId: 97,
  explorer: 'https://testnet.bscscan.com'
};

// 部署参数（测试用）
const PARAMS = {
  toyCostCny: 31500,                 // ¥315.00（分）
  singleLimitArk: ethers.parseEther('100'),   // 单笔上限 100 ARK
  dailyLimitArk: ethers.parseEther('1000'),   // 每日上限 1000 ARK
  testPrice: ethers.parseEther('6.44'),       // 测试用固定价 $6.44
  mintAmount: ethers.parseEther('10000'),     // 给测试钱包 mint 10000 mARK
  partners: [
    '0x0000000000000000000000000000000000000001',
    '0x0000000000000000000000000000000000000002',
    '0x0000000000000000000000000000000000000003',
    '0x0000000000000000000000000000000000000004'
  ],
  shares: [2500, 2500, 2500, 2500]            // 各 25%
};

/* ═══════════════ ABI（只保留构造函数和关键函数） ═══════════════ */

const MOCK_ARK_ABI = [
  'function mint(address to, uint256 amount) external',
  'function balanceOf(address) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'constructor()'
];

const VAULT_ABI = [
  'constructor(address _arkToken, address _arkPair, address _usdt, address _admin, address _costPool, address _stakeVault, uint256 _toyCostCny, uint256 _singleLimit, uint256 _dailyLimit)',
  'function setTestMode(bool _on, uint256 _price) external',
  'function deposit(uint256 amount) external',
  'function sweepCost() external',
  'function sweepStake(uint256 amount) external',
  'function getArkPrice() view returns (uint256)',
  'function calcCostArk() view returns (uint256)',
  'function vaultBalance() view returns (uint256)',
  'function getDeposit(address user) view returns (uint256 total, uint256 costPart, uint256 stakePart, uint256 timestamp)',
  'function setLimits(uint256 _single, uint256 _daily) external'
];

const DIST_ABI = [
  'constructor(address _arkToken, address _admin, address[4] _partners, uint256[4] _shares, uint256 _singleLimit, uint256 _dailyLimit)',
  'function registerCustomer(address customer, uint256 returnTarget) external',
  'function payReturn(address customer, uint256 amount) external',
  'function distributeProfit(uint256 total) external',
  'function getCustomer(address user) view returns (uint256 target, uint256 returned, uint256 periods, uint256 lastPaid)',
  'function balance() view returns (uint256)',
  'function customerCount() view returns (uint256)'
];

/* ═══════════════ 精简字节码加载 ═══════════════ */

// 注意：真实部署需要编译后的 bytecode。
// 这里演示脚本结构，bytecode 需要通过 solc 编译生成。

const ARTIFACTS = path.join(__dirname, 'artifacts');

function loadArtifact(name) {
  const file = path.join(ARTIFACTS, name + '.json');
  if (!fs.existsSync(file)) {
    throw new Error(`缺少编译产物：${file}\n请先运行: node compile.js`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/* ═══════════════ 主流程 ═══════════════ */

async function main() {
  const pk = process.env.PRIVATE_KEY;
  if (!pk) {
    console.error('❌ 请设置环境变量 PRIVATE_KEY（测试钱包私钥）');
    process.exit(1);
  }

  const provider = new ethers.JsonRpcProvider(NETWORK.rpc, NETWORK.chainId);
  const wallet = new ethers.Wallet(pk, provider);
  const deployer = wallet.address;

  console.log('━'.repeat(70));
  console.log('  阿奇玩具系统 · BSC 测试网部署');
  console.log('━'.repeat(70));
  console.log(`  网络:     ${NETWORK.name} (chainId ${NETWORK.chainId})`);
  console.log(`  部署者:   ${deployer}`);

  const balance = await provider.getBalance(deployer);
  console.log(`  余额:     ${ethers.formatEther(balance)} tBNB`);
  if (balance === 0n) {
    console.error('❌ 余额为 0，请先从水龙头领取测试 BNB');
    console.error('   https://www.bnbchain.org/en/testnet-faucet');
    process.exit(1);
  }

  const out = { network: NETWORK.name, chainId: NETWORK.chainId, deployer, deployedAt: new Date().toISOString() };

  /* ── 1. 部署 MockARK ── */
  console.log('\n[1/4] 部署 MockARK（测试币）…');
  const MockArt = loadArtifact('MockARK');
  const MockFactory = new ethers.ContractFactory(MockArt.abi, MockArt.bytecode, wallet);
  const mockArk = await MockFactory.deploy();
  await mockArk.waitForDeployment();
  const mockArkAddr = await mockArk.getAddress();
  console.log(`      ✅ MockARK: ${mockArkAddr}`);
  out.mockArk = mockArkAddr;

  /* ── 2. mint 测试币给部署者 ── */
  console.log('\n[2/4] 铸造测试币…');
  const mockToken = new ethers.Contract(mockArkAddr, MOCK_ARK_ABI, wallet);
  const mintTx = await mockToken.mint(deployer, PARAMS.mintAmount);
  await mintTx.wait();
  const myBal = await mockToken.balanceOf(deployer);
  console.log(`      ✅ 已铸造 ${ethers.formatEther(myBal)} mARK 给 ${deployer}`);

  /* ── 3. 部署 ArkieVault ── */
  console.log('\n[3/4] 部署 ArkieVault（金库）…');
  // 测试环境：pair 和 usdt 用零地址占位（testMode 下不读链）
  const ZERO = '0x0000000000000000000000000000000000000000';
  const VaultArt = loadArtifact('ArkieVault');
  const VaultFactory = new ethers.ContractFactory(VaultArt.abi, VaultArt.bytecode, wallet);
  const vault = await VaultFactory.deploy(
    mockArkAddr,          // _arkToken
    ZERO,                 // _arkPair（testMode 不读）
    ZERO,                 // _usdt（testMode 不用）
    deployer,             // _admin
    deployer,             // _costPool（测试用，先设成自己）
    deployer,             // _stakeVault（测试用，先设成自己）
    PARAMS.toyCostCny,
    PARAMS.singleLimitArk,
    PARAMS.dailyLimitArk
  );
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();
  console.log(`      ✅ ArkieVault: ${vaultAddr}`);
  out.vault = vaultAddr;

  /* ── 3.1 开启测试模式 ── */
  console.log('\n      开启测试模式（固定价 $6.44）…');
  const vaultC = new ethers.Contract(vaultAddr, VAULT_ABI, wallet);
  const tmTx = await vaultC.setTestMode(true, PARAMS.testPrice);
  await tmTx.wait();
  console.log('      ✅ 测试模式已开启');

  /* ── 4. 部署 ArkieDistribution ── */
  console.log('\n[4/4] 部署 ArkieDistribution（分配）…');
  const DistArt = loadArtifact('ArkieDistribution');
  const DistFactory = new ethers.ContractFactory(DistArt.abi, DistArt.bytecode, wallet);
  const dist = await DistFactory.deploy(
    mockArkAddr,
    deployer,
    PARAMS.partners,
    PARAMS.shares,
    PARAMS.singleLimitArk,
    PARAMS.dailyLimitArk
  );
  await dist.waitForDeployment();
  const distAddr = await dist.getAddress();
  console.log(`      ✅ ArkieDistribution: ${distAddr}`);
  out.distribution = distAddr;

  /* ── 保存部署结果 ── */
  const outFile = path.join(__dirname, 'deployed.json');
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));

  console.log('\n' + '━'.repeat(70));
  console.log('  ✅ 部署完成');
  console.log('━'.repeat(70));
  console.log(`  MockARK:            ${NETWORK.explorer}/address/${mockArkAddr}`);
  console.log(`  ArkieVault:         ${NETWORK.explorer}/address/${vaultAddr}`);
  console.log(`  ArkieDistribution:  ${NETWORK.explorer}/address/${distAddr}`);
  console.log(`\n  部署信息已保存到: ${outFile}`);
  console.log('\n  下一步：运行 node test-flow.js 跑完整流程测试');
}

main().catch((e) => {
  console.error('\n❌ 部署失败:', e.message);
  process.exit(1);
});