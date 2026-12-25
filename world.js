// Runs the city: loads the Blender model, lights it for the time of day, drives the rover and moves the camera.
import * as T from './vendor/three.module.min.js';
import {PROJECTS, KINDS} from './data.js';
import {COLS, ROWS, P, lotX, lotZ, vx, hz, model, Dry, Solid} from './model.js';

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, u) => a + (b - a) * u, soft = u => u * u * (3 - 2 * u);

/* ---------- The model ---------- */
async function load(progress) { // city.bin is compressed. Returns a geometry for every named part
  const r = await fetch(new URL('./city.bin', import.meta.url)); if (!r.ok) throw Error('city.bin ' + r.status);
  const total = 2.4e6, bits = []; let got = 0; for (const s = r.body.getReader(); ;) { const {done, value} = await s.read(); if (done) break; bits.push(value); got += value.length; progress(Math.min(.98, got / total)); }
  let b = await new Blob(bits).arrayBuffer(); if (new Uint8Array(b)[0] === 0x1f) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(b).getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))), o = 8 + n, out = {};
  for (const [name, h] of Object.entries(head)) { const g = new T.BufferGeometry(), A = (K, at, size) => new T.BufferAttribute(new K(b, o + at, h.n * 4), 4, size);
    g.setAttribute('position', A(Uint16Array, h.p, true)); g.setAttribute('normal', A(Int8Array, h.m, true)); g.setAttribute('color', A(Uint8Array, h.c, true)); g.setIndex(new T.BufferAttribute(h.w === 4 ? new Uint32Array(b, o + h.i, h.t) : new Uint16Array(b, o + h.i, h.t), 1));
    g.boundingBox = new T.Box3(new T.Vector3(), new T.Vector3(1, 1, 1)); g.boundingSphere = new T.Sphere(new T.Vector3(.5, .5, .5), .87); out[name] = {g, at: h.at, lo: h.lo, s: h.s}; }
  return out;
}

/* ---------- Light for every hour. hour: sky top, sky middle, horizon, sun colour, sun, ambient sky, ambient ground, ambient, water, night ---------- */
const HOURS = [
  [0, '#080d2b', '#141b4a', '#33306a', '#b4c2f2', .8, '#98a3dc', '#4a4272', 1.25, '#0c1f45', 1],
  [5, '#0d1438', '#27295f', '#5b4578', '#b4c2f2', .7, '#a0a5dc', '#4d4374', 1.25, '#10264c', 1],
  [6.3, '#51659f', '#e79f9c', '#ffc890', '#ffb07c', 1.5, '#ffd3c4', '#665880', 1.5, '#2d6680', .5],
  [7.6, '#4a93d6', '#a5d2ea', '#ffe6c4', '#ffe0b4', 3, '#dcecff', '#8b7c8c', 1.9, '#2a8fa6', 0],
  [12, '#2f86d6', '#7cc3ee', '#d8f0f6', '#fff4e0', 3.5, '#dff0ff', '#92868f', 2.05, '#1f93ae', 0],
  [16.3, '#4a92d2', '#a8d3e8', '#fbe6c6', '#ffe8c0', 3.4, '#e6eefc', '#8f8090', 1.95, '#2590a8', 0],
  [17.8, '#6b77b8', '#f3a488', '#ffc07e', '#ffc48c', 3, '#fbe0d2', '#806f92', 1.85, '#2c7c94', .12],
  [18.9, '#473f88', '#dc6f86', '#ff9a68', '#ffab7c', 1.9, '#ecc6cf', '#695a86', 1.75, '#2a5f82', .55],
  [20, '#191f55', '#443a7c', '#a55d7c', '#c0bff0', .7, '#b0a4da', '#52456f', 1.35, '#163058', .92],
  [21.2, '#0a1030', '#181f52', '#3a3470', '#b4c2f2', .75, '#9aa4dc', '#4a4272', 1.25, '#0d2148', 1],
  [24, '#080d2b', '#141b4a', '#33306a', '#b4c2f2', .8, '#98a3dc', '#4a4272', 1.25, '#0c1f45', 1]];

export async function start(canvas, hooks) {
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, still = 2.2;
  const R = new T.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false; R.toneMapping = T.ACESFilmicToneMapping;
  const S = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, 1, 1100), U = {night: {value: 0}, t: {value: 0}};

  let geo = null, M; try { geo = await load(hooks.progress); M = model(Dry); } catch (e) { console.warn('Building the city in the browser instead', e); M = model(Solid); }

  /* Colours are stored as square roots. The fourth number is how much lamp light reaches that point */
  const vivid = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', 'vec3 paint=vColor.rgb*vColor.rgb;diffuseColor.rgb*=paint;'); };
  const mat = new T.MeshStandardMaterial({vertexColors: true, roughness: .74, metalness: 0, side: T.DoubleSide});
  mat.onBeforeCompile = s => { vivid(s); s.uniforms.night = U.night; s.fragmentShader = 'uniform float night;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=paint*vec3(1.,.70,.36)*vColor.a*night*4.2;'); };
  const lit = new T.MeshBasicMaterial({vertexColors: true, transparent: true}), windows = new T.MeshBasicMaterial({vertexColors: true, transparent: true, depthWrite: false}); lit.onBeforeCompile = windows.onBeforeCompile = vivid;
  const mesh = (name, own = true) => { let m; const L = /Lit$/.test(name) || name === 'bulbs', X = name.startsWith('cloud') ? puff : /^(north|east|west)Lit$/.test(name) ? windows : L ? lit : mat;
    if (geo) { const q = geo[name]; m = new T.Mesh(q.g, X); m.position.set(...q.lo); m.scale.set(...q.s); const G = new T.Group(); G.add(m); G.position.set(...(own ? q.at : [0, 0, 0])); m = G; } else { const k = M.parts[name], q = new T.Mesh(k.geometry(), X); m = new T.Group(); m.add(q); m.position.set(...(own ? k.at || [0, 0, 0] : [0, 0, 0])); }
    m.solid = m.children[0]; m.solid.castShadow = m.solid.receiveShadow = !L; return m; };
  const puff = new T.MeshStandardMaterial({color: '#fff', roughness: 1, transparent: true, opacity: .93});
  const add = (n, own) => { const m = mesh(n, own); S.add(m); return m; };

  /* Sky, stars and sea */
  const V3 = c => { const o = {}; new T.Color(c).getRGB(o, T.SRGBColorSpace); return new T.Vector3(o.r, o.g, o.b); };
  const skyU = {top: {value: V3('#000')}, mid: {value: V3('#000')}, low: {value: V3('#000')}, glow: {value: V3('#000')}, sun: {value: new T.Vector3()}, moon: {value: new T.Vector3(.36, .3, -.88).normalize()}, night: U.night};
  const sky = new T.Mesh(new T.SphereGeometry(900, 32, 20), new T.ShaderMaterial({side: T.BackSide, depthWrite: false, uniforms: skyU,
    vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform vec3 top,mid,low,glow,sun,moon;uniform float night;varying vec3 v;void main(){vec3 d=normalize(v);float h=d.y;vec3 k=mix(low,mid,smoothstep(-.02,.2,h));k=mix(k,top,smoothstep(.12,.62,h));
      float s=max(0.,dot(d,sun)),day=1.-smoothstep(.5,1.,night);k+=glow*(pow(s,9.)*.28+pow(s,90.)*.35)*day+vec3(1.,.95,.82)*smoothstep(.9988,.9993,s)*day;
      float m=dot(d,moon),c=smoothstep(.99925,.9995,m)*(1.-.75*smoothstep(.9993,.99965,dot(d,normalize(moon+vec3(.018,.012,0.)))));k+=(vec3(.98,.96,.86)*c+vec3(.35,.4,.7)*pow(max(0.,m),220.)*.5)*night;gl_FragColor=vec4(k,1.);}`})); sky.renderOrder = -2; S.add(sky);
  { let q = 11; const rnd = () => (q = q * 16807 % 2147483647) / 2147483647, p = [], w = []; for (let i = 0; i < 700; i++) { const a = rnd() * 6.283, y = .04 + rnd() * .92, r = Math.sqrt(1 - y * y); p.push(Math.cos(a) * r * 850, y * 850, Math.sin(a) * r * 850); w.push(rnd()); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('w', new T.Float32BufferAttribute(w, 1));
    const st = new T.Points(g, new T.ShaderMaterial({transparent: true, depthWrite: false, uniforms: U, vertexShader: 'attribute float w;uniform float t;varying float a;void main(){a=.45+.55*sin(t*(1.+w*2.)+w*40.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=1.4+pow(w,6.)*3.6;}', fragmentShader: 'uniform float night;varying float a;void main(){vec2 p=gl_PointCoord-.5;gl_FragColor=vec4(1.,.97,.9,(1.-smoothstep(.2,.5,length(p)))*a*smoothstep(.45,1.,night));}'})); st.renderOrder = -1; S.add(st); }
  const seaU = {t: U.t, night: U.night, eye: {value: cam.position}, deep: {value: V3('#000')}, low: skyU.low, glow: skyU.glow, sun: skyU.sun, moon: skyU.moon};
  const sea = new T.Mesh(new T.CircleGeometry(900, 60), new T.ShaderMaterial({uniforms: seaU,
    vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader: `uniform float t,night;uniform vec3 eye,deep,low,glow,sun,moon;varying vec3 w;
      float n(vec2 p){return sin(p.x*.31+t*.9)*sin(p.y*.27-t*.7)+.5*sin(p.x*.83-p.y*.6+t*1.6)+.35*sin(p.y*1.7+p.x*.4-t*2.1);}
      void main(){vec3 v=normalize(w-eye);float d=distance(w.xz,eye.xz),h=n(w.xz),f=1.-smoothstep(25.,190.,d);
      vec3 N=normalize(vec3((n(w.xz+vec2(.6,0.))-h)*.16*f,1.,(n(w.xz+vec2(0.,.6))-h)*.16*f));float fr=pow(1.-max(0.,-dot(v,N)),3.);
      vec3 c=mix(deep,low,clamp(fr*1.1+smoothstep(140.,520.,d)*.8,0.,1.));vec3 r=reflect(v,N);
      c+=glow*pow(max(0.,dot(r,normalize(sun+vec3(0.,.08,0.)))),70.)*.9*f*(1.-night)+vec3(.8,.85,1.)*pow(max(0.,dot(r,moon)),90.)*.8*f*night;
      float s=length(max(abs(w.xz)-vec2(82.,48.),0.))-30.;c=mix(c,mix(vec3(.96,.97,.94),vec3(.35,.42,.62),night),(1.-smoothstep(.4,2.8,s+h*.6))*.7);
      gl_FragColor=vec4(c,1.);}`})); sea.rotation.x = -Math.PI / 2; sea.position.y = -2.2; S.add(sea);

  const hemi = new T.HemisphereLight(), sun = new T.DirectionalLight(); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0005; sun.shadow.normalBias = .12; S.add(hemi, sun, sun.target); S.fog = new T.Fog('#fff', 190, 640);

  /* Put the parts in place */
  for (const n of ['ground', 'posts', 'south']) add(n); const hills = add('hills'); hills.solid.castShadow = hills.solid.receiveShadow = false; add('bulbs');
  const sides = ['north', 'east', 'west'].map(n => ({m: add(n), l: add(n + 'Lit'), n, up: 1}));
  const lots = [], pick = [], labels = [], face = '800 60px Fig,system-ui,sans-serif';
  const label = (text, H, paint) => { const c = document.createElement('canvas'); c.width = 768; c.height = 144; const q = c.getContext('2d'), tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4; const sp = new T.Sprite(new T.SpriteMaterial({map: tx, depthWrite: false, depthTest: false, fog: false, toneMapped: false, opacity: 0})), o = {sp, H, w: 1, k: 1, show: 0};
    sp.renderOrder = 5; S.add(sp); o.draw = () => { q.clearRect(0, 0, 768, 144); q.font = face; q.letterSpacing = '-1px'; const w = Math.min(700, q.measureText(text).width) + 56, [bg, fg] = paint(); o.w = w / 144 * H; q.fillStyle = bg; q.beginPath(); q.roundRect(384 - w / 2, 8, w, 100, 18); q.fill(); q.beginPath(); q.moveTo(362, 106); q.lineTo(406, 106); q.lineTo(384, 136); q.fill(); q.fillStyle = fg; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(text, 384, 61, 700); tx.needsUpdate = true; }; labels.push(o); return o; };
  const ink = k => k === 'robot' ? '#22182f' : '#ffffff';
  PROJECTS.forEach((p, i) => {
    const x = lotX(i), z = lotZ(i), col = KINDS[p.k][1], G = new T.Group(); G.userData.i = i; S.add(G); G.add(mesh('block:' + p.id), mesh('lot:' + p.id));
    const ring = new T.Mesh(new T.RingGeometry(1.75, 2.15, 40), new T.MeshBasicMaterial({color: col, transparent: true, opacity: .95})); ring.rotation.x = -Math.PI / 2; ring.position.set(x, .15, z + P / 2); S.add(ring);
    const l = {i, x, z, sx: x, sz: z + P / 2, G, ring, seen: false}, o = label(p.t, 3, () => l.seen ? [col, ink(p.k)] : ['#ffffff', '#22182f']); o.sp.position.set(x, 11.4, z); o.lot = i; l.label = o; lots.push(l); pick.push(G);
  });
  const anims = M.moves.map(m => { const g = mesh(m.name, false), base = new T.Group(); base.position.set(lotX(m.i), .34, lotZ(m.i)); base.add(g); lots[m.i].G.add(base); g.solid.castShadow = m.shadow; return {g, f: m.f, l: lots[m.i]}; });
  const towns = Object.entries(KINDS).map(([k, [name, col]]) => { const own = lots.filter(l => PROJECTS[l.i].k === k), x = own.reduce((a, l) => a + l.x, 0) / own.length, z = own.reduce((a, l) => a + l.z, 0) / own.length, o = label(name, 7.2, () => [col, ink(k)]); o.sp.position.set(x, 17, z); o.town = k; Object.assign(o, {x, z, d: own.length > 4 ? 82 : 66}); return o; });
  document.fonts?.load(face).then(() => labels.forEach(o => o.draw())); labels.forEach(o => o.draw());

  /* Lamp halos, travellers and landmarks */
  const halo = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const q = c.getContext('2d'), g = q.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,226,160,.9)'); g.addColorStop(.22, 'rgba(255,196,110,.4)'); g.addColorStop(1, 'rgba(255,170,90,0)'); q.fillStyle = g; q.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); })();
  const halos = new T.Points(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([...M.lamps.flat(), -104, 15.6, 58], 3)), new T.PointsMaterial({map: halo, size: 7, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false})); S.add(halos);
  const bots = Array.from({length: 10}, (_, i) => { const m = add('bot' + i % 5); return {m, h: i % 2, line: i % 2 ? (i * 3 >> 1) % 5 : (i * 3 >> 1) % 8, o: i * 37 % 160, s: 4 + i * 7 % 5 * .7}; });
  const boats = [[-48, 104, 1.4], [8, 118, 2.4], [96, 108, -.9]].map(([x, z, a], i) => { const m = add('boat' + i); m.position.set(x, -2.3, z); m.rotation.y = a; return m; });
  const clouds = Array.from({length: 9}, (_, i) => { const m = add('cloud' + i % 3); m.solid.castShadow = m.solid.receiveShadow = false; const s = 1 + i % 4 * .22; m.scale.set(s, s, s); m.position.set(-250 + i * 60, 66 + i * 13 % 30, -160 - i * 31 % 100); return m; });
  const balloons = [0, 1, 2].map(i => { const m = add('balloon' + i); m.solid.castShadow = false; return m; });
  const big = new T.Group(); big.add(mesh('bigwheel'), mesh('bigwheelLit')); big.position.set(79, 13, 66); S.add(big); const cabins = Array.from({length: 12}, (_, i) => add('cabin' + i % 4));

  /* The rover */
  const car = new T.Group(), body = new T.Group(), wheels = []; body.add(mesh('rover'), mesh('roverLit')); car.add(body); for (const [x, z] of [[-1.17, -1], [1.17, -1], [-1.17, 1], [1.17, 1]]) { const m = mesh('wheel'); m.position.set(x, .6, z); car.add(m); wheels.push(m); } S.add(car);
  const beam = new T.SpotLight('#ffe2ad', 0, 46, .5, .7, 1.1); beam.position.set(0, 1.6, 1.5); beam.target.position.set(0, 0, 14); car.add(beam, beam.target);
  const me = {x: vx(4), z: 11, a: Math.PI, v: 0}, goal = new T.Mesh(new T.ConeGeometry(.9, 1.9, 4), new T.MeshBasicMaterial({color: '#fff', toneMapped: false})); goal.rotation.x = Math.PI; goal.visible = false; S.add(goal);

  /* ---------- Time of day ---------- */
  const A = new T.Color(), B = new T.Color(), blend = (c, d, u) => A.set(c).lerp(B.set(d), u), toV = (v, c) => { const o = {}; c.getRGB(o, T.SRGBColorSpace); v.set(o.r, o.g, o.b); }, light = new T.Vector3(); let fixed = null, shown = -1;
  const hour = () => { if (fixed !== null) return fixed; const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
  function paintSky(h) { shown = h; let i = 0; while (HOURS[i + 1][0] < h) i++; const a = HOURS[i], b = HOURS[i + 1], u = soft((h - a[0]) / (b[0] - a[0])), C = n => blend(a[n], b[n], u), N = n => mix(a[n], b[n], u);
    toV(skyU.top.value, C(1)); toV(skyU.mid.value, C(2)); toV(skyU.low.value, C(3)); S.fog.color.copy(A); toV(skyU.glow.value, C(4)); sun.color.copy(A); hemi.color.copy(C(6)); hemi.groundColor.copy(C(7)); hemi.intensity = N(8); toV(seaU.deep.value, C(9)); const night = U.night.value = N(10);
    const day = h > 5.6 && h < 19.6, s = clamp((h - 5.9) / 13.2, 0, 1); if (day) { light.set(Math.cos(Math.PI * s), Math.sin(Math.PI * s) * 1.15 + .34, .42); skyU.sun.value.set(Math.cos(Math.PI * s), Math.sin(Math.PI * s) * .9 + .03, -.62).normalize(); } else light.set(-.45, 1, .5); light.normalize();
    const turn = clamp(Math.min(Math.abs(h - 5.6), Math.abs(h - 19.6)) / .45, 0, 1); sun.intensity = N(5) * turn; R.toneMappingExposure = mix(1.02, 1.2, night);
    const on = soft(clamp((night - .15) / .5, 0, 1)); halos.material.opacity = on; halos.visible = on > .01; windows.opacity = on; for (const q of sides) q.l.visible = on > .01; beam.intensity = on * 90; lit.color.setScalar(mix(.92, 1.15, on)); puff.color.copy(blend('#ffffff', '#59609a', night)); puff.opacity = mix(.93, .5, night); hooks.time?.(h, night); }

  /* ---------- Driving: the shortest way along the roads ---------- */
  const line = (v, f, n) => { let b = 0; for (let i = 1; i <= n; i++) if (Math.abs(f(i) - v) < Math.abs(f(b) - v)) b = i; return b; };
  function onRoad(x, z) { x = clamp(x, vx(0), vx(COLS)); z = clamp(z, hz(0), hz(ROWS)); const i = line(x, vx, COLS), j = line(z, hz, ROWS); return Math.abs(hz(j) - z) <= Math.abs(vx(i) - x) ? {x, z: hz(j), j} : {x: vx(i), z, i}; }
  function route(x, z) {
    const A = onRoad(me.x, me.z), B = onRoad(x, z); if (A.j !== undefined ? A.j === B.j : A.i === B.i) return [A, B];
    const ends = q => { if (q.j !== undefined) { const c = clamp(Math.floor((q.x - vx(0)) / P), 0, COLS - 1); return [[c, q.j], [c + 1, q.j]]; } const c = clamp(Math.floor((q.z - hz(0)) / P), 0, ROWS - 1); return [[q.i, c], [q.i, c + 1]]; };
    let best = null; const len = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z), at = ([i, j]) => ({x: vx(i), z: hz(j)});
    for (const a of ends(A)) for (const b of ends(B)) for (const c of [[b[0], a[1]], [a[0], b[1]]]) { const pts = [A, at(a), at(c), at(b), B]; let d = 0; for (let k = 1; k < 5; k++) d += len(pts[k - 1], pts[k]); const w = pts.find(q => len(A, q) > 1); if (w && Math.cos(Math.atan2(w.x - A.x, w.z - A.z) - me.a) < -.5) d += 9; if (!best || d < best.d) best = {d, pts}; }
    return best.pts.filter((q, k, l) => !k || len(q, l[k - 1]) > .5);
  }
  let path = null, target = -1, near = -1, mode = 'title', running = true, turn = 0; const stick = {x: 0, y: 0}, keys = new Set();
  const cancel = () => { path = null; target = -1; goal.visible = false; }, head = (x, z) => { path = route(x, z); goal.visible = true; goal.position.set(x, 5, z); setFree(false); };
  const KEY = {ArrowUp: 'f', KeyW: 'f', ArrowDown: 'b', KeyS: 'b', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r'};
  addEventListener('keydown', e => { if (!running || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return; const k = KEY[e.code]; if (k) { e.preventDefault(); if (mode === 'title') hooks.drive(); if (hooks.open()) hooks.leave(); keys.add(k); cancel(); setFree(false); } else if (e.key === '+' || e.key === '=') zoom(.8); else if (e.key === '-') zoom(1.25); });
  addEventListener('keyup', e => keys.delete(KEY[e.code])); addEventListener('blur', () => keys.clear());

  /* ---------- Camera: looks at a point, from a distance, a direction and a tilt ---------- */
  const eye = {x: 0, y: 0, z: 2, d: 135, a: .1, p: .4}, aim = {...eye}, fling = {x: 0, z: 0}; let free = false, ride = 0, spin = 0, tilt = 0, off = 0, offY = 0, first = true;
  const tall = () => cam.aspect < 1, tiltFor = d => clamp(.27 + (d - 14) * .0036, .27, .92);
  function setFree(on) { if (free === on) return; free = on; fling.x = fling.z = 0; if (on) { Object.assign(aim, {x: eye.x, z: eye.z, d: eye.d, a: eye.a}); tilt = eye.p - tiltFor(eye.d); } else { spin = tilt = 0; } hooks.free?.(on && mode === 'drive'); }
  function zoom(f, gx, gz) { if (hooks.open()) { ride = clamp(ride + Math.log(f), -.6, .7); return; } if (mode === 'drive' && !free) { ride = clamp(ride + Math.log(f), -.55, 1.5); return; } setFree(true); const d = clamp(aim.d * f, 16, 210), k = 1 - d / aim.d; if (gx !== undefined) { aim.x += (gx - aim.x) * k; aim.z += (gz - aim.z) * k; } aim.d = d; tilt *= .92; hold(); }
  const hold = () => { aim.x = clamp(aim.x, -96, 96); aim.z = clamp(aim.z, -56, 74); };
  function place(k, dt) {
    if (mode === 'title' && !free) { Object.assign(aim, {x: 0, y: 0, z: tall() ? 4 : 2, d: tall() ? 178 : 160, a: .1 + (calm ? 0 : Math.sin(U.t.value * .07) * .3), p: .4}); }
    else if (hooks.open()) { const l = lots[hooks.current()]; if (l) Object.assign(aim, {x: l.x, y: 4.6, z: l.z, d: (tall() ? 34 : 27) * Math.exp(ride), a: .22 + spin, p: clamp(.52 + tilt, .15, 1.3)}); }
    else if (!free) { const d = (tall() ? 34 : 29) * Math.exp(ride), f = Math.min(1, 30 / d); Object.assign(aim, {x: me.x + Math.sin(me.a) * 6.5 * f, y: 3, z: me.z + Math.cos(me.a) * 6.5 * f, d, a: me.a + Math.PI + spin, p: clamp(tiltFor(d) + .02 + tilt, .15, 1.35)}); if (Math.abs(me.v) > 2) { spin *= Math.exp(-dt * 1.3); tilt *= Math.exp(-dt * 1.3); } }
    else { aim.x += fling.x * dt; aim.z += fling.z * dt; fling.x *= Math.exp(-dt * 3.6); fling.z *= Math.exp(-dt * 3.6); hold(); aim.y = 1; aim.p = clamp(tiltFor(aim.d) + tilt, .15, 1.45); }
    const q = first ? 1 : 1 - Math.exp(-dt * k), qa = first ? 1 : 1 - Math.exp(-dt * Math.min(k, free || hooks.open() || mode === 'title' ? k : 2.5)), hard = drag.on && free ? 1 : q; first = false;
    eye.x += (aim.x - eye.x) * hard; eye.z += (aim.z - eye.z) * hard; eye.y += (aim.y - eye.y) * q; eye.d *= Math.exp(Math.log(aim.d / eye.d) * (drag.on ? .6 : q)); eye.p += (aim.p - eye.p) * q; eye.a += wrap(aim.a - eye.a) * (drag.on ? .6 : qa);
    cam.position.set(eye.x + Math.sin(eye.a) * Math.cos(eye.p) * eye.d, eye.y + Math.sin(eye.p) * eye.d, eye.z + Math.cos(eye.a) * Math.cos(eye.p) * eye.d); if (cam.position.y < 2.5) cam.position.y = 2.5; cam.lookAt(eye.x, eye.y, eye.z);
    // Make room for the first screen or the project panel, without a jump
    const w = canvas.clientWidth, h = canvas.clientHeight, wide = w > 900, ox = wide ? mode === 'title' ? -w * .185 : hooks.open() ? 225 : 0 : 0, oy = wide ? 0 : mode === 'title' ? -h * .2 : hooks.open() ? h * .27 : 0; const e = q === 1 ? 1 : 1 - Math.exp(-dt * 4.5); off += (ox - off) * e; offY += (oy - offY) * e; cam.setViewOffset(w, h, off, offY, w, h); cam.updateMatrixWorld();
  }

  /* ---------- Pointing: signs first, then what is really drawn there, then the ground ---------- */
  const ray = new T.Raycaster(), mp = new T.Vector2(), pv = new T.Vector3(), unit = d => canvas.clientHeight / 2 / Math.tan(cam.fov * Math.PI / 360) / d;
  const box = o => { pv.copy(o.sp.position).project(cam); const d = cam.position.distanceTo(o.sp.position), u = unit(d) * o.k; return {x: (pv.x + 1) * canvas.clientWidth / 2, y: (1 - pv.y) * canvas.clientHeight / 2 - o.H * u * .1, w: o.w * u / 2, h: o.H * u * .4, d, ok: pv.z < 1}; };
  const ground = (px, py) => { mp.set(px / canvas.clientWidth * 2 - 1, 1 - py / canvas.clientHeight * 2); ray.setFromCamera(mp, cam); const o = ray.ray, k = o.direction.y < -.02 ? (.3 - o.origin.y) / o.direction.y : Infinity; return k < 600 ? {x: o.origin.x + o.direction.x * k, z: o.origin.z + o.direction.z * k, k} : null; };
  function at(px, py) {
    let b = null; for (const o of labels) if (o.show) { const q = box(o); if (q.ok && Math.abs(px - q.x) <= q.w && Math.abs(py - q.y) <= q.h && (!b || q.d < b.d)) b = {d: q.d, o}; } if (b) return b.o.town ? {town: b.o} : {i: b.o.lot};
    const g = ground(px, py), seenBy = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; }, h = ray.intersectObjects(pick, true).find(q => seenBy(q.object)); if (h && h.distance <= (g ? g.k : 1e9) + .6) { let q = h.object; while (q.userData.i === undefined) q = q.parent; return {i: q.userData.i}; }
    if (g) { const l = lots.find(l => Math.abs(g.x - l.x) < 8 && Math.abs(g.z - l.z) < 8); if (l) return {i: l.i}; if (Math.abs(g.x) < vx(COLS) + 3.2 && Math.abs(g.z) < hz(ROWS) + 3.2) return {road: onRoad(g.x, g.z)}; }
    return {};
  }
  const xy = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const drag = {on: false, touches: new Map(), start: null, last: null, spun: false}; let hover = null, hot = -1;
  const pair = () => { const [a, b] = [...drag.touches.values()]; return {x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, r: Math.atan2(b[1] - a[1], b[0] - a[0])}; };
  const pan = (ax, ay, bx, by, dt) => { const a = ground(ax, ay), b = ground(bx, by); if (!a || !b) return; const lim = eye.d * .25, dx = clamp(a.x - b.x, -lim, lim), dz = clamp(a.z - b.z, -lim, lim); aim.x += dx; aim.z += dz; hold(); if (dt > 0) { fling.x = mix(fling.x, dx / dt, .5); fling.z = mix(fling.z, dz / dt, .5); } eye.x = aim.x; eye.z = aim.z; cam.position.x += dx; cam.position.z += dz; cam.updateMatrixWorld(); };
  canvas.addEventListener('pointerdown', e => { const p = xy(e); drag.touches.set(e.pointerId, p); try { canvas.setPointerCapture(e.pointerId); } catch {} if (drag.touches.size === 1) drag.start = {p, s: at(...p), turn: e.button === 2 || e.shiftKey || e.ctrlKey, moved: false}; else if (drag.start) { drag.start.moved = true; drag.pair = pair(); } drag.last = {p, t: e.timeStamp}; fling.x = fling.z = 0; });
  canvas.addEventListener('pointermove', e => {
    if (!drag.touches.has(e.pointerId)) { if (e.pointerType === 'mouse') hover = xy(e); return; } const p = xy(e), was = drag.touches.get(e.pointerId); drag.touches.set(e.pointerId, p); if (!drag.start) return;
    if (drag.touches.size >= 2) { const a = drag.pair, b = pair(); drag.on = true; if (!hooks.open() && !(mode === 'drive' && !free)) { setFree(true); pan(a.x, a.y, b.x, b.y, 0); } else spin -= (b.x - a.x) * .004; const g = ground(b.x, b.y); zoom(a.d / b.d, g?.x, g?.z); const r = wrap(b.r - a.r); if (Math.abs(r) < .6) { if (free) aim.a += r; else spin += r; } drag.pair = b; return; }
    const s = drag.start; if (!s.moved) { if (Math.hypot(p[0] - s.p[0], p[1] - s.p[1]) < (e.pointerType === 'mouse' ? 5 : 10)) return; s.moved = true; drag.last = {p: was, t: e.timeStamp - 16}; hooks.touched?.(); }
    drag.on = true; canvas.style.cursor = 'grabbing'; const dx = p[0] - drag.last.p[0], dy = p[1] - drag.last.p[1], dt = Math.max(.004, (e.timeStamp - drag.last.t) / 1000);
    if (s.turn || hooks.open()) { if (!hooks.open()) setFree(true); if (free) aim.a -= dx * .006; else spin -= dx * .006; tilt = clamp(tilt + dy * .004, -.6, .9); } else { setFree(true); pan(...drag.last.p, ...p, dt); }
    drag.last = {p, t: e.timeStamp};
  });
  const up = e => { if (!drag.touches.delete(e.pointerId)) return; const s = drag.start; if (drag.touches.size) { drag.last = {p: [...drag.touches.values()][0], t: e.timeStamp}; return; } drag.on = false; drag.start = null; canvas.style.cursor = ''; if (e.timeStamp - (drag.last?.t || 0) > 90 || calm) fling.x = fling.z = 0; if (e.type === 'pointercancel' || !s || s.moved || s.turn) return;
    if (s.s.town) { visit(s.s.town); } else if (s.s.i !== undefined) hooks.pick(s.s.i); else if (s.s.road && mode === 'drive' && !hooks.open()) { target = -1; head(s.s.road.x, s.s.road.z); } };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', () => { hover = null; hot = -1; }); canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { e.preventDefault(); hooks.touched?.(); const g = ground(...xy(e)); zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 24 : 1), -160, 160) * (e.ctrlKey ? .009 : .0016)), g?.x, g?.z); }, {passive: false});
  function visit(o) { setFree(true); Object.assign(aim, {x: o.x, z: o.z + 3, d: o.d * (tall() ? 1.35 : 1), a: 0}); tilt = .12; }

  /* ---------- Every frame ---------- */
  function size() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; R.setPixelRatio(Math.min(devicePixelRatio, w < 700 ? 1.8 : 2) * [1, .8, .62, .62, .48][level]); R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h ? 55 : 40; first = true; }
  let frames = 0, slow = 16, lastDraw = 0, tuned = 0, level = 0, last = 0, checked = 0; U.t.value = calm ? still : 0; const lx = new T.Vector3(), ly = new T.Vector3();
  function step(now) {
    requestAnimationFrame(step); if (!running || document.hidden) { last = lastDraw = now; return; }
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; if (!calm) U.t.value += dt; const t = U.t.value;
    if (now - checked > 5000 || shown < 0) { checked = now; const h = hour(); if (Math.abs(h - shown) > .005) paintSky(h); }
    for (const {g, f, l} of anims) if (frames < 2 || Math.hypot(l.x - eye.x, l.z - eye.z) < eye.d * 1.5 + 20) f(g, t);
    for (const b of bots) { const L = b.h ? 154 : 88, u = (b.o + t * b.s) % (2 * L), f = u < L, q = (f ? u : 2 * L - u) - L / 2, s = f ? 1 : -1; b.h ? b.m.position.set(q, .1, hz(b.line) + s * 1.5) : b.m.position.set(vx(b.line) - s * 1.5, .1, q); b.m.rotation.y = b.h ? s * Math.PI / 2 : f ? 0 : Math.PI; }
    clouds.forEach((m, i) => { m.position.x += calm ? 0 : dt * (.8 + i * .1); if (m.position.x > 290) m.position.x = -290; }); big.rotation.z = t * .12; cabins.forEach((m, i) => { const a = i * Math.PI / 6 + t * .12; m.position.set(79 + Math.cos(a) * 11, 13 + Math.sin(a) * 11, 66); m.rotation.z = Math.sin(t * 1.1 + i) * .05; });
    balloons.forEach((m, i) => { m.position.set(-58 + i * 62 + Math.sin(t * .05 + i) * 12, 38 + i * 5 + Math.sin(t * .3 + i * 2) * 1.4, -44 - i % 2 * 20); m.rotation.y = t * .05 + i; }); boats.forEach((m, i) => { m.rotation.z = Math.sin(t * .8 + i) * .05; m.position.y = -2.3 + Math.sin(t * .9 + i * 2) * .12; });

    let th = 0, st = 0;
    if (path) { const w = path[0], dx = w.x - me.x, dz = w.z - me.z, d = Math.hypot(dx, dz), end = path.length === 1; if (d < (end ? .7 : 3)) { path.shift(); if (!path.length) { const i = target; cancel(); me.v *= .2; if (i >= 0) hooks.arrive(i); } } else { const e = wrap(Math.atan2(dx, dz) - me.a); st = clamp(e * 2.6, -1, 1); th = Math.abs(e) > .9 ? .24 : end ? Math.min(1, .16 + d / 16) : d < 9 ? .55 : 1; me.v += (31 * th - me.v) * Math.min(1, dt * 3.4); } }
    else { th = clamp((keys.has('f') ? 1 : 0) - (keys.has('b') ? .55 : 0) + stick.y, -.55, 1); st = clamp((keys.has('l') ? 1 : 0) - (keys.has('r') ? 1 : 0) - stick.x, -1, 1); me.v += (th * 24 - me.v) * Math.min(1, dt * (th ? 2.2 : 3.2)); }
    if (Math.abs(me.v) < .02) me.v = 0; turn += (st - turn) * (1 - Math.exp(-dt * 10)); me.a += (path ? st : turn) * dt * (path ? 3.6 : 2.5) * Math.min(1, Math.abs(me.v) / 5) * (me.v < 0 ? -1 : 1);
    me.x = clamp(me.x + Math.sin(me.a) * me.v * dt, -82, 82); me.z = clamp(me.z + Math.cos(me.a) * me.v * dt, -49, 49.5);
    if (!path) for (const l of lots) { const dx = me.x - l.x, dz = me.z - l.z, h = 9; if (Math.abs(dx) < h && Math.abs(dz) < h) { if (Math.abs(dx) > Math.abs(dz)) me.x = l.x + Math.sign(dx) * h; else me.z = l.z + Math.sign(dz) * h; me.v *= .9; } }
    car.position.set(me.x, .1, me.z); car.rotation.y = me.a; body.rotation.x += (-th * .035 - body.rotation.x) * Math.min(1, dt * 7); body.rotation.z += (turn * clamp(me.v / 12, 0, 1) * -.06 - body.rotation.z) * Math.min(1, dt * 7); body.position.y = Math.sin(t * 14) * .012 * Math.min(1, Math.abs(me.v) / 8); wheels.forEach((w, i) => { w.rotation.order = 'YXZ'; w.rotation.x += me.v * dt / .6; if (i > 1) w.rotation.y = turn * .35; });
    if (goal.visible) { goal.position.y = 5 + Math.sin(now / 220) * .4; goal.rotation.y = now / 500; }
    let n = -1; for (const l of lots) { const d = Math.hypot(me.x - l.sx, me.z - l.sz); l.ring.scale.setScalar(d < 5 || l.i === hot || l.i === target ? 1.3 : 1); if (d < 5) n = l.i; } if (n !== near && mode === 'drive' && !(path && target >= 0 && n >= 0 && n !== target)) { near = n; hooks.near(n); }

    place(calm ? 1e4 : hooks.open() ? 3.2 : free ? 9 : mode === 'title' ? 3 : 4.2, dt);
    // Buildings duck out of the way when the camera goes behind them
    for (const s of sides) { const c = cam.position, hide = s.n === 'north' ? c.z < -46 : s.n === 'east' ? c.x > 80 : c.x < -80; s.up += ((hide ? .004 : 1) - s.up) * (calm ? 1 : 1 - Math.exp(-dt * 7)); s.m.scale.y = s.l.scale.y = s.up; s.m.visible = s.up > .01; if (U.night.value > .15) s.l.visible = s.up > .1; }
    // Crisp shadows close up, wide ones from far away
    { const e = eye.d < 48 ? 44 : eye.d < 100 ? 78 : 116, c = sun.shadow.camera; if (c.right !== e) { c.left = c.bottom = -e; c.right = c.top = e; c.near = 10; c.far = 420; c.updateProjectionMatrix(); } const px = 2 * e / 2048; lx.crossVectors(light, ly.set(0, 1, 0)).normalize(); ly.crossVectors(lx, light); pv.set(e > 100 ? 0 : eye.x, 0, e > 100 ? 4 : eye.z); const a = Math.round(pv.dot(lx) / px) * px, b = Math.round(pv.dot(ly) / px) * px, k = pv.dot(light); pv.set(0, 0, 0).addScaledVector(lx, a).addScaledVector(ly, b).addScaledVector(light, k); sun.target.position.copy(pv); sun.position.copy(pv).addScaledVector(light, 200); }

    // Signs never cover each other. Districts are named from far away, projects from close by
    const open = hooks.open(), cur = hooks.current(); if (frames++ % 5 === 0 || slow > 60) { const far = eye.d > 104, taken = mode === 'title' || open ? [] : [{x: 250, y: 36, w: 236, h: 26}]; for (const o of labels) { const d = cam.position.distanceTo(o.sp.position); o.d = d; o.k = o.town ? clamp(d / 135, .6, 1.15) : clamp(d / 50, .5, 1.7); o.rank = (o.lot !== undefined && (o.lot === hot || o.lot === target) ? -1e4 : 0) + d; }
      for (const o of [...labels].sort((a, b) => a.rank - b.rank)) { const l = o.lot; let ok = o.town ? far && !open : open ? l === cur || l === hot : l === hot || l === target || (!far && o.d < 135); if (ok && o.d < 8) ok = false; if (ok) { const b = box(o); ok = b.ok && (o.town || open || l === hot || l === target || b.y < canvas.clientHeight * .66) && !taken.some(q => Math.abs(q.x - b.x) < q.w + b.w + 4 && Math.abs(q.y - b.y) < q.h + b.h + 4); if (ok) taken.push(b); } o.show = ok ? 1 : 0; } }
    for (const o of labels) { const m = o.sp.material; m.opacity += (o.show - m.opacity) * (calm ? 1 : 1 - Math.exp(-dt * 9)); o.sp.visible = m.opacity > .02; o.sp.scale.set(768 / 144 * o.H * o.k, o.H * o.k, 1); }
    if (hover && !drag.touches.size && frames % 4 === 0) { const h = at(...hover); hot = h.i ?? -1; canvas.style.cursor = h.i !== undefined || h.town || (h.road && mode === 'drive' && !open) ? 'pointer' : 'grab'; }

    // Keep it smooth: draw fewer pixels, then drop shadows, if this device falls behind
    slow += (now - lastDraw - slow) * .06; lastDraw = now; if (frames > 60 && frames - tuned > 45 && slow > 27 && level < 4) { tuned = frames; if (++level === 3) sun.castShadow = false; const f = first; size(); first = f; }
    R.shadowMap.needsUpdate = frames % 2 === 0 || frames < 4; R.render(S, cam); hooks.tick(me, target);
  }
  new ResizeObserver(size).observe(canvas); size(); await R.compileAsync?.(S, cam).catch(() => {}); requestAnimationFrame(step);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); running = false; hooks.lost(); }); canvas.addEventListener('webglcontextrestored', () => hooks.back());
  return {
    lots, me, level: () => level, info: () => R.info.render, blender: !!geo, test: {R, S, T, at, cam, eye, aim, labels, box, free: () => free},
    mode(m) { mode = m; ride = 0; free = true; setFree(false); }, frame() { ride = spin = tilt = 0; if (hooks.open()) { free = false; hooks.free?.(false); } },
    go(i) { const l = lots[i]; mode = 'drive'; target = i; head(l.sx, l.sz); if (calm) Object.assign(me, {x: l.sx, z: l.sz}); },
    follow() { setFree(false); ride = 0; }, zoom,
    clock(h) { fixed = h; paintSky(hour()); },
    stick(x, y) { stick.x = x; stick.y = y; if (x || y) { cancel(); setFree(false); } },
    seen(i) { lots[i].seen = true; lots[i].label.draw(); },
    run(on) { running = on; keys.clear(); stick.x = stick.y = 0; lastDraw = performance.now(); slow = 16; },
  };
}
