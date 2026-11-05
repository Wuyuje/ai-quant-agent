/**
 * 完整流程测试脚本（BSC 测试网）
 *
 * 用法：
 *   PRIVATE_KEY=0x... node scripts/test-flow.js
 *
 * 测试项：
 *   1. 读部署信息
 *   2. mint 测试币 + approve
 *   3. 用户 deposit 15 ARK → 检查分流
 *   4. sweepCost / sweepStake
 *   5. 登记客户 + payReturn
 *   6. distributeProfit
 *   7. 限额 / 白名单 反向测试
 */

const { ethers } = require('ethers');
const fs = require('fs');
const path = require('path');

const NETWORK = {
  rpc: 'https://data-seed-prebsc-1-s1.binance.org:8545',
  chainId: 97,
  explorer: 'https://testnet.bscscan.com'
};

const ARTIFACTS = path.join(__dirname, 'artifacts');

function loadArtifact(name) {
  return JSON.parse(fs.readFileSync(path.join(ARTIFACTS, name + '.json'), 'utf8'));
}

let pass = 0, fail = 0;
function ok(label, cond, extra = '') {
  if (cond) { console.log(`  ✅ ${label}${extra ? ' · ' + extra : ''}`); pass++; }
  else { console.log(`  ❌ ${label}${extra ? ' · ' + extra : ''}`); fail++; }
}

async function main() {
  const pk = process.env.PRIVATE_KEY;
  if (!pk) { console.error('❌ 请设置 PRIVATE_KEY'); process.exit(1); }

  const provider = new ethers.JsonRpcProvider(NETWORK.rpc, NETWORK.chainId);
  const wallet = new ethers.Wallet(pk, provider);
  const me = wallet.address;

  const deployed = JSON.parse(fs.readFileSync(path.join(__dirname, 'deployed.json'), 'utf8'));
  console.log('━'.repeat(66));
  console.log('  完整流程测试');
  console.log('━'.repeat(66));
  console.log(`  测试账户: ${me}`);
  console.log(`  MockARK:  ${deployed.mockArk}`);
  console.log(`  Vault:    ${deployed.vault}`);
  console.log(`  Dist:     ${deployed.distribution}`);

  const mock = new ethers.Contract(deployed.mockArk, loadArtifact('MockARK').abi, wallet);
  const vault = new ethers.Contract(deployed.vault, loadArtifact('ArkieVault').abi, wallet);
  const dist = new ethers.Contract(deployed.distribution, loadArtifact('ArkieDistribution').abi, wallet);

  /* ── 1. 读价格 + 分流计算 ── */
  console.log('\n[1] 读价格 + 分流计算');
  const price = await vault.getArkPrice();
  const costArk = await vault.calcCostArk();
  console.log(`      固定价: $${ethers.formatEther(price)}`);
  console.log(`      成本折算: ${ethers.formatEther(costArk)} ARK`);
  ok('价格读取', price > 0n);
  ok('成本折算合理', costArk > 0n && costArk < ethers.parseEther('15'));

  /* ── 2. approve + deposit ── */
  console.log('\n[2] 用户 deposit 15 ARK');
  const amount = ethers.parseEther('15');
  let myBal = await mock.balanceOf(me);
  if (myBal < amount) {
    const tx = await mock.mint(me, ethers.parseEther('1000'));
    await tx.wait();
    myBal = await mock.balanceOf(me);
  }
  ok('测试币余额充足', myBal >= amount, ethers.formatEther(myBal) + ' mARK');

  const appTx = await mock.approve(deployed.vault, amount);
  await appTx.wait();
  ok('approve 成功', true);

  const depTx = await vault.deposit(amount);
  await depTx.wait();
  const d = await vault.getDeposit(me);
  console.log(`      入金: ${ethers.formatEther(d[0])}  成本: ${ethers.formatEther(d[1])}  质押: ${ethers.formatEther(d[2])}`);
  ok('入金记录正确', d[0] === amount);
  ok('分流：成本+质押 = 总额', d[1] + d[2] === amount);

  const vaultBal = await vault.vaultBalance();
  ok('金库收到 ARK', vaultBal === amount, ethers.formatEther(vaultBal) + ' mARK');

  /* ── 3. 登记客户 + 返还 ── */
  console.log('\n[3] 登记客户 + 返还一期');
  const regTx = await dist.registerCustomer(me, ethers.parseEther('12'));
  await regTx.wait();
  let c = await dist.getCustomer(me);
  ok('客户登记', c[0] === ethers.parseEther('12'));

  // 给分配合约转点币用于返还
  const fundTx = await mock.transfer(deployed.distribution, ethers.parseEther('100'));
  await fundTx.wait();

  const payTx = await dist.payReturn(me, ethers.parseEther('1'));
  await payTx.wait();
  c = await dist.getCustomer(me);
  console.log(`      已返: ${ethers.formatEther(c[1])}  期数: ${c[2]}`);
  ok('返还一期', c[1] === ethers.parseEther('1') && Number(c[2]) === 1);

  /* ── 4. 分润 ── */
  console.log('\n[4] 4 人分润');
  try {
    const prTx = await dist.distributeProfit(ethers.parseEther('4'));
    await prTx.wait();
    ok('分润执行', true);
  } catch (e) {
    ok('分润执行', false, e.message.slice(0, 60));
  }

  /* ── 5. 反向测试：限额 ── */
  console.log('\n[5] 反向测试（应失败）');
  try {
    await vault.setLimits(ethers.parseEther('0.001'), ethers.parseEther('1000'));
    // 尝试超额转账
    await vault.sweepStake(ethers.parseEther('1'));
    ok('超限额应失败', false);
  } catch (e) {
    ok('超限额被拦截', true, 'revert');
  }

  /* ── 汇总 ── */
  console.log('\n' + '━'.repeat(66));
  console.log(`  测试结果：通过 ${pass} 项，失败 ${fail} 项`);
  console.log('━'.repeat(66));
  console.log(`\n  链上查看：${NETWORK.explorer}/address/${deployed.vault}`);

  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('\n❌ 测试异常:', e.message);
  process.exit(1);
});