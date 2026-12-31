// Hawaii Trip tab: the family uploads trip photos, then makes a slideshow video, a story video and a
// letter-size collage from them. Everything is drawn in the browser; only the photos live on the server.
(() => {
const {$, esc, toast, call, imgOf, fitPlace, SUPA, SUPA_KEY, show} = window.FAMILY;
const BASE = SUPA + '/storage/v1/object/public/photos/trip/';
const TITLE = 'Hawaii Trip', START = '2027-01-07', END = '2027-01-12'; // first and last day of the trip
let photos = [], trip = {}, story = new Map(), sub = 'scrapbook', loaded = false, failed = false, sig = '';

// ---------- small helpers ----------
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const at = p => new Date(p.taken);                       // "taken" is the camera's own clock, no time zone
const dayKey = p => p.taken.slice(0, 10);
const longDay = p => at(p).toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
const title = () => trip.title || TITLE;
function dateRange() {
  const a = new Date(START + 'T12:00'), b = new Date(END + 'T12:00'), m = {month: 'long', day: 'numeric'};
  return a.toLocaleDateString('en-US', m) + ' to ' + (a.getMonth() === b.getMonth() ? b.getDate() : b.toLocaleDateString('en-US', m)) + ', ' + b.getFullYear();
}
const subtitle = () => trip.sub || dateRange();
const days = list => { const m = new Map(); list.forEach(p => { const k = dayKey(p); m.has(k) ? m.get(k).push(p) : m.set(k, [p]); }); return [...m.values()]; };
// Day 1 is the first day of the trip, whether or not anyone took a photo that day
const dayName = p => { const k = dayKey(p); return k < START ? 'Before the trip' : k > END ? 'Back home' : 'Day ' + ((Date.parse(k) - Date.parse(START)) / 864e5 + 1); };
const TRIP_DAYS = []; for (let t = Date.parse(START); t <= Date.parse(END); t += 864e5) TRIP_DAYS.push(new Date(t).toISOString().slice(0, 10));
const noon = k => ({taken: k + 'T12:00:00'}); // stands in for a photo when only the day matters
const rng = seed => { let s = seed % 2147483647 || 7; return () => (s = s * 16807 % 2147483647) / 2147483647; };
const even = (list, n) => n >= list.length ? list.slice() : Array.from({length: n}, (_, i) => list[Math.floor((i + .5) * list.length / n)]);
const order = (a, b) => a.taken < b.taken ? -1 : a.taken > b.taken ? 1 : a.id < b.id ? -1 : 1;
// favorites first, then fill up evenly across the whole trip
function pick(n) {
  if (n >= photos.length) return photos.slice();
  const fav = even(photos.filter(p => p.fav), n), rest = photos.filter(p => !fav.includes(p));
  return fav.concat(even(rest, n - fav.length)).sort(order);
}
const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const canShare = f => { try { return !!(navigator.canShare && navigator.canShare({files: [f]})); } catch (e) { return false; } };
const share = f => navigator.share({files: [f], title: title()}).catch(e => { if (e.name !== 'AbortError') toast("Couldn't open sharing. Download it, then share the file."); });

// ---------- loading ----------
const ok = p => p && typeof p.url === 'string' && p.url.startsWith(BASE) && typeof p.thumb === 'string' && p.thumb.startsWith(BASE) && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(p.taken);
async function rows(q) { const r = await fetch(SUPA + '/rest/v1/' + q, {headers: {apikey: SUPA_KEY}, cache: 'no-store'}); if (!r.ok) throw new Error(r.status); return r.json(); }
async function load() {
  try {
    const all = [];
    for (let from = 0; ; from += 1000) { const part = await rows('trip_photos?select=id,url,thumb,w,h,taken,by_name,caption,caption_auto,fav&order=taken,id&limit=1000&offset=' + from); all.push(...part); if (part.length < 1000) break; }
    const s = (await rows('trip_settings?select=title,sub'))[0] || {}, st = await rows('trip_story?select=*&order=key'), now = JSON.stringify([all, s, st]);
    failed = false;
    if (now === sig && loaded) return;
    sig = now; photos = all.filter(ok).sort(order); trip = s; story = new Map(st.map(r => [r.key, r])); loaded = true; refresh();
  } catch (e) { if (!loaded) { failed = true; refresh(); } }
}

// ---------- page ----------
$('viewHawaii').innerHTML = `<div class="wrap">
  <div class="head"><div><h1 id="hTitle" contenteditable="plaintext-only" spellcheck="false" aria-label="Trip title">${TITLE}</h1>
    <p class="sub" id="hSub" contenteditable="plaintext-only" spellcheck="false" aria-label="Line under the trip title"></p></div>
    <div class="actions"><button class="ghost" id="hLink">Copy link to this tab</button></div></div>
  <div class="seg" role="radiogroup" aria-label="Hawaii trip">
    <button role="radio" data-sub="scrapbook">Scrapbook</button><button role="radio" data-sub="photos">Photos</button><button role="radio" data-sub="slideshow">Slideshow video</button>
    <button role="radio" data-sub="story">Story video</button><button role="radio" data-sub="collage">Printable collage</button></div>
  <div id="hScrap" hidden><div id="sbPage"></div><div id="sbSave" role="status" hidden><span id="sbSaveT"></span><button class="sea" id="sbRetry">Save now</button></div></div>
  <div id="hPhotos">
    <div class="hup" id="hUp"><label class="nm">Your name<input type="text" id="hBy" maxlength="40" autocomplete="given-name" placeholder="So we know who took it"></label>
      <span class="btn primary file">Add photos<input type="file" id="hFiles" accept="image/*" multiple aria-label="Add trip photos"></span>
      <div class="hprog" id="hProg" hidden><span id="hProgT" role="status"></span><div class="hbar"><i id="hProgB"></i></div><button class="ghost" id="hRetry" hidden>Try the rest again</button></div>
      <p>Pick as many as you like. They sort themselves by the day they were taken, or use the button on a day to choose it yourself. Location details are removed before a photo is uploaded.</p></div>
    <input type="file" id="hDayFiles" accept="image/*" multiple hidden aria-label="Add photos to a day"><div id="hList"></div></div>
  <div id="hVideo" hidden></div><div id="hCollage" hidden></div></div>`;
document.body.insertAdjacentHTML('beforeend', `<div class="modal" id="hvDlg" role="dialog" aria-modal="true" aria-labelledby="hvT"><div class="psheet">
  <div class="hvpic"><img id="hvImg" alt=""></div>
  <div class="pbody"><h2 id="hvT"></h2>
    <label>Caption (shown in the scrapbook and videos)<input type="text" id="hvCap" maxlength="120" enterkeyhint="done"></label>
    <label>Trip day<select id="hvDay"></select></label>
    <label>When it was taken<input type="datetime-local" id="hvWhen"></label>
    <button class="ghost big" id="hvFav"></button>
    <div class="row"><button class="ghost" id="hvPrev">Previous</button><button class="ghost" id="hvNext">Next</button></div>
    <div class="row"><button class="ghost" id="hvSave">Download</button><button class="ghost" id="hvDel">Remove</button></div>
    <button class="big sea" id="hvDone">Done</button></div></div></div>`);

const visible = () => !$('viewHawaii').hidden;
function refresh() {
  const act = document.activeElement;
  if (act !== $('hTitle')) $('hTitle').textContent = title();
  if (act !== $('hSub')) $('hSub').textContent = subtitle();
  document.querySelectorAll('[data-sub]').forEach(b => b.setAttribute('aria-checked', b.dataset.sub === sub));
  $('hScrap').hidden = sub !== 'scrapbook'; $('hPhotos').hidden = sub !== 'photos'; $('hVideo').hidden = sub !== 'slideshow' && sub !== 'story'; $('hCollage').hidden = sub !== 'collage';
  if (sub === 'scrapbook') renderScrap(); else if (sub === 'photos') renderPhotos(); else if (sub === 'collage') openCollage(); else openVideo();
}
const emptyBox = () => failed ? `<div class="hempty"><b>Can't reach the trip photos</b>Check your connection. This page keeps trying.</div>`
  : !loaded ? `<div class="hempty">Loading the trip photos…</div>`
  : `<div class="hempty"><b>No trip photos yet</b>${sub === 'photos' ? 'Tap Add photos to put up the first one.' : 'Add some in Photos, then come back here.'}</div>`;
function renderPhotos() {
  if (!loaded) { $('hList').innerHTML = emptyBox(); return; }
  // every day of the trip is listed, even before it has photos
  const all = new Map(TRIP_DAYS.map(k => [k, []]));
  days(photos).forEach(d => all.set(dayKey(d[0]), d));
  $('hList').innerHTML = [...all].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, d]) => { const o = noon(k);
    return `<section data-day="${k}"><h2 class="hday"><span>${dayName(o)}</span><small>${esc(longDay(o))} · ${d.length ? plural(d.length, 'photo') : 'no photos yet'}</small>${TRIP_DAYS.includes(k) ? `<button class="ghost" data-add="${k}" aria-label="Add photos to ${dayName(o)}">+ Add photos</button>` : ''}</h2><div class="hgrid">${d.map(p =>
    `<button class="hph" data-open="${esc(p.id)}" aria-label="${esc(p.caption || 'Photo')}${p.by_name ? ' by ' + esc(p.by_name) : ''}"><img src="${esc(p.thumb)}" alt="" loading="lazy">${p.fav ? '<span class="st" title="Favorite">★</span>' : ''}</button>`).join('')}</div></section>`; }).join('');
}
document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { stopPlay(); sub = b.dataset.sub; refresh(); });
$('hList').onclick = e => { const a = e.target.closest('[data-add]'); if (a) { addDay = a.dataset.add; $('hDayFiles').click(); return; } const b = e.target.closest('[data-open]'); if (b) openPhoto(b.dataset.open); };
$('hLink').onclick = async () => { const u = location.origin + location.pathname + '#hawaii'; try { await navigator.clipboard.writeText(u); toast('Link copied'); } catch (e) { toast(u); } };
for (const [id, key] of [['hTitle', 'title'], ['hSub', 'sub']]) {
  const el = $(id); let was = '';
  el.onfocus = () => { was = el.textContent; };
  el.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } if (e.key === 'Escape') { el.textContent = was; el.blur(); } };
  el.onblur = async () => { const v = el.textContent.replace(/\s+/g, ' ').trim().slice(0, 80); if (v === was) return; trip = {...trip, [key]: v}; refresh(); if (await call({op: 'settings', [key]: v}, 'trip')) toast('Saved'); load(); };
}

// ---------- uploading ----------
// the date the camera wrote into a JPEG (EXIF DateTimeOriginal), or null
async function exifDate(file) {
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null;
    for (let p = 2; p < v.byteLength - 10;) {
      const mark = v.getUint16(p), len = v.getUint16(p + 2);
      if (mark === 0xffe1 && v.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = v.getUint16(t) === 0x4949, u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
        const find = (ifd, tag) => { for (let i = 0, n = u16(ifd); i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === tag) return u32(e + 8); } return null; };
        const ifd0 = u32(4), ex = find(ifd0, 0x8769), o = (ex && find(ex, 0x9003)) || find(ifd0, 0x0132); if (!o) return null;
        let s = ''; for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(t + o + i));
        const m = s.match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/); return m && +m[1] > 1990 ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}` : null;
      }
      if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) return null;
      p += 2 + len;
    }
  } catch (e) {}
  return null;
}
const localISO = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); };
function shrink(im, max, q) {
  const W = im.naturalWidth, H = im.naturalHeight, k = Math.min(1, max / Math.max(W, H)), c = document.createElement('canvas');
  c.width = Math.round(W * k); c.height = Math.round(H * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height);
  return {w: c.width, h: c.height, b64: c.toDataURL('image/jpeg', q).split(',')[1]};
}
let addDay = null, queue = [], uploading = false, tally = null;
async function addFiles(list, day) { // day given = everything goes under that day, whatever the camera says
  const files = [...list].filter(f => !f.type || f.type.startsWith('image/')); if (!files.length) return toast('Those files are not photos.');
  if (!tally || !uploading && !queue.length) tally = {total: 0, done: 0, added: 0, same: 0, bad: 0};
  tally.total += files.length; queue.push(...files.map(f => ({f, day}))); if (day) toast(`Adding ${plural(files.length, 'photo')} to ${dayName(noon(day))}…`); if (!uploading) run();
}
function progress(text) { $('hProg').hidden = false; $('hProgT').textContent = text; $('hProgB').style.width = (tally.done / tally.total * 100) + '%'; $('hRetry').hidden = uploading || !queue.length; }
async function run() {
  uploading = true; const by = $('hBy').value.trim();
  while (queue.length) {
    const {f, day} = queue[0]; progress(`Uploading ${tally.done + 1} of ${tally.total}…`);
    const url = URL.createObjectURL(f), im = await imgOf(url);
    if (!im) { URL.revokeObjectURL(url); tally.bad++; }
    else {
      let taken = await exifDate(f) || localISO(f.lastModified || Date.now()); if (day) taken = day + taken.slice(10); // keep the time, change the day
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
      const big = shrink(im, 2048, .86), small = shrink(im, 640, .8); URL.revokeObjectURL(url);
      const r = await call({op: 'add', jpeg: big.b64, thumb: small.b64, w: big.w, h: big.h, taken, by, hash}, 'trip');
      if (!r) { uploading = false; progress(`Stopped after ${tally.done} of ${tally.total}. The rest are not uploaded yet.`); load(); return; }
      r.same ? tally.same++ : tally.added++;
    }
    queue.shift(); tally.done++; if (tally.done % 5 === 0) load();
  }
  uploading = false; const t = tally, sum = [plural(t.added, 'photo') + ' added', t.same && `${t.same} already here`, t.bad && `${t.bad} couldn't be opened (try a screenshot of ${t.bad === 1 ? 'it' : 'them'})`].filter(Boolean).join(' · ');
  progress(sum); toast(sum); load();
}
try { $('hBy').value = localStorage.getItem('familyCollage.name') || ''; } catch (e) {}
$('hBy').onchange = () => { try { localStorage.setItem('familyCollage.name', $('hBy').value.trim()); } catch (e) {} };
$('hFiles').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('hDayFiles').onchange = e => { addFiles(e.target.files, addDay); e.target.value = ''; };
$('hList').ondragover = e => { if (e.target.closest('[data-day]')) e.preventDefault(); };
$('hList').ondrop = e => { const d = e.target.closest('[data-day]'); if (!d) return; e.preventDefault(); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files, TRIP_DAYS.includes(d.dataset.day) ? d.dataset.day : undefined); };
$('hRetry').onclick = () => { if (!uploading && queue.length) run(); };
$('hUp').ondragover = e => { e.preventDefault(); $('hUp').classList.add('drag'); };
$('hUp').ondragleave = () => $('hUp').classList.remove('drag');
$('hUp').ondrop = e => { e.preventDefault(); $('hUp').classList.remove('drag'); addFiles(e.dataTransfer.files); };
addEventListener('beforeunload', e => { if (uploading || exporting || drafts.size) e.preventDefault(); });

// ---------- one photo, opened ----------
let cur = null;
function openPhoto(id) {
  const p = photos.find(q => q.id === id); if (!p) return; cur = p;
  $('hvImg').src = p.thumb; const big = new Image(); big.crossOrigin = 'anonymous'; big.onload = () => { if (cur === p) $('hvImg').src = p.url; }; big.src = p.url;
  $('hvImg').alt = p.caption || 'Trip photo'; $('hvT').textContent = p.by_name ? 'Photo by ' + p.by_name : 'Photo';
  $('hvCap').value = p.caption || ''; $('hvWhen').value = p.taken.slice(0, 16); syncDay();
  $('hvFav').textContent = p.fav ? '★ Favorite (tap to undo)' : '☆ Mark as favorite'; $('hvDel').textContent = 'Remove'; delete $('hvDel').dataset.sure;
  const i = photos.indexOf(p); $('hvPrev').disabled = !i; $('hvNext').disabled = i === photos.length - 1;
  $('hvDlg').classList.add('open');
}
// the day picker and the date box always agree
function syncDay() {
  const k = $('hvWhen').value.slice(0, 10), list = !k || TRIP_DAYS.includes(k) ? TRIP_DAYS : [k, ...TRIP_DAYS].sort();
  $('hvDay').innerHTML = list.map(d => `<option value="${d}">${dayName(noon(d))}, ${esc(longDay(noon(d)))}</option>`).join(''); $('hvDay').value = k;
}
$('hvWhen').onchange = syncDay;
$('hvDay').onchange = () => { $('hvWhen').value = $('hvDay').value + 'T' + ($('hvWhen').value.slice(11, 16) || '12:00'); };
async function keep() {
  const p = cur; if (!p) return; const patch = {}, c = $('hvCap').value.replace(/\s+/g, ' ').trim(), w = $('hvWhen').value;
  if (c !== (p.caption || '')) { patch.caption = c; drafts.delete('cap:' + p.id); }
  if (w && w !== p.taken.slice(0, 16)) patch.taken = w + ':00';
  if (Object.keys(patch).length) { Object.assign(p, patch); photos.sort(order); refresh(); if (await call({op: 'edit', id: p.id, ...patch}, 'trip')) toast('Saved'); load(); }
}
function closePhoto() { if (!cur) return; keep(); cur = null; $('hvDlg').classList.remove('open'); }
const step = d => { const i = photos.indexOf(cur) + d; if (photos[i]) { const id = photos[i].id; keep(); openPhoto(id); } };
$('hvPrev').onclick = () => step(-1); $('hvNext').onclick = () => step(1); $('hvDone').onclick = closePhoto;
$('hvCap').onkeydown = e => { if (e.key === 'Enter') closePhoto(); };
$('hvDlg').onclick = e => { if (e.target.id === 'hvDlg') closePhoto(); };
document.addEventListener('keydown', e => { if (!cur) return; if (e.key === 'Escape') closePhoto(); else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowLeft') step(-1); else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowRight') step(1); });
$('hvFav').onclick = async () => { const p = cur; p.fav = !p.fav; $('hvFav').textContent = p.fav ? '★ Favorite (tap to undo)' : '☆ Mark as favorite'; refresh(); await call({op: 'edit', id: p.id, fav: p.fav}, 'trip'); load(); };
$('hvSave').onclick = async () => { const p = cur; try { saveBlob(await (await fetch(p.url)).blob(), 'hawaii-' + p.taken.slice(0, 16).replace(/[T:]/g, '-') + '.jpg'); } catch (e) { toast("Couldn't download it. Try again."); } };
$('hvDel').onclick = async () => {
  const p = cur, b = $('hvDel'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Remove for everyone?'; return; }
  cur = null; $('hvDlg').classList.remove('open'); if (await call({op: 'remove', id: p.id}, 'trip')) { photos = photos.filter(q => q.id !== p.id); refresh(); toast('Photo removed'); } load();
};

// ---------- drawing shared by the videos and the collage ----------
const FONTS = ['800 40px Sora', '600 40px Sora', '400 40px Sora', '600 40px Caveat', '700 40px "Dancing Script"', '400 40px "Alfa Slab One"'];
const fonts = () => Promise.all(FONTS.map(f => document.fonts.load(f).catch(() => {})));
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
function cover(x, im, X, Y, w, h, z = 1, fx = .5, fy = .42) {
  const k = Math.max(w / im.width, h / im.height) * z, sw = w / k, sh = h / k;
  x.drawImage(im, (im.width - sw) * fx, (im.height - sh) * fy, sw, sh, X, Y, w, h);
}
function fitText(x, s, max, size, font) { x.font = font.replace('#', size); while (size > 8 && x.measureText(s).width > max) { size *= .95; x.font = font.replace('#', size); } return size; }
function wrapText(x, s, max) { const out = []; let l = ''; for (const w of s.split(' ')) { const t = l ? l + ' ' + w : w; if (l && x.measureText(t).width > max) { out.push(l); l = w; } else l = t; } if (l) out.push(l); return out; }
// plumeria flower, used as the trip's little mark
function flower(x, cx, cy, r, turn = 0, alpha = 1) {
  x.save(); x.translate(cx, cy); x.rotate(turn); x.globalAlpha *= alpha;
  for (let i = 0; i < 5; i++) { x.rotate(Math.PI * 2 / 5); const g = x.createRadialGradient(0, 0, 0, 0, -r * .5, r * .8); g.addColorStop(0, '#ffb52e'); g.addColorStop(.45, '#fff3cf'); g.addColorStop(1, '#ffffff'); x.fillStyle = g;
    x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(-r * .62, -r * .35, -r * .45, -r * 1.08, r * .05, -r); x.bezierCurveTo(r * .5, -r * .85, r * .38, -r * .3, 0, 0); x.fill(); }
  x.restore();
}
function sky(x, w, h) {
  const g = x.createLinearGradient(0, 0, 0, h); [[0, '#123c69'], [.42, '#e0566f'], [.62, '#ff9e57'], [.7, '#ffd88a']].forEach(([o, c]) => g.addColorStop(o, c)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const y = h * .72, r = Math.min(w, h) * .13; x.fillStyle = '#fff1c4'; x.beginPath(); x.arc(w / 2, y, r, Math.PI, 0); x.fill();
  const s = x.createLinearGradient(0, y, 0, h); s.addColorStop(0, '#e8875f'); s.addColorStop(.25, '#1c6f86'); s.addColorStop(1, '#0a3146'); x.fillStyle = s; x.fillRect(0, y, w, h - y);
  const q = rng(41); x.fillStyle = '#ffe9b5'; for (let i = 0; i < 16; i++) { const f = i / 16, ww = r * (1.7 - f) * (.5 + q() * .5); x.globalAlpha = .5 * (1 - f); x.fillRect(w / 2 - ww / 2 + (q() - .5) * r * .4, y + (h - y) * f * .8 + 4, ww, Math.max(2, h * .003)); } x.globalAlpha = 1;
}

// ---------- the videos: a list of scenes, drawn for any moment in time ----------
const FADE = .7;
const opt = {slideshow: {shape: 'wide', len: '60', music: 'sunny'}, story: {shape: 'tall', len: '60', music: 'slow'}};
let ownMusic = null, tl = null, tlSig = '', T = 0, playing = false, exporting = null, raf = 0, last = 0, videoOut = null, actx = null, musicNode = null;
const SHAPES = {wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080]};

function buildTimeline(kind, o) {
  const [W, H] = SHAPES[o.shape], per = kind === 'story' ? 3.6 : 3.2, n = o.len === 'all' ? photos.length : Math.max(4, Math.round((+o.len - 9) / per)), chosen = pick(n), sc = [];
  sc.push({t: 'title', p: [chosen.find(p => p.fav) || chosen[Math.floor(chosen.length / 2)]], d: 4.2});
  const wideP = p => p.w > p.h * 1.15;
  days(chosen).forEach((d, i, all) => {
    if (kind === 'story' && all.length > 1) sc.push({t: 'day', p: [d[0]], d: 2.6, a: dayName(d[0]), b: longDay(d[0])});
    for (let k = 0; k < d.length; k++) {
      // tall story: two sideways photos in a row share the screen
      if (kind === 'story' && H > W && d[k + 1] && wideP(d[k]) && wideP(d[k + 1])) { sc.push({t: 'duo', p: [d[k], d[k + 1]], d: per + 1.4}); k++; }
      else sc.push({t: 'photo', p: [d[k]], d: per + (d[k].caption ? .8 : 0)});
    }
  });
  const by = [...new Set(photos.map(p => p.by_name).filter(Boolean))];
  sc.push({t: 'end', p: [chosen.at(-1)], d: 4.8, by});
  let s = 0; sc.forEach((c, i) => { c.i = i; c.s = s; s += c.d; });
  return {kind, W, H, sc, len: s, n: chosen.length, story: kind === 'story'};
}
// photos are fetched as they are needed; only the last few stay in memory
const cache = new Map();
function photoImg(p) {
  let e = cache.get(p.id);
  if (e) { cache.delete(p.id); cache.set(p.id, e); return e; }
  e = {im: null, back: null, ready: false};
  e.wait = (async () => { e.im = await imgOf(p.url) || await imgOf(p.thumb); if (e.im) { // soft backdrop: shrink to almost nothing, then scale back up
    let a = e.im; for (const n of [256, 128, 64, 32, 16, 32, 64, 128, 256]) { const b = mk(n, n), x = b.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, n, n); a = b; } e.back = a; } e.ready = true; })();
  cache.set(p.id, e); while (cache.size > 10) cache.delete(cache.keys().next().value);
  return e;
}
const sceneAt = (L, t) => { let i = L.sc.length - 1; while (i > 0 && L.sc[i].s > t) i--; return i; };
const need = (L, i) => [L.sc[i - 1], L.sc[i]].filter(Boolean).flatMap(s => s.p).map(photoImg);
const ahead = (L, i) => [1, 2].forEach(k => L.sc[i + k] && L.sc[i + k].p.forEach(photoImg));

function shot(x, L, p, X, Y, w, h, k, seed) { // one photo filling a box with a slow push in or out
  const e = photoImg(p); if (!e.im) { x.fillStyle = '#26343b'; x.fillRect(X, Y, w, h); return; }
  const im = e.im, r = (im.width / im.height) / (w / h), dir = seed % 2 ? k : 1 - k;
  if (r < 1.5 && r > .67) return cover(x, im, X, Y, w, h, 1.02 + dir * .08, .5 + (seed % 3 - 1) * .18 * k, .4);
  x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip(); x.drawImage(e.back, X - w * .1, Y - h * .1, w * 1.2, h * 1.2); x.fillStyle = 'rgba(8,16,22,.35)'; x.fillRect(X, Y, w, h);
  const z = Math.min(w * .94 / im.width, h * .92 / im.height) * (.97 + dir * .05), dw = im.width * z, dh = im.height * z, b = Math.min(w, h) * .009;
  x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = b * 4; x.fillStyle = '#fff'; x.fillRect(X + (w - dw) / 2 - b, Y + (h - dh) / 2 - b, dw + 2 * b, dh + 2 * b); x.shadowColor = 'transparent';
  x.drawImage(im, X + (w - dw) / 2, Y + (h - dh) / 2, dw, dh); x.restore();
}
const ease = v => { v = Math.min(1, Math.max(0, v)); return 1 - Math.pow(1 - v, 3); };
function caption(x, L, s, y, lt, u) {
  if (!s) return; const a = ease((lt - .5) / .6); if (!a) return; x.save(); x.globalAlpha *= a; x.textAlign = 'center'; x.textBaseline = 'middle';
  const size = (L.story ? 74 : 58) * u; x.font = `600 ${size}px Caveat`; const lines = wrapText(x, s, L.W * .84).slice(0, 3); y -= (lines.length - 1) * size;
  const g = x.createLinearGradient(0, y - size * 1.8, 0, L.H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.62)'); x.fillStyle = g; x.fillRect(0, y - size * 1.8, L.W, L.H);
  x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 10 * u; lines.forEach((l, i) => x.fillText(l, L.W / 2, y + i * size + (1 - a) * 20 * u)); x.restore();
}
function drawScene(x, L, s, lt) {
  const {W, H} = L, u = Math.min(W, H) / 1080, k = Math.min(1, lt / (s.d + FADE)); x.save();
  if (s.t === 'photo') { shot(x, L, s.p[0], 0, 0, W, H, k, s.i); caption(x, L, s.p[0].caption, H * (L.H > L.W ? .86 : .9), lt, u); }
  else if (s.t === 'duo') { const g = 14 * u, h = (H - g) / 2; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); shot(x, L, s.p[0], 0, 0, W, h, k, s.i); shot(x, L, s.p[1], 0, h + g, W, h, k, s.i + 1);
    caption(x, L, [...new Set(s.p.map(p => p.caption).filter(Boolean))].join(' · '), H * .88, lt, u); }
  else {
    const e = photoImg(s.p[0]), a = ease((lt - .25) / .8), cx = W / 2; x.textAlign = 'center'; x.textBaseline = 'middle';
    if (s.t === 'title' && e.im) cover(x, e.im, 0, 0, W, H, 1.02 + k * .08); else if (s.t === 'day' && e.back) x.drawImage(e.back, -W * .1, -H * .1, W * 1.2, H * 1.2); else sky(x, W, H);
    if (s.t !== 'end') { x.fillStyle = s.t === 'title' ? 'rgba(6,28,38,.42)' : 'rgba(6,28,38,.38)'; x.fillRect(0, 0, W, H); }
    x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 18 * u; const rise = (1 - a) * 40 * u; x.globalAlpha = a;
    if (s.t === 'title') { flower(x, cx, H * .5 - 210 * u + rise, 66 * u, lt * .25); const z = fitText(x, title(), W * .86, 170 * u, '700 #px "Dancing Script"'); x.fillText(title(), cx, H * .5 + rise);
      fitText(x, subtitle(), W * .8, 44 * u, '600 #px Sora'); x.fillText(subtitle(), cx, H * .5 + z * .85 + rise); }
    else if (s.t === 'day') { fitText(x, s.a, W * .86, 150 * u, '400 #px "Alfa Slab One"'); x.fillText(s.a, cx, H * .47 + rise); fitText(x, s.b, W * .84, 46 * u, '600 #px Sora'); x.fillText(s.b, cx, H * .47 + 135 * u + rise); }
    else { const y = H * .36; x.font = `700 ${190 * u}px "Dancing Script"`; x.fillText('Mahalo', cx, y + rise);
      if (s.by.length) { x.font = `600 ${36 * u}px Sora`; const names = s.by.length > 1 ? s.by.slice(0, -1).join(', ') + ' and ' + s.by.at(-1) : s.by[0]; wrapText(x, 'Photos by ' + names, W * .8).slice(0, 4).forEach((l, i) => x.fillText(l, cx, y + (150 + i * 54) * u + rise)); } }
  }
  x.restore();
}
let mix = null;
function drawAt(x, L, t) {
  const i = sceneAt(L, t), s = L.sc[i], lt = t - s.s; x.globalAlpha = 1;
  if (i && lt < FADE) { drawScene(x, L, L.sc[i - 1], L.sc[i - 1].d + lt);
    if (!mix || mix.width !== L.W || mix.height !== L.H) mix = mk(L.W, L.H); drawScene(mix.getContext('2d'), L, s, lt); x.globalAlpha = lt / FADE; x.drawImage(mix, 0, 0, L.W, L.H); x.globalAlpha = 1; }
  else drawScene(x, L, s, lt);
  const edge = Math.min(t / .5, (L.len - t) / .9); if (edge < 1) { x.fillStyle = `rgba(0,0,0,${1 - Math.max(0, edge)})`; x.fillRect(0, 0, L.W, L.H); }
}

// ---------- music: plucked strings worked out in the browser, so there is nothing to license ----------
const RATE = 48000, tunes = {};
function tune(kind) {
  if (tunes[kind]) return tunes[kind];
  const slow = kind === 'slow', beat = 60 / (slow ? 76 : 108), bars = 8, N = Math.round(bars * 4 * beat * RATE), out = [new Float32Array(N), new Float32Array(N)], r = rng(slow ? 977 : 311);
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  const pluck = (t, m, amp, pan, hold = .996) => { // Karplus-Strong string, wrapped so the loop has no seam
    const P = RATE / hz(m), n = Math.floor(P - .15), f = Math.min(1, P - n), d = new Float32Array(n + 1), len = Math.round(RATE * 1.8), s0 = Math.round(t * RATE); let lp = 0;
    for (let i = 0; i <= n; i++) { lp += ((r() * 2 - 1) - lp) * .45; d[i] = lp; }
    for (let i = 0, p = 0; i < len; i++) { const a = d[p], b = d[(p + 1) % (n + 1)], v = hold * (f * a + (1 - f) * b), y = a * amp * Math.min(1, (len - i) / 4000), q = (s0 + i) % N; d[p] = v; p = (p + 1) % (n + 1); out[0][q] += y * (1 - pan); out[1][q] += y * pan; } };
  const bass = (t, m, amp) => { const w = 2 * Math.PI * hz(m) / RATE, s0 = Math.round(t * RATE), len = Math.round(RATE * .9); for (let i = 0; i < len; i++) { const y = Math.sin(w * i) * amp * Math.min(1, i / 300) * Math.exp(-i / RATE * 3.2) * Math.min(1, (len - i) / 2000), q = (s0 + i) % N; out[0][q] += y; out[1][q] += y; } };
  const CH = {C: [67, 60, 64, 72], Am: [69, 60, 64, 69], F: [69, 60, 65, 69], G: [67, 62, 67, 71]}, root = {C: 48, Am: 45, F: 41, G: 43};
  const prog = slow ? ['F', 'C', 'G', 'Am', 'F', 'C', 'G', 'C'] : ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G'];
  const mel = slow ? [[0, 77], [2, 76], [4, 79], [7, 76], [8, 74], [10, 71], [12, 72], [16, 77], [18, 81], [20, 79], [24, 74], [26, 79], [28, 76]] : [[8, 81], [9.5, 79], [10.5, 77], [12, 79], [14, 74], [16, 76], [17.5, 79], [18.5, 84], [20, 81], [22, 79], [24, 77], [25.5, 81], [26.5, 79], [28, 74], [30, 79]];
  prog.forEach((c, b) => { const t = b * 4 * beat, ch = CH[c]; bass(t, root[c], .16); bass(t + 2 * beat, root[c] + 7, .11);
    if (slow) [0, 1, 2, 3, 2, 1, 2, 3].forEach((s, i) => pluck(t + i * beat / 2 + r() * .008, ch[s], .2 + (i ? 0 : .05), .35 + s * .1));
    else [[0, 1, 1], [1, 1, .75], [1.5, 0, .5], [2.5, 0, .6], [3, 1, .8], [3.5, 0, .5]].forEach(([q, down, a]) => (down ? [0, 1, 2, 3] : [3, 2, 1]).forEach((s, i) => pluck(t + q * beat + i * .012, ch[s], .15 * a, .35 + s * .1, .994))); });
  mel.forEach(([b, m]) => pluck(b * beat, m, slow ? .3 : .26, .58, .997));
  let pk = 0; out.forEach(c => c.forEach(v => { pk = Math.max(pk, Math.abs(v)); })); out.forEach(c => { for (let i = 0; i < N; i++) c[i] *= .7 / pk; });
  return tunes[kind] = out;
}
const music = o => o.music === 'none' ? null : o.music === 'own' ? ownMusic : tune(o.music);
async function readMusic(file) {
  const d = await file.arrayBuffer(), b = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(d);
  return [b.getChannelData(0), b.getChannelData(b.numberOfChannels > 1 ? 1 : 0)];
}
const volume = (t, len) => Math.max(0, Math.min(1, t / .6, (len - t) / 2.5));
function startMusic() {
  stopMusic(); const m = music(opt[sub]); if (!m || !tl) return;
  actx = actx || new AudioContext(); actx.resume(); const b = actx.createBuffer(2, m[0].length, RATE); b.copyToChannel(m[0], 0); b.copyToChannel(m[1], 1);
  const s = actx.createBufferSource(), g = actx.createGain(), n = actx.currentTime, end = n + tl.len - T; s.buffer = b; s.loop = true; s.connect(g).connect(actx.destination);
  g.gain.setValueAtTime(volume(T, tl.len), n); if (tl.len - T > 2.6) { g.gain.linearRampToValueAtTime(1, n + .6); g.gain.setValueAtTime(1, end - 2.5); } g.gain.linearRampToValueAtTime(0, end); s.start(0, T % (m[0].length / RATE)); musicNode = s;
}
function stopMusic() { if (musicNode) { try { musicNode.stop(); } catch (e) {} musicNode = null; } }

// ---------- the video maker screen ----------
const chips = (name, list, val) => `<div class="chips" role="radiogroup">${list.map(([v, l]) => `<button role="radio" data-${name}="${v}" aria-checked="${v === val}">${l}</button>`).join('')}</div>`;
function openVideo() {
  const o = opt[sub], now = JSON.stringify([sub, o.shape, o.len, photos, trip]);
  if (!photos.length) { stopPlay(); tl = null; tlSig = ''; $('hVideo').innerHTML = emptyBox(); return; }
  if (exporting || now === tlSig) return;
  stopPlay(); tlSig = now; tl = buildTimeline(sub, o); T = 0; videoOut = null;
  const story = sub === 'story';
  $('hVideo').innerHTML = `<div class="hmake"><div class="hstage" id="hStage"><canvas id="hCv"></canvas>
    <div class="hctl"><button class="sea" id="hPlay">Play</button><input type="range" id="hSeek" min="0" max="1000" value="0" aria-label="Position"><output id="hTime"></output><button class="ghost" id="hFull">Full screen</button></div></div>
    <div class="hopts"><div><h2>${story ? 'Story video' : 'Slideshow video'}</h2><p>${story ? 'Tells the trip day by day, with your captions and a thank-you to everyone who took photos.' : 'Every photo gets its moment, with music. Good for the TV at a family get-together.'}</p></div>
    <div class="hopt"><span>Length</span>${chips('len', [['60', 'About 1 minute'], ['180', 'About 3 minutes'], ['all', 'Every photo']], o.len)}<p id="hLen">${plural(tl.n, 'photo')}, ${clock(tl.len)} long.${tl.n < photos.length ? ' Favorites (★) go in first.' : ''}</p></div>
    <div class="hopt"><span>Shape</span>${chips('shape', [['tall', 'Tall, for phones'], ['wide', 'Wide, for TV'], ['square', 'Square']], o.shape)}</div>
    <div class="hopt"><span>Music</span>${chips('music', [['sunny', 'Sunny strings'], ['slow', 'Slow sunset'], ['own', ownMusic ? 'Your song' : 'Your own song'], ['none', 'No music']], o.music)}<input type="file" id="hSong" accept="audio/*" hidden></div>
    <div class="hout"><button class="big primary" id="hMake">Make the video</button><div id="hOut"></div></div></div></div>`;
  const cv = $('hCv'); cv.width = tl.W; cv.height = tl.H;
  const redo = () => { tlSig = ''; openVideo(); };
  $('hVideo').querySelectorAll('[data-len]').forEach(b => b.onclick = () => { if (exporting) return; o.len = b.dataset.len; redo(); });
  $('hVideo').querySelectorAll('[data-shape]').forEach(b => b.onclick = () => { if (exporting) return; o.shape = b.dataset.shape; redo(); });
  const setMusic = v => { o.music = v; videoOut = null; $('hOut').innerHTML = ''; $('hVideo').querySelectorAll('[data-music]').forEach(b => b.setAttribute('aria-checked', b.dataset.music === v)); if (playing) startMusic(); };
  $('hVideo').querySelectorAll('[data-music]').forEach(b => b.onclick = () => { if (exporting) return; if (b.dataset.music === 'own') $('hSong').click(); else setMusic(b.dataset.music); });
  $('hSong').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { ownMusic = await readMusic(f); setMusic('own'); toast('Using ' + f.name); } catch (er) { toast("Couldn't open that song. Try an MP3 or M4A file."); } };
  $('hPlay').onclick = () => playing ? stopPlay() : play();
  cv.onclick = () => $('hPlay').click();
  $('hSeek').oninput = e => { if (exporting) return; T = e.target.value / 1000 * tl.len; paint(); if (playing) startMusic(); };
  $('hFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('hStage').requestFullscreen ? $('hStage').requestFullscreen().catch(() => {}) : toast('Full screen is not available here. Make the video and open it instead.');
  $('hMake').onclick = makeVideo; T = 2; paint();
}
function hud() { if (!$('hSeek')) return; $('hSeek').value = T / tl.len * 1000; $('hTime').textContent = clock(T) + ' / ' + clock(tl.len); }
async function paint() { const L = tl, t = T; if (!L) return; hud(); await fonts(); await Promise.all(need(L, sceneAt(L, t)).map(e => e.wait)); if (tl === L && T === t && !playing && !exporting && $('hCv')) drawAt($('hCv').getContext('2d'), L, t); }
function play() { if (exporting) return; if (T >= tl.len - .1 || T === 2) T = 0; playing = true; $('hPlay').textContent = 'Pause'; last = 0; startMusic(); raf = requestAnimationFrame(tick); }
function stopPlay() { playing = false; cancelAnimationFrame(raf); stopMusic(); if ($('hPlay')) $('hPlay').textContent = 'Play'; }
let waited = false;
function tick(now) {
  if (!playing) return; const i = sceneAt(tl, T), ready = need(tl, i).every(e => e.ready);
  if (ready) { if (waited) { waited = false; startMusic(); } if (last) T += Math.min(.1, (now - last) / 1000); ahead(tl, i); if (T >= tl.len) { T = tl.len; stopPlay(); hud(); return; } drawAt($('hCv').getContext('2d'), tl, T); hud(); }
  else if (!waited) { waited = true; stopMusic(); }
  last = now; raf = requestAnimationFrame(tick);
}

// ---------- making the video file ----------
async function makeVideo() {
  if (exporting) { exporting.stop = true; return; }
  stopPlay(); const L = tl, o = {...opt[sub]}, job = exporting = {stop: false}, cv = $('hCv'), x = cv.getContext('2d', {alpha: false}), name = (sub === 'story' ? 'hawaii-story' : 'hawaii-slideshow');
  const say = (t, k) => { $('hOut').innerHTML = `<div class="hprog"><span role="status">${t}</span><div class="hbar"><i style="width:${k * 100}%"></i></div></div>`; };
  $('hMake').textContent = 'Cancel'; say('Getting ready…', 0); let lock = null; try { lock = await navigator.wakeLock.request('screen'); } catch (e) {}
  try {
    await fonts(); const m = music(o), res = typeof VideoEncoder === 'function' ? await encodeMp4(L, m, x, job, say) : await recordLive(L, m, cv, x, job, say);
    if (job.stop) $('hOut').textContent = ''; else videoReady(res, name);
  } catch (e) { console.error(e); $('hOut').innerHTML = `<p>The video didn't finish. Try "About 1 minute", or use Chrome or Edge on a computer.</p>`; }
  try { lock && lock.release(); } catch (e) {}
  exporting = null; if ($('hMake')) $('hMake').textContent = 'Make the video'; T = 2; paint(); if (visible()) refresh();
}
function videoReady({blob, ext, silent}, name) {
  const f = new File([blob], name + '.' + ext, {type: blob.type}); videoOut = f;
  $('hOut').innerHTML = `<div class="hopt"><span role="status">Your video is ready (${Math.max(1, Math.round(blob.size / 1e6))} MB)</span>${silent ? "<p>This browser couldn't add the music. Chrome or Edge on a computer can.</p>" : ''}<div class="row"><button class="secondary" id="hDl">Download video</button><button class="ghost" id="hSh" ${canShare(f) ? '' : 'hidden'}>Share…</button></div></div>`;
  $('hDl').onclick = () => saveBlob(f, f.name); $('hSh').onclick = () => share(f);
}
const pause = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const drain = enc => new Promise(r => { const t = setTimeout(r, 100); enc.addEventListener('dequeue', () => { clearTimeout(t); r(); }, {once: true}); });

async function encodeMp4(L, m, x, job, say) {
  const FPS = 30, frames = Math.floor(L.len * FPS); let cfg = null;
  for (const [k, codecs] of [[1, ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']], [2 / 3, ['avc1.64001f', 'avc1.4d001f', 'avc1.42e01f']]]) for (const codec of codecs) { if (cfg) break;
    const c = {codec, width: Math.round(L.W * k / 2) * 2, height: Math.round(L.H * k / 2) * 2, bitrate: Math.round((L.len > 300 ? 5e6 : 7e6) * k), framerate: FPS};
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) cfg = c; } catch (e) {} }
  if (!cfg) return recordLive(L, m, $('hCv'), x, job, say);
  let err = null; const V = {w: cfg.width, h: cfg.height, fps: FPS, desc: null, s: []}, A = {rate: RATE, desc: null, s: []};
  const keepChunk = K => (c, meta) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); K.s.push({d, key: c.type === 'key'}); const q = meta && meta.decoderConfig && meta.decoderConfig.description; if (q && !K.desc) K.desc = ArrayBuffer.isView(q) ? new Uint8Array(q.buffer, q.byteOffset, q.byteLength).slice() : new Uint8Array(q).slice(); };
  const ve = new VideoEncoder({output: keepChunk(V), error: e => { err = e; }}); ve.configure(cfg);
  const small = cfg.width === L.W ? null : mk(cfg.width, cfg.height), from = performance.now();
  try {
    for (let f = 0; f < frames; f++) {
      if (job.stop) return null; if (err) throw err;
      const t = f / FPS, i = sceneAt(L, t); await Promise.all(need(L, i).map(e => e.wait)); ahead(L, i); drawAt(x, L, t);
      if (small) small.getContext('2d').drawImage(x.canvas, 0, 0, small.width, small.height);
      const fr = new VideoFrame(small || x.canvas, {timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS)}); ve.encode(fr, {keyFrame: f % (FPS * 2) === 0}); fr.close();
      while (ve.encodeQueueSize > 6 && !err) await drain(ve);
      if (f % 10 === 0) { const el = (performance.now() - from) / 1000, left = el / (f + 1) * (frames - f); say(`Making the video… ${Math.round(f / frames * 100)}%${f > 60 ? ', about ' + (left < 60 ? Math.ceil(left) + ' seconds' : Math.ceil(left / 60) + ' minutes') + ' left' : ''}. Keep this page open.`, f / frames); T = t; hud(); await pause(); }
    }
    await ve.flush(); if (err) throw err;
  } finally { if (ve.state !== 'closed') ve.close(); }
  let silent = false;
  if (m) { say('Adding the music…', 1); const ac = {codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 160000};
    try {
      if (typeof AudioEncoder !== 'function' || !(await AudioEncoder.isConfigSupported(ac)).supported) throw new Error('no AAC');
      const ae = new AudioEncoder({output: keepChunk(A), error: e => { err = e; }}); ae.configure(ac); const total = Math.round(L.len * RATE), n = 1024 * 20, ML = m[0].length;
      for (let p = 0; p < total; p += n) { if (err) throw err; const len = Math.min(n, total - p), b = new Float32Array(len * 2);
        for (let i = 0; i < len; i++) { const g = volume((p + i) / RATE, L.len), q = (p + i) % ML; b[i] = m[0][q] * g; b[len + i] = m[1][q] * g; }
        const ad = new AudioData({format: 'f32-planar', sampleRate: RATE, numberOfFrames: len, numberOfChannels: 2, timestamp: Math.round(p / RATE * 1e6), data: b}); ae.encode(ad); ad.close(); if (ae.encodeQueueSize > 20) await drain(ae); }
      await ae.flush(); ae.close(); if (err || !A.desc) throw err || new Error('no audio setup');
    } catch (e) { console.warn('music left out', e); silent = true; A.s = []; } }
  return {blob: mp4(V, A.s.length ? A : null), ext: 'mp4', silent};
}
// older browsers: play it through once and record it, which takes as long as the video itself
async function recordLive(L, m, cv, x, job, say) {
  if (!cv.captureStream || typeof MediaRecorder !== 'function') throw new Error('no recorder');
  const st = cv.captureStream(30); let src = null;
  if (m) { actx = actx || new AudioContext(); await actx.resume(); const b = actx.createBuffer(2, m[0].length, RATE); b.copyToChannel(m[0], 0); b.copyToChannel(m[1], 1); src = actx.createBufferSource(); src.buffer = b; src.loop = true;
    const g = actx.createGain(), d = actx.createMediaStreamDestination(), n = actx.currentTime; g.gain.setValueAtTime(1, n + L.len - 2.5); g.gain.linearRampToValueAtTime(0, n + L.len); src.connect(g).connect(d); st.addTrack(d.stream.getAudioTracks()[0]); }
  const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)), rec = new MediaRecorder(st, {mimeType: type, videoBitsPerSecond: 7e6}), parts = []; rec.ondataavailable = e => parts.push(e.data);
  const done = new Promise(r => { rec.onstop = r; }); await Promise.all(need(L, 0).map(e => e.wait)); rec.start(1000); if (src) src.start(); const s0 = performance.now();
  for (let t = 0; t < L.len && !job.stop; t = (performance.now() - s0) / 1000) { const i = sceneAt(L, t); ahead(L, i); drawAt(x, L, t); T = t; hud(); say(`Recording the video… ${clock(L.len - t)} left. Keep this page open and in front.`, t / L.len); await new Promise(requestAnimationFrame); }
  rec.stop(); if (src) src.stop(); await done; const clean = type.split(';')[0]; return {blob: new Blob(parts, {type: clean}), ext: clean === 'video/mp4' ? 'mp4' : 'webm'};
}
// a small MP4 writer: one H.264 track, one AAC track, index at the front so it plays while downloading
function mp4(V, A) {
  const join = l => { const o = new Uint8Array(l.reduce((a, b) => a + b.length, 0)); let p = 0; l.forEach(b => { o.set(b, p); p += b.length; }); return o; };
  const n = (v, b) => Uint8Array.from({length: b}, (_, i) => Math.floor(v / 2 ** (8 * (b - 1 - i))) & 255), u4 = v => n(v, 4), u2 = v => n(v, 2), z = c => new Uint8Array(c), tx = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const box = (t, ...p) => { const b = join(p); return join([u4(b.length + 8), tx(t), b]); }, full = (t, v, f, ...p) => box(t, u4(v * 2 ** 24 + f), ...p), list = a => join([u4(a.length), ...a.map(u4)]);
  const MX = join([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u4)), MS = 1000;
  const tracks = [{k: 'v', s: V.s, ts: V.fps * 1000, dt: 1000}]; if (A) tracks.push({k: 'a', s: A.s, ts: A.rate, dt: 1024});
  // chunks of about a second, video then music, so players can stream it
  const seq = []; tracks.forEach(t => { t.per = Math.round(t.ts / t.dt); t.ch = []; for (let i = 0; i < t.s.length; i += t.per) t.ch.push({s: t.s.slice(i, i + t.per)}); });
  for (let i = 0; i < Math.max(...tracks.map(t => t.ch.length)); i++) tracks.forEach(t => t.ch[i] && seq.push(t.ch[i]));
  const len = t => t.s.length * t.dt / t.ts, dur = Math.round(Math.max(...tracks.map(len)) * MS);
  const entry = t => { if (t.k === 'v') return box('avc1', z(6), u2(1), z(16), u2(V.w), u2(V.h), u4(0x480000), u4(0x480000), u4(0), u2(1), z(32), u2(24), u2(0xffff), box('avcC', V.desc));
    const d5 = join([[5, A.desc.length], A.desc]), d4 = join([[4, 13 + d5.length, 0x40, 0x15, 0, 0, 0], u4(192000), u4(160000), d5]), d3 = join([[3, 3 + d4.length + 3, 0, 1, 0], d4, [6, 1, 2]]);
    return box('mp4a', z(6), u2(1), z(8), u2(2), u2(16), z(4), u4(A.rate * 65536), full('esds', 0, 0, d3)); };
  const moov = () => box('moov', full('mvhd', 0, 0, u4(0), u4(0), u4(MS), u4(dur), u4(0x10000), u2(0x100), z(10), MX, z(24), u4(tracks.length + 1)), ...tracks.map((t, i) => { const v = t.k === 'v', d = t.s.length * t.dt, lastN = t.ch.at(-1).s.length;
    const sc = [[1, t.per]]; if (t.ch.length > 1 && lastN !== t.per) sc.push([t.ch.length, lastN]); if (t.ch.length === 1) sc[0][1] = lastN;
    return box('trak', full('tkhd', 0, 3, u4(0), u4(0), u4(i + 1), u4(0), u4(Math.round(len(t) * MS)), z(8), u2(0), u2(0), u2(v ? 0 : 0x100), u2(0), MX, u4(v ? V.w * 65536 : 0), u4(v ? V.h * 65536 : 0)),
      box('mdia', full('mdhd', 0, 0, u4(0), u4(0), u4(t.ts), u4(d), u2(0x55c4), u2(0)), full('hdlr', 0, 0, u4(0), tx(v ? 'vide' : 'soun'), z(12), tx(v ? 'Video\0' : 'Sound\0')),
        box('minf', v ? full('vmhd', 0, 1, z(8)) : full('smhd', 0, 0, z(4)), box('dinf', full('dref', 0, 0, u4(1), full('url ', 0, 1))),
          box('stbl', full('stsd', 0, 0, u4(1), entry(t)), full('stts', 0, 0, u4(1), u4(t.s.length), u4(t.dt)), ...(v ? [full('stss', 0, 0, list(t.s.flatMap((s, j) => s.key ? [j + 1] : [])))] : []),
            full('stsc', 0, 0, u4(sc.length), ...sc.flatMap(([a, b]) => [u4(a), u4(b), u4(1)])), full('stsz', 0, 0, u4(0), list(t.s.map(s => s.d.length))), full('stco', 0, 0, list(t.ch.map(c => c.o || 0))))))); }));
  const ftyp = box('ftyp', tx('isom'), u4(512), tx('isomiso2avc1mp41')); let o = ftyp.length + moov().length + 8; const start = o;
  seq.forEach(c => { c.o = o; c.s.forEach(s => { o += s.d.length; }); });
  return new Blob([ftyp, moov(), u4(o - start + 8), tx('mdat'), ...seq.flatMap(c => c.s.map(s => s.d))], {type: 'video/mp4'});
}

// ---------- the printable collage: 8.5 x 11 inches at 300 dots per inch ----------
const BGS = {ocean: ['#0b7285', '#ffffff'], sunset: ['#f2784b', '#ffffff'], sand: ['#f0e2c8', '#3b2a1c'], leaf: ['#2f6b4f', '#ffffff'], white: ['#ffffff', '#1d1a24'], night: ['#14213d', '#ffffff']};
// this person's collage choices, remembered on their device. adj = how each photo sits in its frame, kept per style and paper direction
const co = {style: 'postcard', land: false, bg: 'ocean', n: 12, seed: 1, picks: null, own: false, adj: {}}, CO_KEY = 'familyCollage.hawaii';
try {
  const v = JSON.parse(localStorage.getItem(CO_KEY) || 'null');
  if (v) { if (['postcard', 'prints', 'grid'].includes(v.style)) co.style = v.style; co.land = v.land === true; if (Object.hasOwn(BGS, v.bg)) co.bg = v.bg; if (v.seed > 0) co.seed = Math.floor(v.seed); if ([9, 12, 16, 20].includes(v.n)) co.n = v.n;
    if (Array.isArray(v.picks)) { co.picks = v.picks.map(String); co.own = true; }
    for (const [k, a] of Object.entries(v.adj || {})) if (a && ['x', 'y', 'z', 'r'].every(q => Number.isFinite(a[q]))) co.adj[k] = {x: a.x, y: a.y, z: a.z, r: a.r}; }
} catch (e) {}
const saveCo = () => { try { localStorage.setItem(CO_KEY, JSON.stringify({...co, picks: co.own ? co.picks : null})); } catch (e) {} };
// paint a photo into a frame centred on 0,0. With no adjustment it is centred, leaning up a little to keep heads in
const lean = (im, w, h, f) => { const sh = Math.min(im.height, h / Math.max(w / im.width, h / im.height)); return {x: .5, y: ((im.height - sh) * f + sh / 2) / im.height, z: 1, r: 0}; };
function framed(x, im, w, h, a) { const q = fitPlace(im.width, im.height, w, h, a); x.save(); x.beginPath(); x.rect(-w / 2, -h / 2, w, h); x.clip(); x.rotate(q.t); x.scale(q.k, q.k); x.drawImage(im, -q.cx, -q.cy); x.restore(); }
function coPicks() { if (co.picks) co.picks = co.picks.filter(id => photos.some(p => p.id === id)); if (!co.picks || !co.picks.length) co.picks = pick(co.n).map(p => p.id); return co.picks.map(id => photos.find(p => p.id === id)); }
// fill a box edge to edge with rows of photos, cropping as little as possible
function rowsFill(ps, w, h, gap) {
  let best = null;
  for (let r = 1; r <= ps.length; r++) { const tot = ps.reduce((a, p) => a + p.w / p.h, 0), R = Array.from({length: r}, () => []); let s = 0; ps.forEach(p => { const a = p.w / p.h; R[Math.min(r - 1, Math.floor((s + a / 2) / tot * r))].push(p); s += a; });
    if (R.some(q => !q.length)) continue; const hs = R.map(q => (w - gap * (q.length - 1)) / q.reduce((a, p) => a + p.w / p.h, 0)), k = (h - gap * (r - 1)) / hs.reduce((a, b) => a + b, 0), c = Math.abs(Math.log(k)); if (!best || c < best.c) best = {c, k, R, hs}; }
  const out = []; let y = 0; best.R.forEach((q, i) => { const rh = best.hs[i] * best.k, sum = q.reduce((a, p) => a + p.w / p.h, 0), iw = w - gap * (q.length - 1); let x = 0; q.forEach(p => { const pw = iw * (p.w / p.h) / sum; out.push({p, x, y, w: pw, h: rh}); x += pw + gap; }); y += rh + gap; });
  return out;
}
async function drawCollage(px, thumbs, spots = []) { // px = pixels per inch; spots collects where each photo landed
  await fonts(); const IW = co.land ? 11 : 8.5, IH = co.land ? 8.5 : 11, c = mk(IW * px, IH * px), x = c.getContext('2d'); x.scale(px, px); x.imageSmoothingQuality = 'high';
  const r = rng(co.seed * 7919), ps = coPicks().map(p => ({p, k: r()})).sort((a, b) => co.seed > 1 ? a.k - b.k : 0).map(o => o.p), [bg, ink] = BGS[co.bg];
  const ims = new Map(); for (let i = 0; i < ps.length; i += 6) await Promise.all(ps.slice(i, i + 6).map(async p => ims.set(p.id, await imgOf(thumbs ? p.thumb : p.url) || await imgOf(p.thumb))));
  if (co.bg === 'sunset') { const g = x.createLinearGradient(0, 0, 0, IH); g.addColorStop(0, '#c2416b'); g.addColorStop(.5, '#f2784b'); g.addColorStop(1, '#ffc26b'); x.fillStyle = g; } else if (co.bg === 'ocean') { const g = x.createLinearGradient(0, 0, 0, IH); g.addColorStop(0, '#0b7285'); g.addColorStop(1, '#0a4157'); x.fillStyle = g; } else x.fillStyle = bg;
  x.fillRect(0, 0, IW, IH); const M = .4, w = IW - 2 * M, cx = IW / 2; x.textAlign = 'center'; x.textBaseline = 'middle';
  const kind = co.style + (co.land ? 'L' : 'P') + ':';
  // rot, cx, cy: where the frame ends up on the page, for tapping on it
  const put = (p, X, Y, W, H, rot = 0, ox = X + W / 2, oy = Y + H / 2) => { const im = ims.get(p.id), key = kind + p.id; spots.push({key, p, cx: ox / IW, cy: oy / IH, w: W / IW, h: H / IH, ar: W / H, rot, lean: .25});
    if (!im) { x.fillStyle = '#9ab'; x.fillRect(X, Y, W, H); return; } x.save(); x.translate(X + W / 2, Y + H / 2); framed(x, im, W, H, co.adj[key] || lean(im, W, H, .25)); x.restore(); };
  const line = (s, y, size, font, a = 1) => { x.save(); x.globalAlpha = a; x.fillStyle = ink; const px2 = 100; x.translate(cx, y); x.scale(1 / px2, 1 / px2); fitText(x, s, (w - .4) * px2, size * px2, font); x.fillText(s, 0, 0); x.restore(); };
  const grid = (list, y, b) => rowsFill(list, w, IH - y - M, b).forEach(q => { x.save(); x.shadowColor = 'rgba(0,0,0,.3)'; x.shadowBlur = .05 * px; x.shadowOffsetY = .02 * px; x.fillStyle = '#fff'; x.fillRect(M + q.x, y + q.y, q.w, q.h); x.restore(); const e = .05; put(q.p, M + q.x + e, y + q.y + e, q.w - 2 * e, q.h - 2 * e); });
  if (co.style === 'postcard') {
    line('Aloha from', .72, .62, '700 #px "Dancing Script"');
    // HAWAII in big letters with a photo inside each one
    const word = [...'HAWAII'], F = 200; x.font = `400 ${F}px "Alfa Slab One"`; const gap = 8, ws = word.map(l => x.measureText(l).width), tw = ws.reduce((a, b) => a + b, 0) + gap * 5, k = (w - .1) / tw, m = (x.textBaseline = 'alphabetic', x.measureText('H')), cap = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; x.textBaseline = 'middle'; let lh = cap * k; const maxH = co.land ? 2.1 : 2.3, sy = lh > maxH ? maxH / lh : 1.12; lh *= sy; const y0 = 1.15; let X = M + .05;
    const inL = ps.length > 8 ? ps.slice(0, 6) : ps, rest = ps.length > 8 ? ps.slice(6) : ps;
    word.forEach((l, i) => { const lw = ws[i] * k, pad = .12, b = mk((lw + 2 * pad) * px, (lh + 2 * pad) * px), y = b.getContext('2d');
      const type = fn => { y.save(); y.scale(px, px); y.translate(pad, pad + lh); y.scale(k, k * sy); y.font = `400 ${F}px "Alfa Slab One"`; y.textBaseline = 'alphabetic'; y.textAlign = 'left'; y[fn](l, 0, -m.actualBoundingBoxDescent); y.restore(); };
      y.fillStyle = '#fff'; type('fillText'); y.globalCompositeOperation = 'source-in'; const lp = inL[i % inL.length], im = ims.get(lp.id), key = kind + 'letter' + i + ':' + lp.id, bw = lw + 2 * pad, bh = lh + 2 * pad; spots.push({key, p: lp, cx: (X + lw / 2) / IW, cy: (y0 + lh / 2) / IH, w: bw / IW, h: bh / IH, ar: bw / bh, rot: 0, lean: .35});
      const mask = mk(b.width, b.height); mask.getContext('2d').drawImage(b, 0, 0); spots.at(-1).mask = mask;
      if (im) { y.save(); y.translate(b.width / 2, b.height / 2); framed(y, im, b.width, b.height, co.adj[key] || lean(im, b.width, b.height, .35)); y.restore(); } y.globalCompositeOperation = 'source-over';
      x.save(); x.font = `400 ${F}px "Alfa Slab One"`; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.lineJoin = 'round'; x.translate(X, y0 + lh); x.scale(k, k * sy); const dy = -m.actualBoundingBoxDescent;
      x.fillStyle = x.strokeStyle = 'rgba(0,0,0,.32)'; x.lineWidth = 9; x.strokeText(l, 5, dy + 6); x.strokeStyle = '#fff'; x.strokeText(l, 0, dy); x.restore();
      x.drawImage(b, X - pad, y0 - pad, lw + 2 * pad, lh + 2 * pad); X += (ws[i] + gap) * k; });
    line(subtitle(), y0 + lh + .4, .3, '600 #px Sora'); grid(rest, y0 + lh + .75, .1);
  } else if (co.style === 'prints') {
    line(title(), .85, .85, '700 #px "Dancing Script"'); line(subtitle(), 1.45, .24, '600 #px Sora', .85);
    const top = 1.75, h = IH - top - .3; let bestC = 1, bs = 0; for (let q = 1; q <= ps.length; q++) { const s = Math.min(w / q, h / Math.ceil(ps.length / q) / 1.16); if (s > bs) { bs = s; bestC = q; } }
    const R = Math.ceil(ps.length / bestC), ch = h / R, S = bs * .98; ps.forEach((p, i) => { const row = Math.floor(i / bestC), inRow = row === R - 1 ? ps.length - row * bestC : bestC, cw = w / inRow, pcx = M + (i % bestC + .5) * cw, pcy = top + (row + .5) * ch, pw = S * .95, phh = S * 1.12, e = pw * .06;
      const fx = pcx + (r() - .5) * .12, fy = pcy + (r() - .5) * .1, ang = (r() - .5) * .16, off = (e - phh * .17) / 2;
      x.save(); x.translate(fx, fy); x.rotate(ang); x.shadowColor = 'rgba(0,0,0,.38)'; x.shadowBlur = .1 * px; x.shadowOffsetY = .04 * px; x.fillStyle = '#fffefb'; x.fillRect(-pw / 2, -phh / 2, pw, phh); x.shadowColor = 'transparent'; put(p, -pw / 2 + e, -phh / 2 + e, pw - 2 * e, phh - e - phh * .17, ang, fx - off * Math.sin(ang), fy + off * Math.cos(ang));
      const cap = p.caption || ''; if (cap) { x.fillStyle = '#2e2a26'; x.translate(0, phh / 2 - phh * .085); x.scale(.01, .01); fitText(x, cap, (pw - 2 * e) * 100, phh * 11, '600 #px Caveat'); x.fillText(cap, 0, 0); } x.restore(); });
  } else { line(title(), .8, .8, '700 #px "Dancing Script"'); line(subtitle(), 1.36, .24, '600 #px Sora', .85); grid(ps, 1.7, .08); }
  if (co.style !== 'postcard') { flower(x, M + .35, .8, .3, .3); flower(x, IW - M - .35, .8, .3, -.2); }
  return c;
}
let coRun = 0, coSig = '';
function openCollage() {
  if (!photos.length) { coSig = ''; $('hCollage').innerHTML = emptyBox(); return; }
  const now = JSON.stringify([photos, trip]); if (now === coSig) return; coSig = now; renderCollage();
}
function renderCollage() {
  const picks = coPicks().map(p => p.id); saveCo(); const scroll = $('hStrip') ? $('hStrip').scrollTop : 0;
  $('hCollage').innerHTML = `<div class="hmake"><div class="hstage"><div class="hpage"><canvas class="paper" id="hCo" role="img" aria-label="Preview of the collage"></canvas><div id="hSpots"></div></div><p class="note" style="margin:0" id="hCoT">Drawing…</p></div>
    <div class="hopts"><div><h2>Printable collage</h2><p>Fits a sheet of letter paper, 8.5 × 11 inches, at full print quality.</p></div>
    <div class="hopt"><span>Style</span>${chips('cs', [['postcard', 'Hawaii postcard'], ['prints', 'Scattered prints'], ['grid', 'Neat grid']], co.style)}</div>
    <div class="hopt"><span>Paper</span>${chips('cl', [['0', 'Upright'], ['1', 'Sideways']], co.land ? '1' : '0')}</div>
    <div class="hopt"><span>Color</span><div class="chips" role="radiogroup">${Object.entries(BGS).map(([k, [c]]) => `<button class="dot" role="radio" data-cb="${k}" aria-checked="${k === co.bg}" aria-label="${k}" style="background:${c}"></button>`).join('')}</div></div>
    <div class="hopt"><span>Photos in it: ${picks.length}</span><p>Tap to add or leave out.</p><div class="hstrip" id="hStrip">${photos.map(p => `<button class="hph" data-cp="${esc(p.id)}" aria-pressed="${picks.includes(p.id)}" aria-label="${esc(p.caption || 'Photo')}"><img src="${esc(p.thumb)}" alt="" loading="lazy"></button>`).join('')}</div>
      <div class="row"><button class="ghost" id="hShuf">Shuffle places</button><button class="ghost" id="hAuto">Pick for me</button></div></div>
    <div class="hout"><button class="big primary" id="hPrint">Print</button><div class="row"><button class="secondary" id="hCoDl">Download image</button><button class="ghost" id="hCoSh" hidden>Share…</button></div></div></div></div>`;
  $('hStrip').scrollTop = scroll; const q = (s, f) => $('hCollage').querySelectorAll(s).forEach(b => b.onclick = () => { f(b.dataset); renderCollage(); });
  q('[data-cs]', d => { co.style = d.cs; }); q('[data-cl]', d => { co.land = d.cl === '1'; }); q('[data-cb]', d => { co.bg = d.cb; });
  q('[data-cp]', d => { const has = co.picks.includes(d.cp); if (has && co.picks.length === 1) return toast('Keep at least one photo.'); if (!has && co.picks.length >= 40) return toast('40 photos is the most that still looks good on one page.'); co.picks = has ? co.picks.filter(i => i !== d.cp) : photos.filter(p => co.picks.includes(p.id) || p.id === d.cp).map(p => p.id); co.own = true; });
  $('hShuf').onclick = () => { co.seed++; renderCollage(); };
  $('hAuto').onclick = () => { const n = [12, 16, 20, 9]; co.n = n[(n.indexOf(co.n) + 1) % n.length]; co.picks = null; co.own = false; co.seed = 1; renderCollage(); };
  const act = fn => async e => { const b = e.currentTarget, was = b.textContent; b.disabled = true; b.textContent = 'Getting it ready…'; try { await fn(await collageFile()); } catch (er) { console.error(er); toast("Couldn't make the image. Try fewer photos."); } b.disabled = false; b.textContent = was; };
  $('hCoDl').onclick = act(f => saveBlob(f, f.name)); $('hPrint').onclick = act(printIt); $('hCoSh').hidden = !canShare(new File([''], 'a.jpg', {type: 'image/jpeg'})); $('hCoSh').onclick = act(share);
  const run_ = ++coRun, spots = []; drawCollage(110, true, spots).then(c => { if (run_ !== coRun || !$('hCo')) return; const v = $('hCo'); v.width = c.width; v.height = c.height; v.getContext('2d').drawImage(c, 0, 0); $('hCoT').textContent = 'Tap a photo to move, zoom or turn it. The printed one is much sharper than this preview.';
    $('hSpots').innerHTML = spots.map((s, i) => `<button data-spot="${i}" aria-label="Adjust ${esc(s.p.caption || 'photo ' + (i + 1))}" style="left:${s.cx * 100}%;top:${s.cy * 100}%;width:${s.w * 100}%;height:${s.h * 100}%;transform:translate(-50%,-50%) rotate(${s.rot}rad)"></button>`).join('');
    $('hSpots').onclick = e => { const b = e.target.closest('[data-spot]'); if (b) openFit(spots[b.dataset.spot]); }; });
}

// ---------- move, zoom and turn one photo inside its frame (same gestures as the family collage) ----------
document.body.insertAdjacentHTML('beforeend', `<div class="modal" id="hfDlg" role="dialog" aria-modal="true" aria-labelledby="hfT"><div class="psheet">
  <div class="hfbox"><canvas id="hfCv"></canvas></div>
  <div class="pbody"><h2 id="hfT">Fit this photo</h2><p class="adjhint" style="text-align:left">Drag to move. Pinch with two fingers, or scroll, to zoom.</p>
    <label class="slide"><span>Zoom</span><input type="range" id="hfZ" min="1" max="4" step="0.01" aria-label="Zoom"></label>
    <label class="slide"><span>Turn</span><input type="range" id="hfR" min="-180" max="180" step="1" aria-label="Turn"></label>
    <div class="row"><button class="ghost" id="hfTurn">↻ Turn 90°</button><button class="ghost" id="hfReset">Reset</button></div>
    <button class="big sea" id="hfDone">Done</button></div></div></div>`);
let fit = null; const fps = new Map(); let grab = null;
const cap01 = (v, a, b) => Math.min(b, Math.max(a, v));
async function openFit(s) {
  const f = fit = {s, im: null, a: null, was: JSON.stringify(co.adj[s.key] || null), w: 0, h: 0}; $('hfDlg').classList.add('open'); $('hfDone').focus();
  const im = await imgOf(s.p.url) || await imgOf(s.p.thumb); if (fit !== f) return; if (!im) { closeFit(); return toast("Couldn't open that photo. Try again."); }
  f.im = im; const phone = innerWidth <= 640, maxW = Math.min(phone ? innerWidth - 40 : 460, 460), maxH = innerHeight * (phone ? .42 : .66); f.w = Math.min(maxW, maxH * s.ar); f.h = f.w / s.ar;
  const cv = $('hfCv'), d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(f.w * d); cv.height = Math.round(f.h * d); cv.style.width = f.w + 'px'; cv.style.height = f.h + 'px';
  setFit(co.adj[s.key] || lean(im, s.ar, 1, s.lean));
}
function setFit(a) {
  if (!fit || !fit.im) return; const r = ((a.r + 180) % 360 + 360) % 360 - 180; a = {x: cap01(a.x, 0, 1), y: cap01(a.y, 0, 1), z: cap01(a.z, 1, 4), r: r === -180 ? 180 : r};
  const q = fitPlace(fit.im.width, fit.im.height, fit.w, fit.h, a); a.x = q.cx / fit.im.width; a.y = q.cy / fit.im.height; fit.a = a; $('hfZ').value = a.z; $('hfR').value = a.r;
  const cv = $('hfCv'), x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); x.save(); x.translate(cv.width / 2, cv.height / 2); framed(x, fit.im, cv.width, cv.height, a); x.restore();
  if (fit.s.mask) { const m = mk(cv.width, cv.height), y = m.getContext('2d'); y.fillStyle = 'rgba(11,114,133,.82)'; y.fillRect(0, 0, m.width, m.height); y.globalCompositeOperation = 'destination-out'; y.drawImage(fit.s.mask, 0, 0, m.width, m.height); x.drawImage(m, 0, 0); } // outside the letter is dimmed
}
function closeFit() {
  if (!fit) return; const f = fit; fit = null; fps.clear(); grab = null; $('hfDlg').classList.remove('open'); if (!f.im || !f.touched) return;
  if (f.reset) delete co.adj[f.s.key]; else co.adj[f.s.key] = f.a; saveCo(); if (JSON.stringify(co.adj[f.s.key] || null) !== f.was) { renderCollage(); toast('Photo position saved'); }
}
const change = a => { if (!fit || !fit.im) return; fit.touched = true; fit.reset = false; setFit(a); };
const hold = () => { grab = fit && fit.a ? {a: {...fit.a}, p: [...fps.values()].map(o => ({...o}))} : null; };
{
  const cv = $('hfCv'), snap = (r, by) => { const n = Math.round(r / 90) * 90; return Math.abs(r - n) < by ? n : r; };
  cv.onpointerdown = e => { if (!fit || !fit.im) return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (er) {} fps.set(e.pointerId, {x: e.clientX, y: e.clientY}); hold(); };
  cv.onpointermove = e => { if (!fps.has(e.pointerId) || !grab || !fit) return; fps.set(e.pointerId, {x: e.clientX, y: e.clientY}); const P = [...fps.values()], G = grab.p, W = fit.im.width, H = fit.im.height;
    if (P.length === 1) { const dx = P[0].x - G[0].x, dy = P[0].y - G[0].y, q = fitPlace(W, H, fit.w, fit.h, grab.a), c = Math.cos(q.t), s = Math.sin(q.t); change({...grab.a, x: (q.cx - (dx * c + dy * s) / q.k) / W, y: (q.cy - (-dx * s + dy * c) / q.k) / H}); }
    else if (G.length > 1) { const d = (a, b) => Math.hypot(b.x - a.x, b.y - a.y), an = (a, b) => Math.atan2(b.y - a.y, b.x - a.x); change({...grab.a, z: grab.a.z * d(P[0], P[1]) / Math.max(1, d(G[0], G[1])), r: snap(grab.a.r + (an(P[0], P[1]) - an(G[0], G[1])) * 180 / Math.PI, 4)}); } };
  cv.onpointerup = cv.onpointercancel = e => { fps.delete(e.pointerId); hold(); };
  cv.addEventListener('wheel', e => { if (!fit || !fit.a) return; e.preventDefault(); change({...fit.a, z: fit.a.z * Math.exp(-e.deltaY / 400)}); }, {passive: false});
  $('hfZ').oninput = e => fit && fit.a && change({...fit.a, z: +e.target.value});
  $('hfR').oninput = e => fit && fit.a && change({...fit.a, r: snap(+e.target.value, 3)});
  $('hfTurn').onclick = () => fit && fit.a && change({...fit.a, r: Math.round((fit.a.r + 90) / 90) * 90});
  $('hfReset').onclick = () => { if (!fit || !fit.im) return; change(lean(fit.im, fit.s.ar, 1, fit.s.lean)); fit.reset = true; };
  $('hfDone').onclick = closeFit; $('hfDlg').onclick = e => { if (e.target.id === 'hfDlg') closeFit(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeFit(); });
}
async function collageFile() {
  const c = await drawCollage(300, false), b = await new Promise(r => c.toBlob(r, 'image/jpeg', .93)), d = new Uint8Array(await b.arrayBuffer());
  if (d[6] === 0x4a && d[7] === 0x46) { d[13] = 1; d[14] = d[16] = 1; d[15] = d[17] = 44; } // mark it 300 dots per inch, so it opens at 8.5 x 11
  return new File([d], 'hawaii-collage-8.5x11.jpg', {type: 'image/jpeg'});
}
async function printIt(f) {
  const st = document.createElement('style'), im = $('printImg'), was = im.src, u = URL.createObjectURL(f);
  st.textContent = `@page{size:letter ${co.land ? 'landscape' : 'portrait'};margin:0}@media print{html,body{background:#fff}#printArea img{display:block;width:100vw!important;height:auto;max-height:100vh;object-fit:contain}}`; document.head.append(st);
  im.src = u; await im.decode().catch(() => {}); addEventListener('afterprint', () => { st.remove(); if (was) im.src = was; else im.removeAttribute('src'); URL.revokeObjectURL(u); }, {once: true}); window.print();
}

// ---------- the scrapbook: the whole trip as one page, day by day ----------
// Words are either typed by the family or drafted by Claude (the *_auto flags); an edit here always wins.
const drafts = new Map(); // typed but not saved yet: 'cap:<id>', 'title:<day>', 'body:<day>' -> text
const LIMIT = {cap: 120, title: 80, body: 2000};
let scrapHtml = '', scrapLate = false;
const row = k => story.get(k) || {};
const words = k => { if (drafts.has(k)) return drafts.get(k); const i = k.indexOf(':'), t = k.slice(0, i), id = k.slice(i + 1); return (t === 'cap' ? (photos.find(p => p.id === id) || {}).caption : row(id)[t]) || ''; };
const hhmm = p => at(p).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
const partOf = p => { const h = +p.taken.slice(11, 13); return h < 5 ? 'Late night' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 17 ? 'Afternoon' : h < 20 ? 'Evening' : 'Night'; };
const list = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0] || '';
const people = d => [...new Set(d.map(p => p.by_name).filter(Boolean))];
const facts = d => `${plural(d.length, 'photo')}${d.length > 1 && hhmm(d[0]) !== hhmm(d.at(-1)) ? ` from ${hhmm(d[0])} to ${hhmm(d.at(-1))}` : ` at ${hhmm(d[0])}`}${people(d).length ? ', by ' + list(people(d)) : ''}.`;
const edit = (tag, k, cls, hint, label) => `<${tag} class="${cls}" contenteditable="plaintext-only" role="textbox" ${k.startsWith('body') ? 'aria-multiline="true" ' : ''}data-k="${esc(k)}" data-hint="${esc(hint)}" aria-label="${esc(label)}">${esc(words(k))}</${tag}>`;

// Hawaii drawings, used for the banner, the corners and the sample pictures
const PALM = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${c}"><path d="M-7 0C-2-70 4-120 26-178l9 4C18-118 12-66 9 0Z"/><path d="M30-176c-34-30-74-26-98 8 32-14 62-14 98-8ZM30-176c-52-6-80 26-80 66 18-34 42-54 80-66ZM30-176c-10-42-46-60-84-48 34 6 60 20 84 48ZM30-176c12-40 50-54 86-38-34 4-62 14-86 38ZM30-176c46-18 84 4 96 42-26-24-54-38-96-42ZM30-176c36 10 50 42 40 76-6-32-16-56-40-76Z"/></g>`;
const BLOOM = (x, y, r, a = 0) => `<g transform="translate(${x} ${y}) rotate(${a}) scale(${r / 50})">${[0, 72, 144, 216, 288].map(d => `<path transform="rotate(${d})" d="M0 0C-31-17-22-54 3-50 25-42 19-15 0 0Z" fill="#fff" stroke="#f3dfb4" stroke-width="1.5"/><path transform="rotate(${d})" d="M0 0C-15-9-11-27 1-26 12-22 9-8 0 0Z" fill="#ffc145"/>`).join('')}</g>`;
const LEAF = c => `<svg viewBox="0 0 200 200" aria-hidden="true"><path fill="${c}" d="M188 12C120 6 52 26 26 78c22-4 36 0 44 8-20-2-40 6-50 24 20-4 36 0 46 10-16 0-28 8-34 24 18-6 32-4 42 4-8 6-12 14-12 26 58-6 116-66 126-162Z"/><path d="M186 14C132 52 86 100 34 186" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="4"/></svg>`;
const SEA = (y, a, b) => `<path d="M0 ${y}H600V450H0Z" fill="${a}"/><path d="M0 ${y + 34}q38-14 75 0t75 0 75 0 75 0 75 0 75 0 75 0 75 0V450H0Z" fill="${b}"/>`;
const SCENES = {
  beach: `<path fill="#8fdcf0" d="M0 0h600v450H0z"/><circle cx="470" cy="86" r="42" fill="#fff3b8"/><path d="M0 210 120 130l70 46 90-70 130 104Z" fill="#4d9a78"/>${SEA(210, '#1fa3bd', '#46c3cf')}<path d="M0 350q160-52 330-10t270-20v130H0Z" fill="#ffe2a6"/>${PALM(110, 400, 1.5, '#2b5b46')}<path d="M400 372h120l-14 14h-92Z" fill="#ef5b4c"/><path d="M460 372V300q60 8 74 46-36-16-74-10Z" fill="#fff"/>`,
  sunset: `<linearGradient id="g" x2="0" y2="1"><stop stop-color="#5a3b86"/><stop offset=".45" stop-color="#f0637a"/><stop offset=".68" stop-color="#ffb35c"/></linearGradient><path fill="url(#g)" d="M0 0h600v450H0z"/><circle cx="300" cy="272" r="66" fill="#fff0bd"/>${SEA(272, '#b8536b', '#6d3c6e')}<path d="M250 300h100M266 322h68M280 344h40" stroke="#ffe0a0" stroke-width="7" stroke-linecap="round"/>${PALM(500, 450, 1.7, '#2c1a3d')}${PALM(70, 460, 1.25, '#2c1a3d')}`,
  falls: `<path fill="#bfe9e6" d="M0 0h600v450H0z"/><path d="M0 120 130 40l90 70 90-90 120 96 170-60v394H0Z" fill="#2f7d5a"/><path d="M0 240 150 150l100 60v240H0ZM600 220 440 140l-90 70v240h250Z" fill="#1f6247"/><path d="M262 100h74l12 270H250Z" fill="#f4feff"/><path d="M284 104l-8 262M312 104l10 262" stroke="#a9dfe8" stroke-width="7"/><ellipse cx="300" cy="392" rx="190" ry="44" fill="#4cc0c8"/><ellipse cx="300" cy="376" rx="76" ry="16" fill="#fff" opacity=".8"/>${BLOOM(92, 388, 38, 12)}${BLOOM(520, 400, 32, 40)}`,
  ice: `<path fill="#ffd9c7" d="M0 0h600v450H0z"/><path d="M0 330h600v120H0z" fill="#f59f7c"/><path d="M214 232h172l-62 178h-48Z" fill="#fff"/><path d="M228 272h144l-10 28H238Z" fill="#19a0b5"/><path d="M204 232c-8-110 60-150 96-150s104 40 96 150Z" fill="#ffd23f"/><path d="M204 232c-6-84 30-130 66-144 2 46-6 100-14 144Z" fill="#ef4e63"/><path d="M396 232c6-84-30-130-66-144-2 46 6 100 14 144Z" fill="#36a9e0"/><path d="M352 96 420 20l12 10-66 82Z" fill="#7a4b9a"/>${BLOOM(478, 350, 40, 20)}`,
  turtle: `<linearGradient id="g" x2="0" y2="1"><stop stop-color="#4fd0dc"/><stop offset="1" stop-color="#0b5f84"/></linearGradient><path fill="url(#g)" d="M0 0h600v450H0z"/><path d="M90 0 40 450h110L190 0ZM330 0l-20 450h90L390 0Z" fill="#fff" opacity=".1"/><g transform="rotate(-14 300 220)"><path d="M220 170c-60-60-110-60-130-30 40 6 70 30 96 74ZM392 176c40-54 84-60 108-34-36 6-62 26-84 62ZM214 268c-40 20-56 50-44 74 26-12 44-30 66-52ZM380 270c36 16 52 42 44 66-26-10-42-26-62-48Z" fill="#6fae62"/><ellipse cx="300" cy="220" rx="116" ry="84" fill="#7a5a34"/><path d="m300 160 44 26v50l-44 28-44-28v-50Z" fill="#b48a4e"/><path d="M256 186l-50-10M344 186l50-10M256 236l-46 18M344 236l46 18M300 160v-24M300 264v38" stroke="#b48a4e" stroke-width="7"/><ellipse cx="442" cy="220" rx="36" ry="26" fill="#6fae62"/><circle cx="456" cy="212" r="5" fill="#14303a"/></g><path d="M0 450c20-70 40-60 50 0 14-90 40-80 46 0ZM500 450c10-80 34-90 44 0 12-60 36-60 56-30v30Z" fill="#ef7a6a"/>`,
  crater: `<path fill="#ffe7b8" d="M0 0h600v450H0z"/><circle cx="130" cy="96" r="44" fill="#ff9f56"/><path d="M60 300 220 168l60 22 60-40 70 30 150 120Z" fill="#8c6a4f"/><path d="m220 168 60 22-40 110H120ZM410 180l150 120H400Z" fill="#6f523d"/><path d="M0 300q120-30 240-8t360-6v60H0Z" fill="#3f8f62"/>${SEA(330, '#1b93ad', '#3fbcc9')}<g transform="rotate(8 470 330)"><path d="M452 420c-22-90-10-160 18-200 28 40 40 110 18 200Z" fill="#fff"/><path d="M470 226v190" stroke="#ef4e63" stroke-width="9"/></g>`,
};
const pic = n => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450" width="600" height="450">${SCENES[n]}</svg>`);
const SAMPLES = [
  [['beach', '10:20 AM', 'First look at the water'], ['ice', '3:15 PM', 'Rainbow shave ice'], ['sunset', '6:05 PM', 'Sunset on day one']],
  [['turtle', '9:30 AM', 'A turtle says hello'], ['beach', '11:45 AM', 'Toes in the sand']],
  [['falls', '10:10 AM', 'The walk was worth it'], ['ice', '2:40 PM', 'Something cold after the hike'], ['sunset', '6:10 PM', 'Golden hour']],
  [['crater', '7:50 AM', 'Early climb'], ['turtle', '1:20 PM', 'Snorkel stop']],
  [['ice', '12:30 PM', 'One of every color'], ['beach', '3:00 PM', 'Beach day, again'], ['crater', '4:45 PM', 'Boards ready']],
  [['falls', '9:15 AM', 'Goodbye, green hills'], ['beach', '11:30 AM', 'One last swim']],
];
const banner = () => `<svg class="sbsky" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="sbg" x2="0" y2="1"><stop stop-color="#23406f"/><stop offset=".4" stop-color="#c9476b"/><stop offset=".66" stop-color="#ff9d5c"/></linearGradient></defs>
  <path fill="url(#sbg)" d="M0 0h1200v420H0z"/><circle cx="600" cy="300" r="92" fill="#ffe9ae"/><path d="M0 300 170 232l120 40 130-26 130 54ZM1200 300l-150-84-110 44-120-10-110 50Z" fill="#6b2f5e"/><path d="M0 300h1200v120H0z" fill="#17607a"/><path d="M520 314h160M546 332h108M566 350h68" stroke="#ffd58c" stroke-width="7" stroke-linecap="round"/>
  <path d="M0 366q50-20 100 0t100 0 100 0 100 0 100 0 100 0 100 0 100 0 100 0 100 0 100 0 100 0v54H0Z" fill="#0f4a63"/>${PALM(120, 430, 1.75, '#1d1430')}${PALM(250, 440, 1.15, '#1d1430')}${PALM(1040, 432, 1.6, '#1d1430')}</svg>`;

const print = (o, i, wide) => { const r = Math.min(2.2, Math.max(.6, o.w / o.h)), t = [-1.1, .8, -.5, 1.2, .4][i % 5]; // one photo print with its caption
  return `<figure class="sbp${o.sample ? ' sbsample' : ''}" style="--r:${r.toFixed(3)};--t:${t}deg">${o.sample ? `<div class="sbpic"><img src="${pic(o.sample)}" alt=""><b>Sample</b></div><figcaption><span class="sbcap">${o.caption}</span><small>${o.time}</small></figcaption>`
    : `<button class="sbpic" data-open="${esc(o.id)}" aria-label="Open photo: ${esc(o.caption || hhmm(o))}"><img src="${esc(wide ? o.url : o.thumb)}" alt="${esc(o.caption || '')}" loading="lazy">${o.fav ? '<i title="Favorite">★</i>' : ''}</button><figcaption>${edit('span', 'cap:' + o.id, 'sbcap', 'Write a caption', 'Photo caption')}<small>${esc(hhmm(o))}${o.by_name ? ' · ' + esc(o.by_name) : ''}</small></figcaption>`}</figure>`; };
const phone = matchMedia('(max-width:640px)');
function sbRows(d, seed) { // photos keep their shape; each row holds as many as fit well, favorites get one to themselves
  const rows = [], most = phone.matches ? 1.45 : 2.7, max = phone.matches ? 2 : 4; let r = [], sum = 0;
  const cut = () => { if (r.length) rows.push(r); r = []; sum = 0; };
  d.forEach(p => { const a = Math.min(2.2, Math.max(.6, p.w / p.h)); if (p.fav) { cut(); rows.push([p]); return; } if (r.length && (sum + a > most + .5 || r.length >= max)) cut(); r.push(p); sum += a; if (sum >= most) cut(); });
  cut(); let i = seed; return rows.map(q => `<div class="sbrow">${q.map(p => print(p, i++, q.length === 1)).join('')}</div>`).join('');
}
function moments(d) { // a new time heading after every quiet stretch
  const out = []; d.forEach(p => { const m = out.at(-1); m && at(p) - at(m.at(-1)) < 75 * 6e4 ? m.push(p) : out.push([p]); }); return out;
}
function scrapPage() {
  const all = new Map(TRIP_DAYS.map(k => [k, []])); days(photos).forEach(d => all.set(dayKey(d[0]), d));
  const over = localISO(Date.now()).slice(0, 10) > END, chapters = [...all].sort((a, b) => a[0] < b[0] ? -1 : 1).filter(([, d]) => d.length || !over || !photos.length);
  const auto = photos.some(p => p.caption_auto && p.caption) || [...story.values()].some(s => s.title_auto || s.body_auto);
  const toc = chapters.map(([k]) => `<button data-go="${k}">${dayName(noon(k))}</button>`).join('');
  return `<div class="sbhero">${banner()}<div class="sbhi"><p>Aloha</p>${edit('h2', 'title:intro', '', 'Our island days', 'Scrapbook title')}<span>${esc(subtitle())}</span></div></div>
  <div class="sbintro">${edit('p', 'body:intro', 'sbtext', photos.length ? `${plural(photos.length, 'photo')}${people(photos).length ? ' by ' + list(people(photos)) : ''}. Tap here to write a welcome.` : 'Tap here to write a welcome.', 'Welcome text')}
    <button class="sea" data-photos>Add photos</button>
    <small>${auto ? 'Claude drafted some of these words. ' : ''}Tap any title, story or caption to change it. Tap a photo to open it.</small></div>
  <nav class="sbtoc" aria-label="Days">${toc}</nav>
  ${chapters.map(([k, d], n) => { const o = noon(k), i = TRIP_DAYS.indexOf(k), s = SAMPLES[i];
    return `<section class="sbday sb${n % 3}" id="sb-${k}"><span class="sbleaf">${LEAF('currentColor')}</span><header><b class="sbnum">${dayName(o)}</b><span>${esc(longDay(o))}</span></header>
    ${edit('h3', 'title:' + k, '', 'Give this day a title', 'Title for ' + dayName(o))}${edit('p', 'body:' + k, 'sbtext', d.length ? facts(d) + ' Tap here to tell the story.' : 'The story of this day goes here.', 'Story for ' + dayName(o))}
    ${d.length ? moments(d).map((m, j) => `<h4>${partOf(m[0])}<small>${esc(hhmm(m[0]))}</small></h4>${sbRows(m, j + n)}`).join('')
      : `<div class="sbrow">${(s || []).map((q, j) => print({sample: q[0], w: 4, h: 3, time: q[1], caption: q[2]}, j + n)).join('')}</div><p class="sbnote">These are sample pictures. They go away when this day gets its first photo. <button class="ghost" data-add="${k}">+ Add photos to ${dayName(o)}</button></p>`}</section>`; }).join('')}
  <p class="sbend"><svg viewBox="0 0 120 50" aria-hidden="true">${BLOOM(26, 26, 18)}${BLOOM(60, 24, 23, 30)}${BLOOM(94, 26, 18, 12)}</svg>Mahalo</p>`;
}
const typing = () => { const a = document.activeElement; return a && a.dataset.k && $('hScrap').contains(a) ? a : null; };
function renderScrap() {
  if (!loaded) { $('sbPage').innerHTML = emptyBox(); scrapHtml = ''; return; }
  if (typing()) { scrapLate = true; return; } // never pull the page out from under someone who is writing
  scrapLate = false; const h = scrapPage(); if (h !== scrapHtml) { $('sbPage').innerHTML = h; scrapHtml = h; }
}
function unsaved() { $('sbSave').hidden = !drafts.size; $('sbSaveT').textContent = drafts.size === 1 ? '1 change is not saved yet.' : drafts.size + ' changes are not saved yet.'; }
async function saveWords(k) {
  const v = drafts.get(k), i = k.indexOf(':'), t = k.slice(0, i), id = k.slice(i + 1);
  const good = await call(t === 'cap' ? {op: 'edit', id, caption: v} : {op: 'story', key: id, [t]: v}, 'trip');
  if (good && drafts.get(k) === v) {
    drafts.delete(k); if (t === 'cap') { const p = photos.find(q => q.id === id); if (p) Object.assign(p, {caption: v, caption_auto: false}); } else story.set(id, {...row(id), key: id, [t]: v, [t + '_auto']: false});
  }
  unsaved(); return good;
}
{
  const box = $('hScrap'); let was = '';
  box.addEventListener('focusin', e => { if (e.target.dataset.k) was = e.target.innerText; });
  box.addEventListener('input', e => { const el = e.target; if (el.dataset.k && !el.innerText.trim()) el.textContent = ''; }); // so the hint comes back
  box.addEventListener('keydown', e => { const el = e.target; if (!el.dataset.k || e.isComposing) return; if (e.key === 'Escape') { el.textContent = was; el.blur(); } else if (e.key === 'Enter' && !el.dataset.k.startsWith('body')) { e.preventDefault(); el.blur(); } });
  box.addEventListener('focusout', async e => {
    const el = e.target, k = el.dataset.k; if (!k) return; const t = k.split(':')[0], full = t === 'body' ? el.innerText.replace(/\n{3,}/g, '\n\n').trim() : el.innerText.replace(/\s+/g, ' ').trim(), v = full.slice(0, LIMIT[t]).trim();
    if (el.innerText !== v) el.textContent = v;
    if (v !== words(k)) { if (v !== full) toast(`That was a little long, so it was cut to ${LIMIT[t]} letters.`); drafts.set(k, v); if (!scrapLate) scrapHtml = scrapPage(); if (await saveWords(k)) { if (v === full) toast('Saved'); load(); } }
    setTimeout(() => { if (scrapLate && sub === 'scrapbook') renderScrap(); }, 300);
  });
  box.onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.open) openPhoto(b.dataset.open);
    else if (b.dataset.go) document.getElementById('sb-' + b.dataset.go).scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
    else if (b.dataset.add || 'photos' in b.dataset) { sub = 'photos'; refresh(); if (b.dataset.add) { addDay = b.dataset.add; $('hDayFiles').click(); } else $('hUp').scrollIntoView({block: 'center'}); } };
  $('sbRetry').onclick = async () => { for (const k of [...drafts.keys()]) if (!await saveWords(k)) return; toast('Saved'); load(); };
  phone.addEventListener('change', () => { if (visible() && sub === 'scrapbook') renderScrap(); });
}

// ---------- start ----------
let started = false;
addEventListener('hawaii', e => { if (!e.detail) return stopPlay(); refresh(); load(); if (!started) { started = true; setInterval(() => { if (visible() && !document.hidden) load(); }, 20000); document.addEventListener('visibilitychange', () => { if (document.hidden) stopPlay(); else if (visible()) load(); }); } });
addEventListener('hashchange', () => { if (location.hash === '#hawaii' && !visible()) show('hawaii'); });
if (location.hash === '#hawaii') show('hawaii');
})();
