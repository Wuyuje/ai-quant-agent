// ═══════════════════════════════════════════════
// 城境 · 真人比例角色建模
//   真人比例（1.7m），有头/五官/头发/衣物/关节
//   支持：玩家、行人（男女老少）、店员
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ── 材质库（模块级共享，性能友好）──
const M = {};
let inited = false;

function initMaterials() {
  if (inited) return;
  inited = true;

  // 肤色（西南地区常见肤质）
  M.skin = [
    0xe6bda0, 0xdcae90, 0xd0a07e, 0xe8c4a8, 0xc99472,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72, metalness: 0.02 }));

  // 头发
  M.hair = [
    0x151210, 0x241a14, 0x3a2a20, 0x1a1a1c, 0x4a4038, 0x6a5a4a,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.86 }));

  // 上衣色（县城日常：夹克/毛衣/衬衫/T恤/工装）
  M.top = [
    0x37485c, 0x8a3a32, 0x3f5c46, 0x6b5a3c, 0x2b2f36,
    0xa8583a, 0x56506a, 0x8f8b7e, 0x1e2226, 0xc9c3b4,
    0x2f6b78, 0x7a4a5e,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 }));

  // 裤子
  M.pants = [
    0x252b33, 0x16181c, 0x33384a, 0x453c31, 0x2a3540, 0x5a5a58,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92 }));

  // 鞋
  M.shoes = [
    0x1a1a1a, 0x2a2420, 0x3a3a3a, 0x6b5a48,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));

  // 眼睛
  M.eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf2f0ec, roughness: 0.35 });
  M.eyeIris = new THREE.MeshStandardMaterial({ color: 0x2a1e14, roughness: 0.3 });
  M.mouth = new THREE.MeshStandardMaterial({ color: 0x8a5048, roughness: 0.7 });
  M.brow = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.9 });

  // 帽子/头盔
  M.cap = new THREE.MeshStandardMaterial({ color: 0x24313d, roughness: 0.85 });
  M.helmet = new THREE.MeshStandardMaterial({ color: 0xc8422e, roughness: 0.55, metalness: 0.15 });

  // 摩托/快递骑手外套
  M.delivery = new THREE.MeshStandardMaterial({ color: 0xd8a22a, roughness: 0.75, metalness: 0.08 });
  M.deliveryBlue = new THREE.MeshStandardMaterial({ color: 0x2a6ea8, roughness: 0.75 });
}

// ── 共享几何 ──
const G = {};
function initGeometry() {
  if (G.done) return;
  G.done = true;

  // 头部（球体稍微压扁，更像人）
  G.head = new THREE.SphereGeometry(0.108, 20, 16);
  G.head.scale(1, 1.16, 0.98);
  // 脖子
  G.neck = new THREE.CylinderGeometry(0.048, 0.055, 0.075, 10);
  // 胸腔（略扁的胶囊）
  G.torso = new THREE.CapsuleGeometry(0.148, 0.30, 6, 14);
  G.torso.scale(1.22, 1, 0.74);
  // 腰
  G.waist = new THREE.CapsuleGeometry(0.128, 0.10, 5, 12);
  G.waist.scale(1.12, 1, 0.76);
  // 上臂 / 前臂（分节，能摆姿势）
  G.upperArm = new THREE.CapsuleGeometry(0.052, 0.155, 5, 9);
  G.foreArm = new THREE.CapsuleGeometry(0.043, 0.155, 5, 9);
  // 手
  G.hand = new THREE.SphereGeometry(0.048, 10, 8);
  G.hand.scale(0.82, 1.12, 0.6);
  // 大腿 / 小腿
  G.thigh = new THREE.CapsuleGeometry(0.070, 0.235, 5, 10);
  G.shin = new THREE.CapsuleGeometry(0.055, 0.235, 5, 10);
  // 脚
  G.foot = new THREE.BoxGeometry(0.095, 0.062, 0.225);
  // 肩（球，让肩部圆润）
  G.shoulder = new THREE.SphereGeometry(0.062, 10, 8);
  // 眼白 / 瞳孔
  G.eyeW = new THREE.SphereGeometry(0.0195, 10, 8);
  G.eyeI = new THREE.SphereGeometry(0.0105, 8, 6);
  // 眉
  G.brow = new THREE.BoxGeometry(0.030, 0.0065, 0.008);
  // 嘴
  G.mouth = new THREE.BoxGeometry(0.030, 0.0085, 0.006);
  // 鼻
  G.nose = new THREE.ConeGeometry(0.011, 0.032, 6);
  G.nose.rotateX(Math.PI / 2);
  // 头发（半球壳）
  G.hairCap = new THREE.SphereGeometry(0.112, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62);
  G.hairCap.scale(1, 1.14, 1.0);
  // 帽子
  G.capDome = new THREE.SphereGeometry(0.113, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
  G.capBrim = new THREE.CylinderGeometry(0.115, 0.115, 0.014, 16);
  // 头盔
  G.helmet = new THREE.SphereGeometry(0.125, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
}

// ═══════════════════════════════════════════════
// 创建真人比例角色
//   opts:
//     role: 'player' | 'ped' | 'clerk' | 'rider'
//     gender: 'm' | 'f'
//     age: 'child' | 'adult' | 'elder'
// ═══════════════════════════════════════════════
export function createHuman(opts = {}) {
  initMaterials();
  initGeometry();

  const role = opts.role || 'ped';
  const gender = opts.gender || (Math.random() < 0.5 ? 'm' : 'f');
  const age = opts.age || (Math.random() < 0.12 ? 'child' : Math.random() < 0.18 ? 'elder' : 'adult');

  // 身高比例（真人尺度）
  let heightScale = 1;
  if (age === 'child') heightScale = rnd(0.58, 0.68);
  else if (age === 'elder') heightScale = rnd(0.93, 0.97);
  else heightScale = gender === 'f' ? rnd(0.93, 1.0) : rnd(0.97, 1.05);

  const root = new THREE.Group();

  // 材质选择
  const skinMat = pick(M.skin);
  const hairMat = age === 'elder'
    ? new THREE.MeshStandardMaterial({ color: pick([0xb8b4ac, 0x9a968e, 0xc8c4bc]), roughness: 0.9 })
    : pick(M.hair);
  const topMat = role === 'rider' ? (Math.random() < 0.5 ? M.delivery : M.deliveryBlue) : pick(M.top);
  const pantsMat = pick(M.pants);
  const shoeMat = pick(M.shoes);

  const body = new THREE.Group();   // 身体总组（可整体上下浮动）
  body.position.y = 0;
  root.add(body);

  // ── 骨盆（基准点）──
  const pelvisY = 0.88 * heightScale;
  const torsoY = pelvisY + 0.30 * heightScale;

  // ── 腿 ──
  const thighLen = 0.30 * heightScale;
  const shinLen = 0.31 * heightScale;

  const legL = new THREE.Group();
  const hipYL = pelvisY;
  legL.position.set(-0.085 * heightScale, hipYL, 0);
  const thighL = new THREE.Mesh(G.thigh, pantsMat);
  thighL.position.y = -thighLen / 2;
  thighL.castShadow = true;
  legL.add(thighL);
  const kneeL = new THREE.Group();
  kneeL.position.y = -thighLen;
  legL.add(kneeL);
  const shinL = new THREE.Mesh(G.shin, pantsMat);
  shinL.position.y = -shinLen / 2;
  shinL.castShadow = true;
  kneeL.add(shinL);
  // 脚
  const footL = new THREE.Mesh(G.foot, shoeMat);
  footL.position.set(0, -shinLen - 0.028, 0.045);
  footL.castShadow = true;
  kneeL.add(footL);
  body.add(legL);

  // 右腿（镜像）
  const legR = new THREE.Group();
  legR.position.set(0.085 * heightScale, hipYL, 0);
  const thighR = new THREE.Mesh(G.thigh, pantsMat);
  thighR.position.y = -thighLen / 2;
  thighR.castShadow = true;
  legR.add(thighR);
  const kneeR = new THREE.Group();
  kneeR.position.y = -thighLen;
  legR.add(kneeR);
  const shinR = new THREE.Mesh(G.shin, pantsMat);
  shinR.position.y = -shinLen / 2;
  shinR.castShadow = true;
  kneeR.add(shinR);
  const footR = new THREE.Mesh(G.foot, shoeMat);
  footR.position.set(0, -shinLen - 0.028, 0.045);
  footR.castShadow = true;
  kneeR.add(footR);
  body.add(legR);

  // ── 躯干 ──
  const torso = new THREE.Mesh(G.torso, topMat);
  torso.position.y = torsoY;
  torso.castShadow = true;
  body.add(torso);

  // 腰（衔接腿和躯干）
  const waist = new THREE.Mesh(G.waist, pantsMat);
  waist.position.y = pelvisY + 0.09 * heightScale;
  waist.castShadow = true;
  body.add(waist);

  // 女性：胸口略收 + 腰线更细（用 scale 微调）
  if (gender === 'f') {
    torso.scale.set(1.10, 1, 0.72);
    waist.scale.set(1.0, 1, 0.70);
  }

  // ── 脖子 ──
  const neck = new THREE.Mesh(G.neck, skinMat);
  neck.position.y = torsoY + 0.20 * heightScale;
  neck.castShadow = true;
  body.add(neck);

  // ── 头 ──
  const headGroup = new THREE.Group();
  headGroup.position.y = torsoY + 0.275 * heightScale;
  body.add(headGroup);

  const head = new THREE.Mesh(G.head, skinMat);
  head.castShadow = true;
  headGroup.add(head);

  // 脸部朝向：+Z
  // 眼睛
  const eyeYL = 0.012 * heightScale;
  [-1, 1].forEach((s) => {
    const eyeW = new THREE.Mesh(G.eyeW, M.eyeWhite);
    eyeW.position.set(0.038 * s, 0.008, 0.098);
    eyeW.scale.set(1, 0.85, 0.6);
    headGroup.add(eyeW);
    const iris = new THREE.Mesh(G.eyeI, M.eyeIris);
    iris.position.set(0.038 * s, 0.008, 0.112);
    headGroup.add(iris);
    // 眉
    const brow = new THREE.Mesh(G.brow, hairMat);
    brow.position.set(0.038 * s, 0.038, 0.100);
    brow.rotation.z = 0.08 * s;
    headGroup.add(brow);
  });
  // 鼻
  const nose = new THREE.Mesh(G.nose, skinMat);
  nose.position.set(0, -0.014, 0.104);
  headGroup.add(nose);
  // 嘴
  const mouth = new THREE.Mesh(G.mouth, M.mouth);
  mouth.position.set(0, -0.046, 0.100);
  headGroup.add(mouth);

  // 头发（女性：长一点）
  const hair = new THREE.Mesh(G.hairCap, hairMat);
  hair.position.y = 0.006;
  hair.castShadow = true;
  headGroup.add(hair);
  if (gender === 'f' && age !== 'elder') {
    // 女性：后脑 + 两侧长发
    const back = new THREE.Mesh(G.hairCap, hairMat);
    back.position.set(0, -0.01, -0.032);
    back.scale.set(1.02, 1.25, 1.02);
    headGroup.add(back);
  }

  // 帽子 / 头盔（部分行人有）
  let headwear = null;
  if (role === 'rider' && Math.random() < 0.85) {
    headwear = 'helmet';
    const hm = new THREE.Mesh(G.helmet, M.helmet);
    hm.position.y = 0.012;
    hm.castShadow = true;
    headGroup.add(hm);
    hair.visible = false;
  } else if (Math.random() < 0.22 && age === 'adult') {
    headwear = 'cap';
    const cd = new THREE.Mesh(G.capDome, M.cap);
    cd.position.y = 0.010;
    cd.castShadow = true;
    headGroup.add(cd);
    const brim = new THREE.Mesh(G.capBrim, M.cap);
    brim.position.set(0, 0.005, 0.075);
    brim.scale.set(1, 1, 0.72);
    headGroup.add(brim);
    hair.visible = false;
  }

  // ── 手臂 ──
  const armY = torsoY + 0.155 * heightScale;
  const upperLen = 0.155 * heightScale;
  const foreLen = 0.155 * heightScale;

  const armL = new THREE.Group();
  armL.position.set(-0.175 * heightScale, armY, 0);
  const shoulderL = new THREE.Mesh(G.shoulder, topMat);
  armL.add(shoulderL);
  const upperArmL = new THREE.Mesh(G.upperArm, topMat);
  upperArmL.position.y = -upperLen / 2;
  upperArmL.castShadow = true;
  armL.add(upperArmL);
  const elbowL = new THREE.Group();
  elbowL.position.y = -upperLen;
  armL.add(elbowL);
  const foreArmL = new THREE.Mesh(G.foreArm, skinMat);   // 前臂裸露（短袖感）
  foreArmL.position.y = -foreLen / 2;
  foreArmL.castShadow = true;
  elbowL.add(foreArmL);
  const handL = new THREE.Mesh(G.hand, skinMat);
  handL.position.y = -foreLen - 0.028;
  elbowL.add(handL);
  body.add(armL);

  const armR = new THREE.Group();
  armR.position.set(0.175 * heightScale, armY, 0);
  const shoulderR = new THREE.Mesh(G.shoulder, topMat);
  armR.add(shoulderR);
  const upperArmR = new THREE.Mesh(G.upperArm, topMat);
  upperArmR.position.y = -upperLen / 2;
  upperArmR.castShadow = true;
  armR.add(upperArmR);
  const elbowR = new THREE.Group();
  elbowR.position.y = -upperLen;
  armR.add(elbowR);
  const foreArmR = new THREE.Mesh(G.foreArm, skinMat);
  foreArmR.position.y = -foreLen / 2;
  foreArmR.castShadow = true;
  elbowR.add(foreArmR);
  const handR = new THREE.Mesh(G.hand, skinMat);
  handR.position.y = -foreLen - 0.028;
  elbowR.add(handR);
  body.add(armR);

  // ── 地面阴影 ──
  if (!G.blob) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d');
    const grd = c.createRadialGradient(32, 32, 2, 32, 32, 30);
    grd.addColorStop(0, 'rgba(0,0,0,0.5)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = grd;
    c.fillRect(0, 0, 64, 64);
    G.blobTex = new THREE.CanvasTexture(cv);
    G.blob = new THREE.PlaneGeometry(1, 1);
    G.blob.rotateX(-Math.PI / 2);
  }
  const blobMat = new THREE.MeshBasicMaterial({
    map: G.blobTex, transparent: true, depthWrite: false, opacity: 0.7,
  });
  const blob = new THREE.Mesh(G.blob, blobMat);
  blob.scale.set(0.62 * heightScale, 1, 0.62 * heightScale);
  blob.position.y = 0.013;
  root.add(blob);

  root.scale.setScalar(heightScale);

  // 供动画使用的引用
  root.userData = {
    body, legL, legR, kneeL, kneeR, armL, armR, elbowL, elbowR,
    headGroup, torso, waist,
    heightScale, role, gender, age,
    phase: Math.random() * Math.PI * 2,
  };
  return root;
}

// ═══════════════════════════════════════════════
// 走路 / 站立 / 挥手 动画
// ═══════════════════════════════════════════════
export function animateHuman(root, dt, opts = {}) {
  const u = root.userData;
  if (!u) return;
  const speed = opts.speed ?? 1;
  const moving = opts.moving !== false;

  if (moving) {
    u.phase += dt * (6.2 + speed * 2.6);
    const swing = 0.52 * Math.min(1, speed);
    const legSwing = Math.sin(u.phase) * swing;

    // 腿：大腿前后摆，膝盖弯曲（后半周期）
    u.legL.rotation.x = legSwing;
    u.legR.rotation.x = -legSwing;
    u.kneeL.rotation.x = Math.max(0, -Math.sin(u.phase - 0.9)) * 0.85;
    u.kneeR.rotation.x = Math.max(0, Math.sin(u.phase - 0.9)) * 0.85;

    // 手臂：反相摆
    u.armL.rotation.x = -legSwing * 0.72;
    u.armR.rotation.x = legSwing * 0.72;
    // 手臂微微外张（真实人体）
    u.armL.rotation.z = 0.10;
    u.armR.rotation.z = -0.10;
    u.elbowL.rotation.x = Math.max(0, Math.sin(u.phase)) * 0.28;
    u.elbowR.rotation.x = Math.max(0, -Math.sin(u.phase)) * 0.28;

    // 身体上下起伏 + 轻微侧摆
    u.body.position.y = Math.abs(Math.sin(u.phase)) * 0.022 * u.heightScale;
    u.body.rotation.z = Math.sin(u.phase) * 0.014;
    // 头部随步伐轻微点动
    u.headGroup.rotation.y = Math.sin(u.phase * 0.5) * 0.07;
    u.headGroup.rotation.x = Math.sin(u.phase * 2) * 0.012;
  } else {
    // 站立：呼吸感
    u.phase += dt * 1.1;
    const breath = Math.sin(u.phase) * 0.006;
    u.body.position.y = breath;
    u.torso.scale.y = 1 + Math.sin(u.phase) * 0.008;
    u.legL.rotation.x *= 0.85;
    u.legR.rotation.x *= 0.85;
    u.kneeL.rotation.x *= 0.85;
    u.kneeR.rotation.x *= 0.85;
    u.armL.rotation.x *= 0.85;
    u.armR.rotation.x *= 0.85;
    // 偶尔转头（观察四周）
    if (Math.random() < dt * 0.35) {
      u.headGroup.rotation.y = rnd(-0.6, 0.6);
    } else {
      u.headGroup.rotation.y *= 0.97;
    }
  }
}

// ═══════════════════════════════════════════════
// 说话动画（嘴巴动）
// ═══════════════════════════════════════════════
export function speakHuman(root, dt, active) {
  const u = root.userData;
  if (!u || !u.headGroup) return;
  if (active) {
    const t = performance.now() / 1000;
    u.headGroup.rotation.x = Math.sin(t * 9) * 0.05;
    u.headGroup.rotation.y = Math.sin(t * 3.4) * 0.08;
  }
}
