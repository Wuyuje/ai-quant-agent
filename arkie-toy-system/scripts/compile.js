/**
 * 合约编译脚本（用 solc-js）
 *
 * 使用：
 *   npm install solc
 *   node scripts/compile.js
 *
 * 输出：scripts/artifacts/*.json（含 abi + bytecode）
 */

const fs = require('fs');
const path = require('path');

const CONTRACTS_DIR = path.join(__dirname, '..', 'contracts');
const ARTIFACTS_DIR = path.join(__dirname, 'artifacts');

if (!fs.existsSync(ARTIFACTS_DIR)) fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

const FILES = ['MockARK.sol', 'ArkieVault.sol', 'ArkieDistribution.sol'];

async function main() {
  let solc;
  try {
    solc = require('solc');
  } catch (e) {
    console.error('❌ 缺少 solc，请先运行: npm install solc');
    process.exit(1);
  }

  console.log('━'.repeat(60));
  console.log('  编译合约');
  console.log('━'.repeat(60));

  // 组装 sources
  const sources = {};
  for (const f of FILES) {
    const p = path.join(CONTRACTS_DIR, f);
    if (!fs.existsSync(p)) {
      console.error(`❌ 找不到 ${p}`);
      continue;
    }
    sources[f] = { content: fs.readFileSync(p, 'utf8') };
    console.log(`  读入 ${f}`);
  }

  const input = {
    language: 'Solidity',
    sources,
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] }
      }
    }
  };

  const ver = solc.version();
  console.log(`\n  solc 版本: ${ver}`);

  const output = JSON.parse(solc.compile(JSON.stringify(input)));

  // 错误处理
  if (output.errors) {
    let hasError = false;
    for (const err of output.errors) {
      const msg = err.formattedMessage || err.message;
      if (err.severity === 'error') {
        hasError = true;
        console.error('\n❌ ' + msg);
      } else {
        console.log('\n⚠️  ' + msg);
      }
    }
    if (hasError) {
      console.error('\n编译失败，已修正错误后重试。');
      process.exit(1);
    }
  }

  // 输出 artifacts
  console.log('\n  生成产物:');
  let count = 0;
  for (const file of Object.keys(output.contracts || {})) {
    for (const name of Object.keys(output.contracts[file])) {
      const c = output.contracts[file][name];
      const artifact = {
        contractName: name,
        sourceFile: file,
        abi: c.abi,
        bytecode: '0x' + c.evm.bytecode.object
      };
      const outFile = path.join(ARTIFACTS_DIR, name + '.json');
      fs.writeFileSync(outFile, JSON.stringify(artifact, null, 2));
      console.log(`    ✅ ${name}.json  (bytecode ${c.evm.bytecode.object.length / 2} 字节)`);
      count++;
    }
  }

  console.log(`\n  ✅ 编译完成，共 ${count} 个合约`);
  console.log(`  产物目录: ${ARTIFACTS_DIR}`);
}

main().catch((e) => {
  console.error('❌ 编译异常:', e.message);
  process.exit(1);
});