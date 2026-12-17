import * as THREE from 'three';

import { WORLD_HALF, OBSTACLES, GAME } from './shared.js';
export { WORLD_HALF };

function makeGridTexture(renderer) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#6f7f8f';
  g.fillRect(0, 0, size, size);
  // fine 1m grid
  g.strokeStyle = 'rgba(255,255,255,0.10)';
  g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const p = (i / 4) * size;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
  }
  // bolder 4m tile edge
  g.strokeStyle = 'rgba(20,30,45,0.55)';
  g.lineWidth = 4;
  g.strokeRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set((WORLD_HALF * 2) / 4, (WORLD_HALF * 2) / 4); // one tile = 4m
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function makeSky() {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#030716') },
      horizon: { value: new THREE.Color('#30204f') },
      nebula: { value: new THREE.Color('#7543a5') },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 nebula; varying vec3 vDir;
      float hash(vec3 p){ p = fract(p * 0.3183099 + vec3(.1,.2,.3)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y * .5 + .5, 0.0, 1.0);
        vec3 col = mix(horizon, top, smoothstep(.05,.95,h));
        float cloud = sin(d.x*7.0 + sin(d.z*5.0))*sin(d.y*8.0 + d.z*3.0);
        col += nebula * smoothstep(.25,.95,cloud) * .22;
        vec3 cell = floor(d * 520.0);
        float star = step(.9978, hash(cell));
        float bright = step(.99965, hash(cell + 17.0));
        col += vec3(.72,.82,1.0) * star * (.45 + hash(cell+4.0)*.8);
        col += vec3(1.0,.82,.62) * bright * 2.2;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), mat);
  sky.renderOrder = -10;
  group.add(sky);

  // Procedural Saturn surface texture: warm, layered atmospheric bands.
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#9c7658'); grad.addColorStop(.22, '#e0bd8e');
  grad.addColorStop(.43, '#b78c68'); grad.addColorStop(.58, '#f0d2a0');
  grad.addColorStop(.76, '#a97d5c'); grad.addColorStop(1, '#d6b38b');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 1024, 512);
  for (let y=0; y<512; y+=7) {
    const wave = Math.sin(y*.055)*5 + Math.sin(y*.017)*8;
    ctx.fillStyle = y%28<7 ? 'rgba(92,59,45,.20)' : 'rgba(255,235,195,.13)';
    ctx.fillRect(0, y+wave, 1024, 3 + (y%4));
  }
  const planetTex = new THREE.CanvasTexture(canvas);
  planetTex.colorSpace = THREE.SRGBColorSpace;
  const saturn = new THREE.Group();
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(76, 64, 48),
    new THREE.MeshStandardMaterial({ map: planetTex, roughness: 1, metalness: 0, fog: false }),
  );
  saturn.add(planet);

  // Broad, layered rings with subtle gaps and translucent icy bands.
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#d9c2a0', side: THREE.DoubleSide, transparent: true,
    opacity: .78, roughness: 1, metalness: 0, depthWrite: false, fog: false,
  });
  const rings = new THREE.Mesh(new THREE.RingGeometry(98, 178, 160, 4), ringMat);
  rings.rotation.x = -Math.PI / 2;
  saturn.add(rings);
  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(84, 96, 160),
    new THREE.MeshStandardMaterial({ color: '#8c6b56', side: THREE.DoubleSide, transparent: true, opacity: .68, depthWrite: false, fog: false }),
  );
  innerRing.rotation.x = -Math.PI / 2;
  saturn.add(innerRing);
  saturn.position.set(245, 175, 650);
  saturn.rotation.set(.35, -.28, .12);
  saturn.scale.setScalar(1.0);
  saturn.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.renderOrder = -5; } });
  group.add(saturn);

  // A small distant moon adds scale without distracting from Saturn.
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(13, 24, 16),
    new THREE.MeshStandardMaterial({ color: '#9da7b7', roughness: 1, fog: false }),
  );
  moon.position.set(-390, 95, 560);
  group.add(moon);
  return group;
}

export function createWorld(renderer, scene) {
  scene.background = new THREE.Color('#030716');
  scene.fog = new THREE.Fog('#17152b', 110, 520);

  const sky = makeSky();
  scene.add(sky);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2),
    new THREE.MeshStandardMaterial({ map: makeGridTexture(renderer), roughness: 0.95, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  scene.add(new THREE.HemisphereLight('#dbe9ff', '#5a6572', 1.1));

  const sun = new THREE.DirectionalLight('#fff3dc', 2.6);
  sun.position.set(30, 50, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = 14;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 140 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // walls / pillars (same list as the server)
  const cols = ['#8a6f5a', '#5f7f8f', '#7d6a93', '#6f8f62'];
  const mats = cols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
  const edge = new THREE.MeshStandardMaterial({ color: '#2b3440', roughness: 0.9 });
  for (const o of OBSTACLES) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(o.hx * 2, o.h, o.hz * 2), mats[o.c]);
    m.position.set(o.x, o.h / 2, o.z);
    m.castShadow = m.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(o.hx * 2 + 0.1, 0.18, o.hz * 2 + 0.1), edge);
    cap.position.set(o.x, o.h + 0.09, o.z);
    scene.add(m, cap);
  }

  // the shrinking damage zone: a translucent red wall (+ a faint red floor outside it)
  const zoneWall = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 40, 96, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false }),
  );
  zoneWall.position.y = 20;
  const zoneRim = new THREE.Mesh(
    new THREE.RingGeometry(0.985, 1, 128),
    new THREE.MeshBasicMaterial({ color: 0xff5a4d, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, fog: false }),
  );
  zoneRim.rotation.x = -Math.PI / 2; zoneRim.position.y = 0.03;
  scene.add(zoneWall, zoneRim);
  function setZone(r) { zoneWall.scale.set(r, 1, r); zoneRim.scale.set(r, r, 1); }
  setZone(GAME.zone.r0);

  /** keep sun, shadow frustum and sky centred on the player */
  function follow(pos) {
    sun.target.position.copy(pos);
    sun.position.set(pos.x + 30, pos.y + 50, pos.z + 20);
    sky.position.copy(pos);
  }

  return { ground, sun, follow, setZone };
}
