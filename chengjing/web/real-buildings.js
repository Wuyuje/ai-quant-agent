// ═══════════════════════════════════════════════
// 城境 · 真实建筑（OSM 多边形拉伸）
//   从 OpenStreetMap 拉取镇雄真实建筑轮廓
//   按多边形挤出 3D 体块，位置和形状都是真实的
// ═══════════════════════════════════════════════
import * as THREE from './vendor/three.module.js';

export class RealBuildings {
  constructor(opts) {
    this.scene = opts.scene;
    this.dataUrl = opts.dataUrl || 'data/real_buildings.json';
    this.meshes = [];
    this.loaded = false;
  }

  async load() {
    try {
      const res = await fetch(this.dataUrl);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      this._build(data);
      this.loaded = true;
      console.log('[RealBuildings] 已加载 ' + this.meshes.length + ' 栋真实建筑（OSM）');
      return true;
    } catch (e) {
      console.warn('[RealBuildings] 加载失败:', e.message);
      return false;
    }
  }

  _build(data) {
    const buildings = data.buildings || [];

    // 按类型分配材质
    const mats = {
      residential: new THREE.MeshStandardMaterial({
        color: 0xd8d2c4, roughness: 0.92, side: THREE.DoubleSide,
      }),
      yes: new THREE.MeshStandardMaterial({
        color: 0xcfc9bb, roughness: 0.92, side: THREE.DoubleSide,
      }),
      commercial: new THREE.MeshStandardMaterial({
        color: 0xc8c4bc, roughness: 0.88, side: THREE.DoubleSide,
      }),
      dam: new THREE.MeshStandardMaterial({
        color: 0x9a9a92, roughness: 0.95, side: THREE.DoubleSide,
      }),
      roofDark: new THREE.MeshStandardMaterial({
        color: 0x5a6066, roughness: 0.9,
      }),
    };

    const group = new THREE.Group();
    group.name = 'realBuildings';

    buildings.forEach((b) => {
      const pts = b.points;
      if (!pts || pts.length < 3) return;

      // 用多边形生成底面形状
      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0], -pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        shape.lineTo(pts[i][0], -pts[i][1]);
      }
      shape.closePath();

      const h = Math.max(3, b.height || 9.6);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: h,
        bevelEnabled: false,
      });
      // ExtrudeGeometry 沿 +z 挤出，需要旋转成沿 y 轴向上
      geo.rotateX(-Math.PI / 2);

      const mat = mats[b.type] || mats.yes;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      // 屋顶盖（顶面加个深色片，让俯视时有层次）
      const roofShape = new THREE.Shape();
      roofShape.moveTo(pts[0][0], -pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        roofShape.lineTo(pts[i][0], -pts[i][1]);
      }
      roofShape.closePath();
      const roofGeo = new THREE.ShapeGeometry(roofShape);
      roofGeo.rotateX(-Math.PI / 2);
      const roof = new THREE.Mesh(roofGeo, mats.roofDark);
      roof.position.y = h + 0.02;
      roof.receiveShadow = true;
      group.add(roof);

      mesh.userData.realBuilding = b;
      group.add(mesh);
      this.meshes.push(mesh);

      // 有名字的加标签
      if (b.name) {
        this._addLabel(group, b, h);
      }
    });

    this.scene.add(group);
    this.group = group;
  }

  _addLabel(parent, b, h) {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    const c = cv.getContext('2d');
    c.fillStyle = 'rgba(20,32,38,.82)';
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = '#e8e4dc';
    c.font = 'bold 26px "Noto Sans SC",sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(b.name.slice(0, 10), 128, 32);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false,
    }));
    sprite.scale.set(12, 3, 1);
    sprite.position.set(b.center[0], h + 4, -b.center[1]);
    parent.add(sprite);
  }

  // 供小地图/统计用
  stats() {
    if (!this.group) return { count: 0 };
    const byType = {};
    this.meshes.forEach((m) => {
      const t = m.userData.realBuilding?.type || 'yes';
      byType[t] = (byType[t] || 0) + 1;
    });
    return { count: this.meshes.length, byType };
  }

  // 获取建筑所在区域（用于地图显示）
  bounds() {
    if (!this.meshes.length) return null;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    this.meshes.forEach((m) => {
      const c = m.userData.realBuilding?.center || [0, 0];
      minX = Math.min(minX, c[0]); maxX = Math.max(maxX, c[0]);
      minZ = Math.min(minZ, c[1]); maxZ = Math.max(maxZ, c[1]);
    });
    return { minX, maxX, minZ, maxZ };
  }
}
