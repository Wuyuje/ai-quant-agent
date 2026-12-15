// ═══════════════════════════════════════════════
// 城境 · 高保真人物建模
//   真实比例头部 + 五官（眼/鼻/嘴/眉/耳）
//   帅气男性 / 漂亮女性 / 儿童 / 老人
//   发型多样、体型差异、服饰细节
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const chance = (p) => Math.random() < p;

const M = {};
const G = {};
let inited = false;

// ─────────────────────────────────────────────
// 材质
// ─────────────────────────────────────────────
function initAssets() {
  if (inited) return;
  inited = true;

  // 肤色（西南地区，偏黄褐，6 档）
  M.skin = [
    0xf0d0b8, 0xe8c4a8, 0xdbb396, 0xd0a585, 0xc29576, 0xb58768,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.68, metalness: 0.01 }));

  // 头发（黑/棕/染/老人白）
  M.hairDark = [
    0x141210, 0x1a1614, 0x221a16, 0x2a2018,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 }));
  M.hairBrown = [
    0x3a2a1e, 0x4a3524, 0x5a4030,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 }));
  M.hairDyed = [
    0x6a4a3a, 0x8a6a4a, 0x4a3a44,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 }));
  M.hairGrey = [
    0xa8a49c, 0xbab6ae, 0x8e8a82,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 }));

  // 眼睛
  M.eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf8f6f2, roughness: 0.25 });
  M.iris = [0x2a1a10, 0x3a2418, 0x4a3020, 0x1a1410].map((c) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: 0.18 }));
  M.pupil = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.1 });
  M.eyelash = new THREE.MeshStandardMaterial({ color: 0x14100c, roughness: 0.9 });
  M.brow = [0x1a1410, 0x241a12, 0x2e2018].map((c) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));

  // 嘴
  M.lipM = new THREE.MeshStandardMaterial({ color: 0xb87a6a, roughness: 0.62 });
  M.lipF = new THREE.MeshStandardMaterial({ color: 0xc06858, roughness: 0.55 });
  M.lipGloss = new THREE.MeshStandardMaterial({ color: 0xd07a68, roughness: 0.28 });

  // 上衣（16 色，含流行色）
  M.top = [
    0x2c3e50, 0x8b3a3a, 0x3f5c46, 0x6b5a3c, 0x232830,
    0xa8583a, 0x56506a, 0x8f8b7e, 0x1e2226, 0xc9c3b4,
    0x2f6b78, 0x7a4a5e, 0xd8d4cc, 0x4a6b8a, 0x8a7a5a, 0x5a4a5a,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.86 }));

  // 女性上衣（更柔和/明亮）
  M.topF = [
    0xd88a8a, 0xe0b8a8, 0x9ab8c8, 0xc8b8d8, 0xe8dcc8,
    0xa8c8b8, 0xf0e0d0, 0xd0a8b8, 0x88a8c0, 0xe8c8a8,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.84 }));

  // 裤子/裙子
  M.pants = [
    0x252b33, 0x16181c, 0x33384a, 0x453c31, 0x2a3540, 0x5a5a58, 0x3a4a5a,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
  M.skirt = [
    0x3a4a5a, 0x5a3a44, 0x2a3a2a, 0x4a3a4a, 0x6a5a4a,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 }));

  // 鞋
  M.shoes = [
    0x1a1a1a, 0x2a2420, 0x3a3a3a, 0x6b5a48, 0xd8d4cc, 0xa83a3a,
  ].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));

  // 配饰
  M.cap = [0x24313d, 0x8a3a3a, 0xd8d4cc, 0x2a2a2a].map((c) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 }));
  M.helmet = new THREE.MeshStandardMaterial({ color: 0xc8422e, roughness: 0.5, metalness: 0.2 });
  M.glasses = new THREE.MeshStandardMaterial({
    color: 0x2a2a2a, roughness: 0.3, metalness: 0.6, transparent: true, opacity: 0.82,
  });
  M.glassesLens = new THREE.MeshStandardMaterial({
    color: 0x9ab8c8, roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.45,
  });
  M.bag = [0x3a2a20, 0x2a2a2a, 0x8a6a4a, 0x5a4a5a].map((c) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: 0.86 }));

  // ── 真人头像纹理（30 张，Unsplash 免费商用）──
  M.faceTextures = { female: [], male: [] };
  M.faceReady = 0;
  M.faceTotal = 30;
  // 圆形头像 PNG：用 new Image() 同步创建纹理（图片异步加载但纹理对象立即有效）
  const mkTex = (url, bucket) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const t = new THREE.Texture(img);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    img.onload = () => { t.needsUpdate = true; M.faceReady++; };
    img.onerror = () => { M.faceReady++; };
    img.src = url;
    bucket.push(t);
  };
  for (let i = 1; i <= 15; i++) mkTex('faces/circle/female_' + i + '.png', M.faceTextures.female);
  for (let i = 1; i <= 15; i++) mkTex('faces/circle/male_' + i + '.png', M.faceTextures.male);

  // 头像平面（面向相机的贴片）
  G.facePlane = new THREE.PlaneGeometry(0.235, 0.235);
  G.faceCircle = new THREE.CircleGeometry(0.1175, 24);

  // ── 几何 ──
  // 头（稍微拉长，更接近真人头型）
  // 头部放大 15%，让五官在游戏中可辨识
  G.head = new THREE.SphereGeometry(0.121, 24, 20);
  G.head.scale(0.92, 1.12, 0.96);

  // 下颌（让下巴有形状）
  G.jaw = new THREE.SphereGeometry(0.083, 16, 12);
  G.jaw.scale(1.0, 0.85, 0.92);

  // 眼窝（凹进去的部分，用小半球模拟）
  G.eyeSocket = new THREE.SphereGeometry(0.026, 12, 10);

  // 眼球
  G.eyeball = new THREE.SphereGeometry(0.0245, 16, 14);
  G.iris = new THREE.SphereGeometry(0.0140, 12, 10);
  G.pupil = new THREE.SphereGeometry(0.0068, 10, 8);

  // 眼睑（半圆环，让眼睛有神）
  G.eyelid = new THREE.TorusGeometry(0.023, 0.0042, 6, 14, Math.PI);

  // 眉
  G.brow = new THREE.CapsuleGeometry(0.0062, 0.034, 4, 8);
  G.brow.rotateZ(Math.PI / 2);

  // 睫毛
  G.lash = new THREE.BoxGeometry(0.026, 0.0035, 0.003);

  // 鼻
  G.noseBridge = new THREE.CapsuleGeometry(0.0135, 0.034, 4, 8);
  G.noseTip = new THREE.SphereGeometry(0.0175, 12, 10);
  G.nostril = new THREE.SphereGeometry(0.0055, 8, 6);

  // 嘴（上下唇）
  G.lipUpper = new THREE.CapsuleGeometry(0.0070, 0.030, 4, 8);
  G.lipUpper.rotateZ(Math.PI / 2);
  G.lipLower = new THREE.CapsuleGeometry(0.0086, 0.028, 4, 8);
  G.lipLower.rotateZ(Math.PI / 2);

  // 耳
  G.ear = new THREE.SphereGeometry(0.022, 10, 8);
  G.ear.scale(0.42, 1.0, 0.72);

  // 脖子
  G.neck = new THREE.CylinderGeometry(0.043, 0.05, 0.08, 10);

  // 躯干（分男女）
  G.torso = new THREE.CapsuleGeometry(0.145, 0.30, 8, 16);
  G.torso.scale(1.22, 1, 0.76);
  G.waist = new THREE.CapsuleGeometry(0.122, 0.09, 6, 12);
  G.waist.scale(1.12, 1, 0.78);
  G.hipsF = new THREE.CapsuleGeometry(0.132, 0.08, 6, 12);
  G.hipsF.scale(1.18, 1, 0.82);

  // 四肢
  G.upperArm = new THREE.CapsuleGeometry(0.050, 0.15, 5, 10);
  G.foreArm = new THREE.CapsuleGeometry(0.041, 0.15, 5, 10);
  G.hand = new THREE.SphereGeometry(0.046, 10, 8);
  G.hand.scale(0.78, 1.15, 0.56);
  G.thigh = new THREE.CapsuleGeometry(0.068, 0.23, 6, 10);
  G.shin = new THREE.CapsuleGeometry(0.052, 0.23, 6, 10);
  G.foot = new THREE.BoxGeometry(0.092, 0.06, 0.22);
  G.shoulder = new THREE.SphereGeometry(0.058, 10, 8);

  // 发型（多种）
  // 头发：顶部 + 后脑，前额露出（真人发际线感）
  G.hairCap = new THREE.SphereGeometry(0.1265, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
  G.hairCap.scale(0.98, 1.06, 1.02);
  // 后脑补齐：从头顶延伸到后颈，覆盖 ±110° 的半圈
  G.hairBack = new THREE.SphereGeometry(0.1265, 22, 18, 0, Math.PI * 2, Math.PI * 0.16, Math.PI * 0.52);
  G.hairBack.scale(0.98, 1.06, 1.02);
  G.hairLong = new THREE.CapsuleGeometry(0.062, 0.22, 6, 12);
  G.hairLong.scale(1.35, 1, 0.9);
  G.hairBun = new THREE.SphereGeometry(0.055, 12, 10);
  G.hairFringe = new THREE.BoxGeometry(0.16, 0.04, 0.05);

  // 帽子
  G.capDome = new THREE.SphereGeometry(0.111, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
  G.capBrim = new THREE.CylinderGeometry(0.112, 0.112, 0.012, 18);
  G.helmetDome = new THREE.SphereGeometry(0.122, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);

  // 眼镜
  G.glassesFrame = new THREE.TorusGeometry(0.023, 0.0028, 6, 14);
  G.glassesBridge = new THREE.BoxGeometry(0.02, 0.0028, 0.0028);
  G.glassesLens = new THREE.CircleGeometry(0.021, 14);

  // 背包
  G.backpack = new THREE.BoxGeometry(0.22, 0.28, 0.12);

  // 阴影
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  const grd = c.createRadialGradient(32, 32, 2, 32, 32, 30);
  grd.addColorStop(0, 'rgba(0,0,0,0.52)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = grd;
  c.fillRect(0, 0, 64, 64);
  G.blobTex = new THREE.CanvasTexture(cv);
  G.blob = new THREE.PlaneGeometry(1, 1);
  G.blob.rotateX(-Math.PI / 2);
}

// ─────────────────────────────────────────────
// 头部（重点：五官）
// ─────────────────────────────────────────────
function buildHead(opts) {
  const { gender, age, skinMat } = opts;
  const head = new THREE.Group();

  // 头骨
  const skull = new THREE.Mesh(G.head, skinMat);
  skull.castShadow = true;
  head.add(skull);

  // 下颌（女性更柔和）
  const jaw = new THREE.Mesh(G.jaw, skinMat);
  jaw.position.set(0, -0.0713, 0.0138);
  jaw.scale.set(gender === 'f' ? 0.9 : 1.0, 0.75, 0.94);
  head.add(jaw);

  // 脸型调整：女性脸更窄
  head.scale.set(gender === 'f' ? 0.94 : 1.0, 1, gender === 'f' ? 0.96 : 1);

  const eyeY = 0.010;
  const eyeX = gender === 'f' ? 0.0414 : 0.0437;
  const eyeZ = 0.1058;

  // ── 眼睛 ──
  [-1, 1].forEach((side) => {
    const eye = new THREE.Group();

    // 眼窝阴影
    const socket = new THREE.Mesh(G.eyeSocket, skinMat);
    socket.position.set(0, 0, 0.004);
    socket.scale.set(1.1, 0.9, 0.6);
    eye.add(socket);

    // 眼球
    const ball = new THREE.Mesh(G.eyeball, M.eyeWhite);
    ball.scale.set(1, 0.94, 0.88);
    eye.add(ball);

    // 虹膜（女性眼睛稍大）
    const irisMesh = new THREE.Mesh(G.iris, pick(M.iris));
    irisMesh.position.z = 0.0165;
    irisMesh.scale.setScalar(gender === 'f' ? 1.05 : 1);
    eye.add(irisMesh);

    // 瞳孔
    const pupil = new THREE.Mesh(G.pupil, M.pupil);
    pupil.position.z = 0.0235;
    eye.add(pupil);

    // 高光（让眼睛有神）
    const shine = new THREE.Mesh(
      new THREE.SphereGeometry(0.0032, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
    );
    shine.position.set(0.0055, 0.0065, 0.0250);
    eye.add(shine);

    // 上眼睑
    const lid = new THREE.Mesh(G.eyelid, skinMat);
    lid.position.set(0, 0.012, 0.008);
    lid.rotation.x = -0.25;
    lid.rotation.z = side * 0.08;
    lid.scale.set(1.02, 1, 0.9);
    eye.add(lid);

    // 睫毛（女性更明显）
    if (gender === 'f' || age === 'adult') {
      const lash = new THREE.Mesh(G.lash, M.eyelash);
      lash.position.set(0, 0.006, 0.017);
      lash.rotation.x = -0.18;
      lash.scale.set(gender === 'f' ? 1.15 : 0.9, 1, 1);
      eye.add(lash);
    }

    // 双眼皮线
    if (gender === 'f') {
      const crease = new THREE.Mesh(G.lash, skinMat);
      crease.position.set(0, 0.019, 0.011);
      crease.scale.set(0.95, 0.5, 1);
      crease.material = new THREE.MeshStandardMaterial({
        color: skinMat.color.clone().multiplyScalar(0.82), roughness: 0.7,
      });
      eye.add(crease);
    }

    eye.position.set(eyeX * side, eyeY, eyeZ);
    eye.rotation.y = side * 0.16;
    head.add(eye);
  });

  // ── 眉毛 ──
  const browMat = pick(M.brow);
  [-1, 1].forEach((side) => {
    const brow = new THREE.Mesh(G.brow, browMat);
    brow.position.set(eyeX * side, 0.0575, 0.1035);
    // 女性眉毛更细更弯
    if (gender === 'f') {
      brow.scale.set(1, 0.72, 0.8);
      brow.rotation.z = side * 0.16;
    } else {
      brow.scale.set(1.08, 0.92, 1);
      brow.rotation.z = side * 0.09;
    }
    head.add(brow);
  });

  // ── 鼻子 ──
  const nose = new THREE.Group();
  const bridge = new THREE.Mesh(G.noseBridge, skinMat);
  bridge.position.set(0, 0.0207, 0.108);
  bridge.rotation.x = 0.22;
  nose.add(bridge);

  const tip = new THREE.Mesh(G.noseTip, skinMat);
  tip.position.set(0, -0.0115, 0.1196);
  tip.scale.set(1, 0.88, 1.05);
  nose.add(tip);

  [-1, 1].forEach((side) => {
    const nos = new THREE.Mesh(G.nostril, new THREE.MeshStandardMaterial({
      color: 0x8a6a58, roughness: 0.8,
    }));
    nos.position.set(0.0150 * side, -0.0242, 0.115);
    nos.scale.set(1, 0.7, 0.7);
    nose.add(nos);
  });
  head.add(nose);

  // ── 嘴 ──
  const lipMat = gender === 'f'
    ? (chance(0.4) ? M.lipGloss : M.lipF)
    : M.lipM;

  const lipU = new THREE.Mesh(G.lipUpper, lipMat);
  lipU.position.set(0, -0.0552, 0.1093);
  lipU.scale.set(gender === 'f' ? 1.05 : 1, gender === 'f' ? 1 : 0.85, 1);
  head.add(lipU);

  const lipL = new THREE.Mesh(G.lipLower, lipMat);
  lipL.position.set(0, -0.069, 0.1081);
  lipL.scale.set(gender === 'f' ? 1.08 : 1, gender === 'f' ? 1.15 : 0.9, 1);
  head.add(lipL);

  // 嘴角
  if (gender === 'f') {
    [-1, 1].forEach((side) => {
      const corner = new THREE.Mesh(
        new THREE.SphereGeometry(0.0048, 6, 6), lipMat
      );
      corner.position.set(0.023 * side, -0.0621, 0.1058);
      head.add(corner);
    });
  }

  // ── 耳朵 ──
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(G.ear, skinMat);
    ear.position.set((gender === 'f' ? 0.108 : 0.1127) * side, -0.0046, -0.0092);
    ear.rotation.y = side * -0.22;
    head.add(ear);
  });

  return head;
}

// ─────────────────────────────────────────────
// 头发（多发型）
// ─────────────────────────────────────────────
function buildHair(opts) {
  const { gender, age, hairMat } = opts;
  const g = new THREE.Group();

  if (age === 'elder') {
    // 老人：薄发 + 白发
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.y = 0.022;
    cap.scale.set(0.96, 1.02, 0.96);
    g.add(cap);
    return g;
  }

  const style = gender === 'f'
    ? pick(['long', 'long', 'bob', 'ponytail', 'bun'])
    : pick(['short', 'short', 'buzz', 'side']);

  if (style === 'long') {
    // 长发（顶部 + 后脑 + 垂到肩）
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.y = 0.018;
    cap.rotation.x = -0.05;
    g.add(cap);
    const backCap = new THREE.Mesh(G.hairBack, hairMat);
    backCap.position.set(0, 0.012, -0.004);
    g.add(backCap);
    const back = new THREE.Mesh(G.hairLong, hairMat);
    back.position.set(0, -0.09, -0.048);
    back.castShadow = true;
    g.add(back);
    // 两侧
    [-1, 1].forEach((s) => {
      const sideHair = new THREE.Mesh(G.hairLong, hairMat);
      sideHair.position.set(0.082 * s, -0.055, -0.005);
      sideHair.scale.set(0.42, 0.82, 0.75);
      g.add(sideHair);
    });
  } else if (style === 'bob') {
    // 波波头
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.y = 0.018;
    cap.scale.set(1.02, 1.02, 1.02);
    g.add(cap);
    const backCap = new THREE.Mesh(G.hairBack, hairMat);
    backCap.position.set(0, 0.012, -0.004);
    g.add(backCap);
    const back = new THREE.Mesh(G.hairLong, hairMat);
    back.position.set(0, -0.052, -0.042);
    back.scale.set(1.28, 0.62, 1.02);
    g.add(back);
  } else if (style === 'ponytail') {
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.y = 0.018;
    g.add(cap);
    const backCap = new THREE.Mesh(G.hairBack, hairMat);
    backCap.position.set(0, 0.012, -0.004);
    g.add(backCap);
    const tail = new THREE.Mesh(G.hairLong, hairMat);
    tail.position.set(0, -0.02, -0.105);
    tail.rotation.x = 0.4;
    tail.scale.set(0.7, 0.75, 0.7);
    g.add(tail);
  } else if (style === 'bun') {
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.y = 0.018;
    g.add(cap);
    const backCap = new THREE.Mesh(G.hairBack, hairMat);
    backCap.position.set(0, 0.012, -0.004);
    g.add(backCap);
    const bun = new THREE.Mesh(G.hairBun, hairMat);
    bun.position.set(0, 0.035, -0.098);
    g.add(bun);
  } else if (style === 'buzz') {
    // 寸头（贴头，略小）
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.y = 0.016;
    cap.scale.set(0.95, 0.78, 0.95);
    g.add(cap);
    const backCap = new THREE.Mesh(G.hairBack, hairMat);
    backCap.position.set(0, 0.010, -0.003);
    backCap.scale.set(0.95, 0.82, 0.95);
    g.add(backCap);
  } else if (style === 'side') {
    // 侧分
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.set(0.010, 0.018, 0);
    cap.rotation.x = -0.08;
    cap.rotation.z = -0.10;
    cap.scale.set(0.98, 1.02, 0.98);
    g.add(cap);
    const backCap = new THREE.Mesh(G.hairBack, hairMat);
    backCap.position.set(0, 0.012, -0.004);
    g.add(backCap);
    const fringe = new THREE.Mesh(G.hairFringe, hairMat);
    fringe.position.set(0.02, 0.072, 0.062);
    fringe.rotation.z = -0.12;
    fringe.scale.set(1.0, 1, 0.8);
    g.add(fringe);
  } else {
    // 短发（顶部 + 后脑）
    const cap = new THREE.Mesh(G.hairCap, hairMat);
    cap.position.y = 0.018;
    cap.rotation.x = -0.06;
    g.add(cap);
    const back = new THREE.Mesh(G.hairBack, hairMat);
    back.position.set(0, 0.012, -0.004);
    g.add(back);
  }

  return g;
}

// ─────────────────────────────────────────────
// 主函数：创建人物
// ─────────────────────────────────────────────
export function createHuman(opts = {}) {
  initAssets();

  const role = opts.role || 'ped';
  // 性别：可指定，也可随机（女性略多，让画面更好看）
  const gender = opts.gender || (chance(0.52) ? 'f' : 'm');
  const age = opts.age || (
    chance(0.1) ? 'child' : chance(0.16) ? 'elder' : 'adult'
  );

  // 身高
  let heightScale;
  if (age === 'child') heightScale = rnd(0.56, 0.68);
  else if (age === 'elder') heightScale = gender === 'f' ? rnd(0.9, 0.95) : rnd(0.92, 0.97);
  else heightScale = gender === 'f' ? rnd(0.92, 0.99) : rnd(0.97, 1.06);

  const root = new THREE.Group();

  // 材质
  const skinMat = pick(M.skin);
  let hairMat;
  if (age === 'elder') hairMat = pick(M.hairGrey);
  else if (chance(0.12)) hairMat = pick(M.hairDyed);
  else hairMat = pick(M.hairBrown.concat(M.hairDark));

  let topMat;
  if (role === 'rider') {
    topMat = chance(0.5)
      ? new THREE.MeshStandardMaterial({ color: 0xd8a22a, roughness: 0.75 })
      : new THREE.MeshStandardMaterial({ color: 0x2a6ea8, roughness: 0.75 });
  } else if (gender === 'f' && age === 'adult') {
    topMat = chance(0.65) ? pick(M.topF) : pick(M.top);
  } else {
    topMat = pick(M.top);
  }
  const pantsMat = pick(M.pants);
  const shoeMat = pick(M.shoes);
  const wearSkirt = gender === 'f' && age === 'adult' && chance(0.32);

  const body = new THREE.Group();
  root.add(body);

  // ── 骨骼尺寸 ──
  const pelvisY = 0.86 * heightScale;
  const torsoY = pelvisY + 0.30 * heightScale;
  const thighLen = 0.30 * heightScale;
  const shinLen = 0.31 * heightScale;
  const upperArmLen = 0.155 * heightScale;
  const foreArmLen = 0.155 * heightScale;
  const hipW = (gender === 'f' ? 0.082 : 0.086) * heightScale;

  // ── 腿 ──
  const legs = [];
  [-1, 1].forEach((side) => {
    const leg = new THREE.Group();
    leg.position.set(hipW * side, pelvisY, 0);

    const thigh = new THREE.Mesh(G.thigh, wearSkirt ? skinMat : pantsMat);
    thigh.position.y = -thighLen / 2;
    thigh.castShadow = true;
    leg.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -thighLen;
    leg.add(knee);

    const shin = new THREE.Mesh(G.shin, wearSkirt ? skinMat : pantsMat);
    shin.position.y = -shinLen / 2;
    shin.castShadow = true;
    knee.add(shin);

    const foot = new THREE.Mesh(G.foot, shoeMat);
    foot.position.set(0, -shinLen - 0.026, 0.042);
    foot.castShadow = true;
    knee.add(foot);

    body.add(leg);
    legs.push({ leg, knee, thigh, shin, foot });
  });

  // ── 躯干 ──
  const torso = new THREE.Mesh(G.torso, topMat);
  torso.position.y = torsoY;
  torso.castShadow = true;
  if (gender === 'f') {
    torso.scale.set(1.08, 1, 0.72);
  }
  body.add(torso);

  // 腰部
  const waistMat = wearSkirt ? pick(M.skirt) : pantsMat;
  const waist = new THREE.Mesh(gender === 'f' ? G.hipsF : G.waist, waistMat);
  waist.position.y = pelvisY + 0.085 * heightScale;
  waist.castShadow = true;
  body.add(waist);

  // 裙子
  if (wearSkirt) {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.135, 0.185, 0.32, 12, 1, false),
      waistMat
    );
    skirt.position.y = pelvisY - 0.09;
    skirt.castShadow = true;
    body.add(skirt);
  }

  // ── 脖子 ──
  const neck = new THREE.Mesh(G.neck, skinMat);
  neck.position.y = torsoY + 0.195 * heightScale;
  neck.castShadow = true;
  body.add(neck);

  // ── 头 ──
  const headGroup = new THREE.Group();
  headGroup.position.y = torsoY + 0.278 * heightScale;
  body.add(headGroup);

  const head = buildHead({ gender, age, skinMat });
  head.castShadow = true;
  head.visible = false;      // 有真人头像，3D 头骨隐藏
  headGroup.add(head);

  // ── 真人头像贴片（重点：真实人脸）──
  const faceTexList = gender === 'f' ? M.faceTextures.female : M.faceTextures.male;
  let faceSprite = null;
  if (faceTexList.length) {
    const tex = pick(faceTexList);
    const faceMat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,     // 头像总是可见（不受遮挡）
      depthWrite: false,
      alphaTest: 0.05,
    });
    faceSprite = new THREE.Sprite(faceMat);
    // 头像尺寸：真实头身比，头高约 0.22m
    const fs = 0.215;
    faceSprite.scale.set(fs, fs, 1);
    // 位置：作为完整头部，略高于脖子
    faceSprite.position.set(0, 0.005, 0);
    faceSprite.renderOrder = 10;
    faceSprite.userData.isFace = true;
    headGroup.add(faceSprite);
  }

  // 头发：有真人头像时不需要（头像里已含头发）
  const hair = buildHair({ gender, age, hairMat });
  headGroup.add(hair);
  let hairVisible = false;

  // ── 配饰 ──
  // 帽子
  if (role === 'rider' && chance(0.85)) {
    const hm = new THREE.Mesh(G.helmetDome, M.helmet);
    hm.position.y = 0.012;
    hm.castShadow = true;
    headGroup.add(hm);
    hairVisible = false;
  } else if (chance(0.18) && age === 'adult') {
    const capMat = pick(M.cap);
    const cd = new THREE.Mesh(G.capDome, capMat);
    cd.position.y = 0.010;
    cd.castShadow = true;
    headGroup.add(cd);
    const brim = new THREE.Mesh(G.capBrim, capMat);
    brim.position.set(0, 0.004, 0.072);
    brim.scale.set(1, 1, 0.68);
    headGroup.add(brim);
    hairVisible = false;
  }
  hair.visible = hairVisible;

  // 眼镜（20%）
  if (chance(0.2) && age !== 'child') {
    const gm = new THREE.Group();
    [-1, 1].forEach((side) => {
      const frame = new THREE.Mesh(G.glassesFrame, M.glasses);
      frame.position.set(0.037 * side, 0.008, 0.088);
      frame.rotation.y = side * 0.16;
      gm.add(frame);
      const lens = new THREE.Mesh(G.glassesLens, M.glassesLens);
      lens.position.set(0.037 * side, 0.008, 0.087);
      lens.rotation.y = side * 0.16;
      gm.add(lens);
    });
    const bridge = new THREE.Mesh(G.glassesBridge, M.glasses);
    bridge.position.set(0, 0.012, 0.092);
    gm.add(bridge);
    headGroup.add(gm);
  }

  // ── 手臂 ──
  const armY = torsoY + 0.15 * heightScale;
  const shoulderX = (gender === 'f' ? 0.168 : 0.176) * heightScale;
  const arms = [];

  [-1, 1].forEach((side) => {
    const arm = new THREE.Group();
    arm.position.set(shoulderX * side, armY, 0);

    const shoulder = new THREE.Mesh(G.shoulder, topMat);
    arm.add(shoulder);

    const upper = new THREE.Mesh(G.upperArm, topMat);
    upper.position.y = -upperArmLen / 2;
    upper.castShadow = true;
    arm.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -upperArmLen;
    arm.add(elbow);

    // 短袖：前臂露肤；长袖：同色
    const sleeveLong = chance(0.45);
    const fore = new THREE.Mesh(G.foreArm, sleeveLong ? topMat : skinMat);
    fore.position.y = -foreArmLen / 2;
    fore.castShadow = true;
    elbow.add(fore);

    const hand = new THREE.Mesh(G.hand, skinMat);
    hand.position.y = -foreArmLen - 0.028;
    hand.castShadow = true;
    elbow.add(hand);

    body.add(arm);
    arms.push({ arm, elbow, upper, fore, hand, side });
  });

  // 背包（15%）
  if (chance(0.15) && age !== 'elder') {
    const bp = new THREE.Mesh(G.backpack, pick(M.bag));
    bp.position.set(0, torsoY - 0.02, -0.11);
    bp.castShadow = true;
    body.add(bp);
  }

  // ── 地面阴影 ──
  const blobMat = new THREE.MeshBasicMaterial({
    map: G.blobTex, transparent: true, depthWrite: false, opacity: 0.68,
  });
  const blob = new THREE.Mesh(G.blob, blobMat);
  blob.scale.set(0.55 * heightScale, 1, 0.55 * heightScale);
  blob.position.y = 0.012;
  root.add(blob);

  root.scale.setScalar(heightScale);

  // 动画引用
  root.userData = {
    body, torso, waist, neck, headGroup, head,
    legL: legs[0].leg, legR: legs[1].leg,
    kneeL: legs[0].knee, kneeR: legs[1].knee,
    armL: arms[0].arm, armR: arms[1].arm,
    elbowL: arms[0].elbow, elbowR: arms[1].elbow,
    heightScale, role, gender, age, wearSkirt,
    phase: Math.random() * Math.PI * 2,
    faceSprite,
    style: {
      hair: hairVisible,
      hasGlasses: headGroup.children.some((c) => c.type === 'Group' && c !== head),
    },
  };
  return root;
}

// ── 走路动画 ──
export function animateHuman(root, dt, opts = {}) {
  const u = root.userData;
  if (!u) return;
  const speed = opts.speed ?? 1;
  const moving = opts.moving !== false;

  if (moving) {
    u.phase += dt * (6.0 + speed * 2.4);
    const swing = 0.52 * Math.min(1, speed);
    const s = Math.sin(u.phase);

    // 腿
    if (u.legL) u.legL.rotation.x = s * swing;
    if (u.legR) u.legR.rotation.x = -s * swing;
    if (u.kneeL) u.kneeL.rotation.x = Math.max(0, -Math.sin(u.phase - 0.9)) * 0.82;
    if (u.kneeR) u.kneeR.rotation.x = Math.max(0, Math.sin(u.phase - 0.9)) * 0.82;

    // 手臂（女性摆幅更小，显得更柔和）
    const armSwing = (u.gender === 'f' ? 0.62 : 0.72) * s * swing;
    if (u.armL) {
      u.armL.rotation.x = -armSwing;
      u.armL.rotation.z = 0.09;
    }
    if (u.armR) {
      u.armR.rotation.x = armSwing;
      u.armR.rotation.z = -0.09;
    }
    if (u.elbowL) u.elbowL.rotation.x = Math.max(0, s) * 0.26;
    if (u.elbowR) u.elbowR.rotation.x = Math.max(0, -s) * 0.26;

    // 身体起伏
    if (u.body) {
      u.body.position.y = Math.abs(s) * 0.021 * u.heightScale;
      u.body.rotation.z = s * 0.013;
    }
    // 头部轻微点头
    if (u.headGroup) {
      u.headGroup.rotation.y = Math.sin(u.phase * 0.5) * 0.06;
      u.headGroup.rotation.x = Math.sin(u.phase * 2) * 0.011;
    }
  } else {
    // 站立：呼吸 + 偶尔转头
    u.phase += dt * 1.0;
    const breath = Math.sin(u.phase) * 0.005;
    if (u.body) u.body.position.y = breath;
    if (u.torso) u.torso.scale.y = 1 + Math.sin(u.phase) * 0.007;

    if (u.legL) u.legL.rotation.x *= 0.86;
    if (u.legR) u.legR.rotation.x *= 0.86;
    if (u.kneeL) u.kneeL.rotation.x *= 0.86;
    if (u.kneeR) u.kneeR.rotation.x *= 0.86;
    if (u.armL) {
      u.armL.rotation.x *= 0.86;
      u.armL.rotation.z += (0.11 - u.armL.rotation.z) * Math.min(1, dt * 2);
    }
    if (u.armR) {
      u.armR.rotation.x *= 0.86;
      u.armR.rotation.z += (-0.11 - u.armR.rotation.z) * Math.min(1, dt * 2);
    }

    if (u.headGroup) {
      if (Math.random() < dt * 0.32) {
        u.headGroup.rotation.y = rnd(-0.55, 0.55);
      } else {
        u.headGroup.rotation.y *= 0.975;
      }
    }
  }
}

export function speakHuman(root, dt, active) {
  const u = root.userData;
  if (!u || !u.headGroup) return;
  if (active) {
    const t = performance.now() / 1000;
    u.headGroup.rotation.x = Math.sin(t * 9) * 0.045;
    u.headGroup.rotation.y = Math.sin(t * 3.2) * 0.07;
  }
}
