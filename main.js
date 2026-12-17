import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { createWorld } from './world.js';
import { retargetMixamo, makeIdleClip, fixRigHierarchy, UE_SOURCE } from './retarget.js?v=20261217c';
import { Player } from './player.js?v=20261217b';
import { GLTFSpecGlossPlugin } from './specGloss.js';
import { Net } from './net.js';
import { RemotePlayer } from './actors.js';
import { resolveServerUrl, isTouch } from './config.js';
import { setupTouch } from './touch.js';
import { cleanName, SPRAY, GAME } from './shared.js';
import { SprayFX } from './spray.js?v=20261217b';

const $ = (id) => document.getElementById(id);
const CHARACTER_HEIGHT = 1.8; // metres; the player GLB is scaled to this

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1500);
const world = createWorld(renderer, scene);
if (isTouch) world.sun.shadow.mapSize.set(1024, 1024); // lighter on phones
document.body.classList.toggle('touch', isTouch);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

function setProgress(f, text) {
  $('bar').firstElementChild.style.width = `${Math.round(f * 100)}%`;
  if (text) $('msg').textContent = text;
}
const load = (loader, url, label) =>
  new Promise((res, rej) => loader.load(url, res, undefined, (e) => rej(new Error(`${label}: ${e?.message || e}`))));

function toast(text, ms = 4000) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

async function init() {
  // ---------------- assets ----------------
  setProgress(0.05, 'Loading character…');
  const gltfLoader = new GLTFLoader();
  gltfLoader.register((parser) => new GLTFSpecGlossPlugin(parser));
  const gltf = await load(gltfLoader, './character.glb', 'character.glb');
  setProgress(0.4, 'Loading animations…');
  const fbx = new FBXLoader();
  const [runFbx, jumpFbx, danceGltf, billyGltf] = await Promise.all([
    load(fbx, './running.fbx', 'running.fbx'),
    load(fbx, './running_jump.fbx', 'running_jump.fbx'),
    load(new GLTFLoader(), './dance.glb', 'dance.glb'), // original dance emote
    load(new GLTFLoader(), './billy_bounce.glb?v=20261217b', 'billy_bounce.glb'), // authentic Billy Bounce animation
  ]);
  setProgress(0.8, 'Preparing characters…');
  await new Promise((r) => setTimeout(r, 30));

  // ---------------- local player ----------------
  const root = new THREE.Group();
  const model = gltf.scene;
  const SKIN = new Set(['MaleArms', 'MaleLegs', 'MaleFace', 'SkinShader', 'MaleGenitals']);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;
    for (const m of [].concat(o.material)) {
      // The Blender skin shader didn't survive export, so the skin materials are plain white: give them a skin tone.
      if (SKIN.has(m.name) && !m.map) { m.color.set('#c58f78'); m.roughness = 0.62; }
      if (m.name === 'MaleWhiteHair' || m.name === 'Eyelashes') { m.alphaTest = 0.4; m.transparent = false; }
    }
  });
  fixRigHierarchy(model);
  scene.add(root);
  const holder = new THREE.Group();
  holder.add(model);
  root.add(holder);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const size = box.getSize(new THREE.Vector3());
  const k = CHARACTER_HEIGHT / size.y;
  model.position.y = -box.min.y;
  holder.scale.setScalar(k);
  model.position.x = -(box.min.x + box.max.x) / 2;
  model.position.z = -(box.min.z + box.max.z) / 2;
  root.updateMatrixWorld(true);

  const run = retargetMixamo({ targetRoot: model, sourceRoot: runFbx, clip: runFbx.animations[0], name: 'run' });
  const jump = retargetMixamo({ targetRoot: model, sourceRoot: jumpFbx, clip: jumpFbx.animations[0], name: 'jump', removeJumpLift: true });
  const idle = makeIdleClip(model);
  // Keep the original dance and add Billy Bounce as a second selectable emote.
  const dance = retargetMixamo({ targetRoot: model, sourceRoot: danceGltf.scene, clip: danceGltf.animations[0], name: 'dance', source: UE_SOURCE });
  // Billy Bounce is exported on a custom Sketchfab skeleton. Map its bones to the
  // character's Rigify bones and bake the source animation onto the player rig.
  const BILLY_SOURCE = {
    map: {
      Hips: 'Root_01', Spine2: 'Torso_08', Head: 'Head_044',
      LeftShoulder: 'Arm_L_001_017', LeftArm: 'Arm_L_09', LeftForeArm: 'Forearm_L_010', LeftHand: 'Hand_L_012',
      RightShoulder: 'Arm_R_001_035', RightArm: 'Arm_R_026', RightForeArm: 'Forearm_R_027', RightHand: 'Hand_R_029',
      LeftUpLeg: 'Thigh_L_02', LeftLeg: 'Leg_L_04', LeftFoot: 'Foot_L_03',
      RightUpLeg: 'Thigh_R_05', RightLeg: 'Leg_R_06', RightFoot: 'Foot_R_07',
    },
    clean: (n) => n.replace(/_\d+$/, ''),
  };
  const billyBounce = retargetMixamo({
    targetRoot: model, sourceRoot: billyGltf.scene, clip: billyGltf.animations[0],
    name: 'billyBounce', source: BILLY_SOURCE, keepHipsY: false,
  });
  const clips = { idle, run, jump, dance, billyBounce };
  const player = new Player({ root, model, clips, camera, dom: renderer.domElement });
  root.visible = false; // hidden until you press Play
  if (isTouch) { setupTouch(player); $('keys').textContent = 'Left stick move · drag to look · pinch to zoom · JUMP + SPRAY'; }

  const fx = new SprayFX(scene);

  // ---------------- networking ----------------
  const net = new Net(resolveServerUrl());
  const actors = new Map();   // 'p<id>' / 'b<id>' -> actor
  const labels = new Map();   // same keys -> DOM element
  let mode = 'menu';
  let ready = true;

  const makeLabel = (key, text, isBot) => {
    const d = document.createElement('div');
    d.className = 'tag' + (isBot ? ' bot' : '');
    d.textContent = text;
    $('tags').appendChild(d);
    labels.set(key, d);
  };
  const removeActor = (key) => {
    actors.get(key)?.dispose();
    actors.delete(key);
    labels.get(key)?.remove();
    labels.delete(key);
  };

  // ---------------- round state (from the server / solo game) ----------------
  const me = { alive: true, hp: GAME.maxHp, heal: 0, used: false };
  let phase = 'wait', roundNo = 0, timerLeft = 0, winnerName = '', zoneR = GAME.zone.r0, aliveCount = 0, onlineCount = 0;
  let snapPlayers = [];
  let specId = null;
  let roundBannerT = 0;
  const spectating = () => mode === 'playing' && !me.alive;

  function flashHit() {
    const f = $('flash');
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 70);
  }

  function setSpectating(on) {
    document.body.classList.toggle('spectating', on);
    root.visible = !on && mode === 'playing';
    if (on) {
      player.keys.clear(); player.touchMove = null; player.touchJump = false; player.toggleDance(false);
      player.manageCamera = false;
      pickSpec(0);
    } else if (!transition) player.manageCamera = true;
    specSig = '';
  }

  /** choose who to watch: dir 0 = keep if still alive, +1 / -1 = next / previous */
  function pickSpec(dir) {
    const list = snapPlayers.filter((p) => p.alive && p.id !== net.selfId);
    if (!list.length) { specId = null; return; }
    let i = list.findIndex((p) => p.id === specId);
    if (dir === 0) { if (i < 0) i = 0; }
    else i = (i < 0 ? 0 : i + dir + list.length) % list.length;
    specId = list[i].id;
  }

  let specSig = '';
  function refreshSpec() {
    const list = snapPlayers.filter((p) => p.alive && p.id !== net.selfId);
    if (specId === null || !list.some((p) => p.id === specId)) pickSpec(0);
    const sig = phase + '|' + specId + '|' + list.map((p) => p.id + p.name).join(',');
    if (sig === specSig) return;
    specSig = sig;
    const cur = list.find((p) => p.id === specId);
    const box = $('spec');
    box.querySelector('.title').textContent = cur ? `Spectating ${cur.name}` : list.length ? 'Pick a player to watch' : 'Nobody to watch right now';
    const row = box.querySelector('.row');
    row.textContent = '';
    const mk = (text, cls, fn) => { const b = document.createElement('button'); b.textContent = text; b.className = cls; b.addEventListener('click', fn); row.appendChild(b); };
    if (list.length > 1) mk('◀', 'nav', () => { pickSpec(-1); specSig = ''; refreshSpec(); });
    for (const p of list) mk(p.name, p.id === specId ? 'sel' : '', () => { specId = p.id; specSig = ''; refreshSpec(); });
    if (list.length > 1) mk('▶', 'nav', () => { pickSpec(1); specSig = ''; refreshSpec(); });
    mk('Menu', 'leave', () => leaveToMenu());
  }

  function updateHud() {
    const hp = Math.max(0, Math.round(me.hp));
    const bar = $('hpbar').firstElementChild;
    bar.style.width = `${hp}%`;
    bar.style.background = hp > 50 ? '#4cd964' : hp > 25 ? '#ffcc00' : '#ff453a';
    $('hptext').textContent = `${hp} HP`;
    const hp0 = $('heal-prog');
    hp0.style.visibility = me.heal > 0 ? 'visible' : 'hidden';
    hp0.firstElementChild.style.width = `${Math.round((1 - me.heal / GAME.healTime) * 100)}%`;
    const hb = $('healbtn');
    const can = phase === 'play' && me.alive && !me.used && me.heal <= 0 && me.hp < GAME.maxHp;
    hb.classList.toggle('cool', !can);
    const label = me.used ? 'USED' : me.heal > 0 ? 'HEALING' : 'HEAL <small>(H)</small>';
    if (hb.dataset.l !== label) { hb.dataset.l = label; hb.innerHTML = label; }

    let info = '', title = '', sub = '';
    if (phase === 'wait') { info = `Lobby · ${onlineCount} player${onlineCount === 1 ? '' : 's'}`; title = 'Waiting for players…'; sub = net.online ? 'A round starts when 2 players are in' : ''; }
    else if (phase === 'count') { info = `Lobby · ${onlineCount} players`; title = `Round starts in ${Math.ceil(timerLeft)}`; }
    else if (phase === 'play') {
      info = `Round ${roundNo} · ${aliveCount} alive · zone ${Math.round(zoneR)} m`;
      if (roundBannerT > 0) title = `Round ${roundNo}`, sub = 'Last one standing wins!';
      else if (spectating()) title = '', sub = '';
    } else if (phase === 'end') {
      info = `Round ${roundNo} over`;
      title = winnerName ? `${winnerName} wins!` : 'Round over';
      sub = `Next round in ${Math.ceil(timerLeft)}`;
    }
    $('roundinfo').textContent = info;
    const bn = $('banner');
    bn.classList.toggle('on', !!title);
    if (title) bn.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
    if (spectating() && phase === 'play' && !title) { bn.classList.add('on'); bn.innerHTML = '<small>You are out — watching the rest of the round</small>'; }
    const out = mode === 'playing' && me.alive && phase === 'play' && Math.hypot(root.position.x, root.position.z) > zoneR;
    $('flash').classList.toggle('zone', out);
  }

  net.onSnap = (snap) => {
    if (!ready) return;
    const prevPhase = phase, prevRound = roundNo;
    phase = snap.phase; roundNo = snap.round; timerLeft = snap.timer; winnerName = snap.winner; zoneR = snap.zone; onlineCount = snap.count;
    world.setZone(zoneR);
    snapPlayers = snap.players;
    aliveCount = snap.players.filter((p) => p.alive).length;
    if (phase === 'play' && roundNo !== prevRound) roundBannerT = 2.5;

    const seen = new Set();
    for (const p of snap.players) {
      if (p.id === net.selfId) {
        if (mode === 'playing') {
          if (p.hp < me.hp - 0.5 && me.alive) flashHit();
          const was = me.alive;
          Object.assign(me, { hp: p.hp, heal: p.heal, used: p.used, alive: p.alive });
          if (was !== me.alive) setSpectating(!me.alive);
        }
        continue;
      }
      const key = 'p' + p.id;
      seen.add(key);
      let a = actors.get(key);
      if (!a) {
        a = new RemotePlayer({ model, scale: k, clips });
        scene.add(a.group);
        actors.set(key, a);
        makeLabel(key, p.name, false);
      }
      a.alive = p.alive; a.hp = p.hp; a.pname = p.name;
      a.group.visible = p.alive;
      a.setTarget(p.x, p.y, p.z, p.r, p.s);
    }
    for (const key of [...actors.keys()]) if (!seen.has(key)) removeActor(key);
    // the round winner celebrates
    if (mode === 'playing' && phase === 'end' && prevPhase !== 'end' && me.alive) player.toggleDance(true);
    if (spectating()) refreshSpec();
    updateCount(snap.count);
    if (mode === 'playing') updateHud();
  };
  net.onEvent = (e) => {
    if (e.t === 'spawn' && mode === 'playing') { player.spawn(e.x, e.z); }
  };

  let status = 'connecting';
  let lastCount = 0;
  function updateCount(n) {
    if (n !== undefined) lastCount = n;
    const txt = net.online ? `Online · ${lastCount} player${lastCount === 1 ? '' : 's'}` : 'Solo mode (no server)';
    $('online').textContent = txt;
    const dot = net.online ? 'on' : status === 'connecting' ? 'wait' : 'off';
    $('status').className = dot;
    $('status').textContent =
      status === 'connecting' ? 'Connecting to server…'
      : net.online ? `Server online · ${lastCount} playing`
      : status === 'full' ? 'Server is full · playing solo'
      : 'No server reachable · you can still play solo with the bot';
  }
  net.onStatus = (s) => {
    status = s;
    if (s === 'lost') toast('Connection lost, continuing in solo mode');
    if (s === 'full') toast('Server is full, playing solo');
    if (s !== 'online') for (const key of [...actors.keys()]) if (key.startsWith('p')) removeActor(key);
    updateCount();
  };
  net.onFx = (m) => fx.emit(m.x + m.dx * 0.4, m.y + 1.25, m.z + m.dz * 0.4, m.dx, m.dz); // other players' sprays
  net.connect().then(() => updateCount());
  updateCount();

  // ---------------- menu / play ----------------
  try { $('name').value = localStorage.getItem('runner-name') || ''; } catch { /* storage blocked */ }
  const menuPos = new THREE.Vector3(), menuTarget = new THREE.Vector3();
  const menuPose = (t) => {
    const a = t * 0.06;
    const cx = Math.sin(a) * 10, cz = Math.cos(a) * 10;
    menuPos.set(cx, 26, cz + 0.001);
    menuTarget.set(cx, 0, cz - 1.5); // looking (almost) straight down
  };
  let menuT = 0;
  let transition = null;

  async function onPlay() {
    if (mode !== 'menu') return;
    $('play').disabled = true;
    await Promise.race([net.connecting, new Promise((r) => setTimeout(r, 4000))]);
    const name = cleanName($('name').value) || `Player${Math.floor(100 + Math.random() * 900)}`;
    try { localStorage.setItem('runner-name', name); } catch { /* ignore */ }
    Object.assign(me, { alive: true, hp: GAME.maxHp, heal: 0, used: false });
    document.body.classList.remove('spectating');
    net.join(name);
    // spawn near the middle
    const bots = [...actors].filter(([k]) => k[0] === 'b').map(([, b]) => b.group.position);
    let sx = 0, sz = 0;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 6;
      sx = Math.sin(a) * r; sz = Math.cos(a) * r;
      if (bots.every((p) => Math.hypot(p.x - sx, p.z - sz) > 14)) break;
    }
    player.spawn(sx, sz);
    root.visible = true;
    mode = 'playing';
    transition = { t: 0, fromPos: camera.position.clone(), fromTarget: menuTarget.clone() };
    player.manageCamera = false;
    document.body.classList.add('playing');
    if (isTouch) document.documentElement.requestFullscreen?.().catch(() => {});
    else renderer.domElement.requestPointerLock?.();
  }

  // ---------------- spray ----------------
  let sprayCool = 0;
  function trySpray() {
    if (mode !== 'playing' || !me.alive || sprayCool > 0 || transition) return;
    player.toggleDance(false);
    sprayCool = SPRAY.cooldown;
    // spray where the camera looks, and turn the character that way
    const dx = -Math.sin(player.yaw), dz = -Math.cos(player.yaw);
    player.facing = Math.atan2(dx, dz);
    root.rotation.y = player.facing;
    const p = root.position;
    fx.emit(p.x + dx * 0.4, p.y + 1.25, p.z + dz * 0.4, dx, dz); // from chest height
    net.sendSpray(dx, dz);
    $('spraybtn').classList.add('cool', 'hit');
    setTimeout(() => $('spraybtn').classList.remove('hit'), 120);
  }
  $('spraybtn').addEventListener('pointerdown', (e) => { e.preventDefault(); trySpray(); });
  function tryHeal() {
    if (mode !== 'playing' || !me.alive || me.used || me.heal > 0 || me.hp >= GAME.maxHp || phase !== 'play') return;
    net.sendHeal();
  }
  function openEmoteWheel(force) {
    if (mode !== 'playing' || !me.alive || transition) return;
    const wheel = $('emote-wheel');
    const open = force ?? wheel.hidden;
    wheel.hidden = !open;
    $('emotebtn').setAttribute('aria-expanded', String(open));
  }
  function chooseEmote(name) {
    if (mode !== 'playing' || !me.alive || transition) return;
    player.setEmote(name);
    openEmoteWheel(false);
  }
  $('healbtn').addEventListener('pointerdown', (e) => { e.preventDefault(); tryHeal(); });
  $('emotebtn').addEventListener('pointerdown', (e) => { e.preventDefault(); openEmoteWheel(); });
  $('billybtn').addEventListener('pointerdown', (e) => { e.preventDefault(); chooseEmote('billyBounce'); });
  $('emote-dance').addEventListener('click', () => chooseEmote('dance'));
  $('emote-billy').addEventListener('click', () => chooseEmote('billyBounce'));
  $('emote-close').addEventListener('click', () => openEmoteWheel(false));
  addEventListener('keydown', (e) => {
    if (e.repeat || e.target instanceof HTMLInputElement) return;
    if (e.code === 'Escape' && !$('emote-wheel').hidden) { openEmoteWheel(false); return; }
    if (e.code === 'KeyF') trySpray();
    else if (e.code === 'KeyH') tryHeal();
    else if (e.code === 'KeyG') openEmoteWheel();
  });
  renderer.domElement.addEventListener('mousedown', (e) => { if (e.button === 0 && document.pointerLockElement === renderer.domElement) trySpray(); });

  /** back to the main menu (Menu button) */
  function leaveToMenu() {
    if (mode !== 'playing') return;
    mode = 'menu';
    net.leave();
    player.keys.clear();
    player.touchMove = null;
    player.touchJump = false;
    $('emote-wheel').hidden = true;
    document.exitPointerLock?.();
    root.visible = false;
    document.body.classList.remove('playing', 'spectating');
    $('banner').classList.remove('on');
    $('flash').classList.remove('zone');
    player.cameraPose(tmpPos, tmpTarget, spectating() ? tmpTarget : undefined);
    transition = { t: 0, fromPos: camera.position.clone(), fromTarget: tmpTarget.clone() };
    $('play').disabled = false;
  }
  $('menubtn').addEventListener('click', leaveToMenu);
  $('play').addEventListener('click', onPlay);
  $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') onPlay(); });

  // ---------------- debug / test hook ----------------
  window.__game = { THREE, scene, camera, renderer, root, model, player, clips, net, actors, world, onPlay, leaveToMenu, trySpray, me, fx,
    get mode() { return mode; } };

  setProgress(1, 'Ready');
  $('loading').classList.add('done');
  $('play').disabled = false;
  setTimeout(() => ($('loading').style.display = 'none'), 600);

  // ---------------- main loop ----------------
  const tmpPos = new THREE.Vector3(), tmpTarget = new THREE.Vector3(), look = new THREE.Vector3(), v = new THREE.Vector3();
  const ease = (x) => x * x * (3 - 2 * x);
  let frames = 0, acc = 0;
  const timer = new THREE.Timer();
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = timer.getDelta();

    if (mode === 'playing') {
      if (roundBannerT > 0) roundBannerT -= dt;
      if (sprayCool > 0) { sprayCool -= dt; if (sprayCool <= 0) $('spraybtn').classList.remove('cool'); }
      if (me.alive) player.update(dt);
      if (me.alive) net.sendState({ x: root.position.x, y: root.position.y, z: root.position.z, r: player.facing, s: player.netState });
    }
    net.tick(dt);
    for (const a of actors.values()) a.update(Math.min(dt, 0.1));
    fx.update(Math.min(dt, 0.1));

    // camera
    if (mode === 'menu') {
      menuT += dt;
      menuPose(menuT);
      if (transition) { // glide back up to the menu view
        transition.t += dt / 1.2;
        const e = ease(Math.min(1, transition.t));
        camera.position.lerpVectors(transition.fromPos, menuPos, e);
        look.lerpVectors(transition.fromTarget, menuTarget, e);
        camera.lookAt(look);
        if (transition.t >= 1) transition = null;
      } else {
        camera.position.copy(menuPos);
        camera.lookAt(menuTarget);
      }
      world.follow(menuTarget);
    } else {
      if (transition) {
        transition.t += dt / 1.3;
        player.cameraPose(tmpPos, tmpTarget);
        const e = ease(Math.min(1, transition.t));
        camera.position.lerpVectors(transition.fromPos, tmpPos, e);
        look.lerpVectors(transition.fromTarget, tmpTarget, e);
        camera.lookAt(look);
        if (transition.t >= 1) { transition = null; player.manageCamera = true; }
      }
      if (spectating() && !transition) { // follow the player we are watching (or look over the arena)
        const t = actors.get('p' + specId);
        look.copy(t ? t.group.position : v.set(0, 0, 0));
        player.cameraPose(camera.position, tmpTarget, look);
        if (!t) camera.position.sub(tmpTarget).multiplyScalar(5).add(tmpTarget);
        camera.lookAt(tmpTarget);
      }
      world.follow(spectating() ? tmpTarget : root.position);
    }

    // name tags
    for (const [key, el] of labels) {
      const a = actors.get(key);
      if (!a || mode !== 'playing' || a.alive === false) { el.style.display = 'none'; continue; }
      if (key[0] === 'p') { const t = `${a.pname} · ${a.hp}`; if (el.textContent !== t) el.textContent = t; }
      if (key[0] === 'b') { const t = a.stunned ? 'Nawi · stunned' : 'Nawi'; if (el.textContent !== t) el.textContent = t; }
      v.copy(a.group.position); v.y += a.height + 0.25;
      const dist = v.distanceTo(camera.position);
      v.project(camera);
      if (v.z > 1 || dist > 70) { el.style.display = 'none'; continue; }
      el.style.display = 'block';
      el.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px)`;
    }

    renderer.render(scene, camera);
    acc += dt; frames++;
    if (acc > 0.5) { $('fps').textContent = `${Math.round(frames / acc)} fps`; acc = 0; frames = 0; }
  });
}

init().catch((e) => {
  console.error(e);
  $('msg').textContent = 'Failed to load';
  $('err').textContent = String(e.message || e);
});
