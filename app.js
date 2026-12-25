import {PROJECTS, KINDS} from './data.js';
const $ = s => document.querySelector(s), body = document.body, N = PROJECTS.length;
const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const links = (p, cls = '') => p.l.map(([t, u]) => `<a${cls} href="${u}" target="_blank" rel="noopener" aria-label="${esc(t)}: ${esc(p.t)}">${esc(t)}</a>`).join('');
const pic = (p, lazy = true) => `<img src="img/${p.i}" alt="${esc(p.a)}" width="1200" height="750"${lazy ? ' loading="lazy"' : ''}${p.o ? ` style="object-position:${p.o}"` : ''}>`;
const kind = p => `<span class="kind" style="--k:${KINDS[p.k][1]}"><i></i>${esc(KINDS[p.k][0])}</span>`;

/* Simple view */
const facts = p => `<dl class="facts"><div><dt>Goal</dt><dd>${esc(p.d)}</dd></div><div><dt>How it works</dt><dd>${esc(p.x)}</dd></div><div><dt>Tools</dt><dd>${esc(p.u)}</dd></div><div><dt>Result</dt><dd><b>${esc(p.r)}</b></dd></div></dl>`;
const story = (p, id, lazy) => `${pic(p, lazy)}<button class="x" type="button" aria-label="Close project">×</button><div class="body">${kind(p)}<h2 id="${id}">${esc(p.t)}</h2><p class="meta">${esc(p.m)}<br>${esc(p.w)}</p>${facts(p)}<p class="links">${links(p, ' class="btn"')}</p><div class="step"><button type="button" data-s="-1">Previous</button><button type="button" data-s="1">Next</button></div></div>`;
const card = (p, i) => `<article class="card">${pic(p)}<h4>${esc(p.t)}</h4><p class="meta">${esc(p.m)}. ${esc(p.w)}</p><p>${esc(p.d)}</p><p class="res">${esc(p.r)}</p><p class="links"><button type="button" class="full" data-i="${i}" aria-label="Full story: ${esc(p.t)}">Full story</button>${links(p)}</p></article>`;
$('#groups').innerHTML = Object.entries(KINDS).map(([k, [n, c]]) => `<section class="group" data-k="${k}" style="--k:${c}"><h3><i></i>${esc(n)}</h3><div class="cards">${PROJECTS.map((p, i) => p.k === k ? card(p, i) : '').join('')}</div></section>`).join('');
const more = $('#more'); let mi = 0;
const tell = i => { mi = (i + N) % N; more.innerHTML = story(PROJECTS[mi], 'mtitle', false); if (!more.open) more.showModal(); more.scrollTop = 0; };
$('#groups').onclick = e => { const b = e.target.closest('.full'); if (b) tell(+b.dataset.i); };
more.onclick = e => { const s = e.target.closest('[data-s]'); if (s) { tell(mi + +s.dataset.s); more.querySelector(`[data-s="${s.dataset.s}"]`).focus({preventScroll: true}); } else if (e.target === more || e.target.closest('.x')) more.close(); };
$('.filters').innerHTML = `<button type="button" data-k="" aria-pressed="true">Everything</button>` + Object.entries(KINDS).map(([k, [n]]) => `<button type="button" data-k="${k}" aria-pressed="false">${esc(n)}</button>`).join('');
$('.filters').onclick = e => { const b = e.target.closest('button'); if (!b) return; for (const x of $('.filters').children) x.setAttribute('aria-pressed', x === b); for (const c of $('#groups').children) c.hidden = !!b.dataset.k && c.dataset.k !== b.dataset.k; };

/* City view */
let W = null, cur = -1, nearI = -1, seen = new Set();
try { seen = new Set(JSON.parse(localStorage.getItem('robotcity.seen') || '[]').filter(id => PROJECTS.some(p => p.id === id))); } catch {}
const panel = $('#panel'), pad = $('#pad'), prompt = $('#prompt'), touch = matchMedia('(pointer:coarse)').matches;
const tip = $('#tip'); tip.textContent = touch ? 'Tap a project to drive there, or use the pad. Swipe to look around and pinch to zoom.' : 'Click a project to drive there, or use the arrow keys. Drag to look around and scroll to zoom.';
const count = () => $('#count').textContent = seen.size === N ? 'You have seen it all' : `${seen.size} visited, ${N - seen.size} to go`;
const drive = () => { body.classList.remove('title'); $('#hud').hidden = false; W.mode('drive'); };
function showPrompt() { prompt.hidden = nearI < 0 || cur >= 0 || body.classList.contains('title'); if (nearI >= 0) $('#pname').textContent = PROJECTS[nearI].t; }
function open(i, focus = true) {
  drive(); cur = i; const p = PROJECTS[i]; seen.add(p.id); try { localStorage.setItem('robotcity.seen', JSON.stringify([...seen])); } catch {} W.seen(i); count();
  panel.innerHTML = story(p, 'ptitle', false);
  panel.hidden = false; panel.scrollTop = 0; body.classList.add('reading'); tip.hidden = true; if (focus) panel.focus({preventScroll: true}); showPrompt(); W.frame(); history.replaceState(null, '', '#' + p.id);
}
function close() { if (cur < 0) return; cur = -1; panel.hidden = true; body.classList.remove('reading'); showPrompt(); W.frame(); history.replaceState(null, '', '#city'); }
const go = i => { close(); drive(); W.go(i); };
$('#back').onclick = () => W.follow(); { const [a, b] = $('#zoom').children; a.onclick = () => W.zoom(.72); b.onclick = () => W.zoom(1.38); }
/* The clock. The city follows the visitor's own time; pressing it tries other times of day */
const clock = $('#clock'), TIMES = [[null, ''], [7.2, 'Morning'], [13, 'Midday'], [18.7, 'Sunset'], [22.5, 'Night']]; let when = 0;
const tell2 = night => { clock.lastElementChild.textContent = when ? TIMES[when][1] : new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}); clock.toggleAttribute('data-night', night > .5); clock.setAttribute('aria-label', `${when ? 'Showing ' + TIMES[when][1].toLowerCase() : 'Showing your local time, ' + clock.lastElementChild.textContent}. Press to try another time of day.`); clock.title = when ? 'Press for the next time of day' : 'The city follows your local time. Press to try another.'; };
clock.onclick = () => { when = (when + 1) % TIMES.length; W.clock(TIMES[when][0]); };
$('#next').onclick = () => { const s = cur >= 0 ? cur : -1; for (let k = 1; k <= N; k++) { const i = (s + k + N) % N; if (!seen.has(PROJECTS[i].id)) return go(i); } go((s + 1) % N); };
panel.onclick = e => { if (e.target.closest('.x')) close(); const s = e.target.closest('[data-s]'); if (s) { const i = (cur + +s.dataset.s + N) % N; go(i); } };
prompt.querySelector('button').onclick = () => open(nearI);
addEventListener('keydown', e => { if ($('#city').hidden) return; if (e.key === 'Escape') close(); if (e.key === 'Enter' && nearI >= 0 && cur < 0 && e.target === body) open(nearI); });

/* Thumb pad for touch screens */
if (touch) { pad.hidden = false; let id = null; const dot = pad.firstElementChild, move = e => { const b = pad.getBoundingClientRect(), R = b.width / 2; let x = (e.clientX - b.left - R) / R, y = (e.clientY - b.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } dot.style.transform = `translate(${x * R * .6}px,${y * R * .6}px)`; tip.hidden = true; W.stick(Math.abs(x) < .15 ? 0 : x, Math.abs(y) < .12 ? 0 : -y); }, end = e => { if (e.pointerId !== id) return; id = null; dot.style.transform = ''; W.stick(0, 0); };
  pad.onpointerdown = e => { id = e.pointerId; pad.setPointerCapture(id); move(e); }; pad.onpointermove = e => { if (e.pointerId === id) move(e); }; pad.onpointerup = pad.onpointercancel = end; }

/* The plan in the corner */
const plan = $('#plan'), q = plan.getContext('2d'), px = x => 154 + x * 1.72, pz = z => 94 + z * 1.72;
function drawPlan(me, target) {
  q.clearRect(0, 0, 308, 188); q.fillStyle = '#8d7ba3'; for (let i = 0; i < 8; i++) q.fillRect(px((i - 3.5) * 22) - 3, pz(-44), 6, 88 * 1.72); for (let j = 0; j < 5; j++) q.fillRect(px(-77), pz((j - 2) * 22) - 3, 154 * 1.72, 6);
  for (const l of W.lots) { q.fillStyle = KINDS[PROJECTS[l.i].k][1]; q.globalAlpha = seen.has(PROJECTS[l.i].id) ? 1 : .8; q.fillRect(px(l.x) - 11, pz(l.z) - 11, 22, 22); q.globalAlpha = 1; if (l.i === target) { q.strokeStyle = '#fff'; q.lineWidth = 3; q.strokeRect(px(l.x) - 13, pz(l.z) - 13, 26, 26); } if (seen.has(PROJECTS[l.i].id)) { q.fillStyle = '#fff'; q.beginPath(); q.arc(px(l.x), pz(l.z), 4, 0, 7); q.fill(); } }
  q.save(); q.translate(px(me.x), pz(me.z)); q.rotate(-me.a + Math.PI); q.fillStyle = '#fff'; q.strokeStyle = '#22182f'; q.lineWidth = 3; q.beginPath(); q.moveTo(0, -12); q.lineTo(9, 10); q.lineTo(-9, 10); q.closePath(); q.stroke(); q.fill(); q.restore();
}
plan.onclick = e => { const b = plan.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width * 308 - 154) / 1.72, z = ((e.clientY - b.top) / b.height * 188 - 94) / 1.72; let m = null; for (const l of W.lots) { const d = Math.hypot(l.x - x, l.z - z); if (!m || d < m.d) m = {d, i: l.i}; } go(m.i); };

/* Switching between the two views. The address keeps your place */
const SECT = ['projects', 'story', 'study', 'skills', 'contact'];
function show(simple) { $('#city').hidden = simple; $('#page').hidden = !simple; $('#view').textContent = simple ? 'City view' : 'Simple view'; $('#view').hidden = !W && body.classList.contains('ready'); W?.run(!simple); }
function router() {
  const h = location.hash.slice(1), i = PROJECTS.findIndex(p => p.id === h);
  if (SECT.includes(h) || !W) { show(true); if (SECT.includes(h)) document.getElementById(h).scrollIntoView({behavior: 'instant'}); return; }
  show(false); if (i >= 0 && i !== cur) { open(i, false); const l = W.lots[i]; Object.assign(W.me, {x: l.sx, z: l.sz}); }
}
$('#view').onclick = () => { location.hash = $('#page').hidden ? 'projects' : 'city'; };
$('.brand').onclick = () => { if (W) { close(); body.classList.add('title'); $('#hud').hidden = true; prompt.hidden = true; W.mode('title'); } };
addEventListener('hashchange', router);

let town = ''; const area = me => { let b = null; for (const l of W.lots) { const d = Math.hypot(l.x - me.x, l.z - me.z); if (!b || d < b.d) b = {d, k: PROJECTS[l.i].k}; } if (b.k !== town) { town = b.k; $('#area').textContent = KINDS[town][0]; $('#area').style.background = KINDS[town][1]; $('#area').style.color = town === 'robot' ? '#22182f' : '#fff'; } };
async function boot() {
  try {
    const {start} = await import('./world.js'); 
    const w = await start($('#world'), {drive, progress: p => { $('#load').style.setProperty('--p', p); }, time: (h, night) => tell2(night), free: on => { $('#back').hidden = !on; }, leave: () => close(), touched: () => { tip.hidden = true; }, open: () => cur >= 0, current: () => cur, pick: go, arrive: i => open(i, false), near: i => { nearI = i; if (i !== cur && cur >= 0 && i >= 0) close(); if (i >= 0) tip.hidden = true; showPrompt(); }, tick: (me, t) => { if (!$('#hud').hidden && cur < 0) { drawPlan(me, t); area(me); } },
      lost: () => { W = null; $('#note').hidden = false; router(); }, back: () => location.reload()});
    W = window.city = w; PROJECTS.forEach((p, i) => seen.has(p.id) && W.seen(i)); count(); $('#drive').onclick = () => { drive(); $('#drive').blur(); };
  } catch (e) { console.warn('No 3D view here, showing the simple page', e); W = null; $('#note').hidden = false; }
  $('#load').remove(); body.classList.add('ready'); router();
}
if (SECT.includes(location.hash.slice(1))) show(true);
boot();
