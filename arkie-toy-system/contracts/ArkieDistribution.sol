// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title ArkieDistribution · 阿奇 AI 玩具分配合约
 * @notice 负责：
 *          1. 客户本金返还（12 ARK 分 12 期，每月 1 ARK）
 *          2. 4 位合伙人分润
 *          3. 推广奖励发放
 *
 * 安全设计（与 Vault 同级别）：
 *   1. 返还对象只能来自「已登记订单」白名单
 *   2. 单笔 / 每日限额
 *   3. 关键地址变更 24 小时延迟
 *   4. 可暂停
 *   5. 分润地址写死为 4 个，改需 TimeLock
 */

interface IERC20D {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract ArkieDistribution {
    /* ═══════════════ 常量 ═══════════════ */

    uint256 public constant MONTH = 30 days;
    uint256 public constant TIMELOCK_DELAY = 24 hours;
    uint256 public constant RETURN_PERIODS = 12;          // 12 期
    uint256 public constant PARTNER_COUNT = 4;            // 4 个合伙人

    /* ═══════════════ 状态 ═══════════════ */

    IERC20D public immutable arkToken;
    address public admin;

    address[PARTNER_COUNT] public partners;               // 4 位合伙人地址
    uint256[PARTNER_COUNT] public partnerShares;          // 分润比例（基点，总和 10000）

    // 客户返还记录
    struct Customer {
        uint256 totalDeposit;       // 入金总额
        uint256 returnTarget;       // 应返还总额（默认 12 ARK）
        uint256 returnedAmount;     // 已返还
        uint256 periodsPaid;        // 已返期数
        uint256 lastPaidAt;         // 上次返还时间
        bool registered;
    }
    mapping(address => Customer) public customers;
    address[] public customerList;

    // 推广奖励
    mapping(address => uint256) public referralEarned;    // 已赚推广奖励
    mapping(address => bool) public referralRegistered;

    // 限额
    uint256 public singleLimit;
    uint256 public dailyLimit;
    uint256 public dailySpent;
    uint256 public lastSpendDay;

    bool public paused;

    // 待执行变更
    struct PendingChange {
        bytes32 actionHash;
        uint256 executeAfter;
        bool exists;
    }
    PendingChange public pendingChange;

    /* ═══════════════ 事件 ═══════════════ */

    event CustomerRegistered(address indexed customer, uint256 returnTarget);
    event ReturnPaid(address indexed customer, uint256 amount, uint256 period);
    event AllReturnsDone(address indexed customer, uint256 total);
    event ProfitDistributed(uint256 total, uint256[4] amounts);
    event ReferralPaid(address indexed referrer, address indexed referee, uint256 amount);
    event PauseToggled(bool paused);
    event PartnerChangeProposed(uint256 index, address newAddr, uint256 executeAfter);
    event PartnerChanged(uint256 index, address newAddr);
    event SharesUpdated(uint256[4] shares);
    event LimitsUpdated(uint256 single, uint256 daily);
    event AdminChangeProposed(address newAdmin, uint256 executeAfter);

    /* ═══════════════ 修饰器 ═══════════════ */

    modifier onlyAdmin() {
        require(msg.sender == admin, "Dist: not admin");
        _;
    }
    modifier notPaused() {
        require(!paused, "Dist: paused");
        _;
    }

    /* ═══════════════ 构造 ═══════════════ */

    constructor(
        address _arkToken,
        address _admin,
        address[4] memory _partners,
        uint256[4] memory _shares,
        uint256 _singleLimit,
        uint256 _dailyLimit
    ) {
        require(_arkToken != address(0), "Dist: ark zero");
        require(_admin != address(0), "Dist: admin zero");

        uint256 sum;
        for (uint256 i = 0; i < 4; i++) {
            require(_partners[i] != address(0), "Dist: partner zero");
            partners[i] = _partners[i];
            partnerShares[i] = _shares[i];
            sum += _shares[i];
        }
        require(sum == 10000, "Dist: shares must be 10000");

        arkToken = IERC20D(_arkToken);
        admin = _admin;
        singleLimit = _singleLimit;
        dailyLimit = _dailyLimit;
    }

    /* ═══════════════ 登记 ═══════════════ */

    function registerCustomer(address customer, uint256 returnTarget) external onlyAdmin {
        require(!customers[customer].registered, "Dist: already");
        customers[customer] = Customer({
            totalDeposit: 0,
            returnTarget: returnTarget,
            returnedAmount: 0,
            periodsPaid: 0,
            lastPaidAt: 0,
            registered: true
        });
        customerList.push(customer);
        emit CustomerRegistered(customer, returnTarget);
    }

    function registerReferral(address referrer) external {
        require(!referralRegistered[msg.sender], "Dist: already");
        require(referrer != address(0) && referrer != msg.sender, "Dist: bad referrer");
        referralRegistered[msg.sender] = true;
        // 实际奖励在管理员结算时发放
    }

    /* ═══════════════ 返还客户 ═══════════════ */

    /**
     * @notice 给客户返还一期
     * @dev 后端定时任务算好金额后调用；金额不超过单期上限
     */
    function payReturn(address customer, uint256 amount) external onlyAdmin notPaused {
        Customer storage c = customers[customer];
        require(c.registered, "Dist: not registered");
        require(c.returnedAmount < c.returnTarget, "Dist: done");
        require(amount > 0, "Dist: zero");

        uint256 remain = c.returnTarget - c.returnedAmount;
        uint256 pay = amount > remain ? remain : amount;

        _checkLimit(pay);
        require(arkToken.transfer(customer, pay), "Dist: transfer failed");

        c.returnedAmount += pay;
        c.periodsPaid += 1;
        c.lastPaidAt = block.timestamp;

        emit ReturnPaid(customer, pay, c.periodsPaid);
        if (c.returnedAmount >= c.returnTarget) {
            emit AllReturnsDone(customer, c.returnedAmount);
        }
    }

    function batchPayReturns(address[] calldata list, uint256 eachAmount)
        external
        onlyAdmin
        notPaused
    {
        for (uint256 i = 0; i < list.length; i++) {
            Customer storage c = customers[list[i]];
            if (!c.registered || c.returnedAmount >= c.returnTarget) continue;
            uint256 remain = c.returnTarget - c.returnedAmount;
            uint256 pay = eachAmount > remain ? remain : eachAmount;
            _checkLimit(pay);
            require(arkToken.transfer(list[i], pay), "Dist: transfer failed");
            c.returnedAmount += pay;
            c.periodsPaid += 1;
            c.lastPaidAt = block.timestamp;
            emit ReturnPaid(list[i], pay, c.periodsPaid);
        }
    }

    /* ═══════════════ 分润 ═══════════════ */

    /**
     * @notice 把一批利润按比例分给 4 位合伙人
     * @param total 本次分配的 ARK 总额
     */
    function distributeProfit(uint256 total) external onlyAdmin notPaused {
        require(total > 0, "Dist: zero");

        uint256[4] memory amounts;
        uint256 sent;

        for (uint256 i = 0; i < 4; i++) {
            uint256 amt = (total * partnerShares[i]) / 10000;
            amounts[i] = amt;
            if (amt == 0) continue;
            _checkLimit(amt);
            require(arkToken.transfer(partners[i], amt), "Dist: transfer failed");
            sent += amt;
        }

        emit ProfitDistributed(sent, amounts);
    }

    /* ═══════════════ 推广奖励 ═══════════════ */

    function payReferral(address referrer, address referee, uint256 amount)
        external
        onlyAdmin
        notPaused
    {
        require(amount > 0, "Dist: zero");
        _checkLimit(amount);
        require(arkToken.transfer(referrer, amount), "Dist: transfer failed");
        referralEarned[referrer] += amount;
        emit ReferralPaid(referrer, referee, amount);
    }

    /* ═══════════════ 内部 ═══════════════ */

    function _checkLimit(uint256 amount) internal {
        require(amount <= singleLimit, "Dist: over single");
        uint256 today = block.timestamp / 1 days;
        if (today != lastSpendDay) {
            lastSpendDay = today;
            dailySpent = 0;
        }
        require(dailySpent + amount <= dailyLimit, "Dist: over daily");
        dailySpent += amount;
    }

    /* ═══════════════ 查询 ═══════════════ */

    function getCustomer(address user)
        external
        view
        returns (uint256 target, uint256 returned, uint256 periods, uint256 lastPaid)
    {
        Customer memory c = customers[user];
        return (c.returnTarget, c.returnedAmount, c.periodsPaid, c.lastPaidAt);
    }

    function customerCount() external view returns (uint256) {
        return customerList.length;
    }

    function balance() external view returns (uint256) {
        return arkToken.balanceOf(address(this));
    }

    /* ═══════════════ 管理 ═══════════════ */

    function setPaused(bool _p) external onlyAdmin {
        paused = _p;
        emit PauseToggled(_p);
    }

    function setLimits(uint256 _s, uint256 _d) external onlyAdmin {
        require(_s <= _d, "Dist: bad");
        singleLimit = _s;
        dailyLimit = _d;
        emit LimitsUpdated(_s, _d);
    }

    function setShares(uint256[4] calldata _shares) external onlyAdmin {
        uint256 sum;
        for (uint256 i = 0; i < 4; i++) {
            partnerShares[i] = _shares[i];
            sum += _shares[i];
        }
        require(sum == 10000, "Dist: sum!=10000");
        emit SharesUpdated(_shares);
    }

    function proposePartner(uint256 index, address newAddr) external onlyAdmin {
        require(index < 4, "Dist: bad index");
        require(newAddr != address(0), "Dist: zero");
        pendingChange = PendingChange({
            actionHash: keccak256(abi.encodePacked("partner", index, newAddr)),
            executeAfter: block.timestamp + TIMELOCK_DELAY,
            exists: true
        });
        emit PartnerChangeProposed(index, newAddr, block.timestamp + TIMELOCK_DELAY);
    }

    function executePartner(uint256 index, address newAddr) external onlyAdmin {
        PendingChange memory pc = pendingChange;
        require(pc.exists, "Dist: no pending");
        require(
            pc.actionHash == keccak256(abi.encodePacked("partner", index, newAddr)),
            "Dist: hash"
        );
        require(block.timestamp >= pc.executeAfter, "Dist: timelock");
        partners[index] = newAddr;
        delete pendingChange;
        emit PartnerChanged(index, newAddr);
    }

    function proposeAdmin(address newAdmin) external onlyAdmin {
        require(newAdmin != address(0), "Dist: zero");
        pendingChange = PendingChange({
            actionHash: keccak256(abi.encodePacked("admin", newAdmin)),
            executeAfter: block.timestamp + TIMELOCK_DELAY,
            exists: true
        });
        emit AdminChangeProposed(newAdmin, block.timestamp + TIMELOCK_DELAY);
    }

    function executeAdmin(address newAdmin) external onlyAdmin {
        PendingChange memory pc = pendingChange;
        require(pc.exists, "Dist: no pending");
        require(pc.actionHash == keccak256(abi.encodePacked("admin", newAdmin)), "Dist: hash");
        require(block.timestamp >= pc.executeAfter, "Dist: timelock");
        admin = newAdmin;
        delete pendingChange;
    }
}