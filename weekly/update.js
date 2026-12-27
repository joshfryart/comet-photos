/* The weekly check. Reads two public places and writes one small file that the Comet tool lays over its own data:
   1. NASA JPL: its list of comets, and the path of each comet that is new or whose orbit changed since the tool's own list was made
   2. NASA JPL: where SOHO, STEREO-A and SOLAR-1 will be, which it publishes only some weeks or months ahead
   3. Sungrazer (US Naval Research Laboratory): how many sightings other comet hunters sent in, by day and camera. Counts only, no names
   If one of the three can't be read, last week's answer for it stays, with its own date.   Run: node update.js OUT.json */
const fs = require('fs'), path = require('path'), O = require('./orbit.js'), {fit} = require('./fit.js');
const OUT = process.argv[2], BASE = JSON.parse(fs.readFileSync(process.env.BASE || path.join(__dirname, 'base.json'))), MOST = +(process.env.MOST || 250), ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT)) : {}, now = new Date(process.env.NOW || Date.now()), day = 864e5, ago = n => new Date(now - n * day).toISOString().slice(0, 10), nap = s => new Promise(r => setTimeout(r, s * 1000));
const T0 = 2450000, warn = [], WHO = {'User-Agent': 'comet-tool-weekly-check'};
async function get(u) { let e; for (let k = 0; k < 4; k++) { try { const r = await fetch(u, {headers: WHO, signal: AbortSignal.timeout(90000)}); if (r.ok) return await r.text(); e = Error(`${r.status} ${u.slice(0, 90)}`); if (r.status === 400) break; } catch (x) { e = x; } await nap(3 + 5 * k); } throw e; }

/* ---- Horizons, one question at a time as JPL asks ---- */
const M3 = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
async function hz(cmd, a, b, step, center = '500@10') {
  const p = {format: 'text', COMMAND: `'${cmd}'`, OBJ_DATA: 'NO', EPHEM_TYPE: 'VECTORS', CENTER: `'${center}'`, REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'ICRF', OUT_UNITS: 'AU-D', VEC_TABLE: '2', CSV_FORMAT: 'YES', VEC_LABELS: 'NO', VEC_CORR: 'NONE', TIME_TYPE: 'TDB', START_TIME: `'${a}'`, STOP_TIME: `'${b}'`, STEP_SIZE: `'${step}'`};
  return get('https://ssd.jpl.nasa.gov/api/horizons.api?' + new URLSearchParams(p));
}
const rows = s => s.includes('$$SOE') ? s.split('$$SOE')[1].split('$$EOE')[0].trim().split('\n').map(l => l.split(',')).map(c => [c[0], ...c.slice(2, 8)].map(Number)) : null;
const edge = s => { const m = s.match(/No ephemeris for target[\s\S]*?(after|prior to) A\.D\. (\d{4})-([A-Z]{3})-(\d\d)/); return m && [m[1], `${m[2]}-${m[3]}-${m[4]}`]; };
async function span(cmd, a, b, step, center) { // where JPL's path stops sooner, ask again up to there
  let s, x; for (let k = 0; k < 3; k++) { s = await hz(cmd, a, b, step, center); if (x = rows(s)) return {rows: x, text: s}; const m = edge(s); if (!m) break; if (m[0] === 'after') b = m[1]; else a = m[1] + ' 23:59'; } return {rows: null, text: s};
}
const A = '1979-12-01', B = '2041-02-01', tol = r => Math.min(1e-3, 2e-5 * Math.max(1, r) ** 1.5), R = r => Math.hypot(r[1], r[2], r[3]);
async function chain(c) { // JPL's places every 50 days, finer where the path bends, then as few orbits as will do
  let rec = [], parts = [], fits = [];
  if (+c.e < .98) { const s = await hz(`DES=${c.spkid};`, '2000-01-01', '2000-01-02', '1d'), l = [...s.matchAll(/^\s+(9\d{7})\s+(-?\d+)\s+\S+\s+\S+\s/gm)].map(m => [m[1], +m[2]]).sort((p, q) => p[1] - q[1] || p[0] - q[0]); rec = [...l.filter(x => x[1] < 1980).slice(-1), ...l.filter(x => x[1] >= 1980)]; }
  if (rec.length > 1) { // several orbits, each fitted near its own year: every date uses the nearest one
    for (let i = 0; i < rec.length; i++) { const y = rec[i][1], a = i ? `${Math.max(1979, Math.floor((rec[i - 1][1] + y) / 2) - 3)}-12-01` : A, b = i < rec.length - 1 ? `${Math.min(2041, Math.floor((rec[i + 1][1] + y) / 2) + 3)}-02-01` : B, g = await span(rec[i][0] + ';', a, b, '50d'), e = g.text.match(/EPOCH= +([\d.]+)/); if (g.rows && e) parts.push({cmd: rec[i][0] + ';', at: +e[1], rows: g.rows}); }
    parts.sort((p, q) => p.at - q.at); fits = parts.map(p => p.at - T0); if (fits.length < 2) fits = [];
    parts.forEach((p, i) => { p.lo = i ? (parts[i - 1].at + p.at) / 2 : -1e9; p.hi = i < parts.length - 1 ? (parts[i + 1].at + p.at) / 2 : 1e9; });
  }
  if (!parts.length) for (const cmd of [`DES=${c.spkid};CAP`, `DES=${c.pdes};CAP`, `DES=${c.pdes};`]) { const g = await span(cmd, A, B, '50d'); if (g.rows) { parts = [{cmd, lo: -1e9, hi: 1e9, rows: g.rows}]; break; } }
  if (!parts.length) return {ch: [], fits};
  const all = new Map(), put = (r, p) => { if (r[0] >= p.lo && r[0] < p.hi) all.set(r[0].toFixed(4), [+(r[0] - T0).toFixed(5), ...r.slice(1)]); }; for (const p of parts) for (const r of p.rows) put(r, p);
  let f; for (const step of [10, 10, 1, 1, .2, .2, 0]) {
    const s = [...all.values()].sort((p, q) => p[0] - q[0]); f = fit(s, tol); if (!step) break;
    const bad = f.bad.filter(([i, d]) => d > 4 * Math.min(tol(R(s[i])), tol(R(s[i + 1]))) && s[i + 1][0] - s[i][0] > step * 1.01).map(([i]) => [s[i][0] + T0, s[i + 1][0] + T0]), J = [];
    for (const [a, b] of bad) { const l = J.at(-1); if (l && a - l[1] <= (step >= 5 ? 400 : 25)) l[1] = b; else J.push([a, b]); }
    for (const [a, b] of J) for (const p of parts) { const lo = Math.max(a, p.lo), hi = Math.min(b, p.hi); if (hi - lo < step) continue; const g = rows(await hz(p.cmd, 'JD' + lo.toFixed(4), 'JD' + hi.toFixed(4), String(Math.max(1, Math.round((hi - lo) / step))))); if (g) for (const r of g) put(r, p); }
  }
  return {ch: f.rows, fits};
}

/* ---- one comet, written the way the tool's own list has it ---- */
const jd = s => { const m = (s || '').match(/^(-?\d+)-(\d\d|\?\?)-(\d\d(?:\.\d+)?|\?\?)/); if (!m) return null; const y = +m[1], mo = m[2] === '??' ? 6 : +m[2], d = m[3] === '??' ? 15 : +m[3], a = Math.floor((14 - mo) / 12), Y = y + 4800 - a, M = mo + 12 * a - 3; return +(d + Math.floor((153 * M + 2) / 5) + 365 * Y + Math.floor(Y / 4) - Math.floor(Y / 100) + Math.floor(Y / 400) - 32045 - .5 - T0).toFixed(1); };
const called = c => { const p = c.pdes, n = c.name, pre = c.prefix || 'C', s = /^\d+[PDI]/.test(p) ? p + (n ? '/' + n : '') : `${pre}/${p}` + (n ? ` (${n})` : ''); return {"A/2017 U1 ('Oumuamua)": "1I/'Oumuamua (A/2017 U1)", 'C/2019 Q4 (Borisov)': '2I/Borisov (C/2019 Q4)', 'C/2025 N1 (ATLAS)': '3I/ATLAS (C/2025 N1)'}[s] || s; };
const slug = n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''), num = x => x == null ? null : +x;
const HAND = /^(2012 S1|1999 S4|2010 X1|2026 A1|1993 F2|73P-E|57P-A|205P-C|2011 W3)/; // their endings and beginnings were set by hand in the tool, so they are left alone
function row(c, {ch, fits}) {
  const q = +c.q, i = +c.i, tp = +c.tp - T0, fam = +(q < .012 && 135 < i && i < 150), sig = num(c.sigma_tp); let gone = c.prefix === 'D' || /^\d+D/.test(c.pdes) ? 2 : 0, end = 0;
  if (fam && tp > -6000) { gone = 1; end = +tp.toFixed(5); }
  if (end && ch.length) { let k = ch.findIndex(r => r[0] > end); if (k < 0) k = ch.length - 1; ch = ch.slice(0, k + 1); if (ch[0][0] > end) ch = []; }
  return [called(c), +(+c.e === 1), fam, sig == null ? null : +sig.toPrecision(3), jd(c.first_obs), jd(c.last_obs), num(c.M1), num(c.K1), +tp.toFixed(4), q, gone, end, ch, fits, /-[A-Z]{1,2}\d?$/.test(c.pdes) ? jd(c.first_obs) : null];
}
const near = c => { const q = +c.q, e = +c.e, tp = +c.tp; if (e < .97) return true; const dt = Math.min(Math.abs(tp - 2444200), Math.abs(tp - 2466200)); return 2444200 < tp && tp < 2466200 || (4.5 * .000295912 * dt * dt) ** (1 / 3) < 70 || e < .999 && q / (1 - e) * 2 < 150; };

async function comets(out) {
  const j = JSON.parse(await get('https://ssd-api.jpl.nasa.gov/sbdb_query.api?' + new URLSearchParams({'sb-kind': 'c', 'full-prec': 1, fields: 'spkid,pdes,name,prefix,e,q,i,tp,sigma_tp,first_obs,last_obs,orbit_id,soln_date,M1,K1'}))), L = j.data.map(r => Object.fromEntries(j.fields.map((f, i) => [f, r[i]])));
  if (L.length < 4000) throw Error(`only ${L.length} comets on the list`);
  const had = new Map((old.comets || []).map(c => [c.id, c])), todo = L.filter(c => (ONLY.length ? ONLY.includes(c.pdes) : BASE.orbits[c.spkid] !== c.orbit_id) && near(c) && !HAND.test(c.pdes)).sort((p, q) => (BASE.orbits[p.spkid] ? 1 : 0) - (BASE.orbits[q.spkid] ? 1 : 0) || (p.soln_date < q.soln_date ? 1 : -1));
  const got = []; let asked = 0, left = 0;
  for (const c of todo) {
    const h = had.get(c.spkid); if (h && h.orbit === c.orbit_id) { got.push(h); continue; }
    if (asked >= MOST) { left++; if (h) got.push(h); continue; } asked++;
    try { const x = await chain(c); if (!x.ch.length) throw Error('no path'); got.push({id: c.spkid, orbit: c.orbit_id, isNew: !BASE.orbits[c.spkid], row: row(c, x)}); console.log('path', c.pdes, x.ch.length, 'orbits', x.fits.length, 'fits'); } catch (e) { warn.push(`${c.pdes}: ${e.message}`); if (h) got.push(h); else left++; }
  }
  const drawn = new Set(got.map(c => c.id)), tell = c => ({name: called(c), slug: slug(called(c)), first: c.first_obs, tp: jd(new Date((+c.tp - 2440587.5) * day).toISOString().slice(0, 10)) && new Date((+c.tp - 2440587.5) * day).toISOString().slice(0, 10), q: +(+c.q).toFixed(3), map: !!BASE.orbits[c.spkid] || drawn.has(c.spkid)});
  const recent = L.filter(c => (c.soln_date || '') >= ago(30));
  Object.assign(out, {comets: got, left, total: L.length, found: L.filter(c => c.first_obs >= ago(60)).sort((p, q) => p.first_obs < q.first_obs ? 1 : -1).map(tell), changed: recent.filter(c => !(c.first_obs >= ago(60))).map(called).sort((p, q) => p.localeCompare(q, 'en', {numeric: true}))});
}
async function paths(out) {
  // always from the same day, inside the tool's own paths, so the two always join up however long the tool goes without a new list
  const P = {}, a = '2026-12-01', b = new Date(+now + 500 * day).toISOString().slice(0, 10), from = Date.parse(a) / day + 2440587.5 - T0, grid = (t0, step) => new Date((Math.ceil((from - t0) / step) * step + t0 + T0 - 2440587.5) * day).toISOString().slice(0, 16);
  for (const [k, cmd, t0, step] of [['SOHO', '-21', 54.5, 5], ['SWFO-L1', 'SOLAR-1', 10943.5, 5]]) { const g = await span(cmd, grid(t0, step), b, step + 'd', '500@399'); if (!g.rows) throw Error(k + ' has no path'); P[k] = {t0: +(g.rows[0][0] - T0).toFixed(4), step, p: g.rows.map(r => r.slice(1, 4).map(x => +x.toFixed(7)))}; }
  { const g = await span('-234', a, b, '10d'); if (!g.rows) throw Error('STEREO-A has no path'); const f = fit(g.rows.map(r => [r[0] - T0, ...r.slice(1)]), () => 1e-5, true); P['STEREO-A'] = {end: +(g.rows.at(-1)[0] - T0).toFixed(2), rows: f.rows.map(r => [+r[0].toFixed(2), +r[1].toFixed(8), +r[2].toFixed(9), ...r.slice(3).map(x => +x.toFixed(6))])}; }
  out.paths = P;
}
async function hunters(out) { // what others sent in: the day, the camera and the kind of each report. Names are never read out of it
  const n = {}; let seen = 0, last = '';
  for (let p = 0; p < 4; p++) { const h = await get(`https://sungrazer.nrl.navy.mil/plain-text-reports?items_per_page=100&page=${p}`), parts = h.split(/plain-text-report views-row/).slice(1); if (!parts.length) break; seen += parts.length;
    for (const x of parts) { const field = f => (x.match(new RegExp(`views-field-field-${f}"><div class="field-content">([^<]*)`)) || [])[1]?.trim() || '', d = (x.match(/<time[^>]*datetime="(\d{4}-\d\d-\d\d)/) || x.match(/\b(\d{4}-\d\d-\d\d)\b/) || [])[1], cam = (field('telescope') || field('camera') || (x.match(/>\s*(C2|C3|CCOR1|CCOR2|COR2-?A|HI1-?A|HI2-?A)\s*</) || [])[1] || '').toUpperCase(), type = field('sighting-type');
      if (!d || !cam) continue; if (d > last) last = d; if (d < ago(35) || !/comet/i.test(type) || /retract/i.test(type)) continue; const k = d + ' ' + cam; n[k] = (n[k] || 0) + 1; } await nap(1); }
  if (seen < 100) throw Error(`only ${seen} reports on the page`); out.reports = Object.entries(n).map(([k, c]) => { const [d, cam] = k.split(' '); return {day: d, cam, n: c}; }).sort((p, q) => p.day < q.day ? 1 : p.day > q.day ? -1 : p.cam < q.cam ? -1 : 1); out.lastReport = last;
}
(async () => {
  const out = {...old, v: 1, made: now.toISOString().slice(0, 19) + 'Z', base: BASE.made, read: {...old.read}}; let good = 0;
  for (const [k, f] of [['nasa', comets], ['paths', paths], ['hunters', hunters]]) try { await f(out); out.read[k] = out.made; good++; } catch (e) { warn.push(`${k}: ${e.message}`); }
  if (good) { fs.mkdirSync(path.dirname(OUT), {recursive: true}); fs.writeFileSync(OUT, JSON.stringify(out)); }
  console.log(`${good} of 3 read. ${out.comets?.length} comets laid over, ${out.left} left for next time. ${out.found?.length} found lately, ${out.changed?.length} orbits changed in 30 days. ${out.reports?.length} report days.`); if (warn.length) console.log(warn.slice(0, 30).join('\n')); process.exitCode = good === 3 ? 0 : 1;
})();
