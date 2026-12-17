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
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color('#02030d') },
      horizon: { value: new THREE.Color('#17102f') },
      violet: { value: new THREE.Color('#54228b') },
      rose: { value: new THREE.Color('#b54d9a') },
      cyan: { value: new THREE.Color('#246d91') },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 violet; uniform vec3 rose; uniform vec3 cyan; varying vec3 vDir;
      float hash(vec3 p){ p=fract(p*.3183099+vec3(.1,.2,.3)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        vec3 d=normalize(vDir); float h=clamp(d.y*.5+.5,0.,1.);
        vec3 col=mix(horizon,top,smoothstep(.04,.9,h));
        float n1=sin(d.x*8.+sin(d.z*4.))*sin(d.y*11.+d.z*3.);
        float n2=sin(d.z*13.+d.x*5.)*cos(d.y*7.-d.x*3.);
        float cloud=smoothstep(.05,.82,n1*.55+n2*.45);
        col=mix(col,violet,cloud*.40);
        col=mix(col,rose,smoothstep(.52,.94,n2)*cloud*.30);
        col=mix(col,cyan,smoothstep(.68,.98,n1)*cloud*.16);
        vec3 cell=floor(d*650.);
        float star=step(.9968,hash(cell));
        float bright=step(.99955,hash(cell+17.));
        float tiny=step(.9988,hash(floor(d*1250.)+4.));
        col+=vec3(.64,.77,1.)*star*(.35+hash(cell+4.)*.85);
        col+=vec3(1.,.79,.57)*bright*2.7;
        col+=vec3(.5,.67,1.)*tiny*.22;
        float aurora=pow(max(0.,sin(d.x*18.+sin(d.z*8.))*cos(d.y*10.)),7.);
        col+=vec3(.23,.48,.9)*aurora*.12;
        gl_FragColor=vec4(col,1.);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 64, 40), mat);
  sky.renderOrder = -10;
  group.add(sky);

  // Saturn's warm atmospheric bands.
  const canvas=document.createElement('canvas'); canvas.width=1024; canvas.height=512;
  const ctx=canvas.getContext('2d');
  const grad=ctx.createLinearGradient(0,0,0,512);
  grad.addColorStop(0,'#70513f'); grad.addColorStop(.18,'#d7b58b');
  grad.addColorStop(.34,'#987052'); grad.addColorStop(.48,'#ead0a7');
  grad.addColorStop(.61,'#b68b68'); grad.addColorStop(.78,'#f0d7b0'); grad.addColorStop(1,'#87634b');
  ctx.fillStyle=grad; ctx.fillRect(0,0,1024,512);
  for(let y=0;y<512;y+=5){
    const wave=Math.sin(y*.045)*7+Math.sin(y*.013)*10;
    ctx.fillStyle=y%25<5?'rgba(75,48,44,.24)':'rgba(255,235,202,.16)';
    ctx.fillRect(0,y+wave,1024,2+(y%5));
  }
  const planetTex=new THREE.CanvasTexture(canvas); planetTex.colorSpace=THREE.SRGBColorSpace;
  const saturn=new THREE.Group();
  const planet=new THREE.Mesh(new THREE.SphereGeometry(82,80,56),
    new THREE.MeshStandardMaterial({map:planetTex,roughness:1,metalness:0,fog:false}));
  saturn.add(planet);

  // Several translucent rings create the layered, luminous silhouette.
  const ringSpecs=[
    [91,112,'#d9b8ff',.26],[114,151,'#e5c99f',.78],[153,164,'#a8b8ff',.34],[166,202,'#c9b8e9',.58]
  ];
  for(const [inner,outer,color,opacity] of ringSpecs){
    const ring=new THREE.Mesh(new THREE.RingGeometry(inner,outer,192,3),
      new THREE.MeshStandardMaterial({color,side:THREE.DoubleSide,transparent:true,opacity,roughness:1,metalness:0,depthWrite:false,fog:false}));
    ring.rotation.x=-Math.PI/2; saturn.add(ring);
  }
  const glow=new THREE.Mesh(new THREE.SphereGeometry(88,48,32),
    new THREE.MeshBasicMaterial({color:'#b88cff',side:THREE.BackSide,transparent:true,opacity:.11,depthWrite:false,fog:false}));
  saturn.add(glow);
  saturn.position.set(225,205,650);
  saturn.rotation.set(.38,-.3,.16);
  group.add(saturn);

  const moon=new THREE.Mesh(new THREE.SphereGeometry(16,32,20),
    new THREE.MeshStandardMaterial({color:'#aeb8d0',roughness:1,fog:false}));
  moon.position.set(-390,105,570); group.add(moon);
  const moon2=new THREE.Mesh(new THREE.SphereGeometry(7,24,16),
    new THREE.MeshStandardMaterial({color:'#9c87bd',roughness:1,fog:false}));
  moon2.position.set(-245,45,710); group.add(moon2);
  return group;
}
export function createWorld(renderer, scene) {
  scene.background = new THREE.Color('#080617');
  scene.fog = new THREE.Fog('#15102a', 130, 560);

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
