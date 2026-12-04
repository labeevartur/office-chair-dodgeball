// 3D-отрисовка арены (Three.js): яркий мультяшный стиль, toon-шейдинг с обводкой
import * as THREE from 'three';
import { EffectComposer } from './../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './../vendor/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from './../vendor/jsm/geometries/RoundedBoxGeometry.js';

const INK = '#1b1340';
const W = (x, y, h = 0) => new THREE.Vector3(x, h, -y);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
import { SKINS } from './shared.js';
const CANDY = ['#ff5fa8', '#ffd23f', '#3fe0c0', '#4fb4ff', '#b48cff', '#ff9a3c', '#7be35a'];
const STAR_COLS = ['#ffe14a', '#ffffff', '#ff7ac8', '#6fe8ff', '#b9ff6a'];
export const HIT_JOKES = ['Это не по KPI!', 'Я в отпуск!', 'Созвон отменяется!', 'Где мой кофе?!', 'Напиши в чат!',
  'Давай без меня!', 'Это эскалация!', 'Я на больничном!', 'Отчёт не сдан!', 'Ой, всё!', 'Согласуй с HR!', 'Перенесём?',
  'Мой степлер!', 'Без премии!', 'Это баг, не фича!', 'Ну ты и дедлайн!'];
const BOOMS = ['БДЫЩ!', 'ХРЯСЬ!', 'БАМ!', 'ТЫДЫЩ!', 'ШМЯК!', 'БУМ!', 'ДЫНЬ!', 'БАЦ!'];

// ---------- материалы ----------
const GRAD = (() => {
  const d = new Uint8Array([120, 120, 120, 255, 200, 200, 200, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();
const mcache = new Map();
function toon(color, o = {}) {
  const key = color + '|' + (o.map ? o.map.uuid : '') + (o.emissive || '') + (o.side || '');
  if (mcache.has(key)) return mcache.get(key);
  const m = new THREE.MeshToonMaterial({ color, gradientMap: GRAD, map: o.map || null, emissive: o.emissive || '#000000', side: o.side || THREE.FrontSide });
  mcache.set(key, m); return m;
}
const OUTLINE = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
function outline(mesh, t = 0.035) {
  const g = mesh.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
  const r = Math.max(0.02, g.boundingSphere.radius);
  const o = new THREE.Mesh(g, OUTLINE); o.scale.setScalar(1 + t / r); o.position.copy(g.boundingSphere.center).multiplyScalar(-(t / r));
  mesh.add(o); return mesh;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------- частицы со своим шейдером: размер, прозрачность, вращение ----------
class Particles {
  constructor(scene, max, tex, { additive = false, boost = 1 } = {}) {
    this.max = max; this.cur = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.size0 = new Float32Array(max); this.alpha = new Float32Array(max);
    this.rot = new Float32Array(max); this.rotv = new Float32Array(max);
    this.life = new Float32Array(max); this.life0 = new Float32Array(max); this.grav = new Float32Array(max);
    this.drag = new Float32Array(max); this.grow = new Float32Array(max);
    const g = this.geo = new THREE.BufferGeometry();
    const A = (n, arr, k) => g.setAttribute(n, new THREE.BufferAttribute(arr, k).setUsage(THREE.DynamicDrawUsage));
    A('position', this.pos, 3); A('color', this.col, 3); A('size', this.size, 1); A('alpha', this.alpha, 1); A('rot', this.rot, 1);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 600 }, boost: { value: boost } },
      vertexShader: `attribute float size; attribute float alpha; attribute float rot; attribute vec3 color;
        varying vec3 vC; varying float vA; varying float vR; uniform float scale;
        void main(){ vC=color; vA=alpha; vR=rot; vec4 mv=modelViewMatrix*vec4(position,1.0);
          gl_PointSize = size*scale/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; uniform float boost; varying vec3 vC; varying float vA; varying float vR;
        void main(){ vec2 c=gl_PointCoord-0.5; float s=sin(vR), k=cos(vR); c=vec2(k*c.x-s*c.y, s*c.x+k*c.y)+0.5;
          vec4 t=texture2D(map,c); float a=t.a*vA; if(a<0.02) discard; gl_FragColor=vec4(vC*t.rgb*boost,a); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5;
    scene.add(this.pts);
  }
  emit(p, v, color, life, size, o = {}) {
    const i = this.cur; this.cur = (this.cur + 1) % this.max;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    const c = color.isColor ? color : new THREE.Color(color);
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    this.life[i] = this.life0[i] = life; this.size0[i] = size; this.grav[i] = o.grav || 0; this.drag[i] = o.drag ?? 1;
    this.rot[i] = Math.random() * 6.28; this.rotv[i] = o.spin ?? rnd(-4, 4); this.grow[i] = o.grow || 0;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const f = Math.max(0, this.life[i] / this.life0[i]);
      const born = 1 - f;
      this.alpha[i] = Math.min(1, f * 2.5);
      this.size[i] = this.size0[i] * Math.min(1, born * 8) * (1 + this.grow[i] * born);
      this.rot[i] += this.rotv[i] * dt;
    }
    for (const n of ['position', 'color', 'size', 'alpha', 'rot']) this.geo.attributes[n].needsUpdate = true;
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const s = this.scene = new THREE.Scene();
    s.background = canvasTex(4, 512, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#3fb6ff'); gr.addColorStop(0.45, '#8fdcff'); gr.addColorStop(0.75, '#c9f1ff'); gr.addColorStop(1, '#ffe3f3');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    s.fog = new THREE.Fog('#bfe9ff', 60, 230);
    this.cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 900);
    this.camR = 14; this.camC = new THREE.Vector3(); this.shake = 0; this.time = 0; this.focus = null;

    s.add(new THREE.HemisphereLight('#ffffff', '#9fc8ff', 1.6));
    const sun = this.sun = new THREE.DirectionalLight('#fff4dc', 2.2);
    sun.position.set(-16, 36, 22); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -26; sc.right = 26; sc.top = 26; sc.bottom = -26; sc.near = 1; sc.far = 100;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    s.add(sun);

    this.starTex = canvasTex(64, 64, (g) => {
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(.35, 'rgba(255,255,255,.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#fff'; g.beginPath();
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? 6 : 30; g.lineTo(32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr); }
      g.closePath(); g.fill();
    });
    this.softTex = canvasTex(64, 64, (g) => {
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.6, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    });
    this.confTex = canvasTex(32, 32, (g) => { g.fillStyle = '#fff'; g.fillRect(6, 10, 20, 12); });
    this.stars = new Particles(s, 900, this.starTex, { boost: 1.25 });
    this.puffs = new Particles(s, 700, this.softTex);
    this.confetti = new Particles(s, 900, this.confTex);
    this.hitStopReq = 0;

    this.buildWorld();
    this.platform = new THREE.Group(); s.add(this.platform);
    this.fallingSegs = [];
    this.players = new Map();
    this.bonuses = new Map();
    this.faceCache = new Map();
    this.floaters = [];
    this.debris = []; this.shocks = [];
    this.tagLayer = document.getElementById('tags');
    this.lastPop = 0; this.lastBubble = 0;
    this._v = new THREE.Vector3();
    this.buildDebrisPool(); this.buildShockPool();

    const comp = this.composer = new EffectComposer(r);
    comp.addPass(new RenderPass(s, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.35, 0.4, 0.93);
    comp.addPass(this.bloom);
    comp.addPass(new OutputPass());
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.r.setSize(w, h, false); this.composer.setSize(w, h);
    this.bloom.setSize(Math.round(w / 2), Math.round(h / 2));
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.vw = w; this.vh = h;
    const sc = h * this.r.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2));
    for (const p of [this.stars, this.puffs, this.confetti]) if (p) p.mat.uniforms.scale.value = sc;
  }

  // ---------- мир вокруг ----------
  buildWorld() {
    const s = this.scene;
    const win = canvasTex(64, 128, (g, w, h) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      for (let y = 6; y < h - 6; y += 12) for (let x = 6; x < w - 6; x += 14) {
        g.fillStyle = Math.random() < 0.25 ? '#fff6b0' : '#bfe6ff'; g.fillRect(x, y, 8, 7);
      }
    });
    win.wrapS = win.wrapT = THREE.RepeatWrapping;
    const N = 170;
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toon('#ffffff', { map: win }), N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    const pal = ['#ffb3d1', '#ffe08a', '#a8f0dc', '#a9d8ff', '#d6c2ff', '#ffc59e', '#c6f59e', '#ffffff'];
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, d = rnd(30, 200);
      const w = rnd(7, 16), hgt = rnd(50, 140), top = -rnd(18, 70) - Math.max(0, 70 - d) * 0.3;
      p.set(Math.cos(a) * d, top - hgt / 2, Math.sin(a) * d);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd(0, 3));
      sc.set(w, hgt, rnd(7, 16)); m.compose(p, q, sc); inst.setMatrixAt(i, m);
      inst.setColorAt(i, c.set(pick(pal)));
    }
    s.add(inst);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshBasicMaterial({ color: '#9be38a' }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -150; s.add(ground);
    const fac = canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#f3e9ff'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#8fd0ff'; for (let y = 10; y < h; y += 32) for (let x = 8; x < w; x += 32) g.fillRect(x, y, 18, 18);
    });
    fac.wrapS = fac.wrapT = THREE.RepeatWrapping; fac.repeat.set(5, 14);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 4.8, 160, 24, 1, true), toon('#ffffff', { map: fac }));
    tower.position.y = -81; s.add(tower);
    this.clouds = new THREE.Group(); s.add(this.clouds);
    const cm = toon('#ffffff');
    for (let i = 0; i < 18; i++) {
      const g = new THREE.Group();
      const n = 4 + (Math.random() * 4 | 0);
      for (let k = 0; k < n; k++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(rnd(2, 4.2), 14, 10), cm);
        b.position.set(k * 2.6 - n * 1.3 + rnd(-.5, .5), rnd(-0.6, 1.2), rnd(-1.5, 1.5)); b.scale.y = 0.7; g.add(b);
      }
      const a = Math.random() * Math.PI * 2, d = rnd(30, 110);
      g.position.set(Math.cos(a) * d, i < 6 ? rnd(4, 14) : rnd(-38, -10), Math.sin(a) * d);
      if (i < 6 && g.position.z > -20) g.position.z = -g.position.z - 30;
      g.scale.setScalar(rnd(0.8, 1.6)); this.clouds.add(g);
    }
    this.decor = new THREE.Group(); s.add(this.decor);
    this.balloons = []; this.birds = []; this.props = [];
  }

  buildDecor(R0) {
    this.decor.clear(); this.balloons = []; this.birds = []; this.props = [];
    const strMat = new THREE.LineBasicMaterial({ color: INK });
    for (let i = 0; i < 11; i++) {
      const col = CANDY[i % CANDY.length];
      const g = new THREE.Group();
      const ball = outline(new THREE.Mesh(new THREE.SphereGeometry(0.9, 18, 14), toon(col)), 0.06); ball.scale.y = 1.18;
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' })); shine.position.set(-0.35, 0.45, 0.6);
      const knot = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.25, 8), toon(col)); knot.position.y = -1.12; knot.rotation.x = Math.PI;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1.2, 0), new THREE.Vector3(0.2, -2.4, 0), new THREE.Vector3(-0.1, -3.6, 0)]), strMat);
      g.add(ball, shine, knot, line);
      const a = Math.PI * (0.05 + 0.9 * (i / 10)) + rnd(-.1, .1);
      const d = R0 + rnd(3.5, 9);
      g.position.set(Math.cos(a) * d * 1.15, rnd(-1, 7), -Math.sin(a) * d);
      g.userData = { y0: g.position.y, ph: rnd(0, 6) };
      this.decor.add(g); this.balloons.push(g);
    }
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Group();
      const body = outline(new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), toon('#ffffff')), 0.04); body.scale.set(1.4, 0.8, 0.8);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 6), toon('#ffb020')); beak.rotation.z = -Math.PI / 2; beak.position.x = 0.55;
      const wings = [];
      for (const z of [-1, 1]) {
        const piv = new THREE.Group(); piv.position.z = 0.15 * z;
        const w = outline(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.8), toon('#ffffff')), 0.03); w.position.z = 0.4 * z; piv.add(w); b.add(piv); wings.push({ piv, z });
      }
      b.add(body, beak);
      b.userData = { a: rnd(0, 6.28), r: R0 + rnd(6, 14), y: rnd(5, 11), sp: rnd(0.15, 0.3) * (Math.random() < .5 ? 1 : -1), wings };
      this.decor.add(b); this.birds.push(b);
    }
    const mug = new THREE.Group();
    const cup = outline(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.4, 3, 24), toon('#ffffff')), 0.08);
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(1.45, 24), toon('#7a4a2a')); coffee.rotation.x = -Math.PI / 2; coffee.position.y = 1.45;
    const handle = outline(new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.22, 8, 16), toon('#ffffff')), 0.06); handle.position.x = 1.7;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.5, 0.7, 24, 1, true), toon('#ff5fa8')); band.position.y = 0.1;
    mug.add(cup, coffee, handle, band);
    mug.position.set(-R0 - 7, 1, -R0 * 0.6); mug.rotation.z = 0.25;
    mug.userData = { y0: 1, kind: 'mug' };
    this.decor.add(mug); this.props.push(mug);
    const note = new THREE.Group();
    const ntex = canvasTex(256, 256, (g) => {
      g.fillStyle = '#ffe45c'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = INK; g.font = '900 44px Unbounded, Arial Black, sans-serif'; g.textAlign = 'center';
      g.fillText('НЕ', 128, 92); g.fillText('ПАДАТЬ!', 128, 150); g.font = '700 28px Manrope, Arial'; g.fillText('— охрана труда', 128, 205);
    });
    const y = toon('#ffe45c');
    const sheet = outline(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 0.08), [y, y, y, y, toon('#ffffff', { map: ntex }), y]), 0.06);
    note.add(sheet); note.position.set(R0 + 7, 3, -R0 * 0.75); note.rotation.set(-0.2, -0.5, 0.12);
    note.userData = { y0: 3, kind: 'note' };
    this.decor.add(note); this.props.push(note);
    const plane = new THREE.Group();
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute([1, 0, 0, -1, 0, 0.8, -0.7, 0.05, 0, 1, 0, 0, -0.7, 0.05, 0, -1, 0, -0.8, 1, 0, 0, -0.7, 0.05, 0, -0.9, -0.4, 0], 3));
    pg.computeVertexNormals();
    plane.add(new THREE.Mesh(pg, toon('#ffffff', { side: THREE.DoubleSide })));
    plane.scale.setScalar(1.4);
    plane.userData = { kind: 'plane', a: 0, r: R0 + 4 };
    this.decor.add(plane); this.props.push(plane);
  }

  // ---------- пулы: офисный хлам и ударные волны ----------
  buildDebrisPool() {
    const kinds = [
      () => new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.3), toon('#ffffff')),
      () => { const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.28, 10), toon('#ffffff')); const t = new THREE.Mesh(new THREE.CircleGeometry(0.12, 10), toon('#7a4a2a')); t.rotation.x = -Math.PI / 2; t.position.y = 0.141; const b = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.12, 0.09, 10, 1, true), toon('#ff5fa8')); g.add(c, t, b); return g; },
      () => { const g = new THREE.Group(); const a = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.12), toon('#ff3b3b')); const b = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.1), toon('#333344')); b.position.y = -0.065; g.add(a, b); return g; },
      () => new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.015, 0.26), toon('#ffe45c')),
      () => new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.015, 0.26), toon('#7cf5c8')),
      () => new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6), toon('#4f7cff')),
    ];
    for (let i = 0; i < 60; i++) {
      const m = kinds[i % kinds.length]();
      m.traverse(o => { if (o.isMesh) o.castShadow = true; });
      m.visible = false; this.scene.add(m);
      this.debris.push({ m, life: 0, v: new THREE.Vector3(), w: new THREE.Vector3() });
    }
    this.debCur = 0;
  }
  throwDebris(pos, n, power = 1) {
    for (let i = 0; i < n; i++) {
      const d = this.debris[this.debCur]; this.debCur = (this.debCur + 1) % this.debris.length;
      d.m.visible = true; d.m.position.copy(pos); d.m.scale.setScalar(1.3); d.life = rnd(2, 3);
      d.v.set(rnd(-5, 5) * power, rnd(5, 10) * power, rnd(-5, 5) * power);
      d.w.set(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12));
    }
  }
  buildShockPool() {
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.visible = false; this.scene.add(m); this.shocks.push({ m, t: 1 });
    }
    this.shCur = 0;
  }
  shock(pos, color = '#ffffff', size = 3) {
    const s = this.shocks[this.shCur]; this.shCur = (this.shCur + 1) % this.shocks.length;
    s.m.position.copy(pos); s.m.position.y = 0.12; s.m.material.color.set(color); s.t = 0; s.size = size; s.m.visible = true;
  }
  starBurst(pos, n, power = 6, size = 0.9) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(0.3, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(power * 0.4, power));
      this.stars.emit(pos, v, pick(STAR_COLS), rnd(0.45, 0.9), rnd(size * 0.5, size), { grav: 6, drag: 2.5, spin: rnd(-6, 6) });
    }
  }
  confettiBurst(pos, n, power = 8) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rnd(-1, 1), rnd(0.6, 1.5), rnd(-1, 1)).multiplyScalar(rnd(power * 0.4, power));
      this.confetti.emit(pos, v, pick(CANDY), rnd(1.2, 2.4), rnd(0.35, 0.6), { grav: 9, drag: 1.6, spin: rnd(-10, 10) });
    }
  }

  // ---------- платформа ----------
  buildArena(game) {
    this.platform.clear();
    this.fallingSegs.forEach(f => this.scene.remove(f.mesh)); this.fallingSegs = [];
    if (!this.dotTex) {
      this.dotTex = canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffffff';
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.beginPath(); g.arc(x * 64 + (y % 2) * 32 + 16, y * 64 + 32, 9, 0, 7); g.fill(); }
      });
      this.dotTex.wrapS = this.dotTex.wrapT = THREE.RepeatWrapping; this.dotTex.repeat.set(1 / 3, 1 / 3);
      this.caneTex = canvasTex(256, 16, (g, w, h) => {
        for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#ff3b6b' : '#ffffff'; g.fillRect(i * 16, 0, 16, h); }
      });
      this.caneTex.wrapS = THREE.RepeatWrapping;
    }
    this.ringMeshes = [];
    game.rings.forEach((ring, ri) => {
      const cA = CANDY[(ri * 2) % CANDY.length], cB = CANDY[(ri * 2 + 1) % CANDY.length];
      const mid = (ring.rIn + ring.rOut) / 2;
      const n = Math.max(8, Math.round(Math.PI * 2 * mid / 3.2));
      const segs = [];
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 + 0.01, a1 = ((i + 1) / n) * Math.PI * 2 - 0.01;
        const sh = new THREE.Shape();
        sh.absarc(0, 0, ring.rOut - 0.04, a0, a1, false);
        sh.absarc(0, 0, ring.rIn + 0.04, a1, a0, true);
        sh.closePath();
        const g = new THREE.ExtrudeGeometry(sh, { depth: 1.1, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2, curveSegments: 6 });
        g.rotateX(-Math.PI / 2); g.translate(0, -1.18, 0);
        const am = (a0 + a1) / 2;
        const c = new THREE.Vector3(Math.cos(am) * mid, 0, -Math.sin(am) * mid);
        g.translate(-c.x, 0, -c.z);
        const col = i % 2 ? cA : cB;
        const top = new THREE.MeshToonMaterial({ color: col, gradientMap: GRAD, map: this.dotTex });
        const side = new THREE.MeshToonMaterial({ color: new THREE.Color(col).multiplyScalar(0.72), gradientMap: GRAD });
        const mesh = new THREE.Mesh(g, [top, side]);
        mesh.position.copy(c); mesh.receiveShadow = true; mesh.castShadow = true;
        mesh.userData = { a: am, home: c.clone(), col: new THREE.Color(col), top };
        this.platform.add(mesh); segs.push(mesh);
      }
      const bump = this.makeBumper(ring.rOut);
      bump.visible = ri === 0;
      this.ringMeshes.push({ ring, segs, bump });
    });
    const coreR = game.edges[game.edges.length - 1];
    const core = new THREE.Mesh(new THREE.CylinderGeometry(coreR, coreR, 1.2, 64), toon('#ffcf3a'));
    core.position.y = -0.6; core.receiveShadow = true; this.platform.add(core);
    const pad = canvasTex(512, 512, (g) => {
      g.fillStyle = '#ffd84a'; g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 24; i++) { g.fillStyle = i % 2 ? '#ffe98f' : '#ffd84a'; g.beginPath(); g.moveTo(256, 256); g.arc(256, 256, 256, i / 24 * 6.283, (i + 1) / 24 * 6.283); g.fill(); }
      g.fillStyle = '#ff5fa8'; g.beginPath(); g.arc(256, 256, 170, 0, 7); g.fill();
      g.lineWidth = 14; g.strokeStyle = INK; g.stroke();
      g.font = '900 210px Unbounded, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 18; g.strokeStyle = INK; g.strokeText('H', 256, 266); g.fillStyle = '#ffffff'; g.fillText('H', 256, 266);
    });
    const padMesh = new THREE.Mesh(new THREE.CircleGeometry(coreR - 0.15, 64), toon('#ffffff', { map: pad }));
    padMesh.rotation.x = -Math.PI / 2; padMesh.position.y = 0.012; padMesh.receiveShadow = true; this.platform.add(padMesh);
    this.coreBump = this.makeBumper(coreR); this.coreBump.visible = game.rings.length === 0;
    this.camR = game.R0;
    this.buildDecor(game.R0);
  }
  makeBumper(r) {
    const t = this.caneTex.clone(); t.needsUpdate = true; t.repeat.set(Math.round(r * 2.2), 1);
    const m = outline(new THREE.Mesh(new THREE.TorusGeometry(r - 0.06, 0.16, 8, 160), toon('#ffffff', { map: t })), 0.04);
    m.rotation.x = Math.PI / 2; m.position.y = 0.12; m.castShadow = true;
    this.platform.add(m); return m;
  }

  ringWarn(ring) {
    const rm = this.ringMeshes.find(x => x.ring === ring); if (!rm) return;
    rm.warnStart = this.time;
  }
  ringFall(ring) {
    const idx = this.ringMeshes.findIndex(x => x.ring === ring); if (idx < 0) return;
    const rm = this.ringMeshes[idx];
    rm.fallen = true;
    this.platform.remove(rm.bump);
    const next = this.ringMeshes[idx + 1] || null;
    const nb = next ? next.bump : this.coreBump;
    nb.visible = true; nb.userData.popT = 0;
    rm.segs.forEach(m => {
      this.platform.remove(m); this.scene.add(m);
      m.userData.top.color.copy(m.userData.col);
      const a = m.userData.a;
      const delay = ((a / (Math.PI * 2)) % 1) * 0.5 + Math.random() * 0.12;
      this.fallingSegs.push({ mesh: m, delay, v: new THREE.Vector3(Math.cos(a) * rnd(1.5, 4), rnd(2, 5), -Math.sin(a) * rnd(1.5, 4)),
        w: new THREE.Vector3(rnd(-2.5, 2.5), rnd(-1, 1), rnd(-2.5, 2.5)), t: 0, fx: false });
    });
    this.addShake(0.45);
  }

  // ---------- лица ----------
  faceTex(kind) {
    if (this.faceCache.has(kind)) return this.faceCache.get(kind);
    const t = canvasTex(1024, 512, (g) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1024, 512);
      const cx = 512, by = 188, my = 312;
      g.lineCap = 'round'; g.lineJoin = 'round';
      g.fillStyle = kind === 'scared' ? '#d9f0ff' : '#ffb3c4';
      for (const dx of [-92, 92]) { g.beginPath(); g.ellipse(cx + dx, 278, 26, 15, 0, 0, 7); g.fill(); }
      g.strokeStyle = '#3a2314'; g.lineWidth = 12;
      const brow = (dx, y1, y2) => { g.beginPath(); g.moveTo(cx + dx - 26, y1); g.lineTo(cx + dx + 26, y2); g.stroke(); };
      if (kind === 'angry') { brow(-64, by - 18, by + 10); brow(64, by + 10, by - 18); }
      else if (kind === 'scared' || kind === 'scream') { brow(-64, by + 2, by - 22); brow(64, by - 22, by + 2); }
      else if (kind === 'dizzy') { brow(-64, by - 8, by - 14); brow(64, by - 18, by - 4); }
      else { brow(-64, by - 12, by - 18); brow(64, by - 18, by - 12); }
      g.fillStyle = '#4a1020';
      if (kind === 'happy') {
        g.beginPath(); g.moveTo(cx - 46, my - 14); g.quadraticCurveTo(cx, my + 60, cx + 46, my - 14); g.closePath(); g.fill();
        g.fillStyle = '#ff6f8f'; g.beginPath(); g.ellipse(cx, my + 16, 18, 10, 0, 0, 7); g.fill();
      } else if (kind === 'angry') {
        g.beginPath(); g.rect(cx - 44, my - 18, 88, 34); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.beginPath(); g.moveTo(cx - 36, my - 2); g.lineTo(cx + 36, my - 2);
        for (let k = -24; k <= 24; k += 16) { g.moveTo(cx + k, my - 14); g.lineTo(cx + k, my + 10); } g.stroke();
      } else if (kind === 'scared') {
        g.beginPath(); g.ellipse(cx, my, 18, 24, 0, 0, 7); g.fill();
        g.fillStyle = '#5ab8ff'; g.beginPath(); g.moveTo(cx + 120, 170); g.quadraticCurveTo(cx + 140, 215, cx + 120, 222); g.quadraticCurveTo(cx + 100, 215, cx + 120, 170); g.fill();
      } else if (kind === 'dizzy') {
        g.strokeStyle = '#4a1020'; g.lineWidth = 10; g.beginPath(); g.moveTo(cx - 44, my);
        for (let k = 0; k <= 8; k++) g.lineTo(cx - 44 + k * 11, my + (k % 2 ? -10 : 10)); g.stroke();
        g.fillStyle = '#ff6f8f'; g.beginPath(); g.ellipse(cx + 18, my + 22, 14, 18, 0.3, 0, 7); g.fill();
      } else {
        g.beginPath(); g.ellipse(cx, my + 8, 40, 52, 0, 0, 7); g.fill();
        g.fillStyle = '#ff6f8f'; g.beginPath(); g.ellipse(cx, my + 38, 24, 16, 0, 0, 7); g.fill();
      }
    });
    this.faceCache.set(kind, t); return t;
  }

  // ---------- DOM-подписи ----------
  makeTag(text, color, cls = 'tag') {
    const el = document.createElement('div'); el.className = cls; el.textContent = text;
    el.style.setProperty('--c', color); this.tagLayer.appendChild(el); return el;
  }
  placeTag(el, wp, show = true) {
    if (!show || !wp) { if (el._vis !== false) { el.style.display = 'none'; el._vis = false; } return; }
    const v = this._v.copy(wp).project(this.cam);
    if (v.z > 1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15) { if (el._vis !== false) { el.style.display = 'none'; el._vis = false; } return; }
    if (el._vis === false) { el.style.display = ''; el._vis = true; }
    const x = (v.x * 0.5 + 0.5) * this.vw, y = (-v.y * 0.5 + 0.5) * this.vh;
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
  }
  float(text, color, cls, getPos, life = 1.2) {
    const holder = document.createElement('div'); holder.className = 'pophold';
    const el = document.createElement('div'); el.className = cls; el.textContent = text; el.style.setProperty('--c', color);
    el.style.setProperty('--rot', rnd(-10, 10).toFixed(1) + 'deg');
    holder.appendChild(el); this.tagLayer.appendChild(holder);
    const f = { holder, el, getPos, until: this.time + life };
    this.floaters.push(f); this.placeTag(holder, getPos());
    return f;
  }
  pop(text, pos, color = '#ffd23f', force = false) {
    if (!force && this.time - this.lastPop < 0.3) return;
    this.lastPop = this.time;
    const p = pos.clone();
    this.float(text, color, 'boom', () => p, 1.0);
  }
  bubble(p, text) {
    const o = this.players.get(p.id); if (!o) return;
    if (o.bubble) o.bubble.until = 0;
    const wp = new THREE.Vector3();
    o.bubble = this.float(text, p.color, 'bubble', () => { o.headG.getWorldPosition(wp); wp.y += 0.9; return wp; }, 1.6);
  }

  // ---------- персонажи ----------
  makePlayer(p) {
    const col = new THREE.Color(p.color);
    const root = new THREE.Group();
    const bouncer = new THREE.Group(); root.add(bouncer);
    const chair = new THREE.Group(); bouncer.add(chair);
    const metal = toon('#d8dcef'), dark = toon('#3a3550');
    const chairMat = toon(p.color), chairDark = toon('#' + col.clone().multiplyScalar(0.7).getHexString());
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.1), metal);
      leg.position.set(Math.cos(a) * 0.31, 0.16, Math.sin(a) * 0.31); leg.rotation.y = -a; chair.add(leg);
      const wheel = outline(new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), dark), 0.025);
      wheel.position.set(Math.cos(a) * 0.6, 0.085, Math.sin(a) * 0.6); chair.add(wheel);
    }
    const col1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.38, 10), metal); col1.position.y = 0.36; chair.add(col1);
    const seat = outline(new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.2, 1.0, 2, 0.08), chairMat)); seat.position.y = 0.6; chair.add(seat);
    const back = outline(new THREE.Mesh(new RoundedBoxGeometry(0.2, 1.0, 0.95, 2, 0.09), chairMat)); back.position.set(-0.48, 1.18, 0); chair.add(back);
    const pillow = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.5, 0.6, 2, 0.03), chairDark); pillow.position.set(-0.37, 1.2, 0); chair.add(pillow);
    for (const z of [-0.5, 0.5]) {
      const arm = outline(new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.08, 0.12, 1, 0.03), chairDark), 0.025); arm.position.set(0.02, 0.9, z); chair.add(arm);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.06), dark); post.position.set(-0.05, 0.78, z); chair.add(post);
    }
    chair.traverse(o => { if (o.isMesh && o.material !== OUTLINE) o.castShadow = true; });

    const body = new THREE.Group(); bouncer.add(body);
    const shirt = toon('#' + col.clone().lerp(new THREE.Color('#ffffff'), 0.55).getHexString());
    const pants = toon('#4a4f78');
    const skinC = SKINS[p.idx % SKINS.length], skin = toon(skinC);
    const torso = outline(new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.36, 4, 12), shirt)); torso.position.set(-0.12, 1.08, 0); body.add(torso);
    for (const z of [-0.15, 0.15]) {
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.38, 3, 8), pants);
      thigh.rotation.z = Math.PI / 2; thigh.position.set(0.15, 0.76, z); body.add(thigh);
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.32, 3, 8), pants); shin.position.set(0.42, 0.52, z); body.add(shin);
      const shoe = outline(new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.1, 0.15, 1, 0.04), toon('#ffffff')), 0.025); shoe.position.set(0.49, 0.3, z); body.add(shoe);
    }
    const arms = [];
    for (const z of [-0.34, 0.34]) {
      const pivot = new THREE.Group(); pivot.position.set(-0.1, 1.3, z);
      const arm = outline(new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.4, 3, 8), shirt), 0.025); arm.position.set(0.16, -0.18, 0); arm.rotation.z = Math.PI / 3.2;
      const hand = outline(new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), skin), 0.025); hand.position.set(0.36, -0.33, 0);
      pivot.add(arm); pivot.add(hand); body.add(pivot); arms.push(pivot);
    }
    const headG = new THREE.Group(); headG.position.set(-0.1, 1.72, 0); body.add(headG);
    const faceMat = new THREE.MeshToonMaterial({ color: skinC, map: this.faceTex('happy'), gradientMap: GRAD });
    const head = outline(new THREE.Mesh(new THREE.SphereGeometry(0.33, 28, 18), faceMat), 0.035); headG.add(head);
    const eyeW = toon('#ffffff'), pupM = new THREE.MeshBasicMaterial({ color: '#111122' });
    const pupils = [];
    for (const z of [-0.12, 0.12]) {
      const eye = outline(new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), eyeW), 0.02);
      eye.position.set(0.25, 0.08, z); headG.add(eye);
      const pup = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), pupM);
      headG.add(pup); pupils.push({ m: pup, base: new THREE.Vector3(0.345, 0.08, z) });
    }
    this.addAccessory(p.char.acc, headG, torso, p.color);
    body.traverse(o => { if (o.isMesh && o.material !== OUTLINE) o.castShadow = true; });

    const dizzy = new THREE.Group(); dizzy.position.y = 0.55; headG.add(dizzy);
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.starTex, color: '#ffe14a', depthWrite: false }));
      sp.scale.setScalar(0.32); const a = i / 3 * Math.PI * 2; sp.position.set(Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36); dizzy.add(sp);
    }
    dizzy.visible = false;
    const umb = new THREE.Group();
    const canopy = outline(new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.3), toon(pick(['#ff5fa8', '#ffd23f', '#3fe0c0', '#4fb4ff']), { side: THREE.DoubleSide })), 0.04);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), dark); stick.position.y = -0.5;
    umb.add(canopy, stick); umb.position.set(0.15, 2.5, 0.34); umb.visible = false; body.add(umb);

    const ext = new THREE.Group();
    const extBody = outline(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.62, 12), toon('#ff3030')), 0.03);
    const extTop = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.16, 8), dark); extTop.position.y = 0.38;
    ext.add(extBody, extTop); ext.rotation.z = -Math.PI / 2.6; ext.position.set(-0.78, 1.0, 0); ext.visible = false; bouncer.add(ext);

    const glow = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.02, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.05; root.add(glow);
    const glowInk = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.09, 40), new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    glowInk.rotation.x = -Math.PI / 2; glowInk.position.y = 0.045; root.add(glowInk);
    if (!this.trailTex) this.trailTex = canvasTex(128, 16, (g) => { const gr = g.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 16); });
    const trail = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: col, map: this.trailTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    trail.rotation.x = -Math.PI / 2; trail.position.y = 0.08; trail.visible = false; root.add(trail);

    const label = new THREE.Object3D(); label.position.y = 2.55; root.add(label);
    const labelEl = this.makeTag(p.name, p.color, 'tag name');

    this.scene.add(root);
    const o = { root, bouncer, chair, body, arms, headG, faceMat, face: 'happy', pupils, pupOff: new THREE.Vector2(), pupVel: new THREE.Vector2(),
      dizzy, dizzyUntil: 0, umb, glow, glowInk, trail, label, labelEl, ext, name: p.name, fall: null,
      sq: 0, sqv: 0, yaw: 0, yawv: 0, spawnT: 0, angryUntil: 0, lastV: new THREE.Vector2(), bubbleAt: 0 };
    this.players.set(p.id, o);
    return o;
  }

  addAccessory(acc, headG, torso, color) {
    const m = (g, mat, t = 0.025) => { const x = outline(new THREE.Mesh(g, mat), t); x.castShadow = true; return x; };
    const hair = c => toon(c);
    if (acc === 'tie') {
      const tie = m(new THREE.BoxGeometry(0.04, 0.36, 0.11), toon('#ff2a4f')); tie.position.set(0.17, 1.1, 0); torso.parent.add(tie);
      const bald = m(new THREE.SphereGeometry(0.34, 16, 10, 0, Math.PI * 2, 0, 0.9), hair('#6b4426')); bald.rotation.z = Math.PI / 2.2; headG.add(bald);
    } else if (acc === 'glasses') {
      for (const z of [-0.12, 0.12]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 6, 18), toon(INK)); r.position.set(0.33, 0.08, z); r.rotation.y = Math.PI / 2; headG.add(r); }
      const h = m(new THREE.SphereGeometry(0.345, 16, 10, 0, Math.PI * 2, 0, 1.1), hair('#3a2414')); h.rotation.z = Math.PI / 6; headG.add(h);
    } else if (acc === 'bun') {
      const h = m(new THREE.SphereGeometry(0.35, 16, 10, 0, Math.PI * 2, 0, 1.25), hair('#c0652a')); h.rotation.z = Math.PI / 5; headG.add(h);
      const bun = m(new THREE.SphereGeometry(0.16, 12, 10), hair('#c0652a')); bun.position.set(-0.2, 0.32, 0); headG.add(bun);
    } else if (acc === 'visor') {
      const v = m(new THREE.CylinderGeometry(0.35, 0.35, 0.09, 20, 1, true), toon('#2fd27a', { side: THREE.DoubleSide })); v.position.y = 0.16; headG.add(v);
      const brim = m(new THREE.BoxGeometry(0.24, 0.025, 0.42), toon('#2fd27a')); brim.position.set(0.4, 0.14, 0); headG.add(brim);
    } else if (acc === 'cap') {
      const cap = m(new THREE.SphereGeometry(0.35, 16, 10, 0, Math.PI * 2, 0, 1.25), toon(color)); cap.position.y = 0.02; headG.add(cap);
      const brim = m(new THREE.BoxGeometry(0.32, 0.035, 0.36), toon(color)); brim.position.set(0.36, 0.13, 0); headG.add(brim);
    } else if (acc === 'beard') {
      const beard = m(new THREE.SphereGeometry(0.27, 14, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), hair('#6b3a1a')); beard.position.set(0.1, -0.06, 0); headG.add(beard);
      const h = m(new THREE.SphereGeometry(0.345, 16, 10, 0, Math.PI * 2, 0, 1.0), hair('#6b3a1a')); headG.add(h);
    } else if (acc === 'beret') {
      const b = m(new THREE.SphereGeometry(0.36, 16, 8), toon('#e0164f')); b.scale.set(1, 0.32, 1); b.position.set(-0.03, 0.28, 0); headG.add(b);
    } else if (acc === 'headset') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 6, 20, Math.PI), toon(INK)); band.rotateY(Math.PI / 2); headG.add(band);
      for (const z of [-0.35, 0.35]) { const e = m(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 12), toon('#4f7cff')); e.rotation.x = Math.PI / 2; e.position.set(0, 0, z); headG.add(e); }
      const mic = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.025), toon(INK)); mic.position.set(0.16, -0.16, 0.33); headG.add(mic);
    } else if (acc === 'crown') {
      const gold = toon('#ffd23f', { emissive: '#7a5a00' });
      const c = m(new THREE.CylinderGeometry(0.24, 0.22, 0.15, 8, 1, true), toon('#ffd23f', { side: THREE.DoubleSide })); c.position.y = 0.36; headG.add(c);
      for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.13, 4), gold); const a = i / 5 * 6.283; s.position.set(Math.cos(a) * 0.22, 0.49, Math.sin(a) * 0.22); headG.add(s); }
    }
  }

  removePlayer(id) {
    const o = this.players.get(id); if (!o) return;
    this.scene.remove(o.root); o.labelEl.remove();
    this.players.delete(id);
  }
  onSpawn(p) {
    let o = this.players.get(p.id);
    if (o && o.name !== p.name) { this.removePlayer(p.id); o = null; }
    if (!o) o = this.makePlayer(p);
    o.fall = null; o.root.visible = true; o.spawnT = 0; o.sq = 0; o.sqv = 0; o.yaw = 0; o.yawv = 0;
    o.chair.position.set(0, 0, 0); o.chair.rotation.set(0, 0, 0);
    o.body.position.set(0, 0, 0); o.body.rotation.set(0, 0, 0);
    o.umb.visible = false; o.dizzy.visible = false; o.dizzyUntil = 0;
    o.glow.visible = o.glowInk.visible = true; o.labelShow = true;
    this.setFace(o, 'happy');
  }
  setFace(o, kind) { if (o.face !== kind) { o.face = kind; o.faceMat.map = this.faceTex(kind); o.faceMat.needsUpdate = true; } }
  onFall(p) {
    const o = this.players.get(p.id); if (!o) return;
    o.fall = {
      t: 0, umbrella: Math.random() < 0.28,
      wChair: new THREE.Vector3(rnd(-7, 7), rnd(-9, 9), rnd(-7, 7)),
      wBody: new THREE.Vector3(rnd(-7, 7), rnd(-5, 5), rnd(-7, 7)),
      sep: new THREE.Vector3(rnd(-1.5, 1.5), rnd(2.5, 4.5), rnd(-1.5, 1.5)),
    };
    this.setFace(o, 'scream');
    o.glow.visible = o.glowInk.visible = false; o.dizzy.visible = false;
    const wp = new THREE.Vector3();
    this.float(p.scream, '#ffd23f', 'bubble scream', () => { o.headG.getWorldPosition(wp); wp.y += 1.0; return wp; }, 2.6);
    const pos = W(p.x, p.y, 1);
    this.starBurst(pos, 22, 8, 1.1);
    this.throwDebris(pos, 4, 1.1);
    this.addShake(0.5);
  }
  focusOn(p, dur = 0.9, strong = false) { this.focus = { x: p.x, y: p.y, id: p.id, t: 0, dur, strong }; }

  // ---------- бонусы ----------
  addBonus(b) {
    const g = new THREE.Group();
    if (b.type === 'mass') {
      const gold = toon('#ffd23f', { emissive: '#4a3300' });
      const ball = outline(new THREE.Mesh(new THREE.SphereGeometry(0.6, 22, 16), gold), 0.05); ball.position.y = 0.6;
      const handle = outline(new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.1, 8, 20, Math.PI), gold), 0.04); handle.position.y = 1.05;
      const lbl = new THREE.Mesh(new THREE.CircleGeometry(0.28, 20), toon('#ff5fa8')); lbl.position.set(0.0, 0.6, 0.6);
      g.add(ball, handle, lbl);
    } else {
      const cyl = outline(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.25, 18), toon('#ff3030')), 0.05); cyl.position.y = 0.63;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.325, 0.22, 18, 1, true), toon('#ffffff')); stripe.position.y = 0.7;
      const top = outline(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.25, 10), toon('#3a3550')), 0.03); top.position.y = 1.36;
      const hose = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.05, 6, 12, Math.PI), toon('#3a3550')); hose.position.set(0.3, 1.2, 0); hose.rotation.z = -Math.PI / 2;
      g.add(cyl, stripe, top, hose);
    }
    g.traverse(o => { if (o.isMesh && o.material !== OUTLINE) o.castShadow = true; });
    const color = b.type === 'mass' ? '#ffd23f' : '#ff4d4d';
    const halo = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const h = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.05, 6, 40), new THREE.MeshBasicMaterial({ color: i ? '#ffffff' : color }));
      h.rotation.x = Math.PI / 2 + (i ? 0.5 : -0.5); halo.add(h);
    }
    halo.position.y = 0.8;
    const beamTex = this.beamTex || (this.beamTex = canvasTex(8, 128, (gg) => { const gr = gg.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,.9)'); gg.fillStyle = gr; gg.fillRect(0, 0, 8, 128); }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 26, 24, 1, true),
      new THREE.MeshBasicMaterial({ color, map: beamTex, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 13;
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
    marker.rotation.x = -Math.PI / 2; marker.position.y = 0.07;
    const label = new THREE.Object3D(); label.position.y = 2.4;
    const labelEl = this.makeTag(b.type === 'mass' ? '🏋️ МАССА' : '🧯 ТУРБО', color, 'tag bonus');
    const wrap = new THREE.Group(); wrap.add(g); wrap.add(halo); wrap.add(label);
    const holder = new THREE.Group(); holder.add(wrap); holder.add(beam); holder.add(marker);
    holder.position.copy(W(b.x, b.y));
    this.scene.add(holder);
    this.bonuses.set(b.id, { holder, wrap, item: g, halo, beam, marker, b, label, labelEl, landed: false, color });
  }
  removeBonus(b) {
    const o = this.bonuses.get(b.id); if (!o) return;
    this.scene.remove(o.holder); o.labelEl.remove(); this.bonuses.delete(b.id);
  }
  bonusLand(b) {
    const o = this.bonuses.get(b.id); if (!o) return;
    const pos = W(b.x, b.y, 0.4);
    this.starBurst(pos, 26, 7, 1); this.shock(pos, o.color, 4); this.addShake(0.25);
    o.landT = 0;
  }
  pickBonus(b, p) {
    const pos = W(b.x, b.y, 0.9);
    this.starBurst(pos, 40, 9, 1.2);
    this.confettiBurst(pos, 50, 9);
    this.shock(pos, b.type === 'mass' ? '#ffd23f' : '#ff4d4d', 5);
    this.pop(b.type === 'mass' ? 'ТЯЖЕЛОВЕС!' : 'ВЖУХ-ТУРБО!', W(p.x, p.y, 3.4), b.type === 'mass' ? '#ffd23f' : '#ff4d4d', true);
    const o = this.players.get(p.id); if (o) o.sqv -= 5;
  }

  // ---------- эффекты ----------
  addShake(v) { this.shake = Math.min(1.2, this.shake + v); }
  hit(e) {
    const pos = W(e.x, e.y, 1.0);
    const str = e.strength;
    this.starBurst(pos, Math.min(40, 8 + str * 1.8), 4 + Math.min(8, str * 0.5), e.ram ? 1.1 : 0.8);
    if (str > 6) this.shock(pos, e.ram ? '#ffd23f' : '#ffffff', 2 + Math.min(3, str * 0.15));
    if (e.ram || str > 11) this.pop(pick(BOOMS), W(e.x, e.y, 2.8), pick(['#ffd23f', '#ff5fa8', '#3fe0c0', '#4fb4ff']));
    this.addShake(Math.min(0.45, str * 0.025));
    if (e.ram && str > 12) this.hitStopReq = Math.max(this.hitStopReq, 0.075);
    const va = this.players.get(e.a.id), vb = this.players.get(e.b.id);
    const k = Math.min(7, str * 0.4);
    if (va) { va.sqv += k * 0.6; va.yawv += (Math.random() < 0.5 ? -1 : 1) * str * 0.3; va.pupVel.set(rnd(-3, 3), rnd(-3, 3)); }
    if (vb) {
      vb.sqv += k; vb.yawv += (Math.random() < 0.5 ? -1 : 1) * str * (e.ram ? 1.1 : 0.6); vb.pupVel.set(rnd(-5, 5), rnd(-5, 5));
      if (e.ram || str > 10) vb.dizzyUntil = this.time + 1.5;
      if (str > 7) this.throwDebris(W(e.b.x, e.b.y, 1.2), e.ram ? 4 : 2, e.ram ? 1 : 0.7);
      if (str > 7 && this.time - this.lastBubble > 0.9 && this.time - vb.bubbleAt > 3 && Math.random() < 0.55) {
        this.lastBubble = this.time; vb.bubbleAt = this.time; this.bubble(e.b, pick(HIT_JOKES));
      }
    }
  }
  foamAt(p) {
    if (Math.random() < 0.3) return;
    const h = p.heading;
    const back = W(p.x - Math.cos(h) * 1.0, p.y - Math.sin(h) * 1.0, 0.9);
    this.puffs.emit(back, new THREE.Vector3(-Math.cos(h) * rnd(2, 5) + rnd(-1, 1), rnd(0, 1.5), Math.sin(h) * rnd(2, 5) + rnd(-1, 1)),
      '#ffffff', rnd(0.6, 1.1), rnd(0.7, 1.3), { drag: 2.5, grow: 1.2, grav: -1 });
    if (Math.random() < 0.3) this.stars.emit(back, new THREE.Vector3(rnd(-2, 2), rnd(1, 3), rnd(-2, 2)), '#bff6ff', 0.5, 0.5, { drag: 2 });
  }
  dashFx(p) {
    const pos = W(p.x, p.y, 0.5);
    const h = p.heading;
    for (let i = 0; i < 14; i++) this.stars.emit(pos, new THREE.Vector3(-Math.cos(h) * rnd(3, 8) + rnd(-2, 2), rnd(0.5, 3), Math.sin(h) * rnd(3, 8) + rnd(-2, 2)), pick([p.color, '#ffffff', '#ffe14a']), rnd(0.3, 0.6), rnd(0.5, 0.9), { drag: 3 });
    for (let i = 0; i < 6; i++) this.puffs.emit(pos, new THREE.Vector3(rnd(-2, 2), rnd(0, 1), rnd(-2, 2)), '#ffffff', 0.5, 0.8, { drag: 3, grow: 1.5 });
    const o = this.players.get(p.id); if (o) { o.angryUntil = this.time + 0.6; o.sqv -= 3; }
    if (Math.random() < 0.3) this.pop('ВЖУХ!', W(p.x, p.y, 2.8), '#3fe0c0');
  }
  celebrate(p) { this.celebrating = p ? p.id : null; }

  autoQuality(dt) {
    if (this.qLocked) return;
    this.fpsEma = this.fpsEma == null ? dt : this.fpsEma * 0.95 + dt * 0.05;
    this.qTimer = (this.qTimer || 0) + dt;
    if (this.qTimer < 4) return;
    this.qTimer = 0;
    if (this.fpsEma > 1 / 38) {
      if (this.r.getPixelRatio() > 1) { this.r.setPixelRatio(1); this.resize(); console.info('quality: pixelRatio 1'); }
      else if (this.r.shadowMap.enabled) { this.r.shadowMap.enabled = false; this.scene.traverse(o => { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.needsUpdate = true); } }); console.info('quality: no shadows'); }
      else if (this.bloom.enabled) { this.bloom.enabled = false; console.info('quality: no bloom'); this.qLocked = true; }
    }
  }

  // ---------- кадр ----------
  update(dt, game, realDt = dt) {
    this.time += dt;
    if (!this.noAuto) this.autoQuality(realDt);
    const T = this.time;
    this.clouds.rotation.y += dt * 0.008;
    for (const b of this.balloons) { b.position.y = b.userData.y0 + Math.sin(T * 0.9 + b.userData.ph) * 0.6; b.rotation.z = Math.sin(T * 0.7 + b.userData.ph) * 0.12; }
    for (const b of this.birds) {
      const u = b.userData; u.a += u.sp * dt;
      b.position.set(Math.cos(u.a) * u.r, u.y + Math.sin(T * 1.3 + u.r) * 0.5, -Math.abs(Math.sin(u.a)) * u.r * 0.9 - 2);
      b.rotation.y = -u.a + Math.PI / 2 + (u.sp > 0 ? Math.PI : 0);
      for (const w of u.wings) w.piv.rotation.x = Math.sin(T * 12 + u.r) * 0.7 * w.z;
    }
    for (const pr of this.props) {
      const u = pr.userData;
      if (u.kind === 'plane') { u.a += dt * 0.35; pr.position.set(Math.cos(u.a) * (u.r + 4), 6 + Math.sin(u.a * 2) * 1.5, -Math.abs(Math.sin(u.a)) * (u.r + 2) - 3); pr.rotation.set(0, -u.a - Math.PI / 2, Math.sin(u.a * 2) * 0.3); }
      else { pr.position.y = u.y0 + Math.sin(T * 0.8 + (u.kind === 'mug' ? 0 : 2)) * 0.8; pr.rotation.y += dt * (u.kind === 'mug' ? 0.3 : 0.1); }
      if (u.kind === 'mug' && Math.random() < 0.15) this.puffs.emit(pr.position.clone().add(new THREE.Vector3(0, 2, 0)), new THREE.Vector3(rnd(-.3, .3), rnd(1, 2), rnd(-.3, .3)), '#ffffff', 2, 1.4, { drag: 0.5, grow: 1.5 });
    }
    const red = new THREE.Color('#ff2e4f');
    for (const rm of this.ringMeshes || []) {
      if (rm.fallen) continue;
      const bu = rm.bump.userData;
      if (bu.popT != null && bu.popT < 1) { bu.popT += dt; rm.bump.position.y = 0.12 + Math.max(0, 0.6 - bu.popT) * Math.abs(Math.sin(bu.popT * 14)) * 0.7; }
      if (rm.warnStart == null) continue;
      const tt = T - rm.warnStart;
      const blink = Math.sin(tt * (9 + tt * 12)) > 0;
      const j = Math.min(1, tt / 2) * 0.08;
      rm.segs.forEach(m => {
        m.userData.top.color.copy(blink ? red : m.userData.col);
        m.position.set(m.userData.home.x + rnd(-j, j), rnd(-j, j) * 1.5, m.userData.home.z + rnd(-j, j));
      });
      if (Math.random() < 0.6) {
        const a = rnd(0, 6.283), d = rnd(rm.ring.rIn, rm.ring.rOut);
        this.stars.emit(new THREE.Vector3(Math.cos(a) * d, 0.3, -Math.sin(a) * d), new THREE.Vector3(0, rnd(1, 3), 0), pick(['#ff2e4f', '#ffffff', '#ffe14a']), 0.6, 0.7, { drag: 1 });
      }
    }
    if (this.coreBump) { const bu = this.coreBump.userData; if (bu.popT != null && bu.popT < 1) { bu.popT += dt; this.coreBump.position.y = 0.12 + Math.max(0, 0.6 - bu.popT) * Math.abs(Math.sin(bu.popT * 14)) * 0.7; } }
    for (const f of this.fallingSegs) {
      f.t += dt; if (f.t < f.delay) continue;
      if (!f.fx) {
        f.fx = true; const p = f.mesh.position.clone(); p.y = 0.4;
        for (let k = 0; k < 3; k++) this.puffs.emit(p, new THREE.Vector3(rnd(-2, 2), rnd(1, 3), rnd(-2, 2)), '#ffffff', rnd(0.7, 1.2), rnd(1.2, 2), { drag: 2, grow: 1.2 });
        for (let k = 0; k < 4; k++) this.stars.emit(p, new THREE.Vector3(rnd(-4, 4), rnd(2, 6), rnd(-4, 4)), pick(STAR_COLS), rnd(0.5, 0.9), 0.8, { grav: 8, drag: 1.5 });
      }
      f.v.y -= 22 * dt;
      f.mesh.position.addScaledVector(f.v, dt);
      f.mesh.rotation.x += f.w.x * dt; f.mesh.rotation.y += f.w.y * dt; f.mesh.rotation.z += f.w.z * dt;
    }
    this.fallingSegs = this.fallingSegs.filter(f => { if (f.mesh.position.y < -140) { this.scene.remove(f.mesh); f.mesh.geometry.dispose(); return false; } return true; });

    // игроки
    for (const p of game.players.values()) {
      let o = this.players.get(p.id);
      if (!o) { if (p.state === 'waiting') continue; o = this.makePlayer(p); }
      if (p.state === 'waiting' || p.state === 'out') { o.root.visible = false; continue; }
      o.root.visible = true;
      o.root.rotation.y = p.heading;
      o.sqv += (-150 * o.sq - 9 * o.sqv) * dt; o.sq += o.sqv * dt;
      o.sq = Math.max(-0.45, Math.min(0.45, o.sq));
      const sx = 1 + o.sq * 0.6, sy = (1 - o.sq) * (p.dashT > 0 ? 0.9 : 1);
      let dropY = 0;
      if (o.spawnT < 1) {
        o.spawnT += dt;
        const t = Math.min(1, o.spawnT / 0.55);
        dropY = (1 - t) * (1 - t) * 6;
        if (t >= 1 && !o.landed) { o.landed = true; o.sqv += 6; this.puffs.emit(W(p.x, p.y, 0.2), new THREE.Vector3(0, 1, 0), '#ffffff', 0.6, 2, { grow: 1.5, drag: 3 }); }
        if (t < 1) o.landed = false;
      }
      o.root.scale.setScalar(p.r / 0.62);
      o.bouncer.scale.set(sx * (p.dashT > 0 ? 1.18 : 1), sy, sx);
      o.ext.visible = p.turboT > 0;
      o.yawv *= Math.exp(-2.5 * dt);
      const wrapA = Math.atan2(Math.sin(o.yaw), Math.cos(o.yaw));
      if (Math.abs(o.yawv) < 3) o.yawv += -wrapA * 6 * dt;
      o.yaw += o.yawv * dt;
      o.bouncer.rotation.y = o.yaw;
      // глаза-гляделки
      const ax = (p.vx - o.lastV.x) / Math.max(dt, 1e-3), ay = (p.vy - o.lastV.y) / Math.max(dt, 1e-3);
      o.lastV.set(p.vx, p.vy);
      const lat = -ax * Math.sin(p.heading) + ay * Math.cos(p.heading);
      o.pupVel.x += (-60 * o.pupOff.x - 4 * o.pupVel.x) * dt + Math.max(-30, Math.min(30, -lat * 0.08)) * dt;
      o.pupVel.y += (-60 * o.pupOff.y - 4 * o.pupVel.y) * dt;
      o.pupOff.x += o.pupVel.x * dt; o.pupOff.y += o.pupVel.y * dt;
      const dz = T < o.dizzyUntil;
      let px = o.pupOff.x, py = o.pupOff.y;
      if (dz || p.state === 'falling') { px = Math.cos(T * 14) * 0.035; py = Math.sin(T * 14) * 0.035; }
      const ml = Math.hypot(px, py); if (ml > 0.045) { px *= 0.045 / ml; py *= 0.045 / ml; }
      o.pupils.forEach((pp, i) => pp.m.position.set(pp.base.x - Math.abs(px) * 0.3, pp.base.y + py, pp.base.z + (dz && i ? -px : px)));
      o.dizzy.visible = dz && p.state === 'ride'; o.dizzy.rotation.y += dt * 6;

      if (p.state === 'ride') {
        o.root.position.set(p.x, p.z + dropY, -p.y);
        o.chair.rotation.set(0, 0, 0);
        const sp = Math.hypot(p.vx, p.vy);
        const cel = game.phase === 'over' && this.celebrating === p.id;
        o.body.rotation.set(0, 0, -Math.min(0.25, sp * 0.015) + Math.sin(T * 9 + p.idx) * 0.02);
        o.body.position.set(0, cel ? Math.abs(Math.sin(T * 6)) * 0.6 : Math.abs(Math.sin(T * 7 + p.idx)) * 0.03, 0);
        const flail = dz || p.dashT > 0;
        o.arms.forEach((a, i) => { a.rotation.x = 0; a.rotation.z = cel ? -1.9 + Math.sin(T * 10 + i * 3) * 0.3 : flail ? Math.sin(T * 30 + i) * 0.9 + 0.6 : Math.sin(T * 3 + i) * 0.08; });
        const d = Math.hypot(p.x, p.y);
        const ring = game.currentRing && game.currentRing();
        const onWarn = ring && ring.state === 'warn' && d > ring.rIn - 0.2;
        let face = 'happy';
        if (cel) face = 'happy';
        else if (T < o.angryUntil || p.dashT > 0) face = 'angry';
        else if (dz) face = 'dizzy';
        else if (d > game.radius - 1.6 || onWarn) face = 'scared';
        this.setFace(o, face);
        const ready = game.cooldownLeft(p) <= 0;
        o.glow.material.opacity = ready ? 0.95 : 0.45;
        o.glow.scale.setScalar(ready ? 1 + Math.sin(T * 7) * 0.05 : 0.82);
        o.glowInk.scale.copy(o.glow.scale);
        const tr = p.dashT > 0 ? p.dashT / 0.38 : p.turboT > 0 ? 0.5 : 0;
        o.trail.visible = tr > 0.02;
        if (o.trail.visible) {
          const len = 1 + sp * 0.28;
          o.trail.scale.set(len, 1.3, 1); o.trail.position.set(-len / 2 - 0.3, 0.08, 0); o.trail.material.opacity = Math.min(1, tr * 1.3);
          if (Math.random() < 0.6) this.stars.emit(W(p.x - Math.cos(p.heading) * 0.8, p.y - Math.sin(p.heading) * 0.8, 0.4), new THREE.Vector3(rnd(-1, 1), rnd(0.5, 2), rnd(-1, 1)), pick([p.color, '#ffffff']), 0.45, 0.6, { drag: 2 });
        }
      } else if (p.state === 'falling' && o.fall) {
        const f = o.fall; f.t += dt; const tt = f.t;
        o.trail.visible = false;
        if (f.umbrella && tt > 0.45) {
          o.umb.visible = true;
          o.root.position.set(p.x, Math.max(p.z * 0.3, 2.5 - (tt - 0.45) * 3.2), -p.y);
          o.body.rotation.x *= 0.9; o.body.rotation.z *= 0.9; o.body.rotation.y += dt * 1.5;
          o.body.position.lerp(new THREE.Vector3(0, 1.2, 0), Math.min(1, dt * 3));
          o.chair.position.y -= dt * 8 * tt; o.chair.rotation.x += f.wChair.x * dt; o.chair.rotation.z += f.wChair.z * dt;
          o.arms.forEach((a, i) => { a.rotation.z = -1.5 + Math.sin(T * 8 + i) * 0.15; });
          if (tt > 0.9) this.setFace(o, 'happy');
        } else {
          o.root.position.set(p.x, p.z, -p.y);
          o.chair.rotation.x += f.wChair.x * dt; o.chair.rotation.y += f.wChair.y * dt; o.chair.rotation.z += f.wChair.z * dt;
          o.body.position.set(f.sep.x * tt, f.sep.y * tt, f.sep.z * tt);
          o.body.rotation.x += f.wBody.x * dt; o.body.rotation.y += f.wBody.y * dt; o.body.rotation.z += f.wBody.z * dt;
          o.arms.forEach((a, i) => { a.rotation.z = Math.sin(T * 26 + i * 2) * 1.4 + 0.8; a.rotation.x = Math.cos(T * 21 + i) * 0.8; });
        }
        o.labelShow = tt < 1.0;
      }
    }

    // бонусы
    for (const o of this.bonuses.values()) {
      const b = o.b;
      if (b.landed && !o.landed) { o.landed = true; this.bonusLand(b); }
      let sq = 1;
      if (o.landT != null && o.landT < 0.6) { o.landT += dt; sq = 1 + Math.sin(o.landT * 20) * 0.3 * (1 - o.landT / 0.6); }
      o.wrap.position.y = b.z + (b.landed ? 0.3 + Math.sin(T * 3 + b.id) * 0.18 : 0);
      o.wrap.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      o.item.rotation.y += dt * 1.8;
      o.halo.rotation.y += dt * 2.2; o.halo.children[0].rotation.z += dt * 1.5; o.halo.children[1].rotation.z -= dt * 1.1;
      o.beam.material.opacity = 0.35 + Math.sin(T * 5) * 0.1;
      o.marker.scale.setScalar(b.landed ? 1 + Math.sin(T * 6) * 0.08 : 1 + b.z * 0.08);
      if (Math.random() < 0.5) {
        const a = rnd(0, 6.283);
        this.stars.emit(o.holder.position.clone().add(new THREE.Vector3(Math.cos(a) * 0.9, b.z + rnd(0.2, 1.6), Math.sin(a) * 0.9)), new THREE.Vector3(0, rnd(0.5, 1.5), 0), pick([o.color, '#ffffff']), 0.7, rnd(0.4, 0.8), { drag: 1 });
      }
      o.holder.visible = b.life < 3 ? Math.sin(T * 20) > -0.3 : true;
    }

    // офисный хлам и ударные волны
    const R = game.radius;
    for (const d of this.debris) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.v.y -= 20 * dt;
      d.m.position.addScaledVector(d.v, dt);
      d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
      const onPlat = Math.hypot(d.m.position.x, d.m.position.z) < R;
      if (onPlat && d.m.position.y < 0.1 && d.v.y < 0) { d.m.position.y = 0.1; d.v.y *= -0.35; d.v.x *= 0.6; d.v.z *= 0.6; d.w.multiplyScalar(0.5); }
      if (d.life < 0.4) d.m.scale.setScalar(Math.max(0.01, d.life / 0.4 * 1.3));
      if (d.life <= 0 || d.m.position.y < -40) { d.life = 0; d.m.visible = false; }
    }
    for (const s of this.shocks) {
      if (!s.m.visible) continue;
      s.t += dt * 2.6;
      const k = 0.3 + s.t * s.size; s.m.scale.set(k, k, 1); s.m.material.opacity = Math.max(0, 1 - s.t);
      if (s.t >= 1) s.m.visible = false;
    }
    if (game.phase === 'over' && game.winner) {
      const w = game.winner;
      for (let i = 0; i < 5; i++) this.confetti.emit(W(w.x + rnd(-4, 4), w.y + rnd(-4, 4), 7 + rnd(0, 3)), new THREE.Vector3(rnd(-1, 1), rnd(-1, 0), rnd(-1, 1)), pick(CANDY), rnd(2, 3.5), rnd(0.35, 0.6), { grav: 2.5, drag: 0.6, spin: rnd(-8, 8) });
      if (Math.random() < 0.4) this.stars.emit(W(w.x + rnd(-1.5, 1.5), w.y + rnd(-1.5, 1.5), rnd(0.5, 3)), new THREE.Vector3(0, rnd(0.5, 2), 0), pick(STAR_COLS), 0.8, rnd(0.5, 1), { drag: 1 });
    }
    this.stars.update(dt); this.puffs.update(dt); this.confetti.update(dt);

    // камера
    const riders = [...game.players.values()].filter(p => p.state === 'ride');
    let cx = 0, cy = 0;
    if (riders.length) { for (const p of riders) { cx += p.x; cy += p.y; } cx /= riders.length; cy /= riders.length; }
    let ext = 0; for (const p of riders) ext = Math.max(ext, Math.hypot(p.x - cx * 0.4, p.y - cy * 0.4));
    let tR = Math.max(6.5, Math.min(game.radius + 0.5, ext + 3.5));
    if (game.phase === 'lobby') tR = game.radius;
    let tC = new THREE.Vector3(cx * 0.4, 0, -cy * 0.4);
    if (this.focus) {
      const f = this.focus; f.t += realDt;
      const k = Math.sin(Math.min(1, f.t / f.dur) * Math.PI);
      tC.lerp(W(f.x, f.y), k * (f.strong ? 0.75 : 0.35));
      tR = tR + ((f.strong ? 4.5 : Math.max(6.5, tR * 0.75)) - tR) * k;
      if (f.t > f.dur) this.focus = null;
    }
    if (game.phase === 'over' && game.winner && game.winner.state === 'ride') {
      tR = 4.8; tC = W(game.winner.x, game.winner.y).add(new THREE.Vector3(3.4, 0, 0));
    }
    const ease = Math.min(1, realDt * 2.2);
    this.camR += (tR - this.camR) * ease;
    this.camC.lerp(tC, ease);
    const fitK = this.cam.aspect < 1.5 ? 1.5 / this.cam.aspect : 1;
    const D = (this.camR * 2.25 + 4.5) * fitK;
    const sway = Math.sin(T * 0.2) * 0.05;
    this.shake *= Math.exp(-realDt * 7);
    const sh = this.shake * 0.5;
    const c = this.camC;
    this.cam.position.set(c.x + Math.sin(sway) * D * 0.75 + rnd(-sh, sh), D * 0.86 + rnd(-sh, sh), c.z + Math.cos(sway) * D * 0.75 + rnd(-sh, sh));
    this.cam.lookAt(c.x, -1.0, c.z - 0.6);
    this.cam.updateMatrixWorld();

    // DOM-подписи
    const wp = new THREE.Vector3();
    for (const [id, o] of this.players) {
      const p = game.players.get(id);
      if (!p || !o.root.visible) { this.placeTag(o.labelEl, null, false); continue; }
      o.root.updateMatrixWorld(); o.label.getWorldPosition(wp);
      this.placeTag(o.labelEl, wp, o.labelShow !== false);
      o.labelEl.classList.toggle('ready', p.state === 'ride' && game.cooldownLeft(p) <= 0);
    }
    for (const o of this.bonuses.values()) { o.holder.updateMatrixWorld(); o.label.getWorldPosition(wp); this.placeTag(o.labelEl, wp, o.holder.visible); }
    this.floaters = this.floaters.filter(f => {
      if (T > f.until) { f.holder.remove(); return false; }
      this.placeTag(f.holder, f.getPos());
      return true;
    });
    this.composer.render();
  }
}
