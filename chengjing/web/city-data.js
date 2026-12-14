// 镇雄县城街区数据（P0：道路走向参照公开地图，建筑程序生成）
// 坐标系：以县城中心为原点，1 单位 = 1 米，X 向东，Z 向南

const CITY = {
  name: "镇雄",
  fullName: "云南省昭通市镇雄县",
  center: { lat: 27.4340, lon: 104.8678 },
  // 主干道（按真实走向简化：中山路南北向，南大街东西向，西正街、果珠路、以勒大道）
  roads: [
    { name: "中山路", type: "main", points: [[0, -600], [0, 600]], width: 18 },
    { name: "南大街", type: "main", points: [[-600, 60], [600, 60]], width: 16 },
    { name: "西正街", type: "main", points: [[-600, -180], [0, -180]], width: 14 },
    { name: "果珠路", type: "main", points: [[180, -600], [180, 600]], width: 14 },
    { name: "以勒大道", type: "main", points: [[-600, 320], [600, 320]], width: 16 },
    { name: "环城北路", type: "main", points: [[-520, -420], [520, -420]], width: 12 },
    { name: "环城南路", type: "main", points: [[-520, 520], [520, 520]], width: 12 },
    { name: "建设街", type: "minor", points: [[-380, -600], [-380, 600]], width: 10 },
    { name: "朝阳路", type: "minor", points: [[340, -600], [340, 600]], width: 10 },
    { name: "龙井街", type: "minor", points: [[-160, -600], [-160, 600]], width: 10 },
    { name: "乌峰路", type: "minor", points: [[-600, -60], [600, -60]], width: 10 },
    { name: "赤水源路", type: "minor", points: [[-600, 200], [600, 200]], width: 10 },
  ],
  // 河流（赤水河支流穿过城区）
  rivers: [
    { name: "镇雄河", points: [[-620, -300], [-400, -260], [-200, -220], [0, -200], [200, -170], [400, -180], [620, -140]], width: 38 },
  ],
  // 地标
  landmarks: [
    { name: "镇雄县人民医院", x: 250, z: -300, type: "hospital" },
    { name: "镇雄一中", x: -300, z: -420, type: "school" },
    { name: "乌峰山公园", x: -480, z: -550, type: "park" },
    { name: "县政府", x: 60, z: -80, type: "gov" },
    { name: "镇雄客运站", x: 420, z: 420, type: "station" },
  ],
  // 真实业态（每类给足样本名）
  shopTypes: [
    { key: "supermarket", name: "超市", icon: "🛒", color: 0xf2a33c,
      names: ["惠民超市", "万家福超市", "镇雄优选超市", "乌峰生活超市", "百姓生活馆"],
      color2: 0xf7c05f },
    { key: "restaurant", name: "餐馆", icon: "🍜", color: 0xc4543a,
      names: ["老字号酸汤鱼", "镇雄羊肉米线", "赤水源家常菜", "乌峰小馆", "山城火锅"],
      color2: 0xe07a5f },
    { key: "pharmacy", name: "药房", icon: "💊", color: 0x4a8f7b,
      names: ["康宁大药房", "老百姓药房", "镇雄同心药房", "惠民药店"],
      color2: 0x6fb3a0 },
    { key: "delivery", name: "快递站", icon: "📦", color: 0x3d6b9e,
      names: ["菜鸟驿站", "中通快递", "圆通速递", "顺丰驿站"],
      color2: 0x5b8fc9 },
    { key: "school", name: "培训", icon: "📚", color: 0x7a5ea8,
      names: ["启明教育", "镇雄培优", "乌峰书院", "新知培训"],
      color2: 0x9b7fc8 },
    { key: "bank", name: "银行", icon: "🏦", color: 0x2f6b5e,
      names: ["农村信用社", "农业银行", "建设银行", "邮政储蓄"],
      color2: 0x4f8f80 },
  ],
  // 商品（真实县城物价，单位 元）
  goods: {
    supermarket: [
      { name: "镇雄土鸡蛋（30枚）", price: 12.5 },
      { name: "赤水源大米 5kg", price: 28 },
      { name: "本地土豆 2kg", price: 6.8 },
      { name: "乌峰山泉水 12瓶", price: 15 },
      { name: "昭通苹果 3kg", price: 22 },
    ],
    restaurant: [
      { name: "碳火烤鱼（双人）", price: 68 },
      { name: "镇雄羊肉米线", price: 12 },
      { name: "酸汤猪脚饭", price: 18 },
      { name: "家常小炒 3菜1汤", price: 45 },
    ],
    pharmacy: [
      { name: "感冒灵颗粒", price: 9.5 },
      { name: "医用口罩 50只", price: 15 },
      { name: "创可贴 100片", price: 8 },
      { name: "退烧药", price: 12 },
    ],
    delivery: [
      { name: "同城跑腿 3km", price: 8 },
      { name: "代寄快递（省内）", price: 6 },
      { name: "冷链配送", price: 20 },
    ],
    school: [
      { name: "小学数学辅导 1课时", price: 60 },
      { name: "英语口语班 1课时", price: 80 },
      { name: "书法课 1课时", price: 50 },
    ],
    bank: [
      { name: "开卡开户", price: 0 },
      { name: "转账汇款手续费", price: 2 },
      { name: "小额贷款咨询", price: 0 },
    ],
  },
  // 大富翁地块（按街区划分）
  districts: [
    { name: "中山路商业段", x: -60, z: 60, w: 120, h: 100, price: 1200, rent: 12 },
    { name: "南大街东段", x: 200, z: 60, w: 120, h: 100, price: 900, rent: 9 },
    { name: "乌峰山脚", x: -420, z: -380, w: 140, h: 140, price: 600, rent: 5 },
    { name: "果珠路北", x: 180, z: -260, w: 110, h: 120, price: 750, rent: 7 },
    { name: "以勒大道", x: -300, z: 320, w: 140, h: 100, price: 700, rent: 7 },
    { name: "建设街", x: -440, z: 0, w: 100, h: 120, price: 550, rent: 5 },
  ],
  events: [
    { name: "赶集日", desc: "全镇客流 +40%", effect: "traffic", value: 0.4 },
    { name: "暴雨", desc: "配送费翻倍，订单延迟", effect: "delivery", value: 2 },
    { name: "招商补贴", desc: "新开店铺装修补贴 30%", effect: "subsidy", value: 0.3 },
    { name: "开学季", desc: "教育类消费 +60%", effect: "school", value: 0.6 },
    { name: "义诊周", desc: "医疗类消费 +50%", effect: "pharmacy", value: 0.5 },
    { name: "旅游节", desc: "外地客流 +80%", effect: "traffic", value: 0.8 },
  ],
};

if (typeof module !== 'undefined') module.exports = CITY;
export default CITY;
