// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: light-brown; icon-glyph: sf:wand.and.stars;
// Planogram – finn varens plass i hylla (Scriptable)
// Kjøres fra Snarveier med strekkoden som tekst-parameter. Parameter "BYTT" velger ny PDF.
const fm = FileManager.local();
const dir = fm.documentsDirectory();
const P = n => fm.joinPath(dir, n);
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';

async function cache(n) {
  const p = P('pdfjs-' + n);
  if (!fm.fileExists(p)) fm.write(p, await new Request(CDN + n).load());
  return p;
}
async function pickPdf() {
  const path = await DocumentPicker.openFile();
  try { await fm.downloadFileFromiCloud(path); } catch (e) {}
  fm.write(P('planogram.pdf'), fm.read(path));
  fm.writeString(P('planogram.txt'), fm.fileName(path, true));
}
const decodeMime = s => s.replace(/=\?iso-8859-1\?Q\?(.*?)\?=/gi, (m, x) => x.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (m2, h) => String.fromCharCode(parseInt(h, 16))));
const pdfName = () => fm.fileExists(P('planogram.txt')) ? decodeMime(fm.readString(P('planogram.txt'))) : '(ingen)';

// ---------- Kjører inne i WebView ----------
function pageMain() {
  const OPS = pdfjsLib.OPS;
  const names = new Map();
  const norm = s => s.replace(/\D/g, '').replace(/^0+/, '');
  const mul = (a, b) => [a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3], a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5]];
  const rgb = a => { if (Array.isArray(a) && typeof a[0] === 'string') a = a[0]; let c = typeof a === 'string' ? [1,3,5].map(i => parseInt(a.substr(i,2),16)) : Array.from(a).slice(0,3); return c.every(v => v <= 1) ? c.map(v => v*255) : c; };
  async function rectsOf(p) {
    const ol = await p.getOperatorList(), F = ol.fnArray, A = ol.argsArray, out = [];
    let m = [1,0,0,1,0,0], col = [0,0,0], stk = [], pend = [];
    const paint = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    for (let i = 0; i < F.length; i++) {
      const f = F[i], a = A[i];
      if (f === OPS.save) stk.push([m, col]);
      else if (f === OPS.restore) { const s = stk.pop(); if (s) { m = s[0]; col = s[1]; } }
      else if (f === OPS.transform) m = mul(a, m);
      else if (f === OPS.setFillRGBColor) col = rgb(a);
      else if (f === OPS.constructPath) {
        const c = Array.from(a[1]); let j = 0;
        for (const o of a[0]) {
          if (o === OPS.moveTo || o === OPS.lineTo) j += 2;
          else if (o === OPS.curveTo) j += 6;
          else if (o === OPS.curveTo2 || o === OPS.curveTo3) j += 4;
          else if (o === OPS.rectangle) { pend.push(c.slice(j, j+4)); j += 4; }
        }
      } else if (paint.has(f)) {
        for (const [x,y,w,h] of pend) {
          const P4 = [[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([px,py]) => [m[0]*px+m[2]*py+m[4], m[1]*px+m[3]*py+m[5]]);
          out.push({x0:Math.min(...P4.map(q=>q[0])), x1:Math.max(...P4.map(q=>q[0])), y0:Math.min(...P4.map(q=>q[1])), y1:Math.max(...P4.map(q=>q[1])), c:col});
        }
        pend = [];
      } else if (f === OPS.stroke || f === OPS.closeStroke || f === OPS.endPath) pend = [];
    }
    return out;
  }
  const isW = c => c.every(v => v >= 250), isG = c => c.every(v => v >= 170 && v <= 195);
  const inside = (c,x,y,t) => c.x0-t <= x && x <= c.x1+t && c.y0-t <= y && y <= c.y1+t;

  async function analyse(pdf) {
    const pages = []; let singles = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i), vp = p.getViewport({scale:1}), tc = await p.getTextContent();
      const txt = tc.items.map(it => it.str).join(' ');
      for (const m of txt.matchAll(/!(\d+)!\s+(.+?)\s+(\d{11,14})\s+\*/g)) names.set(norm(m[3]), m[2].trim());
      const pts = [];
      for (const it of tc.items) {
        const t = it.transform, rot = t[1] > 0.1 ? -2 : (t[1] < -0.1 ? 2 : 1);
        for (const d of it.str.match(/\d{11,14}/g) || []) pts.push({e:norm(d), x:t[4]+(rot===1?1:rot), y:t[5]+(rot===1?2:-rot)});
      }
      if (!pts.length) continue;
      const rs = await rectsOf(p);
      const bars = rs.filter(r => isG(r.c) && r.x1-r.x0 > 50 && r.y1-r.y0 < 20);
      const cells = rs.filter(r => isW(r.c) && r.x1-r.x0 > 2 && r.y1-r.y0 > 2 && r.x1-r.x0 < vp.width*.5 && r.y1-r.y0 < vp.height*.5);
      if (!bars.length) continue;
      const lefts = [];
      [...new Set(bars.map(b => Math.round(b.x0)))].sort((a,b) => a-b).forEach(x => { if (!lefts.length || x-lefts[lefts.length-1] > 10) lefts.push(x); });
      const single = lefts.length === 1; if (single) singles++;
      const has = c => pts.some(q => inside(c, q.x, q.y, 0));
      const groups = {}, raw = [];
      for (const q of pts) {
        const cs = cells.filter(c => inside(c, q.x, q.y, 2));
        let U;
        if (cs.length) {
          const a = cs.reduce((m,c) => (c.x1-c.x0)*(c.y1-c.y0) < (m.x1-m.x0)*(m.y1-m.y0) ? c : m);
          const S = [a]; let cur = a;
          for (;;) { const n = cells.find(c => !S.includes(c) && Math.abs(c.x0-cur.x1) < 2 && Math.abs(c.y0-a.y0) < 1.5 && Math.abs(c.y1-a.y1) < 1.5 && !has(c)); if (!n) break; S.push(n); cur = n; }
          U = {x0:Math.min(...S.map(c=>c.x0)), y0:Math.min(...S.map(c=>c.y0)), x1:Math.max(...S.map(c=>c.x1)), y1:Math.max(...S.map(c=>c.y1))};
          for (let ch = true; ch;) { ch = false; for (const c of cells) {
            if (S.includes(c) || has(c)) continue;
            if (c.x0 >= U.x0-1.5 && c.x1 <= U.x1+1.5 && (Math.abs(c.y1-U.y0) < 2 || Math.abs(c.y0-U.y1) < 2)) {
              S.push(c); U = {x0:Math.min(U.x0,c.x0), y0:Math.min(U.y0,c.y0), x1:Math.max(U.x1,c.x1), y1:Math.max(U.y1,c.y1)}; ch = true; }
          } }
        } else U = {x0:q.x-3, x1:q.x+40, y0:q.y-10, y1:q.y+20};
        let k = 0; lefts.forEach((l,j) => { if (l <= U.x0+4) k = j; });
        const sb = bars.filter(b => Math.abs(b.x0-lefts[k]) <= 10);
        const cy = (U.y0+U.y1)/2, below = sb.filter(b => b.y1 <= cy+1);
        const bar = below.reduce((m,b) => !m || b.y1 > m.y1 ? b : m, null);
        const r = {e:q.e, page:i, single, sec:single?singles:k+1, shelf:Math.max(1,below.length), box:U, bar};
        raw.push(r); (groups[r.sec+'-'+r.shelf] = groups[r.sec+'-'+r.shelf] || []).push(r);
      }
      for (const g of Object.values(groups)) { g.sort((a,b) => a.box.x0-b.box.x0); g.forEach((r,j) => r.pos = j+1); }
      pages.push({i, raw});
    }
    return pages;
  }

  window.runPlanogram = async (mode, arg) => {
    const D = window.D, bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    if (!window.S) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([bytes(D.w)], {type:'text/javascript'}));
      const pdf0 = await pdfjsLib.getDocument({data: bytes(D.pdf)}).promise;
      window.S = {pdf: pdf0, pages: await analyse(pdf0)};
    }
    const pdf = window.S.pdf, pages = window.S.pages;
    if (mode === 'search') {
      const w = arg.toLowerCase().split(/\s+/).filter(Boolean), pl = new Set(), list = [];
      for (const p of pages) for (const h of p.raw) pl.add(h.e);
      for (const [e, n] of names) if (pl.has(e) && w.every(x => n.toLowerCase().includes(x))) list.push({e, n});
      list.sort((a, b) => a.n.localeCompare(b.n, 'nb'));
      return JSON.stringify({list});
    }
    const k = norm(arg), m = new Map();
    for (const p of pages) for (const h of p.raw) if (h.e === k) {
      const key = h.sec+'-'+h.shelf+'-'+h.pos;
      if (!m.has(key) || (h.single && !m.get(key).single)) m.set(key, h);
    }
    const res = [];
    for (const h of m.values()) {
      const text = 'Seksjon '+h.sec+' · hylle '+h.shelf+' · produkt '+h.pos;
      const p = await pdf.getPage(h.page), vp = p.getViewport({scale:2}), oy = 70;
      const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height+oy;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,cv.width,cv.height);
      await p.render({canvasContext:ctx, viewport:vp, transform:[1,0,0,1,0,oy]}).promise;
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,cv.width,oy);
      ctx.fillStyle = '#000'; ctx.font = 'bold 40px sans-serif'; ctx.fillText(text, 20, 50);
      const R = (b, fill, line, lw) => {
        const [ax,ay] = vp.convertToViewportPoint(b.x0,b.y0), [bx,by] = vp.convertToViewportPoint(b.x1,b.y1);
        const x = Math.min(ax,bx), y = Math.min(ay,by)+oy, w = Math.abs(bx-ax), hh = Math.abs(by-ay);
        ctx.fillStyle = fill; ctx.fillRect(x,y,w,hh); ctx.strokeStyle = line; ctx.lineWidth = lw; ctx.strokeRect(x,y,w,hh); return [x,y,w,hh];
      };
      if (h.bar) { const [bx,by,bw,bh] = R(h.bar,'rgba(0,90,255,.25)','#05f',3); ctx.fillStyle = '#05f'; ctx.font = 'bold 22px sans-serif'; ctx.fillText('Hylle '+h.shelf, bx+6, by+bh+22); }
      R(h.box,'rgba(255,0,0,.22)','#e00',5);
      res.push({t:text, img:cv.toDataURL('image/jpeg',.85).split(',')[1]});
    }
    return JSON.stringify({res});
  };
}
// ---------- Slutt WebView-kode ----------

// Tar imot tekst ELLER ordbok (JSON) fra Snarveier. Ordbok: nøkkelen «bytt» = bytt PDF, ellers brukes første verdi.
const pick = v => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (Object.keys(v).some(k => k.toLowerCase() === 'bytt')) return 'BYTT';
    for (const k of ['q', 'ean', 'kode', 'navn', 'sok', 'søk', 'tekst', 'text', 'input']) if (v[k] != null && String(v[k]).trim()) return String(v[k]).trim();
    const f = Object.values(v).find(x => x != null && String(x).trim());
    return f != null ? String(f).trim() : '';
  }
  return String(v).trim();
};
// Fra URL: scriptable:///run/Planogram?q=KODE_ELLER_NAVN  eller  ?bytt=1
let ean = pick(args.shortcutParameter) || pick(args.plainTexts && args.plainTexts[0]) || pick(args.queryParameters) || '';

const quiet = !!config.runsWithSiri; // inline/Siri: ingen Alert eller QuickLook
const done = v => { Script.setShortcutOutput(v); Script.complete(); };
if (quiet && ean.toUpperCase() === 'BYTT') { done('Bytt PDF må kjøres uten «Kjør inline».'); return; }
if (quiet && !fm.fileExists(P('planogram.pdf'))) { done('Ingen PDF lagret. Kjør scriptet uten inline og velg PDF.'); return; }
const isName = v => /[A-Za-zÆØÅæøå]/.test(v) && v.toUpperCase() !== 'BYTT';
if (quiet && !ean.replace(/\D/g, '') && !isName(ean)) { done('Mangler strekkode eller navn.'); return; }

if (ean.toUpperCase() === 'BYTT') { await pickPdf(); ean = ''; if (config.runsFromShortcut) { Script.setShortcutOutput('PDF byttet: ' + pdfName()); Script.complete(); return; } }
if (!fm.fileExists(P('planogram.pdf'))) await pickPdf();

if (!ean) {
  const a = new Alert(); a.title = 'Planogram'; a.message = 'PDF: ' + pdfName();
  a.addAction('Skriv strekkode / søk navn'); a.addAction('Bytt PDF'); a.addCancelAction('Avbryt');
  const i = await a.presentSheet();
  if (i === -1) { Script.complete(); return; }
  if (i === 1) await pickPdf();
  const t = new Alert(); t.title = 'Strekkode eller navn'; t.addTextField('EAN eller navn', ''); t.addAction('Søk'); t.addCancelAction('Avbryt');
  if (await t.presentAlert() === -1) { Script.complete(); return; }
  ean = t.textFieldValue(0).trim();
}
const byName = isName(ean);
if (!byName) ean = ean.replace(/\D/g, '');

const libPath = await cache('pdf.min.js'), wkPath = await cache('pdf.worker.min.js');
const D = {pdf: fm.read(P('planogram.pdf')).toBase64String(), w: fm.read(wkPath).toBase64String()};
const html = '<!doctype html><meta charset="utf-8"><body><script>' + fm.readString(libPath).replace(/<\/script/g, '<\\/script') + '<\/script>'
  + '<script>window.D=' + JSON.stringify(D) + ';(' + pageMain.toString() + ')();<\/script></body>';

const wv = new WebView();
await wv.loadHTML(html, 'https://localhost/');
const call = async (mode, arg) => JSON.parse(await wv.evaluateJavaScript(
  'runPlanogram(' + JSON.stringify(mode) + ',' + JSON.stringify(arg) + ').then(r=>completion(r)).catch(e=>completion(JSON.stringify({err:String(e)})));true;', true));
const lbl = r => r.n + ' · …' + r.e.slice(-4);

if (byName) {
  const q = ean, f = await call('search', q);
  if (f.err) { if (!quiet) { const a = new Alert(); a.title = 'Feil'; a.message = f.err; await a.presentAlert(); } done('Feil: ' + f.err); return; }
  if (!f.list.length) { if (!quiet) { const a = new Alert(); a.title = 'Ikke funnet'; a.message = 'Ingen produkter med «' + q + '»'; await a.presentAlert(); } done('Ingen treff på ' + q); return; }
  if (f.list.length === 1) ean = f.list[0].e;
  else if (quiet) { done(f.list.slice(0, 40).map(lbl).join('\n')); return; }
  else {
    const a = new Alert(); a.title = f.list.length + ' treff på «' + q + '»'; a.message = f.list.length > 30 ? 'Viser de 30 første. Snevre inn søket.' : '';
    f.list.slice(0, 30).forEach(r => a.addAction(lbl(r))); a.addCancelAction('Avbryt');
    const i = await a.presentSheet();
    if (i === -1) { Script.complete(); return; }
    ean = f.list[i].e;
  }
}
const out = await call('show', ean);

if (out.err) {
  if (!quiet) { const a = new Alert(); a.title = 'Feil'; a.message = out.err; await a.presentAlert(); }
  done('Feil: ' + out.err);
} else if (!out.res.length) {
  if (!quiet) { const a = new Alert(); a.title = 'Ikke funnet'; a.message = ean + ' finnes ikke i ' + pdfName(); await a.presentAlert(); }
  done('Ikke funnet: ' + ean);
} else {
  const imgs = out.res.map(r => Image.fromData(Data.fromBase64String(r.img)));
  if (quiet) done(imgs.length === 1 ? imgs[0] : imgs);
  else {
    Script.setShortcutOutput(out.res.map(r => r.t).join(' | '));
    for (const im of imgs) await QuickLook.present(im, false);
    Script.complete();
  }
}
