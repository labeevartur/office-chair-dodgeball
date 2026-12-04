// 3D-отрисовка арены (Three.js)
import * as THREE from 'three';
import { EffectComposer } from './../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './../vendor/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from './../vendor/jsm/geometries/RoundedBoxGeometry.js';

const W = (x, y, h = 0) => new THREE.Vector3(x, h, -y);
const rnd = (a, b) => a + Math.random() * (b - a);
const SKINS = ['#f2c7a5', '#e0a77f', '#c68863', '#8d5a3b', '#f7d9c4', '#b97a56'];

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ---------- частицы ----------
class Particles {
  constructor(scene, max, size, tex, additive = true) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.life0 = new Float32Array(max);
    this.base = new Float32Array(max * 3); this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.PointsMaterial({ size, map: tex, vertexColors: true, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false;
    scene.add(this.pts);
    this.cursor = 0;
  }
  emit(p, v, color, life, grav = 0, drag = 1) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3);
    this.base.set([color.r, color.g, color.b], i * 3);
    this.life[i] = life; this.life0[i] = life; this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0; this.pos[i * 3 + 1] = -999; continue; }
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const f = Math.max(0, this.life[i] / this.life0[i]);
      this.col[i * 3] = this.base[i * 3] * f; this.col[i * 3 + 1] = this.base[i * 3 + 1] * f; this.col[i * 3 + 2] = this.base[i * 3 + 2] * f;
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color('#0a0820');
    s.fog = new THREE.FogExp2('#120a30', 0.0065);
    this.cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 900);
    this.camR = 16; this.shake = 0; this.time = 0;

    s.add(new THREE.HemisphereLight('#8f86ff', '#1b1036', 1.1));
    const sun = this.sun = new THREE.DirectionalLight('#fff1e0', 2.4);
    sun.position.set(-14, 34, 18); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -26; sc.right = 26; sc.top = 26; sc.bottom = -26; sc.near = 1; sc.far = 90;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03;
    s.add(sun);
    const rimA = new THREE.PointLight('#ff2e88', 120, 60, 1.6); rimA.position.set(-22, 6, -10); s.add(rimA);
    const rimB = new THREE.PointLight('#00e5ff', 120, 60, 1.6); rimB.position.set(22, 6, -6); s.add(rimB);

    this.softTex = canvasTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    this.sparks = new Particles(s, 600, 0.45, this.softTex, true);
    this.foam = new Particles(s, 900, 1.0, this.softTex, true);
    this.confetti = new Particles(s, 500, 0.5, this.softTex, true);

    this.buildCity();
    this.platform = new THREE.Group(); s.add(this.platform);
    this.fallingSegs = [];
    this.players = new Map();
    this.bonuses = new Map();
    this.pops = [];
    this.faceCache = new Map();
    this.tagLayer = document.getElementById('tags');
    this.lastPop = 0;
    this._v = new THREE.Vector3();

    const comp = this.composer = new EffectComposer(r);
    comp.addPass(new RenderPass(s, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.85, 0.55, 0.72);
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
  }

  // ---------- город внизу ----------
  buildCity() {
    const s = this.scene;
    const win = canvasTex(64, 128, (g, w, h) => {
      g.fillStyle = '#05050c'; g.fillRect(0, 0, w, h);
      for (let y = 4; y < h - 4; y += 8) for (let x = 4; x < w - 4; x += 10) {
        const r = Math.random();
        if (r < 0.42) continue;
        g.fillStyle = r < 0.6 ? '#ffcf7a' : r < 0.8 ? '#7ae8ff' : r < 0.9 ? '#ff7ad8' : '#ffffff';
        g.globalAlpha = 0.55 + Math.random() * 0.45; g.fillRect(x, y, 6, 4);
      }
      g.globalAlpha = 1;
    });
    win.wrapS = win.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshStandardMaterial({ color: '#0b0c18', roughness: 0.9, emissive: '#ffffff', emissiveMap: win, emissiveIntensity: 0.85 });
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const N = 260;
    const inst = new THREE.InstancedMesh(geo, mat, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, d = rnd(34, 220);
      const w = rnd(6, 16), hgt = rnd(40, 140), top = rnd(-150, -55) - Math.max(0, 90 - d) * 0.6;
      p.set(Math.cos(a) * d, top - hgt / 2, Math.sin(a) * d);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd(0, 3));
      sc.set(w, hgt, rnd(6, 16)); m.compose(p, q, sc); inst.setMatrixAt(i, m);
    }
    s.add(inst);
    // неоновая сетка на земле далеко внизу
    const grid = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ff2e88'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
    });
    grid.wrapS = grid.wrapT = THREE.RepeatWrapping; grid.repeat.set(60, 60);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600),
      new THREE.MeshBasicMaterial({ map: grid, color: '#9a4dff', transparent: true, opacity: 0.55 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -210; s.add(ground);
    // башня под ядром
    const twTex = win.clone(); twTex.repeat.set(6, 12); twTex.needsUpdate = true;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 4.6, 200, 24, 1, true),
      new THREE.MeshStandardMaterial({ color: '#0c0d1c', emissive: '#ffffff', emissiveMap: twTex, emissiveIntensity: 0.9, roughness: 0.8 }));
    tower.position.y = -101; s.add(tower);
  }

  // ---------- платформа ----------
  buildArena(game) {
    for (const c of [...this.platform.children]) { this.platform.remove(c); }
    this.fallingSegs.forEach(f => this.scene.remove(f.mesh)); this.fallingSegs = [];
    if (!this.tileTex) {
      this.tileTex = canvasTex(256, 256, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#20243f'); gr.addColorStop(1, '#1a1d35');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#363d6e'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
        g.strokeStyle = '#2a3058'; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
      });
      this.tileTex.wrapS = this.tileTex.wrapT = THREE.RepeatWrapping; this.tileTex.repeat.set(1 / 4, 1 / 4);
    }
    const sideMat = new THREE.MeshStandardMaterial({ color: '#2a2440', roughness: 0.7, metalness: 0.3 });
    this.ringMeshes = [];
    for (const ring of game.rings) {
      const topMat = new THREE.MeshStandardMaterial({ map: this.tileTex, color: '#ffffff', roughness: 0.75, metalness: 0.1, emissive: '#ff1e3c', emissiveIntensity: 0 });
      const mid = (ring.rIn + ring.rOut) / 2;
      const n = Math.max(8, Math.round(Math.PI * 2 * mid / 3.4));
      const segs = [];
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 + 0.012, a1 = ((i + 1) / n) * Math.PI * 2 - 0.012;
        const sh = new THREE.Shape();
        sh.absarc(0, 0, ring.rOut - 0.03, a0, a1, false);
        sh.absarc(0, 0, ring.rIn + 0.03, a1, a0, true);
        sh.closePath();
        const g = new THREE.ExtrudeGeometry(sh, { depth: 1.1, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1, curveSegments: 6 });
        g.rotateX(-Math.PI / 2); g.translate(0, -1.16, 0);
        const am = (a0 + a1) / 2;
        const c = new THREE.Vector3(Math.cos(am) * mid, 0, -Math.sin(am) * mid);
        g.translate(-c.x, 0, -c.z);
        const mesh = new THREE.Mesh(g, [topMat, sideMat]);
        mesh.position.copy(c); mesh.receiveShadow = true; mesh.castShadow = true;
        mesh.userData = { a: am, home: c.clone() };
        this.platform.add(mesh); segs.push(mesh);
      }
      // неоновая кромка кольца
      const edge = new THREE.Mesh(new THREE.TorusGeometry(ring.rOut - 0.05, 0.07, 6, 120),
        new THREE.MeshBasicMaterial({ color: '#00e5ff' }));
      edge.rotation.x = Math.PI / 2; edge.position.y = 0.02;
      this.platform.add(edge);
      this.ringMeshes.push({ ring, segs, topMat, edge });
    }
    // ядро с логотипом
    const core = new THREE.Mesh(new THREE.CylinderGeometry(game.edges[game.edges.length - 1], game.edges[game.edges.length - 1], 1.2, 64),
      new THREE.MeshStandardMaterial({ color: '#23274a', roughness: 0.7, metalness: 0.2 }));
    core.position.y = -0.6; core.receiveShadow = true; this.platform.add(core);
    const coreR = game.edges[game.edges.length - 1];
    const pad = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ff2e88'; g.lineWidth = 10; g.beginPath(); g.arc(256, 256, 236, 0, 7); g.stroke();
      g.strokeStyle = '#00e5ff'; g.lineWidth = 5; g.setLineDash([22, 18]); g.beginPath(); g.arc(256, 256, 200, 0, 7); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#ffd400'; g.font = '900 230px Unbounded, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('H', 256, 268);
    });
    const padMesh = new THREE.Mesh(new THREE.CircleGeometry(coreR - 0.2, 64),
      new THREE.MeshStandardMaterial({ color: '#23274a', emissive: '#ffffff', emissiveMap: pad, emissiveIntensity: 0.75, map: this.tileTex, transparent: false }));
    this.coreEdge = new THREE.Mesh(new THREE.TorusGeometry(coreR - 0.05, 0.07, 6, 90), new THREE.MeshBasicMaterial({ color: '#27306a' }));
    this.coreEdge.rotation.x = Math.PI / 2; this.coreEdge.position.y = 0.02; this.platform.add(this.coreEdge);
    padMesh.rotation.x = -Math.PI / 2; padMesh.position.y = 0.012; padMesh.receiveShadow = true; this.platform.add(padMesh);
    this.camR = game.R0;
  }

  ringWarn(ring) {
    const rm = this.ringMeshes.find(x => x.ring === ring); if (!rm) return;
    rm.warnStart = this.time;
    rm.edge.material.color.set('#ff1e3c');
  }
  ringFall(ring) {
    const rm = this.ringMeshes.find(x => x.ring === ring); if (!rm) return;
    rm.fallen = true;
    this.platform.remove(rm.edge);
    rm.segs.forEach(m => {
      this.platform.remove(m); this.scene.add(m);
      const a = m.userData.a;
      const delay = ((a / (Math.PI * 2)) % 1) * 0.6 + Math.random() * 0.15;
      this.fallingSegs.push({ mesh: m, delay, v: new THREE.Vector3(Math.cos(a) * rnd(1, 4), rnd(0, 2), -Math.sin(a) * rnd(1, 4)),
        w: new THREE.Vector3(rnd(-2, 2), rnd(-1, 1), rnd(-2, 2)), t: 0 });
      // пыль
      for (let k = 0; k < 4; k++) this.sparks.emit(m.position.clone().add(new THREE.Vector3(0, 0.2, 0)),
        new THREE.Vector3(rnd(-3, 3), rnd(1, 5), rnd(-3, 3)), new THREE.Color('#8a7cff'), rnd(0.6, 1.2), 6, 1.5);
    });
    this.addShake(0.6);
  }

  // ---------- персонажи ----------
  faceTex(scream) {
    const key = scream ? 's' : 'n';
    if (this.faceCache.has(key)) return this.faceCache.get(key);
    const t = canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      const cx = 128;
      g.fillStyle = '#ffffff';
      // глаза
      for (const dx of [-16, 16]) {
        g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx + dx, 52, 9, scream ? 12 : 10, 0, 0, 7); g.fill();
        g.fillStyle = '#111'; g.beginPath(); g.arc(cx + dx + (scream ? 0 : 2), 54, scream ? 3.5 : 5, 0, 7); g.fill();
      }
      g.fillStyle = '#2a0c0c';
      if (scream) { g.beginPath(); g.ellipse(cx, 84, 10, 14, 0, 0, 7); g.fill(); }
      else { g.strokeStyle = '#2a0c0c'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.arc(cx, 72, 13, 0.3, Math.PI - 0.3); g.stroke(); }
      // брови
      g.strokeStyle = '#3a2314'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(cx - 26, scream ? 32 : 38); g.lineTo(cx - 8, scream ? 38 : 36); g.moveTo(cx + 8, scream ? 38 : 36); g.lineTo(cx + 26, scream ? 32 : 38); g.stroke();
    });
    this.faceCache.set(key, t); return t;
  }

  labelTex(text, color, big = false) {
    const fs = big ? 64 : 52;
    const c = document.createElement('canvas'); const g = c.getContext('2d');
    g.font = `800 ${fs}px Manrope, Arial, sans-serif`;
    const tw = Math.ceil(g.measureText(text).width);
    c.width = tw + 60; c.height = fs + 34;
    const g2 = c.getContext('2d');
    g2.font = `800 ${fs}px Manrope, Arial, sans-serif`;
    roundRect(g2, 4, 4, c.width - 8, c.height - 8, (c.height - 8) / 2);
    g2.fillStyle = 'rgba(8,8,24,0.82)'; g2.fill();
    g2.lineWidth = 6; g2.strokeStyle = color; g2.stroke();
    g2.fillStyle = '#ffffff'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText(text, c.width / 2, c.height / 2 + 2);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return { tex: t, aspect: c.width / c.height };
  }
  makeSprite(text, color, h = 0.9, big = false) {
    const { tex, aspect } = this.labelTex(text, color, big);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(h * aspect, h, 1); sp.renderOrder = 10;
    return sp;
  }

  makeTag(text, color, cls = 'tag') {
    const el = document.createElement('div'); el.className = cls; el.textContent = text;
    el.style.setProperty('--c', color); this.tagLayer.appendChild(el); return el;
  }
  placeTag(el, wp, show = true) {
    if (!show) { if (el._vis !== false) { el.style.display = 'none'; el._vis = false; } return; }
    const v = this._v.copy(wp).project(this.cam);
    if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) { if (el._vis !== false) { el.style.display = 'none'; el._vis = false; } return; }
    if (el._vis === false) { el.style.display = ''; el._vis = true; }
    const x = (v.x * 0.5 + 0.5) * this.vw, y = (-v.y * 0.5 + 0.5) * this.vh;
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
  }

  makePlayer(p) {
    const col = new THREE.Color(p.color);
    const root = new THREE.Group();
    const chair = new THREE.Group(); root.add(chair);
    const dark = new THREE.MeshStandardMaterial({ color: '#1c1c2a', roughness: 0.5, metalness: 0.3 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#c9cbe0', roughness: 0.25, metalness: 1 });
    const accent = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.4 });
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.09), chrome);
      leg.position.set(Math.cos(a) * 0.31, 0.16, Math.sin(a) * 0.31); leg.rotation.y = -a; chair.add(leg);
      const wheel = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), dark);
      wheel.position.set(Math.cos(a) * 0.6, 0.075, Math.sin(a) * 0.6); chair.add(wheel);
    }
    const col1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.38, 10), chrome); col1.position.y = 0.36; chair.add(col1);
    const seat = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.16, 0.95, 2, 0.06), dark); seat.position.y = 0.6; chair.add(seat);
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.95, 0.9, 2, 0.06), dark); back.position.set(-0.46, 1.16, 0); chair.add(back);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.75, 0.12), accent); stripe.position.set(-0.55, 1.16, 0); chair.add(stripe);
    for (const z of [-0.47, 0.47]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.08), dark); arm.position.set(0.02, 0.88, z); chair.add(arm);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.05), dark); post.position.set(-0.05, 0.76, z); chair.add(post);
    }
    chair.traverse(o => { if (o.isMesh) { o.castShadow = true; } });

    // человечек
    const body = new THREE.Group(); body.position.set(0, 0, 0); root.add(body);
    const shirt = new THREE.MeshStandardMaterial({ color: col.clone().lerp(new THREE.Color('#ffffff'), 0.15), roughness: 0.55 });
    const pants = new THREE.MeshStandardMaterial({ color: '#2b2f45', roughness: 0.7 });
    const skin = new THREE.MeshStandardMaterial({ color: SKINS[p.idx % SKINS.length], roughness: 0.6 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.36, 4, 12), shirt); torso.position.set(-0.12, 1.08, 0); body.add(torso);
    for (const z of [-0.14, 0.14]) {
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.38, 3, 8), pants);
      thigh.rotation.z = Math.PI / 2; thigh.position.set(0.15, 0.75, z); body.add(thigh);
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.34, 3, 8), pants); shin.position.set(0.42, 0.52, z); body.add(shin);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.13), dark); shoe.position.set(0.47, 0.3, z); body.add(shoe);
    }
    const arms = [];
    for (const z of [-0.33, 0.33]) {
      const pivot = new THREE.Group(); pivot.position.set(-0.1, 1.3, z);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.42, 3, 8), shirt); arm.position.set(0.16, -0.18, 0); arm.rotation.z = Math.PI / 3.2;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), skin); hand.position.set(0.36, -0.32, 0);
      pivot.add(arm); pivot.add(hand); body.add(pivot); arms.push(pivot);
    }
    const headG = new THREE.Group(); headG.position.set(-0.1, 1.68, 0); body.add(headG);
    const faceMat = new THREE.MeshStandardMaterial({ color: SKINS[p.idx % SKINS.length], map: this.faceTex(false), roughness: 0.6 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), faceMat); headG.add(head);
    this.addAccessory(p.char.acc, headG, torso, col);
    body.traverse(o => { if (o.isMesh) o.castShadow = true; });

    // огнетушитель на спине (турбо)
    const ext = new THREE.Group();
    const extBody = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.6, 12), new THREE.MeshStandardMaterial({ color: '#ff2a2a', emissive: '#ff2a2a', emissiveIntensity: 0.4 }));
    const extTop = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.16, 8), dark); extTop.position.y = 0.36;
    ext.add(extBody); ext.add(extTop); ext.rotation.z = -Math.PI / 2.6; ext.position.set(-0.75, 1.0, 0); ext.visible = false; root.add(ext);

    // свечение под креслом
    const glow = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.98, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03; root.add(glow);
    const label = new THREE.Object3D(); label.position.y = 2.45; root.add(label);
    const labelEl = this.makeTag(p.name, p.color, 'tag name');

    this.scene.add(root);
    const o = { root, chair, body, arms, headG, faceMat, glow, label, labelEl, ext, name: p.name, scream: null,
      fall: null, lastHitFace: 0 };
    this.players.set(p.id, o);
    return o;
  }

  addAccessory(acc, headG, torso, col) {
    const black = new THREE.MeshStandardMaterial({ color: '#15151c', roughness: 0.4 });
    const m = (g, mat) => { const x = new THREE.Mesh(g, mat); x.castShadow = true; return x; };
    const colMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.4 });
    if (acc === 'tie') {
      const tie = m(new THREE.BoxGeometry(0.03, 0.34, 0.09), new THREE.MeshStandardMaterial({ color: '#d0102a' }));
      tie.position.set(0.15, 1.12, 0); torso.parent.add(tie);
      const bald = m(new THREE.SphereGeometry(0.305, 16, 10, 0, Math.PI * 2, 0, 0.9), new THREE.MeshStandardMaterial({ color: '#5a3a22' }));
      bald.rotation.z = Math.PI / 2.2; headG.add(bald);
    } else if (acc === 'glasses') {
      for (const z of [-0.1, 0.1]) {
        const r = m(new THREE.TorusGeometry(0.075, 0.018, 6, 16), black); r.position.set(0.28, 0.04, z); r.rotation.y = Math.PI / 2; headG.add(r);
      }
      const hair = m(new THREE.SphereGeometry(0.31, 16, 10, 0, Math.PI * 2, 0, 1.1), new THREE.MeshStandardMaterial({ color: '#2a1a10' })); hair.rotation.z = Math.PI / 6; headG.add(hair);
    } else if (acc === 'bun') {
      const hair = m(new THREE.SphereGeometry(0.315, 16, 10, 0, Math.PI * 2, 0, 1.3), new THREE.MeshStandardMaterial({ color: '#8a4b20' })); hair.rotation.z = Math.PI / 5; headG.add(hair);
      const bun = m(new THREE.SphereGeometry(0.14, 12, 10), new THREE.MeshStandardMaterial({ color: '#8a4b20' })); bun.position.set(-0.18, 0.28, 0); headG.add(bun);
    } else if (acc === 'visor') {
      const v = m(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 20, 1, true), new THREE.MeshStandardMaterial({ color: '#2fd27a', side: THREE.DoubleSide })); v.position.y = 0.14; headG.add(v);
      const brim = m(new THREE.BoxGeometry(0.22, 0.02, 0.4), new THREE.MeshStandardMaterial({ color: '#2fd27a', transparent: true, opacity: 0.8 })); brim.position.set(0.36, 0.12, 0); headG.add(brim);
    } else if (acc === 'cap') {
      const cap = m(new THREE.SphereGeometry(0.32, 16, 10, 0, Math.PI * 2, 0, 1.25), colMat); cap.position.y = 0.02; headG.add(cap);
      const brim = m(new THREE.BoxGeometry(0.3, 0.03, 0.34), colMat); brim.position.set(0.32, 0.12, 0); headG.add(brim);
    } else if (acc === 'beard') {
      const beard = m(new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#4a2c16' }));
      beard.position.set(0.1, -0.05, 0); headG.add(beard);
      const hair = m(new THREE.SphereGeometry(0.31, 16, 10, 0, Math.PI * 2, 0, 1.0), new THREE.MeshStandardMaterial({ color: '#4a2c16' })); headG.add(hair);
    } else if (acc === 'beret') {
      const b = m(new THREE.SphereGeometry(0.33, 16, 8), new THREE.MeshStandardMaterial({ color: '#c4163f' })); b.scale.set(1, 0.32, 1); b.position.set(-0.03, 0.25, 0); headG.add(b);
    } else if (acc === 'headset') {
      const band = m(new THREE.TorusGeometry(0.32, 0.025, 6, 20, Math.PI), black); band.rotation.y = 0; band.position.y = 0.02; band.rotation.x = 0; headG.add(band);
      band.rotation.set(0, 0, 0); band.rotateY(Math.PI / 2); 
      for (const z of [-0.31, 0.31]) { const e = m(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 12), black); e.rotation.x = Math.PI / 2; e.position.set(0, 0, z); headG.add(e); }
      const mic = m(new THREE.BoxGeometry(0.25, 0.02, 0.02), black); mic.position.set(0.15, -0.15, 0.3); headG.add(mic);
    } else if (acc === 'crown') {
      const gold = new THREE.MeshStandardMaterial({ color: '#ffd400', emissive: '#ffb300', emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.3 });
      const c = m(new THREE.CylinderGeometry(0.22, 0.2, 0.14, 8, 1, true), gold); c.position.y = 0.33; c.material.side = THREE.DoubleSide; headG.add(c);
      for (let i = 0; i < 5; i++) { const s = m(new THREE.ConeGeometry(0.05, 0.12, 4), gold); const a = i / 5 * 6.283; s.position.set(Math.cos(a) * 0.2, 0.45, Math.sin(a) * 0.2); headG.add(s); }
    }
  }

  removePlayer(id) {
    const o = this.players.get(id); if (!o) return;
    this.scene.remove(o.root); o.labelEl.remove(); if (o.scream) o.scream.remove();
    this.players.delete(id);
  }

  onSpawn(p) {
    let o = this.players.get(p.id);
    if (o && o.name !== p.name) { this.removePlayer(p.id); o = null; }
    if (!o) o = this.makePlayer(p);
    o.fall = null; o.root.visible = true;
    o.chair.position.set(0, 0, 0); o.chair.rotation.set(0, 0, 0);
    o.body.position.set(0, 0, 0); o.body.rotation.set(0, 0, 0);
    o.faceMat.map = this.faceTex(false); o.faceMat.needsUpdate = true;
    o.glow.visible = true; o.labelShow = true;
    if (o.scream) { o.scream.remove(); o.scream = null; }
  }

  onFall(p) {
    const o = this.players.get(p.id); if (!o) return;
    o.fall = {
      t: 0,
      wChair: new THREE.Vector3(rnd(-6, 6), rnd(-8, 8), rnd(-6, 6)),
      wBody: new THREE.Vector3(rnd(-7, 7), rnd(-5, 5), rnd(-7, 7)),
      sep: new THREE.Vector3(rnd(-1.5, 1.5), rnd(2.5, 4.5), rnd(-1.5, 1.5)),
    };
    o.faceMat.map = this.faceTex(true); o.faceMat.needsUpdate = true;
    o.glow.visible = false;
    if (o.scream) o.scream.remove();
    o.scream = this.makeTag(p.scream, '#ffd400', 'tag scream');
    this.addShake(0.9);
  }

  // ---------- бонусы ----------
  addBonus(b) {
    const g = new THREE.Group();
    if (b.type === 'mass') {
      const gold = new THREE.MeshStandardMaterial({ color: '#ffd400', emissive: '#ff9d00', emissiveIntensity: 0.7, metalness: 0.7, roughness: 0.3 });
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 14), gold); ball.position.y = 0.55;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 8, 20, Math.PI), gold); handle.position.y = 1.0;
      g.add(ball, handle);
    } else {
      const red = new THREE.MeshStandardMaterial({ color: '#ff2a2a', emissive: '#ff2a2a', emissiveIntensity: 0.7, roughness: 0.35 });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.2, 16), red); cyl.position.y = 0.6;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.25, 10), new THREE.MeshStandardMaterial({ color: '#222' })); top.position.y = 1.3;
      const hose = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.04, 6, 12, Math.PI), new THREE.MeshStandardMaterial({ color: '#222' })); hose.position.set(0.28, 1.15, 0); hose.rotation.z = -Math.PI / 2;
      g.add(cyl, top, hose);
    }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const color = b.type === 'mass' ? '#ffd400' : '#ff3b3b';
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 40, 24, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 20;
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    marker.rotation.x = -Math.PI / 2; marker.position.y = 0.04;
    const label = new THREE.Object3D(); label.position.y = 2.2;
    const labelEl = this.makeTag(b.type === 'mass' ? '🏋️ МАССА' : '🧯 ТУРБО', color, 'tag bonus');
    const wrap = new THREE.Group(); wrap.add(g); wrap.add(label);
    const holder = new THREE.Group(); holder.add(wrap); holder.add(beam); holder.add(marker);
    holder.position.copy(W(b.x, b.y));
    this.scene.add(holder);
    this.bonuses.set(b.id, { holder, wrap, item: g, beam, marker, b, label, labelEl });
  }
  removeBonus(b) {
    const o = this.bonuses.get(b.id); if (!o) return;
    this.scene.remove(o.holder); o.labelEl.remove(); this.bonuses.delete(b.id);
  }
  pickBonus(b, p) {
    const pos = W(b.x, b.y, 0.8);
    const c = new THREE.Color(b.type === 'mass' ? '#ffd400' : '#ff5a3b');
    for (let i = 0; i < 40; i++) this.sparks.emit(pos, new THREE.Vector3(rnd(-6, 6), rnd(2, 9), rnd(-6, 6)), c, rnd(0.5, 1.1), 12, 1.2);
    this.pop(b.type === 'mass' ? 'ТЯЖЕЛОВЕС!' : 'ТУРБО!', W(p.x, p.y, 3.2), b.type === 'mass' ? '#ffd400' : '#ff3b3b', true);
  }

  // ---------- эффекты ----------
  pop(text, pos, color = '#ffffff', force = false) {
    if (!force && this.time - this.lastPop < 0.35) return;
    this.lastPop = this.time;
    const holder = document.createElement('div'); holder.className = 'pophold';
    const el = document.createElement('div'); el.className = 'pop'; el.textContent = text; el.style.setProperty('--c', color);
    holder.appendChild(el); this.tagLayer.appendChild(holder);
    this.placeTag(holder, pos);
    setTimeout(() => holder.remove(), 1100);
  }
  addShake(v) { this.shake = Math.min(1.6, this.shake + v); }
  hit(e) {
    const pos = W(e.x, e.y, 0.9);
    const n = Math.min(40, 6 + e.strength * 2);
    const c = new THREE.Color(e.ram ? '#ffe14a' : '#9fe8ff');
    for (let i = 0; i < n; i++) this.sparks.emit(pos, new THREE.Vector3(rnd(-1, 1), rnd(0.2, 1), rnd(-1, 1)).multiplyScalar(rnd(3, 9)), c, rnd(0.25, 0.6), 10, 2);
    if (e.ram && e.strength > 10) {
      const words = ['БАМ!', 'БУМ!', 'ХРЯСЬ!', 'БДЫЩ!', 'ТЫДЫЩ!', 'ШМЯК!'];
      this.pop(words[(Math.random() * words.length) | 0], W(e.x, e.y, 2.6), e.ram ? '#ffd400' : '#00e5ff');
    }
    this.addShake(Math.min(0.7, e.strength * 0.04));
    for (const p of [e.a, e.b]) { const o = this.players.get(p.id); if (o) o.lastHitFace = this.time; }
  }
  foamAt(p) {
    if (Math.random() < 0.35) return;
    const h = p.heading;
    const back = W(p.x - Math.cos(h) * 0.9, p.y - Math.sin(h) * 0.9, 0.9);
    this.foam.emit(back, new THREE.Vector3(-Math.cos(h) * rnd(2, 5) + rnd(-1, 1), rnd(0, 1.5), Math.sin(h) * rnd(2, 5) + rnd(-1, 1)),
      new THREE.Color('#bff6ff'), rnd(0.5, 1), -1, 2.5);
  }
  dashFx(p) {
    const pos = W(p.x, p.y, 0.4);
    const c = new THREE.Color(p.color);
    for (let i = 0; i < 18; i++) this.sparks.emit(pos, new THREE.Vector3(rnd(-4, 4), rnd(0, 2), rnd(-4, 4)), c, rnd(0.2, 0.5), 2, 3);
  }
  celebrate(p) {
    if (!p) return;
    this.celebrating = p.id;
  }

  // ---------- кадр ----------
  // автоснижение качества на слабых ноутбуках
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
  update(dt, game) {
    this.time += dt;
    if (!this.noAuto) this.autoQuality(dt);
    const T = this.time;
    // кольца: предупреждение
    const outer = (this.ringMeshes || []).find(rm => !rm.fallen);
    if (this.coreEdge) this.coreEdge.material.color.set(outer ? '#27306a' : '#00e5ff');
    for (const rm of this.ringMeshes || []) {
      if (rm.fallen) continue;
      if (rm.warnStart == null) { rm.edge.material.color.set(rm === outer ? '#00e5ff' : '#27306a'); continue; }
      const tt = T - rm.warnStart;
      const blink = 0.5 + 0.5 * Math.sin(tt * (8 + tt * 10));
      rm.topMat.emissiveIntensity = 0.25 + blink * 0.9;
      rm.edge.material.color.setRGB(1, 0.12 * blink, 0.2 * blink);
      const j = Math.min(1, tt / 2) * 0.06;
      rm.segs.forEach(m => { m.position.set(m.userData.home.x + rnd(-j, j), rnd(-j, j), m.userData.home.z + rnd(-j, j)); });
    }
    for (const f of this.fallingSegs) {
      f.t += dt; if (f.t < f.delay) { const j = 0.08; f.mesh.position.x += rnd(-j, j) * 0.3; continue; }
      f.v.y -= 22 * dt;
      f.mesh.position.addScaledVector(f.v, dt);
      f.mesh.rotation.x += f.w.x * dt; f.mesh.rotation.y += f.w.y * dt; f.mesh.rotation.z += f.w.z * dt;
    }
    this.fallingSegs = this.fallingSegs.filter(f => { if (f.mesh.position.y < -160) { this.scene.remove(f.mesh); f.mesh.geometry.dispose(); return false; } return true; });

    // игроки
    for (const p of game.players.values()) {
      let o = this.players.get(p.id);
      if (!o) { if (p.state === 'waiting') continue; o = this.makePlayer(p); }
      if (p.state === 'waiting' || p.state === 'out') { o.root.visible = false; this.placeTag(o.labelEl, null, false); if (o.scream) this.placeTag(o.scream, null, false); continue; }
      o.root.visible = true;
      o.root.position.set(p.x, p.z, -p.y);
      o.root.rotation.y = p.heading;
      const s = p.r / 0.62; o.root.scale.setScalar(s);
      o.ext.visible = p.turboT > 0;
      if (p.state === 'ride') {
        o.chair.rotation.set(0, 0, 0);
        // покачивание и наклон от скорости
        const sp = Math.hypot(p.vx, p.vy);
        o.body.rotation.z = -Math.min(0.25, sp * 0.015) + Math.sin(T * 9 + p.idx) * 0.02;
        o.body.position.y = Math.abs(Math.sin(T * 7 + p.idx)) * 0.03;
        const flail = (T - o.lastHitFace) < 0.5 || p.dashT > 0;
        o.arms.forEach((a, i) => { a.rotation.z = flail ? Math.sin(T * 30 + i) * 0.9 + 0.6 : Math.sin(T * 3 + i) * 0.08; });
        const ready = game.cooldownLeft(p) <= 0;
        o.glow.material.opacity = ready ? 0.95 : 0.3;
        o.glow.scale.setScalar(ready ? 1 + Math.sin(T * 6) * 0.04 : 0.85);
        const wantFace = (T - o.lastHitFace) < 0.4;
        const face = this.faceTex(wantFace);
        if (o.faceMat.map !== face) { o.faceMat.map = face; o.faceMat.needsUpdate = true; }
      } else if (p.state === 'falling' && o.fall) {
        const f = o.fall; f.t += dt;
        o.chair.rotation.x += f.wChair.x * dt; o.chair.rotation.y += f.wChair.y * dt; o.chair.rotation.z += f.wChair.z * dt;
        // тело отделяется от кресла и кувыркается
        const tt = f.t;
        o.body.position.set(f.sep.x * tt, f.sep.y * tt - 3 * tt * tt * 0.0, f.sep.z * tt);
        o.body.rotation.x += f.wBody.x * dt; o.body.rotation.y += f.wBody.y * dt; o.body.rotation.z += f.wBody.z * dt;
        o.arms.forEach((a, i) => { a.rotation.z = Math.sin(T * 26 + i * 2) * 1.4 + 0.8; a.rotation.x = Math.cos(T * 21 + i) * 0.8; });
        o.labelShow = tt < 1.0;
        if (o.scream) {
          const bp = new THREE.Vector3(); o.headG.getWorldPosition(bp); bp.y += 0.9;
          this.placeTag(o.scream, bp, tt < 2.6);
          o.scream.style.opacity = Math.max(0, 1 - tt / 2.8).toFixed(2);
        }
      }
    }

    // бонусы
    for (const o of this.bonuses.values()) {
      const b = o.b;
      o.wrap.position.y = b.z + (b.landed ? 0.25 + Math.sin(T * 3 + b.id) * 0.15 : 0);
      o.item.rotation.y += dt * 1.5;
      o.beam.material.opacity = 0.1 + Math.sin(T * 4) * 0.04;
      const k = b.landed ? 1 : 1 + b.z * 0.08;
      o.marker.scale.setScalar(k);
      o.marker.material.opacity = b.landed ? 0.6 + Math.sin(T * 6) * 0.3 : 0.9;
      if (b.life < 3) o.holder.visible = Math.sin(T * 20) > -0.3;
    }

    // конфетти над победителем
    if (game.phase === 'over' && game.winner) {
      const w = game.winner;
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Color().setHSL(Math.random(), 1, 0.6);
        this.confetti.emit(W(w.x + rnd(-3, 3), w.y + rnd(-3, 3), 8 + rnd(0, 3)), new THREE.Vector3(rnd(-1, 1), rnd(-1, 0), rnd(-1, 1)), c, rnd(1.5, 3), 3, 0.5);
      }
    }
    this.sparks.update(dt); this.foam.update(dt); this.confetti.update(dt);

    // камера
    let targetR = Math.max(game.radius, 6);
    if (game.phase === 'over' && game.winner && game.winner.state === 'ride') targetR = Math.max(4.5, Math.min(targetR, 7));
    this.camR += (targetR - this.camR) * Math.min(1, dt * 1.2);
    const aspect = this.cam.aspect;
    const fitK = aspect < 1.5 ? 1.5 / aspect : 1;
    const D = (this.camR * 2.25 + 4.5) * fitK;
    let cx = 0, cz = 0;
    if (game.phase === 'over' && game.winner && game.winner.state === 'ride') {
      cx = game.winner.x * 0.9 + this.camR * 0.55; cz = -game.winner.y * 0.9;
    }
    const sway = Math.sin(T * 0.15) * 0.06;
    this.shake *= Math.exp(-dt * 5);
    const sh = this.shake * 0.6;
    this.cam.position.set(cx + Math.sin(sway) * D * 0.75 + rnd(-sh, sh), D * 0.88 + rnd(-sh, sh), cz + Math.cos(sway) * D * 0.75 + rnd(-sh, sh));
    this.cam.lookAt(cx, -1.2, cz - 0.6);
    this.cam.updateMatrixWorld();
    const wp = new THREE.Vector3();
    for (const [id, o] of this.players) {
      const p = game.players.get(id);
      if (!p || !o.root.visible) { this.placeTag(o.labelEl, null, false); continue; }
      o.root.updateMatrixWorld(); o.label.getWorldPosition(wp);
      this.placeTag(o.labelEl, wp, o.labelShow !== false);
      o.labelEl.classList.toggle('ready', p.state === 'ride' && game.cooldownLeft(p) <= 0);
    }
    for (const o of this.bonuses.values()) { o.holder.updateMatrixWorld(); o.label.getWorldPosition(wp); this.placeTag(o.labelEl, wp, o.holder.visible); }
    this.composer.render();
  }
}
