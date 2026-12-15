// ═══════════════════════════════════════════════
// 城境 · 3D 广告牌
//   从后端拉取在投广告，在城市对应位置渲染
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

const API_BASE = '';

export class AdBoards {
  constructor(opts) {
    this.scene = opts.scene;
    this.apiBase = opts.apiBase || API_BASE;
    this.boards = [];
    this.refreshTimer = null;
    this.pollOn = false;
  }

  async start() {
    await this.refresh();
    this.pollOn = true;
    // 每 60 秒刷新一次（广告变化不频繁）
    this.refreshTimer = setInterval(() => this.refresh(), 60000);
  }

  stop() {
    this.pollOn = false;
    if (this.refreshTimer) clearInterval(this.refreshTimer);
  }

  async refresh() {
    try {
      const res = await fetch(this.apiBase + '/api/ads/active');
      if (!res.ok) return;
      const d = await res.json();
      this._render(d.ads || []);
    } catch (e) {
      // 后端不可用时静默
    }
  }

  _render(ads) {
    // 清除旧的
    this.boards.forEach((b) => {
      this.scene.remove(b);
      b.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
    });
    this.boards = [];

    ads.forEach((ad) => {
      const board = this._createBoard(ad);
      if (board) {
        this.scene.add(board);
        this.boards.push(board);
      }
    });

    if (ads.length) {
      console.log('[Ads] 已加载 ' + ads.length + ' 条广告');
    }
  }

  _createBoard(ad) {
    if (!ad.x && !ad.z) return null;

    const g = new THREE.Group();

    // 尺寸按 slot 类型
    const sizeMap = {
      large: { w: 9, h: 5.4, postH: 6.5 },
      medium: { w: 6.4, h: 3.6, postH: 5.2 },
      small: { w: 4.4, h: 2.6, postH: 4.2 },
    };
    const sz = sizeMap[ad.size] || sizeMap.medium;

    // 立柱
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x4a5258, roughness: 0.7, metalness: 0.5,
    });
    [-sz.w / 2 + 0.5, sz.w / 2 - 0.5].forEach((x) => {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.16, sz.postH, 8),
        postMat
      );
      post.position.set(x, sz.postH / 2, 0);
      post.castShadow = true;
      g.add(post);
    });

    // 广告画布
    const tex = this._makeAdTexture(ad.ad, sz.w, sz.h);
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(sz.w, sz.h),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
    );
    panel.position.set(0, sz.postH + sz.h / 2 - 0.2, 0.06);
    g.add(panel);

    // 背板
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(sz.w + 0.24, sz.h + 0.24, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x1a2226, roughness: 0.8 })
    );
    back.position.set(0, sz.postH + sz.h / 2 - 0.2, 0);
    back.castShadow = true;
    g.add(back);

    // 顶部射灯条（夜间感）
    const lightBar = new THREE.Mesh(
      new THREE.BoxGeometry(sz.w * 0.9, 0.12, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xfff0c8, toneMapped: false })
    );
    lightBar.position.set(0, sz.postH + sz.h - 0.1, 0.3);
    g.add(lightBar);

    // 立在地面上，双面显示
    g.position.set(ad.x, 0, ad.z);
    g.rotation.y = 0;

    // 招牌朝向来路（沿 z 轴），两面都贴图
    const panel2 = panel.clone();
    panel2.position.z = -0.06;
    panel2.rotation.y = Math.PI;
    g.add(panel2);

    g.userData.isAdBoard = true;
    g.userData.adData = ad;
    return g;
  }

  _makeAdTexture(ad, w, h) {
    const W = 512;
    const H = Math.round(512 * (h / w));
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');

    // 背景
    const bg = ad.bgColor || '#2c6b8a';
    const grad = c.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, bg);
    grad.addColorStop(1, shade(bg, -22));
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);

    // 装饰斜纹
    c.save();
    c.globalAlpha = 0.06;
    c.strokeStyle = '#fff';
    c.lineWidth = 22;
    for (let i = -H; i < W; i += 64) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i + H, H);
      c.stroke();
    }
    c.restore();

    // 边框
    c.strokeStyle = 'rgba(255,255,255,.25)';
    c.lineWidth = 6;
    c.strokeRect(3, 3, W - 6, H - 6);

    // 标题
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const titleSize = Math.round(H * 0.24);
    c.font = `900 ${titleSize}px "Noto Serif SC","Songti SC",serif`;
    c.shadowColor = 'rgba(0,0,0,.35)';
    c.shadowBlur = 12;
    c.fillText(ad.title || '广告', W / 2, H * 0.38);

    // 副标题
    if (ad.subtitle) {
      c.font = `500 ${Math.round(H * 0.1)}px "Noto Sans SC",sans-serif`;
      c.fillStyle = 'rgba(255,255,255,.92)';
      c.shadowBlur = 8;
      c.fillText(ad.subtitle, W / 2, H * 0.6);
    }

    // 电话
    if (ad.phone) {
      c.font = `700 ${Math.round(H * 0.09)}px "Noto Sans SC",sans-serif`;
      c.fillStyle = 'rgba(255,255,255,.85)';
      c.shadowBlur = 6;
      c.fillText('☎ ' + ad.phone, W / 2, H * 0.78);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
}

// 颜色明暗调整
function shade(hex, amt) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  let r = (n >> 16) + amt;
  let g = ((n >> 8) & 0xff) + amt;
  let b = (n & 0xff) + amt;
  r = Math.max(0, Math.min(255, r));
  g = Math.max(0, Math.min(255, g));
  b = Math.max(0, Math.min(255, b));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}
