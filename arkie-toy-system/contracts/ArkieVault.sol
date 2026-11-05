// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title ArkieVault · 阿奇 AI 玩具金库合约
 * @notice 用户转入 15 ARK，合约自动分流：
 *           · 成本部分（¥300 + 邮费 ¥15，按实时 ARK 价折算）→ 成本池
 *           · 剩余部分 → 质押金库（由管理员人工质押进 ARK 官方池）
 *
 * 安全设计：
 *   1. 只有白名单地址能收款结算（防错转）
 *   2. 单笔 / 每日转出上限（防大额被盗）
 *   3. 管理员操作有 24 小时延迟（TimeLock，防私钥泄露后即刻卷款）
 *   4. 所有关键参数变更上链留痕
 *   5. 可暂停（Pausable）
 */

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
}

interface IPancakePair {
    function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast);
    function token0() external view returns (address);
    function token1() external view returns (address);
}

contract ArkieVault {
    /* ═══════════════ 常量 ═══════════════ */

    uint256 public constant SLIPPAGE_BPS = 100;      // 1% 滑点缓冲
    uint256 public constant BPS_DENOMINATOR = 10000;
    uint256 public constant TIMELOCK_DELAY = 24 hours;

    /* ═══════════════ 状态变量 ═══════════════ */

    IERC20 public immutable arkToken;                // ARK 代币
    IPancakePair public immutable arkPair;           // ARK/USDT 交易对
    address public immutable usdt;                   // USDT 地址

    address public admin;                            // 管理员（多签或单地址）

    address public costPool;                         // 成本池地址
    address public stakeVault;                       // 质押金库地址

    uint256 public toyCostCny;                       // 玩具成本（分，避免浮点）

    // 白名单：只有这些地址允许作为收款方
    mapping(address => bool) public whitelist;

    // 限额
    uint256 public singleLimit;                      // 单笔转出上限（ARK）
    uint256 public dailyLimit;                       // 每日转出上限（ARK）
    uint256 public dailySpent;                       // 今日已转出
    uint256 public lastSpendDay;                     // 上次转出的日期

    bool public paused;

    // 测试模式：用固定价格，不读链上交易对（仅测试网用）
    bool public testMode;
    uint256 public testPrice;      // USDT/ARK，1e18 精度

    // 用户余额记录：谁存了多少
    struct Deposit {
        uint256 total;          // 总入金
        uint256 costPart;       // 划到成本池的部分
        uint256 stakePart;      // 划到质押金库的部分
        uint256 timestamp;
        bool exists;
    }
    mapping(address => Deposit) public deposits;
    address[] public depositors;

    // 待执行的管理员操作（TimeLock）
    struct PendingChange {
        bytes32 actionHash;     // 操作类型 + 参数哈希
        uint256 executeAfter;   // 可执行时间
        bool exists;
    }
    PendingChange public pendingChange;

    /* ═══════════════ 事件 ═══════════════ */

    event Deposited(address indexed user, uint256 total, uint256 costPart, uint256 stakePart, uint256 arkPrice);
    event Withdrawn(address indexed to, uint256 amount, string reason);
    event PauseToggled(bool paused);
    event WhitelistUpdated(address indexed addr, bool allowed);
    event AdminChangeProposed(address indexed newAdmin, uint256 executeAfter);
    event AdminChanged(address indexed newAdmin);
    event CostPoolChangeProposed(address indexed newCostPool, uint256 executeAfter);
    event CostPoolChanged(address indexed newCostPool);
    event StakeVaultChangeProposed(address indexed newStakeVault, uint256 executeAfter);
    event StakeVaultChanged(address indexed newStakeVault);
    event LimitsUpdated(uint256 singleLimit, uint256 dailyLimit);
    event ToyCostUpdated(uint256 toyCostCny);
    event TestModeSet(bool enabled, uint256 price);

    /* ═══════════════ 修饰器 ═══════════════ */

    modifier onlyAdmin() {
        require(msg.sender == admin, "Vault: not admin");
        _;
    }

    modifier notPaused() {
        require(!paused, "Vault: paused");
        _;
    }

    /* ═══════════════ 构造函数 ═══════════════ */

    constructor(
        address _arkToken,
        address _arkPair,
        address _usdt,
        address _admin,
        address _costPool,
        address _stakeVault,
        uint256 _toyCostCny,       // 例如 31500 表示 ¥315.00
        uint256 _singleLimit,
        uint256 _dailyLimit
    ) {
        require(_arkToken != address(0), "Vault: ark zero");
        require(_arkPair != address(0), "Vault: pair zero");
        require(_usdt != address(0), "Vault: usdt zero");
        require(_admin != address(0), "Vault: admin zero");
        require(_costPool != address(0), "Vault: costPool zero");
        require(_stakeVault != address(0), "Vault: stakeVault zero");

        arkToken = IERC20(_arkToken);
        arkPair = IPancakePair(_arkPair);
        usdt = _usdt;
        admin = _admin;
        costPool = _costPool;
        stakeVault = _stakeVault;
        toyCostCny = _toyCostCny;
        singleLimit = _singleLimit;
        dailyLimit = _dailyLimit;

        whitelist[_costPool] = true;
        whitelist[_stakeVault] = true;
    }

    /* ═══════════════ 核心：读价 ═══════════════ */

    /**
     * @notice 从 PancakeSwap ARK/USDT 池读实时价格
     * @return arkPriceUsd 每 1 ARK 值多少 USDT（放大 1e18）
     */
    function getArkPrice() public view returns (uint256 arkPriceUsd) {
        if (testMode) {
            require(testPrice > 0, "Vault: testPrice unset");
            return testPrice;
        }
        (uint112 r0, uint112 r1,) = arkPair.getReserves();
        address t0 = arkPair.token0();

        uint256 reserveArk;
        uint256 reserveUsdt;

        if (t0 == address(arkToken)) {
            reserveArk = uint256(r0);
            reserveUsdt = uint256(r1);
        } else {
            reserveArk = uint256(r1);
            reserveUsdt = uint256(r0);
        }

        require(reserveArk > 0, "Vault: empty reserve");
        // 价格 = USDT储备 / ARK储备（两者都是 18 位）
        arkPriceUsd = (reserveUsdt * 1e18) / reserveArk;
    }

    /**
     * @notice 计算成本需要多少 ARK
     * @return costArk 成本对应的 ARK 数量（18 位）
     *
     * 公式：costArk = (toyCostCny / 100) / arkPriceUsd * (1 + 滑点)
     *       toyCostCny 以"分"为单位，除以 100 得到元
     *       arkPriceUsd 是 USDT/ARK，把 USDT 近似当人民币的锚（后续可接汇率）
     */
    function calcCostArk() public view returns (uint256 costArk) {
        uint256 price = getArkPrice();
        require(price > 0, "Vault: bad price");

        // 成本人民币（元）→ 放大 1e18
        uint256 costCnyE18 = (toyCostCny * 1e18) / 100;

        // costArk = costCnyE18 / price * (1 + 滑点)
        // 注意：这里把 USDT 近似为人民币 1:1，实际应接汇率预言机
        costArk = (costCnyE18 * 1e18) / price;
        costArk = (costArk * (BPS_DENOMINATOR + SLIPPAGE_BPS)) / BPS_DENOMINATOR;
    }

    /* ═══════════════ 核心：入金 + 分流 ═══════════════ */

    /**
     * @notice 用户入金，合约自动分流
     * @param amount 用户转入的 ARK 数量（18 位）
     *
     * 调用前用户需先 approve 本合约
     */
    function deposit(uint256 amount) external notPaused {
        require(amount > 0, "Vault: zero amount");

        uint256 price = getArkPrice();
        uint256 costArk = calcCostArk();

        require(amount > costArk, "Vault: amount <= cost");

        uint256 stakeArk = amount - costArk;

        // 1. 把钱从用户手里收进合约
        require(
            arkToken.transferFrom(msg.sender, address(this), amount),
            "Vault: transferFrom failed"
        );

        // 2. 记录
        depositors.push(msg.sender);
        deposits[msg.sender] = Deposit({
            total: deposits[msg.sender].total + amount,
            costPart: deposits[msg.sender].costPart + costArk,
            stakePart: deposits[msg.sender].stakePart + stakeArk,
            timestamp: block.timestamp,
            exists: true
        });

        emit Deposited(msg.sender, amount, costArk, stakeArk, price);
    }

    /**
     * @notice 把成本部分的 ARK 划到成本池
     * @dev 可由管理员调用，也可自动化（由后端定时触发）
     */
    function sweepCost() external onlyAdmin notPaused {
        uint256 bal = arkToken.balanceOf(address(this));
        require(bal > 0, "Vault: empty");

        uint256 costArk = calcCostArk();
        uint256 toSend = bal < costArk ? bal : costArk;

        _spend(toSend, costPool, "cost");

        emit Withdrawn(costPool, toSend, "cost");
    }

    /**
     * @notice 把质押部分划到质押金库
     */
    function sweepStake(uint256 amount) external onlyAdmin notPaused {
        require(amount > 0, "Vault: zero");
        _spend(amount, stakeVault, "stake");
        emit Withdrawn(stakeVault, amount, "stake");
    }

    /* ═══════════════ 内部：限额检查 + 转出 ═══════════════ */

    function _spend(uint256 amount, address to, string memory reason) internal {
        require(whitelist[to], "Vault: not whitelisted");
        require(amount <= singleLimit, "Vault: over single limit");

        uint256 today = block.timestamp / 1 days;
        if (today != lastSpendDay) {
            lastSpendDay = today;
            dailySpent = 0;
        }
        require(dailySpent + amount <= dailyLimit, "Vault: over daily limit");

        dailySpent += amount;

        require(arkToken.transfer(to, amount), "Vault: transfer failed");
        emit Withdrawn(to, amount, reason);
    }

    /* ═══════════════ 查询 ═══════════════ */

    function getDeposit(address user)
        external
        view
        returns (uint256 total, uint256 costPart, uint256 stakePart, uint256 timestamp)
    {
        Deposit memory d = deposits[user];
        return (d.total, d.costPart, d.stakePart, d.timestamp);
    }

    function depositorCount() external view returns (uint256) {
        return depositors.length;
    }

    function vaultBalance() external view returns (uint256) {
        return arkToken.balanceOf(address(this));
    }

    /* ═══════════════ 管理（TimeLock 保护） ═══════════════ */

    function proposeAdminChange(address newAdmin) external onlyAdmin {
        require(newAdmin != address(0), "Vault: zero");
        pendingChange = PendingChange({
            actionHash: keccak256(abi.encodePacked("admin", newAdmin)),
            executeAfter: block.timestamp + TIMELOCK_DELAY,
            exists: true
        });
        emit AdminChangeProposed(newAdmin, block.timestamp + TIMELOCK_DELAY);
    }

    function executeAdminChange(address newAdmin) external onlyAdmin {
        PendingChange memory pc = pendingChange;
        require(pc.exists, "Vault: no pending");
        require(pc.actionHash == keccak256(abi.encodePacked("admin", newAdmin)), "Vault: hash mismatch");
        require(block.timestamp >= pc.executeAfter, "Vault: timelock");
        admin = newAdmin;
        delete pendingChange;
        emit AdminChanged(newAdmin);
    }

    function proposeCostPool(address newPool) external onlyAdmin {
        require(newPool != address(0), "Vault: zero");
        pendingChange = PendingChange({
            actionHash: keccak256(abi.encodePacked("cost", newPool)),
            executeAfter: block.timestamp + TIMELOCK_DELAY,
            exists: true
        });
        emit CostPoolChangeProposed(newPool, block.timestamp + TIMELOCK_DELAY);
    }

    function executeCostPool(address newPool) external onlyAdmin {
        PendingChange memory pc = pendingChange;
        require(pc.exists, "Vault: no pending");
        require(pc.actionHash == keccak256(abi.encodePacked("cost", newPool)), "Vault: hash mismatch");
        require(block.timestamp >= pc.executeAfter, "Vault: timelock");
        costPool = newPool;
        whitelist[newPool] = true;
        delete pendingChange;
        emit CostPoolChanged(newPool);
    }

    function proposeStakeVault(address newVault) external onlyAdmin {
        require(newVault != address(0), "Vault: zero");
        pendingChange = PendingChange({
            actionHash: keccak256(abi.encodePacked("stake", newVault)),
            executeAfter: block.timestamp + TIMELOCK_DELAY,
            exists: true
        });
        emit StakeVaultChangeProposed(newVault, block.timestamp + TIMELOCK_DELAY);
    }

    function executeStakeVault(address newVault) external onlyAdmin {
        PendingChange memory pc = pendingChange;
        require(pc.exists, "Vault: no pending");
        require(pc.actionHash == keccak256(abi.encodePacked("stake", newVault)), "Vault: hash mismatch");
        require(block.timestamp >= pc.executeAfter, "Vault: timelock");
        stakeVault = newVault;
        whitelist[newVault] = true;
        delete pendingChange;
        emit StakeVaultChanged(newVault);
    }

    /* ═══════════════ 即时管理（低风险操作） ═══════════════ */

    function setPaused(bool _paused) external onlyAdmin {
        paused = _paused;
        emit PauseToggled(_paused);
    }

    function setWhitelist(address addr, bool allowed) external onlyAdmin {
        whitelist[addr] = allowed;
        emit WhitelistUpdated(addr, allowed);
    }

    function setLimits(uint256 _single, uint256 _daily) external onlyAdmin {
        require(_single <= _daily, "Vault: bad limits");
        singleLimit = _single;
        dailyLimit = _daily;
        emit LimitsUpdated(_single, _daily);
    }

    function setToyCost(uint256 _costCny) external onlyAdmin {
        toyCostCny = _costCny;
        emit ToyCostUpdated(_costCny);
    }

    /**
     * @notice 开启/关闭测试模式（仅测试网使用）
     */
    function setTestMode(bool _on, uint256 _price) external onlyAdmin {
        testMode = _on;
        if (_on) {
            require(_price > 0, "Vault: bad price");
            testPrice = _price;
        }
        emit TestModeSet(_on, _price);
    }

    /// @notice 紧急：转出非 ARK 的其他代币（防止有人误转）
    function rescueToken(address token, address to, uint256 amount) external onlyAdmin {
        require(token != address(arkToken), "Vault: cannot rescue ARK");
        require(to != address(0), "Vault: zero");
        require(IERC20(token).transfer(to, amount), "Vault: rescue failed");
    }
}