"use strict";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const canvas = $("#board");
const ctx = canvas.getContext("2d");
let DPR = 1, VW = 0, VH = 0;

const S = {
  boardId: null,
  name: "",
  created: 0,
  theme: "cork",
  thumb: null,
  objects: [],
  strings: [],
  holes: [],
  images: {},
  cam: { x: 0, y: 0, z: 1 },
  camAnim: null,
  sel: new Set(),
  selString: null,
  tool: "select",
  hist: [],
  hIdx: -1,
  dirty: true,
  flash: false,
  timeline: false,
  mouse: { x: 0, y: 0 },
  drag: null,
  space: false,
  exportFmt: "png",
  textKind: "note",
  clip: null,
};

let IDX = new Map();
function reindex() { IDX = new Map(S.objects.map((o) => [o.id, o])); }

const skipPriv = (k, v) => (k && k[0] === "_" ? undefined : v);
const cleanCopy = (x) => JSON.parse(JSON.stringify(x, skipPriv));
const isTyping = (t) => t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);

// ============================================================
// Câmera
// ============================================================
const toWorld = (sx, sy) => [sx / S.cam.z + S.cam.x, sy / S.cam.z + S.cam.y];
const toScreen = (wx, wy) => [(wx - S.cam.x) * S.cam.z, (wy - S.cam.y) * S.cam.z];
const viewH = () => VH - (S.timeline ? 210 : 0);
const viewCenter = () => toWorld(VW / 2, viewH() / 2);

function resize() {
  const wasHidden = VW < 50;
  DPR = window.devicePixelRatio || 1;
  VW = window.innerWidth;
  VH = window.innerHeight;
  // janela aberta minimizada/oculta: enquadra de novo quando ganhar tamanho
  if (wasHidden && VW >= 50 && S.boardId && S.pendingFit) { S.pendingFit = false; fitAll(false); }
  canvas.width = Math.round(VW * DPR);
  canvas.height = Math.round(VH * DPR);
  S.dirty = true;
}

function setZoom(z, sx = VW / 2, sy = viewH() / 2) {
  z = clamp(z, 0.08, 6);
  const [wx, wy] = toWorld(sx, sy);
  S.cam.z = z;
  S.cam.x = wx - sx / z;
  S.cam.y = wy - sy / z;
  S.camAnim = null;
  S.dirty = true;
  updateZoomLabel();
  scheduleSave(true);
}

function animateCam(cx, cy, z) {
  z = clamp(z, 0.08, 6);
  S.camAnim = {
    x0: S.cam.x, y0: S.cam.y, z0: S.cam.z,
    tx: cx - VW / 2 / z, ty: cy - viewH() / 2 / z, tz: z,
    t0: performance.now(), dur: 380,
  };
}

function contentBounds() {
  let b = null;
  const add = (x0, y0, x1, y1) => {
    if (!b) b = { x0, y0, x1, y1 };
    else { b.x0 = Math.min(b.x0, x0); b.y0 = Math.min(b.y0, y0); b.x1 = Math.max(b.x1, x1); b.y1 = Math.max(b.y1, y1); }
  };
  for (const o of S.objects) {
    const w = worldBounds(o);
    add(w.x0, w.y0, w.x1, w.y1);
  }
  for (const s of S.strings) for (const p of s._pts || []) add(p.x, p.y, p.x, p.y);
  return b;
}

function fitAll(animated = true) {
  if (VW < 50 || VH < 50) { S.pendingFit = true; return; }
  const b = contentBounds();
  if (!b) { animated ? animateCam(0, 0, 1) : setCamCenter(0, 0, 1); return; }
  const w = b.x1 - b.x0 + 160, hh = b.y1 - b.y0 + 160;
  const z = clamp(Math.min(VW / w, (viewH() - 70) / hh), 0.08, 1.5);
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2 - 25 / z;
  animated ? animateCam(cx, cy, z) : setCamCenter(cx, cy, z);
}

function setCamCenter(cx, cy, z) {
  S.cam.z = z;
  S.cam.x = cx - VW / 2 / z;
  S.cam.y = cy - viewH() / 2 / z;
  S.dirty = true;
  updateZoomLabel();
}

function updateZoomLabel() {
  $("#zoomVal").textContent = Math.round(S.cam.z * 100) + "%";
}

// ============================================================
// Física
// ============================================================
function ropeEnds(s) {
  let A = null, B = null;
  if (s.a) { const o = IDX.get(s.a); if (o) A = pinWorld(o); }
  else if (s._grab === "a") A = s._grabPos;
  if (s.b) { const o = IDX.get(s.b); if (o) B = pinWorld(o); }
  else if (s._grab === "b") B = s._grabPos;
  return [A, B];
}

const sameEnd = (p, q) => (!p && !q) || (p && q && Math.abs(p[0] - q[0]) < 0.01 && Math.abs(p[1] - q[1]) < 0.01);

function wakeAll() { for (const s of S.strings) { s._sleep = false; s._still = 0; } }

function stepPhysics() {
  let active = false;
  for (const s of S.strings) {
    const [A, B] = ropeEnds(s);
    if (!s._pts) {
      const a = A || (s.fa ? [s.fa.x, s.fa.y] : B ? [B[0] - 40, B[1] + 60] : [0, 0]);
      const b = B || (s.fb ? [s.fb.x, s.fb.y] : [a[0] + 40, a[1] + 60]);
      ropeInit(s, a, b);
    }
    if (s._sleep && sameEnd(A, s._lastA) && sameEnd(B, s._lastB)) continue;
    s._sleep = false;
    const mv = ropeStep(s, A, B);
    s._lastA = A && [A[0], A[1]];
    s._lastB = B && [B[0], B[1]];
    if (mv < 0.03) { if (++s._still > 40) s._sleep = true; }
    else s._still = 0;
    active = true;
  }
  return active;
}

// Guarda a posição das pontas soltas para salvar.
function syncFreeEnds() {
  for (const s of S.strings) {
    const P = s._pts;
    if (!P) continue;
    if (!s.a) s.fa = { x: Math.round(P[0].x), y: Math.round(P[0].y) };
    else delete s.fa;
    if (!s.b) s.fb = { x: Math.round(P[P.length - 1].x), y: Math.round(P[P.length - 1].y) };
    else delete s.fb;
  }
}

// ============================================================
// Desenho
// ============================================================
function inView(b, v) {
  return b.x1 >= v.x0 && b.x0 <= v.x1 && b.y1 >= v.y0 && b.y0 <= v.y1;
}

function drawScene(c, view, k, live) {
  c.fillStyle = getPattern(c, S.theme);
  c.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
  if (THEMES[S.theme].holes) for (const hl of S.holes) {
    if (hl.x > view.x0 && hl.x < view.x1 && hl.y > view.y0 && hl.y < view.y1) drawHole(c, hl.x, hl.y);
  }
  for (const o of S.objects) {
    if (!inView(worldBounds(o), view)) continue;
    drawObject(c, o, k);
  }
  for (const s of S.strings) drawString(c, s, live && S.selString === s.id);
  for (const o of S.objects) {
    if (!hasPin(o)) continue;
    const [x, y] = pinWorld(o);
    if (x < view.x0 - 20 || x > view.x1 + 20 || y < view.y0 - 20 || y > view.y1 + 20) continue;
    drawPin(c, x, y, o.type === "pin" ? o.color || "#d64541" : o.pinColor || "#d64541", pinSize(o));
  }
}

function draw() {
  const z = S.cam.z;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.setTransform(DPR * z, 0, 0, DPR * z, -S.cam.x * z * DPR, -S.cam.y * z * DPR);
  const view = { x0: S.cam.x, y0: S.cam.y, x1: S.cam.x + VW / z, y1: S.cam.y + VH / z };
  drawScene(ctx, view, DPR * z, true);

  const d = S.drag;
  if (d && d.temp) drawObject(ctx, d.temp, DPR * z);
  if (d && d.mode === "pen" && d.pts.length) {
    DRAW.pen(ctx, { pts: d.pts, color: S.penColor, size: S.penSize });
  }
  if (d && d.mode === "link") {
    const [ax, ay] = pinWorld(d.o);
    const [bx, by] = d.target ? pinWorld(d.target) : [d.wx1, d.wy1];
    const sag = Math.min(120, Math.hypot(bx - ax, by - ay) * 0.18);
    ctx.strokeStyle = S.stringColor || "#c62828";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + sag, bx, by);
    ctx.stroke();
  }

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawOverlay();
}

function badgePos(o) {
  const b = polyBounds(shapePoly(o));
  return toScreen(...localToWorld(o, b.x1, b.y0));
}

function selectionFrame() {
  const objs = [...S.sel].map((id) => IDX.get(id)).filter(Boolean);
  if (!objs.length) return null;
  const z = S.cam.z;
  if (objs.length === 1) {
    const o = objs[0];
    const b = polyBounds(shapePoly(o));
    const s = o.s || 1;
    const pad = 6 / (z * s);
    const loc = [[b.x0 - pad, b.y0 - pad], [b.x1 + pad, b.y0 - pad], [b.x1 + pad, b.y1 + pad], [b.x0 - pad, b.y1 + pad]];
    const corners = loc.map(([x, y]) => toScreen(...localToWorld(o, x, y)));
    const isPin = o.type === "pin";
    const midX = (b.x0 + b.x1) / 2;
    return {
      single: true, o, corners,
      handles: !isPin,
      topMid: toScreen(...localToWorld(o, midX, b.y0 - pad)),
      rotH: isPin ? null : toScreen(...localToWorld(o, midX, b.y0 - pad - 26 / (z * s))),
    };
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of objs) {
    const w = worldBounds(o);
    x0 = Math.min(x0, w.x0); y0 = Math.min(y0, w.y0); x1 = Math.max(x1, w.x1); y1 = Math.max(y1, w.y1);
  }
  const [sx0, sy0] = toScreen(x0, y0), [sx1, sy1] = toScreen(x1, y1);
  const p = 8;
  return {
    single: false, objs,
    corners: [[sx0 - p, sy0 - p], [sx1 + p, sy0 - p], [sx1 + p, sy1 + p], [sx0 - p, sy1 + p]],
    handles: true, rotH: null,
    center: [(x0 + x1) / 2, (y0 + y1) / 2],
  };
}

function drawOverlay() {
  const z = S.cam.z;
  // Selo de link: clicável, abre o endereço
  if (z > 0.18) {
    for (const o of S.objects) {
      if (!effectiveUrl(o)) continue;
      const [x, y] = badgePos(o);
      if (x < -20 || y < -20 || x > VW + 20 || y > VH + 20) continue;
      ctx.fillStyle = "#1a73e8";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - 3.5, y + 3.5);
      ctx.lineTo(x + 4, y - 4);
      ctx.moveTo(x - 0.5, y - 4);
      ctx.lineTo(x + 4, y - 4);
      ctx.lineTo(x + 4, y + 0.5);
      ctx.stroke();
    }
  }

  if (S.flash) {
    const { x, y } = S.mouse;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 300);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, "rgba(0,0,0,0.06)");
    g.addColorStop(1, "rgba(6,4,3,0.93)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VW, VH);
  }

  const fr = selectionFrame();
  if (fr) {
    ctx.strokeStyle = "#1a8cff";
    ctx.lineWidth = 1.5;
    if (!fr.single) {
      ctx.setLineDash([4, 4]);
      for (const o of fr.objs) {
        const poly = worldPoly(o).map(([x, y]) => toScreen(x, y));
        pathPoly(ctx, poly);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    pathPoly(ctx, fr.corners);
    ctx.stroke();
    if (fr.rotH) {
      ctx.beginPath();
      ctx.moveTo(...fr.topMid);
      ctx.lineTo(...fr.rotH);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(fr.rotH[0], fr.rotH[1], 6, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    if (fr.handles) {
      ctx.fillStyle = "#fff";
      for (const [x, y] of fr.corners) {
        ctx.fillRect(x - 4.5, y - 4.5, 9, 9);
        ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
      }
    }
  }

  const d = S.drag;
  if (d && d.mode === "marquee") {
    const [x0, y0] = toScreen(d.wx0, d.wy0), [x1, y1] = toScreen(d.wx1, d.wy1);
    ctx.fillStyle = "rgba(26,140,255,0.08)";
    ctx.strokeStyle = "rgba(26,140,255,0.8)";
    ctx.lineWidth = 1;
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
  }
  if (d && d.mode === "cut") {
    const [x0, y0] = toScreen(d.wx0, d.wy0), [x1, y1] = toScreen(d.wx1, d.wy1);
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.strokeStyle = "rgba(20,20,20,0.9)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (d && d.mode === "link" && d.target) {
    const [x, y] = toScreen(...pinWorld(d.target));
    ctx.strokeStyle = "#1a8cff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, TAU);
    ctx.stroke();
  }
}

// ============================================================
// Laço principal
// ============================================================
function frame(t) {
  if (S.camAnim) {
    const a = S.camAnim;
    let p = Math.min(1, (t - a.t0) / a.dur);
    p = 1 - Math.pow(1 - p, 3);
    S.cam.z = lerp(a.z0, a.tz, p);
    S.cam.x = lerp(a.x0, a.tx, p);
    S.cam.y = lerp(a.y0, a.ty, p);
    if (p >= 1) { S.camAnim = null; scheduleSave(true); }
    S.dirty = true;
    updateZoomLabel();
  }
  const active = stepPhysics();
  if (S.dirty || active) {
    draw();
    S.dirty = false;
  }
  requestAnimationFrame(frame);
}

// ============================================================
// Histórico (desfazer / refazer)
// ============================================================
function snapshot() {
  syncFreeEnds();
  return JSON.stringify({ o: S.objects, s: S.strings, h: S.holes }, skipPriv);
}

function resetHistory() {
  S.hist = [snapshot()];
  S.hIdx = 0;
  updateUndoBtns();
}

function commit() {
  const snap = snapshot();
  if (S.hist[S.hIdx] === snap) return;
  S.hist = S.hist.slice(0, S.hIdx + 1);
  S.hist.push(snap);
  if (S.hist.length > 51) S.hist.shift();
  S.hIdx = S.hist.length - 1;
  updateUndoBtns();
  scheduleSave();
  renderTimeline();
}

let commitTimer = 0;
function commitSoon() {
  clearTimeout(commitTimer);
  commitTimer = setTimeout(commit, 400);
}

function restore(snap) {
  const d = JSON.parse(snap);
  const oldPts = new Map(S.strings.map((s) => [s.id, s._pts]));
  S.objects = d.o;
  S.strings = d.s;
  S.holes = d.h;
  for (const s of S.strings) {
    const p = oldPts.get(s.id);
    if (p) s._pts = p;
  }
  reindex();
  for (const id of [...S.sel]) if (!IDX.has(id)) S.sel.delete(id);
  if (S.selString && !S.strings.some((s) => s.id === S.selString)) S.selString = null;
  wakeAll();
  onSelChange();
  scheduleSave();
  renderTimeline();
  syncAllLinkThumbs();
}

function undo() {
  if (S.hIdx <= 0) return;
  S.hIdx--;
  restore(S.hist[S.hIdx]);
  updateUndoBtns();
}
function redo() {
  if (S.hIdx >= S.hist.length - 1) return;
  S.hIdx++;
  restore(S.hist[S.hIdx]);
  updateUndoBtns();
}
function updateUndoBtns() {
  $("#btnUndo").disabled = S.hIdx <= 0;
  $("#btnRedo").disabled = S.hIdx >= S.hist.length - 1;
}

// ============================================================
// Armazenamento
// ============================================================
let saveTimer = 0, lastThumb = 0;

function setSaveStatus(t) { $("#saveStatus").textContent = t; }

function scheduleSave(quiet) {
  if (!quiet) setSaveStatus("Salvando…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, quiet ? 1200 : 600);
}

function currentRecord() {
  syncFreeEnds();
  const images = {};
  for (const o of S.objects) if (o.img && S.images[o.img]) images[o.img] = S.images[o.img];
  return {
    id: S.boardId,
    name: S.name,
    created: S.created,
    updated: Date.now(),
    theme: S.theme,
    camera: { x: S.cam.x, y: S.cam.y, z: S.cam.z },
    objects: cleanCopy(S.objects),
    strings: cleanCopy(S.strings),
    holes: S.holes.slice(),
    images,
    thumb: S.thumb,
  };
}

async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!S.boardId) return;
  if (Date.now() - lastThumb > 4000) {
    const c = renderToCanvas(1, 260);
    S.thumb = c ? c.toDataURL("image/jpeg", 0.72) : null;
    lastThumb = Date.now();
  }
  try {
    await Store.put(currentRecord());
    setSaveStatus("Salvo");
  } catch (err) {
    setSaveStatus("Erro ao salvar");
    toast("Não foi possível salvar: " + (err && err.message));
  }
}

async function flushSave() {
  if (saveTimer) await saveNow();
}

function ensureImage(id) {
  return new Promise((res) => {
    if (!id || !S.images[id]) return res(null);
    const cached = IMG.get(id);
    if (cached) {
      if (cached.complete) return res(cached);
      cached.addEventListener("load", () => res(cached), { once: true });
      return;
    }
    const im = new Image();
    im.onload = () => { S.dirty = true; res(im); };
    im.onerror = () => res(null);
    im.src = S.images[id];
    IMG.set(id, im);
  });
}

function loadRecord(rec) {
  S.boardId = rec.id;
  S.name = rec.name || "Sem nome";
  S.created = rec.created || Date.now();
  S.theme = THEMES[rec.theme] ? rec.theme : "cork";
  S.thumb = rec.thumb || null;
  S.objects = rec.objects || [];
  S.strings = rec.strings || [];
  S.holes = rec.holes || [];
  S.images = rec.images || {};
  IMG.clear();
  for (const o of S.objects) if (o.img) ensureImage(o.img);
  reindex();
  S.sel = new Set();
  S.selString = null;
  S.drag = null;
  lastThumb = 0;
  if (rec.camera && isFinite(rec.camera.z)) {
    S.cam = { x: rec.camera.x, y: rec.camera.y, z: rec.camera.z };
    updateZoomLabel();
  } else {
    stepPhysics();
    fitAll(false);
  }
  resetHistory();
  syncAllLinkThumbs();
  $("#boardName").textContent = S.name;
  document.title = S.name + " · Quadro de Investigação";
  renderThemeList();
  onSelChange();
  renderTimeline();
  setSaveStatus("Salvo");
  S.dirty = true;
  try { localStorage.setItem("quadroInvestigacao.last", S.boardId); } catch {}
}

async function openBoard(id) {
  await flushSave();
  const rec = await Store.get(id);
  if (!rec) { toast("Quadro não encontrado"); return; }
  loadRecord(rec);
  closeBoards();
}

async function createBoard(name, withDemo) {
  await flushSave();
  const rec = newBoardRecord(name);
  await Store.put(rec);
  loadRecord(rec);
  if (withDemo) buildDemo();
  setCamCenter(0, 0, 1);
  fitAll(false);
  await saveNow();
}

function buildDemo() {
  const add = (o) => {
    o.id = uid();
    o.s = 1;
    if (o.angle == null) o.angle = 0;
    S.objects.push(o);
    return o;
  };
  const plate = add({ type: "plate", text: "Nº 001 – O sumiço", x: 0, y: -330, angle: -0.01 });
  const note = add({ type: "note", text: "SUSPEITO?\nviu alguém às 22h", color: "#f7dc6f", x: -420, y: -40, angle: -0.06 });
  const label = add({ type: "label", text: "SIGA O DINHEIRO", x: 420, y: -80, angle: 0.04 });
  const ev = add({ type: "event", text: "Última vez visto no café", date: todayIso(), time: "22:10", x: -380, y: 300, angle: 0.03 });
  const link = add({ type: "link", url: "https://pt.wikipedia.org/wiki/Detetive", title: "Wikipédia: Detetive", x: 400, y: 280, angle: -0.03 });
  add({ type: "mark", kind: "q", x: 10, y: 60, angle: 0.1 });
  const str = (a, b) => S.strings.push({ id: uid(), a: a.id, b: b.id, color: "#c62828", mode: "slack", size: 2.6, label: "" });
  str(plate, note);
  str(plate, label);
  str(note, ev);
  str(label, link);
  reindex();
  resetHistory();
}

// ============================================================
// Objetos
// ============================================================
function onSelChange() {
  renderInspector();
  highlightTimeline();
  S.dirty = true;
}

function addObject(o, opts = {}) {
  o.id = uid();
  if (o.x == null) {
    const [cx, cy] = opts.at || viewCenter();
    o.x = cx + (Math.random() - 0.5) * 80;
    o.y = cy + (Math.random() - 0.5) * 60;
  }
  if (o.angle == null) o.angle = TYPES[o.type].paper || o.type === "stamp" ? (Math.random() - 0.5) * 0.08 : 0;
  if (o.s == null) o.s = 1;
  S.objects.push(o);
  reindex();
  if (opts.select !== false) {
    S.sel = new Set([o.id]);
    S.selString = null;
    onSelChange();
  }
  commit();
  S.dirty = true;
  return o;
}

async function addPhotoFiles(files, at) {
  let i = 0;
  const [cx, cy] = at || viewCenter();
  for (const f of files) {
    if (!f.type.startsWith("image/")) continue;
    try {
      const raw = await readFileAsDataURL(f);
      const { url, w, h: hh } = await downscaleDataURL(raw);
      const imgId = uid();
      S.images[imgId] = url;
      await ensureImage(imgId);
      const k = Math.min(2, 280 / Math.max(w, hh));
      addObject({
        type: "photo", img: imgId, iw: Math.round(w * k), ih: Math.round(hh * k), caption: "",
        style: S.photoStyle || "polaroid",
        x: cx + i * 36, y: cy + i * 36,
      });
      i++;
    } catch {
      toast("Não consegui abrir " + f.name);
    }
  }
}

function addLink(url, title, at) {
  const u = normalizeUrl(url);
  if (!u) { toast("Endereço inválido"); return null; }
  const o = { type: "link", url: u, title: title || "" };
  if (at) { o.x = at[0]; o.y = at[1]; }
  const r = addObject(o);
  syncLinkThumb(o);
  return r;
}

// Miniatura de vídeo do YouTube no cartão de link.
// o.vid = id do vídeo cuja miniatura está em o.img; o.thumb === false esconde.
const THUMB_BUSY = new Map(); // id do vídeo -> Promise
const VID_IMG = new Map(); // id do vídeo -> id da imagem já baixada (nesta sessão)

function applyLinkThumb(o, vid, imgId) {
  if (o.vid === vid && o.img === imgId) return false;
  o.vid = vid;
  o.img = imgId;
  ensureImage(imgId);
  return true;
}

async function syncLinkThumb(o, { quiet = false } = {}) {
  if (!o || o.type !== "link") return;
  const vid = youtubeId(o.url);
  if (!vid) {
    if (o.vid || o.img) { o.vid = null; o.img = null; touched(); }
    return;
  }
  if (o.vid === vid && o.img && S.images[o.img]) { VID_IMG.set(vid, o.img); return; }
  // já baixada antes (outro cartão, ou desfazer/refazer): reaproveita sem internet
  const known = VID_IMG.get(vid);
  if (known && S.images[known]) { if (applyLinkThumb(o, vid, known)) touched(); return; }
  const oid = o.id;
  const wantTitle = !o.title;
  try {
    let job = THUMB_BUSY.get(vid);
    if (!job) {
      job = Promise.all([fetchYoutubeThumb(vid), fetchYoutubeTitle(vid).catch(() => null)]);
      THUMB_BUSY.set(vid, job);
      job.finally(() => THUMB_BUSY.delete(vid)).catch(() => {});
    }
    const [th, meta] = await job;
    let imgId = VID_IMG.get(vid);
    if (!imgId || !S.images[imgId]) {
      imgId = uid();
      S.images[imgId] = th.url;
      VID_IMG.set(vid, imgId);
    }
    await ensureImage(imgId);
    // o objeto pode ter sido trocado (desfazer) ou mudado enquanto baixava
    const cur = IDX.get(oid);
    if (!cur || youtubeId(cur.url) !== vid) return;
    applyLinkThumb(cur, vid, imgId);
    if (wantTitle && !cur.title && meta && meta.title) cur.title = meta.title;
    touched();
    if (S.sel.has(oid) && !$("#inspector").contains(document.activeElement)) renderInspector();
  } catch {
    if (!quiet) toast("Não consegui baixar a miniatura do vídeo (sem internet?)");
  }
}

function syncAllLinkThumbs() {
  for (const o of S.objects) if (o.type === "link") syncLinkThumb(o, { quiet: true });
}

function selectedObjects() {
  return S.objects.filter((o) => S.sel.has(o.id));
}

function deleteSelection() {
  let changed = false;
  if (S.selString) {
    S.strings = S.strings.filter((s) => s.id !== S.selString);
    S.selString = null;
    changed = true;
  }
  if (S.sel.size) {
    const ids = S.sel;
    S.objects = S.objects.filter((o) => !ids.has(o.id));
    // linhas presas a peças apagadas ficam com a ponta solta
    S.strings = S.strings.filter((s) => {
      const aDel = ids.has(s.a), bDel = ids.has(s.b);
      if (!aDel && !bDel) return true;
      if ((aDel || !s.a) && (bDel || !s.b)) return false;
      if (aDel) s.a = null;
      if (bDel) s.b = null;
      s.len = s._pts ? ropeLength(s._pts) : 150;
      s._sleep = false;
      return true;
    });
    S.sel = new Set();
    reindex();
    changed = true;
  }
  if (changed) { onSelChange(); commit(); }
}

function duplicateSelection() {
  const src = selectedObjects();
  if (!src.length) return;
  const map = new Map();
  const added = src.map((o) => {
    const c = cleanCopy(o);
    c.id = uid();
    c.x += 30;
    c.y += 30;
    map.set(o.id, c.id);
    return c;
  });
  S.objects.push(...added);
  for (const s of [...S.strings]) {
    if (map.has(s.a) && map.has(s.b)) S.strings.push({ ...cleanCopy(s), id: uid(), a: map.get(s.a), b: map.get(s.b) });
  }
  reindex();
  S.sel = new Set(added.map((o) => o.id));
  onSelChange();
  commit();
}

function copySelection() {
  const objs = selectedObjects().map(cleanCopy);
  if (!objs.length) return false;
  const ids = new Set(objs.map((o) => o.id));
  const strs = S.strings.filter((s) => ids.has(s.a) && ids.has(s.b)).map(cleanCopy);
  const images = {};
  for (const o of objs) if (o.img) images[o.img] = S.images[o.img];
  S.clip = { qi: 1, objects: objs, strings: strs, images };
  const text = JSON.stringify(S.clip);
  if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
  toast(objs.length === 1 ? "1 item copiado" : `${objs.length} itens copiados`);
  return true;
}

function pastePayload(p, at) {
  if (!p || !Array.isArray(p.objects) || !p.objects.length) return;
  Object.assign(S.images, p.images || {});
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of p.objects) { x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y); x1 = Math.max(x1, o.x); y1 = Math.max(y1, o.y); }
  const [cx, cy] = at || viewCenter();
  const dx = cx - (x0 + x1) / 2, dy = cy - (y0 + y1) / 2;
  const map = new Map();
  const added = p.objects.map((o) => {
    const c = cleanCopy(o);
    c.id = uid();
    c.x += dx;
    c.y += dy;
    map.set(o.id, c.id);
    if (c.img) ensureImage(c.img);
    return c;
  });
  S.objects.push(...added);
  for (const s of p.strings || []) {
    if (map.has(s.a) && map.has(s.b)) S.strings.push({ ...cleanCopy(s), id: uid(), a: map.get(s.a), b: map.get(s.b) });
  }
  reindex();
  S.sel = new Set(added.map((o) => o.id));
  S.selString = null;
  onSelChange();
  commit();
}

function reorder(front) {
  const sel = selectedObjects();
  if (!sel.length) return;
  const rest = S.objects.filter((o) => !S.sel.has(o.id));
  S.objects = front ? [...rest, ...sel] : [...sel, ...rest];
  commit();
  S.dirty = true;
}

function createString(aId, bId) {
  if (!aId || !bId || aId === bId) return;
  S.strings.push({ id: uid(), a: aId, b: bId, color: S.stringColor || "#c62828", mode: "slack", size: 2.6, label: "" });
  commit();
}

// Tesoura: corta linhas e papéis que a lâmina atravessar por inteiro.
function performCut(ax, ay, bx, by) {
  if (Math.hypot(bx - ax, by - ay) < 4) return;
  let changed = false;
  const strings = [];
  for (const s of S.strings) {
    const P = s._pts;
    let hit = null, at = -1;
    if (P) {
      for (let i = 0; i < P.length - 1 && !hit; i++) {
        hit = segIntersect(ax, ay, bx, by, P[i].x, P[i].y, P[i + 1].x, P[i + 1].y);
        if (hit) at = i;
      }
    }
    if (!hit) { strings.push(s); continue; }
    strings.push(...splitRope(s, at, hit.x, hit.y));
    if (S.selString === s.id) S.selString = null;
    changed = true;
  }
  S.strings = strings;

  const out = [];
  for (const o of S.objects) {
    out.push(o);
    if (!TYPES[o.type].paper) continue;
    const [lax, lay] = worldToLocal(o, ax, ay), [lbx, lby] = worldToLocal(o, bx, by);
    const poly = shapePoly(o);
    let cnt = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      if (segIntersect(lax, lay, lbx, lby, p[0], p[1], q[0], q[1])) cnt++;
    }
    if (cnt < 2) continue;
    let p1 = clipHalfPlane(poly, lax, lay, lbx, lby, 1);
    let p2 = clipHalfPlane(poly, lax, lay, lbx, lby, -1);
    // a peça que mantém o id (e as linhas) é a que ficou com a tachinha original
    const [px, py] = pinLocal(o);
    if (!pointInPoly(px, py, p1) && pointInPoly(px, py, p2)) [p1, p2] = [p2, p1];
    if (p1.length < 3 || p2.length < 3 || polyArea(p1) < 150 || polyArea(p2) < 150) continue;
    const c = cleanCopy(o);
    c.id = uid();
    o.clip = p1;
    c.clip = p2;
    // afasta as duas metades um pouco, cada uma para o seu lado
    const [c1x, c1y] = polyCentroid(p1), [c2x, c2y] = polyCentroid(p2);
    const L = Math.hypot(c1x - c2x, c1y - c2y) || 1;
    const [nx, ny] = rot((c1x - c2x) / L, (c1y - c2y) / L, o.angle || 0);
    o.x += nx * 6; o.y += ny * 6;
    c.x -= nx * 6; c.y -= ny * 6;
    out.push(c);
    changed = true;
  }
  if (changed) {
    S.objects = out;
    reindex();
    S.sel = new Set();
    onSelChange();
    commit();
  }
}

// ============================================================
// Hit tests
// ============================================================
function hitBadge(sx, sy) {
  if (S.cam.z <= 0.18) return null;
  for (let i = S.objects.length - 1; i >= 0; i--) {
    const o = S.objects[i];
    if (!effectiveUrl(o)) continue;
    const [x, y] = badgePos(o);
    if (Math.hypot(sx - x, sy - y) < 13) return o;
  }
  return null;
}

function hitPin(wx, wy, exclude) {
  for (let i = S.objects.length - 1; i >= 0; i--) {
    const o = S.objects[i];
    if (!hasPin(o) || o.id === exclude) continue;
    const [x, y] = pinWorld(o);
    if (Math.hypot(wx - x, wy - y) < Math.max(10 * pinSize(o), 7 / S.cam.z)) return o;
  }
  return null;
}

function hitObject(wx, wy) {
  for (let i = S.objects.length - 1; i >= 0; i--) {
    const o = S.objects[i];
    if (o.type === "pin") {
      const [x, y] = pinWorld(o);
      if (Math.hypot(wx - x, wy - y) < 11) return o;
      continue;
    }
    const [lx, ly] = worldToLocal(o, wx, wy);
    if (pointInPoly(lx, ly, shapePoly(o))) return o;
  }
  return null;
}

function hitPinnable(wx, wy, exclude) {
  const p = hitPin(wx, wy, exclude);
  if (p) return p;
  const o = hitObject(wx, wy);
  return o && hasPin(o) && o.id !== exclude ? o : null;
}

function hitFreeEnd(wx, wy) {
  const r = 12 / S.cam.z;
  for (const s of S.strings) {
    const P = s._pts;
    if (!P) continue;
    if (!s.a && Math.hypot(P[0].x - wx, P[0].y - wy) < r) return { s, end: "a" };
    if (!s.b && Math.hypot(P[P.length - 1].x - wx, P[P.length - 1].y - wy) < r) return { s, end: "b" };
  }
  return null;
}

function hitString(wx, wy) {
  const r = 6 / S.cam.z;
  for (let k = S.strings.length - 1; k >= 0; k--) {
    const P = S.strings[k]._pts;
    if (!P) continue;
    for (let i = 0; i < P.length - 1; i++) {
      if (distToSeg(wx, wy, P[i].x, P[i].y, P[i + 1].x, P[i + 1].y) < r) return S.strings[k];
    }
  }
  return null;
}

function hitHandle(fr, sx, sy) {
  if (fr.rotH && Math.hypot(sx - fr.rotH[0], sy - fr.rotH[1]) < 10) return { kind: "rotate" };
  if (fr.handles) {
    for (let i = 0; i < 4; i++) {
      if (Math.hypot(sx - fr.corners[i][0], sy - fr.corners[i][1]) < 9) return { kind: "resize", i };
    }
  }
  return null;
}

// ============================================================
// Ferramentas e ponteiro
// ============================================================
const pointers = new Map();

function setTool(t) {
  S.tool = t;
  $$(".tool").forEach((b) => b.classList.toggle("on", b.dataset.tool === t));
  setCursor(cursorFor(t));
}

function cursorFor(t) {
  return t === "hand" ? "grab" : t === "select" ? "default" : "crosshair";
}

function setCursor(c) {
  if (canvas.style.cursor !== c) canvas.style.cursor = c;
}

function startMove(wx, wy) {
  S.drag = {
    mode: "move", wx0: wx, wy0: wy, moved: false,
    items: selectedObjects().map((o) => ({ o, x: o.x, y: o.y, pin: hasPin(o) ? pinWorld(o) : null })),
  };
}

function onPointerDown(e) {
  closePops();
  if (document.activeElement && isTyping(document.activeElement)) document.activeElement.blur();
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { startPinch(); return; }
  if (pointers.size > 2) return;

  const sx = e.clientX, sy = e.clientY;
  const [wx, wy] = toWorld(sx, sy);
  S.camAnim = null;

  if (e.button === 1 || S.space || S.tool === "hand") {
    e.preventDefault();
    S.drag = { mode: "pan", sx, sy, cx: S.cam.x, cy: S.cam.y };
    setCursor("grabbing");
    return;
  }
  if (e.button !== 0) return;

  switch (S.tool) {
    case "select": return downSelect(e, sx, sy, wx, wy);
    case "pin":
      addObject({ type: "pin", x: wx, y: wy, color: S.pinColor || "#d64541", angle: 0 }, { select: false });
      return;
    case "arrow":
    case "tape":
      S.drag = { mode: "create", kind: S.tool, wx0: wx, wy0: wy, temp: null };
      return;
    case "pen":
      S.drag = { mode: "pen", pts: [[wx, wy]] };
      return;
    case "scissors":
      S.drag = { mode: "cut", wx0: wx, wy0: wy, wx1: wx, wy1: wy };
      return;
  }
}

function downSelect(e, sx, sy, wx, wy) {
  const badge = hitBadge(sx, sy);
  if (badge) { openUrl(effectiveUrl(badge)); return; }

  const fr = selectionFrame();
  if (fr) {
    const hnd = hitHandle(fr, sx, sy);
    if (hnd) {
      if (hnd.kind === "rotate") {
        const o = fr.o;
        S.drag = { mode: "rotate", o, a0: o.angle || 0, start: Math.atan2(wy - o.y, wx - o.x) };
      } else if (fr.single) {
        const o = fr.o;
        S.drag = { mode: "resize", single: true, o, s0: o.s || 1, d0: Math.max(1, Math.hypot(wx - o.x, wy - o.y)) };
      } else {
        const [cx, cy] = fr.center;
        S.drag = {
          mode: "resize", single: false, cx, cy,
          d0: Math.max(1, Math.hypot(wx - cx, wy - cy)),
          items: fr.objs.map((o) => ({ o, x: o.x, y: o.y, s: o.s || 1 })),
        };
      }
      return;
    }
  }

  const pinObj = hitPin(wx, wy);
  if (pinObj) {
    S.drag = { mode: "pinpress", o: pinObj, sx, sy, wx, wy, shift: e.shiftKey };
    return;
  }

  const fe = hitFreeEnd(wx, wy);
  if (fe) {
    fe.s._grab = fe.end;
    fe.s._grabPos = [wx, wy];
    fe.s._sleep = false;
    S.drag = { mode: "freeEnd", s: fe.s };
    return;
  }

  const str = hitString(wx, wy);
  if (str) {
    S.sel = new Set();
    S.selString = str.id;
    onSelChange();
    return;
  }

  const o = hitObject(wx, wy);
  if (o) {
    const url = effectiveUrl(o);
    if ((e.ctrlKey || e.metaKey) && url) { openUrl(url); return; }
    if (e.shiftKey) {
      S.sel.has(o.id) ? S.sel.delete(o.id) : S.sel.add(o.id);
    } else if (!S.sel.has(o.id)) {
      S.sel = new Set([o.id]);
    }
    S.selString = null;
    onSelChange();
    if (S.sel.has(o.id)) {
      startMove(wx, wy);
      S.drag.clicked = o;
      S.drag.shift = e.shiftKey;
    }
    return;
  }

  if (!e.shiftKey) {
    S.sel = new Set();
    S.selString = null;
    onSelChange();
  }
  S.drag = { mode: "marquee", wx0: wx, wy0: wy, wx1: wx, wy1: wy, base: new Set(S.sel) };
}

function startPinch() {
  const [a, b] = [...pointers.values()];
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  S.drag = { mode: "pinch", d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), z0: S.cam.z, w0: toWorld(mx, my) };
}

function onPointerMove(e) {
  const sx = e.clientX, sy = e.clientY;
  S.mouse = { x: sx, y: sy };
  if (S.flash) S.dirty = true;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: sx, y: sy });
  const d = S.drag;
  if (!d) { updateHover(sx, sy); return; }
  const [wx, wy] = toWorld(sx, sy);
  const z = S.cam.z;

  switch (d.mode) {
    case "pinch": {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const nz = clamp((d.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / d.d0, 0.08, 6);
      S.cam.z = nz;
      S.cam.x = d.w0[0] - mx / nz;
      S.cam.y = d.w0[1] - my / nz;
      updateZoomLabel();
      break;
    }
    case "pan":
      S.cam.x = d.cx - (sx - d.sx) / z;
      S.cam.y = d.cy - (sy - d.sy) / z;
      break;
    case "move": {
      const dx = wx - d.wx0, dy = wy - d.wy0;
      if (!d.moved && Math.hypot(dx, dy) * z < 3) return;
      d.moved = true;
      for (const it of d.items) { it.o.x = it.x + dx; it.o.y = it.y + dy; }
      break;
    }
    case "pinpress":
      if (Math.hypot(sx - d.sx, sy - d.sy) < 5) return;
      if (d.o.type === "pin" && S.sel.has(d.o.id)) {
        startMove(d.wx, d.wy);
        return onPointerMove(e);
      }
      d.mode = "link";
      d.wx1 = wx;
      d.wy1 = wy;
      d.target = hitPinnable(wx, wy, d.o.id);
      break;
    case "link":
      d.wx1 = wx;
      d.wy1 = wy;
      d.target = hitPinnable(wx, wy, d.o.id);
      break;
    case "freeEnd": {
      const s = d.s;
      s._grabPos = [wx, wy];
      const other = s._grab === "a" ? (s.b && IDX.get(s.b)) : (s.a && IDX.get(s.a));
      if (other) {
        const [ox, oy] = pinWorld(other);
        s.len = Math.max(s.len || 0, Math.hypot(wx - ox, wy - oy) * 1.04);
      }
      s._sleep = false;
      break;
    }
    case "marquee": {
      d.wx1 = wx;
      d.wy1 = wy;
      const x0 = Math.min(d.wx0, wx), x1 = Math.max(d.wx0, wx), y0 = Math.min(d.wy0, wy), y1 = Math.max(d.wy0, wy);
      const sel = new Set(d.base);
      for (const o of S.objects) {
        const b = worldBounds(o);
        if (b.x0 >= x0 && b.x1 <= x1 && b.y0 >= y0 && b.y1 <= y1) sel.add(o.id);
      }
      S.sel = sel;
      break;
    }
    case "resize":
      if (d.single) {
        d.o.s = clamp((d.s0 * Math.hypot(wx - d.o.x, wy - d.o.y)) / d.d0, 0.1, 25);
      } else {
        const f = clamp(Math.hypot(wx - d.cx, wy - d.cy) / d.d0, 0.05, 50);
        for (const it of d.items) {
          it.o.x = d.cx + (it.x - d.cx) * f;
          it.o.y = d.cy + (it.y - d.cy) * f;
          it.o.s = clamp(it.s * f, 0.05, 25);
        }
      }
      d.changed = true;
      break;
    case "rotate": {
      let a = d.a0 + Math.atan2(wy - d.o.y, wx - d.o.x) - d.start;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      else if (Math.abs(a) < 0.06) a = 0; // volta ao reto quando chega perto
      d.o.angle = a;
      d.changed = true;
      break;
    }
    case "create": {
      const len = Math.hypot(wx - d.wx0, wy - d.wy0);
      if (len < 4) { d.temp = null; break; }
      const kind = d.kind;
      d.temp = {
        id: "tmp", type: kind, s: 1,
        x: (wx + d.wx0) / 2, y: (wy + d.wy0) / 2,
        angle: Math.atan2(wy - d.wy0, wx - d.wx0),
        len,
        thick: kind === "tape" ? S.tapeThick || 46 : 40,
        color: kind === "tape" ? S.tapeColor || "#efe3bf" : S.arrowColor || "#c62828",
        opacity: S.tapeOpacity ?? 0.6,
        size: S.arrowSize || 6,
      };
      break;
    }
    case "pen": {
      const last = d.pts[d.pts.length - 1];
      if (Math.hypot(wx - last[0], wy - last[1]) > 1.5 / z) d.pts.push([wx, wy]);
      break;
    }
    case "cut":
      d.wx1 = wx;
      d.wy1 = wy;
      break;
  }
  S.dirty = true;
}

function onPointerUp(e) {
  pointers.delete(e.pointerId);
  const d = S.drag;
  if (!d) return;
  if (d.mode === "pinch") {
    if (pointers.size === 0) { S.drag = null; scheduleSave(true); }
    return;
  }
  S.drag = null;
  const [wx, wy] = toWorld(e.clientX, e.clientY);

  switch (d.mode) {
    case "pan":
      setCursor(S.space ? "grab" : cursorFor(S.tool));
      scheduleSave(true);
      break;
    case "move":
      if (d.moved) {
        if (THEMES[S.theme].holes) {
          for (const it of d.items) {
            if (!it.pin) continue;
            const [nx, ny] = pinWorld(it.o);
            if (Math.hypot(nx - it.pin[0], ny - it.pin[1]) > 14) S.holes.push({ x: Math.round(it.pin[0]), y: Math.round(it.pin[1]) });
          }
          if (S.holes.length > 600) S.holes.splice(0, S.holes.length - 600);
        }
        commit();
      } else if (d.clicked && d.clicked.type === "doc" && !d.shift && e.button === 0) {
        // clique simples (sem arrastar) no documento abre o editor
        openDocEditor(d.clicked);
      }
      break;
    case "pinpress":
      if (d.shift) S.sel.has(d.o.id) ? S.sel.delete(d.o.id) : S.sel.add(d.o.id);
      else S.sel = new Set([d.o.id]);
      S.selString = null;
      onSelChange();
      break;
    case "link":
      if (d.target) createString(d.o.id, d.target.id);
      break;
    case "freeEnd": {
      const s = d.s;
      const otherId = s._grab === "a" ? s.b : s.a;
      const target = hitPinnable(wx, wy, otherId);
      if (target) {
        if (s._grab === "a") s.a = target.id;
        else s.b = target.id;
      }
      delete s._grab;
      delete s._grabPos;
      s._sleep = false;
      commit();
      break;
    }
    case "marquee":
      onSelChange();
      break;
    case "resize":
    case "rotate":
      if (d.changed) commit();
      break;
    case "create":
      if (d.temp && d.temp.len > 12) {
        const o = { ...d.temp };
        delete o.id;
        addObject(o, { select: false });
      }
      break;
    case "pen":
      finishPen(d.pts);
      break;
    case "cut":
      performCut(d.wx0, d.wy0, d.wx1, d.wy1);
      break;
  }
  S.dirty = true;
}

function finishPen(pts) {
  if (!pts.length) return;
  const size = S.penSize || 4;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  addObject({
    type: "pen", x: cx, y: cy, angle: 0,
    pts: pts.map(([x, y]) => [Math.round((x - cx) * 10) / 10, Math.round((y - cy) * 10) / 10]),
    w: x1 - x0 + size + 8, h: y1 - y0 + size + 8,
    color: S.penColor || "#1d1d1f", size,
  }, { select: false });
}

function updateHover(sx, sy) {
  if (S.space) return setCursor("grab");
  if (S.tool !== "select") { canvas.title = ""; return setCursor(cursorFor(S.tool)); }
  const [wx, wy] = toWorld(sx, sy);
  const badge = hitBadge(sx, sy);
  canvas.title = badge ? "Abrir: " + effectiveUrl(badge) : "";
  if (badge) return setCursor("pointer");
  const fr = selectionFrame();
  const hnd = fr && hitHandle(fr, sx, sy);
  if (hnd) return setCursor(hnd.kind === "rotate" ? "grab" : hnd.i % 2 ? "nesw-resize" : "nwse-resize");
  if (hitPin(wx, wy)) return setCursor("crosshair");
  if (hitFreeEnd(wx, wy)) return setCursor("grab");
  if (hitString(wx, wy)) return setCursor("pointer");
  setCursor(hitObject(wx, wy) ? "move" : "default");
}

canvas.addEventListener("pointerdown", onPointerDown);
canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerup", onPointerUp);
canvas.addEventListener("pointercancel", onPointerUp);
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  S.camAnim = null;
  if (e.ctrlKey || e.metaKey) {
    const k = e.deltaMode ? 0.05 : 0.0045;
    setZoom(S.cam.z * Math.exp(-e.deltaY * k), e.clientX, e.clientY);
  } else {
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 30; dy *= 30; }
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    S.cam.x += dx / S.cam.z;
    S.cam.y += dy / S.cam.z;
    S.dirty = true;
    scheduleSave(true);
  }
}, { passive: false });

canvas.addEventListener("dblclick", (e) => {
  if (S.tool !== "select") return;
  const [wx, wy] = toWorld(e.clientX, e.clientY);
  const o = hitObject(wx, wy);
  if (o && o.type === "doc") { openDocEditor(o); return; }
  if (!o) {
    addObject({ type: "note", text: "", color: "#f7dc6f", x: wx, y: wy });
  } else {
    S.sel = new Set([o.id]);
    onSelChange();
  }
  const first = $("#inspector textarea, #inspector input[type=text], #inspector input[type=url]");
  if (first) setTimeout(() => first.focus(), 0);
});

canvas.addEventListener("dragover", (e) => e.preventDefault());
canvas.addEventListener("drop", (e) => {
  e.preventDefault();
  const at = toWorld(e.clientX, e.clientY);
  const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
  if (files.length) { addPhotoFiles(files, at); return; }
  const raw = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
  const line = (raw || "").split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
  if (!line) return;
  if (looksLikeUrl(line)) addLink(line, "", at);
  else addObject({ type: "note", text: line.slice(0, 400), color: "#f7dc6f", x: at[0], y: at[1] });
});

// ============================================================
// Teclado e área de transferência
// ============================================================
window.addEventListener("keydown", (e) => {
  if ($("#modal").classList.contains("open")) {
    if (e.key === "Escape") $("#modalCancel").click();
    return;
  }
  if ($("#help").classList.contains("open")) {
    if (e.key === "Escape") $("#help").classList.remove("open");
    return;
  }
  if (DocEd.o) {
    if (e.key === "Escape") { e.preventDefault(); closeDocEditor(); }
    return;
  }
  const typing = isTyping(e.target);
  if (e.key === "Escape") {
    if (typing) { e.target.blur(); return; }
    if ($(".pop.open")) { closePops(); return; }
    if (S.drag) { S.drag = null; S.dirty = true; return; }
    S.sel = new Set();
    S.selString = null;
    setTool("select");
    onSelChange();
    return;
  }
  if (typing) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();

  if (mod) {
    if (k === "z" && !e.shiftKey) undo();
    else if (k === "y" || (k === "z" && e.shiftKey)) redo();
    else if (k === "d") duplicateSelection();
    else if (k === "a") { S.sel = new Set(S.objects.map((o) => o.id)); onSelChange(); }
    else if (k === "c") { if (!copySelection()) return; }
    else if (k === "x") { if (copySelection()) deleteSelection(); }
    else if (k === "s") { saveNow().then(() => toast("Quadro salvo")); }
    else if (k === "0") { setZoom(1); }
    else if (k === "=" || k === "+") { setZoom(S.cam.z * 1.25); }
    else if (k === "-") { setZoom(S.cam.z / 1.25); }
    else return;
    e.preventDefault();
    return;
  }

  if (e.key === " ") {
    if (!S.space) { S.space = true; setCursor("grab"); }
    e.preventDefault();
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") { deleteSelection(); e.preventDefault(); return; }
  if (e.key.startsWith("Arrow") && S.sel.size) {
    const st = (e.shiftKey ? 10 : 1) / S.cam.z;
    const dx = e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0;
    const dy = e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0;
    for (const o of selectedObjects()) { o.x += dx; o.y += dy; }
    S.dirty = true;
    commitSoon();
    e.preventDefault();
    return;
  }
  if (e.shiftKey) {
    if (k === "l") toggleFlash();
    else if (k === "t") toggleTimeline();
    else if (e.code === "Digit1") fitAll();
    else if (e.key === "?") openHelp();
    return;
  }
  const tools = { v: "select", h: "hand", p: "pin", a: "arrow", f: "tape", d: "pen", x: "scissors" };
  if (tools[k]) { setTool(tools[k]); return; }
  if (k === "i") openPop("photo");
  else if (k === "w") { addDocument(); e.preventDefault(); }
  else if (k === "t") { openPop("text"); e.preventDefault(); }
  else if (k === "m") openPop("marks");
  else if (k === "l") { openPop("link"); e.preventDefault(); }
  else if (k === "+" || k === "=") setZoom(S.cam.z * 1.25);
  else if (k === "-") setZoom(S.cam.z / 1.25);
  else if (k === "0") setZoom(1);
  else if (e.key === "?") openHelp();
});

window.addEventListener("keyup", (e) => {
  if (e.key === " ") { S.space = false; setCursor(cursorFor(S.tool)); }
});
window.addEventListener("blur", () => { S.space = false; });

document.addEventListener("paste", (e) => {
  if (isTyping(e.target)) return;
  const dt = e.clipboardData;
  if (!dt) return;
  const inCanvas = S.mouse.x > 0 && S.mouse.y > 0;
  const at = inCanvas ? toWorld(S.mouse.x, S.mouse.y) : viewCenter();
  const files = [...dt.files].filter((f) => f.type.startsWith("image/"));
  if (files.length) { e.preventDefault(); addPhotoFiles(files, at); return; }
  const text = dt.getData("text/plain");
  if (text) {
    e.preventDefault();
    if (text.startsWith('{"qi":1')) {
      try { pastePayload(JSON.parse(text), at); } catch {}
      return;
    }
    if (looksLikeUrl(text)) { addLink(text.trim(), "", at); return; }
    addObject({ type: "note", text: text.slice(0, 400), color: "#f7dc6f", x: at[0], y: at[1] });
    return;
  }
  if (S.clip) pastePayload(S.clip, at);
});

// ============================================================
// Barra de ferramentas e popovers
// ============================================================
function closePops() {
  $$(".pop.open").forEach((p) => p.classList.remove("open"));
  $$("[data-pop]").forEach((b) => b.classList.remove("active"));
}

function openPop(name) {
  const btn = $(`[data-pop="${name}"]`);
  const pop = $("#pop-" + name);
  const wasOpen = pop.classList.contains("open");
  closePops();
  if (wasOpen) return;
  pop.classList.add("open");
  btn.classList.add("active");
  const r = btn.getBoundingClientRect();
  pop.style.left = clamp(r.left + r.width / 2 - pop.offsetWidth / 2, 8, window.innerWidth - pop.offsetWidth - 8) + "px";
  pop.style.top = r.bottom + 10 + "px";
  const first = pop.querySelector("textarea, input");
  if (first) setTimeout(() => first.focus(), 0);
}

document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".pop") && !e.target.closest("[data-pop]")) closePops();
});

$$("[data-icon]").forEach((b) => { b.innerHTML = icon(b.dataset.icon); });

$("#toolbar").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tool) { closePops(); setTool(b.dataset.tool); }
  else if (b.id === "btnDoc") { closePops(); addDocument(); }
  else if (b.dataset.pop) openPop(b.dataset.pop);
});

$("#filePhoto").addEventListener("change", (e) => {
  addPhotoFiles([...e.target.files]);
  e.target.value = "";
});

$("#btnUndo").onclick = undo;
$("#btnRedo").onclick = redo;
$("#btnFlash").onclick = toggleFlash;
$("#btnTimeline").onclick = toggleTimeline;

function toggleFlash() {
  S.flash = !S.flash;
  $("#btnFlash").classList.toggle("on", S.flash);
  S.dirty = true;
}

// --- Foto ---
function setPhotoStyle(style) {
  S.photoStyle = style;
  $$("#photoStyles .pstyle").forEach((b) => b.classList.toggle("on", b.dataset.style === style));
  try { localStorage.setItem("quadroInvestigacao.photoStyle", style); } catch {}
}
$("#photoStyles").addEventListener("click", (e) => {
  const b = e.target.closest(".pstyle");
  if (b) setPhotoStyle(b.dataset.style);
});
$("#photoPick").onclick = () => { closePops(); $("#filePhoto").click(); };
try { setPhotoStyle(localStorage.getItem("quadroInvestigacao.photoStyle") || "polaroid"); } catch { setPhotoStyle("polaroid"); }

// --- Texto ---
const PHRASES = ["SUSPEITO?", "MOTIVO?", "ÁLIBI?", "A QUEM INTERESSA?", "SIGA O DINHEIRO", "LIGADOS?", "ONDE ESTAVA?", "TESTEMUNHA?"];
const chipBox = $("#textChips");
PHRASES.forEach((p) => chipBox.append(h("button", { onclick: () => { $("#textInput").value = p; $("#textInput").focus(); } }, p)));

$("#textKind").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  S.textKind = b.dataset.kind;
  $$("#textKind button").forEach((x) => x.classList.toggle("on", x === b));
  $("#textInput").placeholder = { note: "Escreva no recado", label: "Texto da placa", stamp: "Texto do carimbo" }[S.textKind];
});

function addTextFromPop() {
  const text = $("#textInput").value.trim();
  if (!text) { $("#textInput").focus(); return; }
  const k = S.textKind;
  if (k === "note") addObject({ type: "note", text, color: "#f7dc6f" });
  else if (k === "label") addObject({ type: "label", text });
  else addObject({ type: "stamp", text: text.toUpperCase(), color: "#c0392b" });
  $("#textInput").value = "";
  closePops();
}
$("#textAdd").onclick = addTextFromPop;
$("#textInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) addTextFromPop();
});

// --- Marcas ---
$("#pop-marks").addEventListener("click", (e) => {
  const b = e.target.closest("[data-add]");
  if (!b) return;
  const [t, arg] = b.dataset.add.split(":");
  const presets = {
    mark: () => ({ type: "mark", kind: arg, color: "#d1302b" }),
    stamp: () => ({ type: "stamp", text: arg, color: "#c0392b" }),
    news: () => ({ type: "news", text: "MANCHETE AQUI", body: "" }),
    plate: () => ({ type: "plate", text: "Nº 001" }),
    calendar: () => ({ type: "calendar", date: todayIso(), text: "" }),
    a4: () => ({ type: "a4", text: "RELATÓRIO DO CASO\n\n" }),
    event: () => ({ type: "event", text: "O que aconteceu?", date: todayIso(), time: "" }),
    pinobj: () => ({ type: "pin", color: "#d64541", angle: 0 }),
  };
  addObject(presets[t]());
  closePops();
});

// --- Link ---
function addLinkFromPop() {
  const url = $("#linkUrl").value.trim();
  if (!url) { $("#linkUrl").focus(); return; }
  if (addLink(url, $("#linkTitle").value.trim())) {
    $("#linkUrl").value = "";
    $("#linkTitle").value = "";
    closePops();
  }
}
$("#linkAdd").onclick = addLinkFromPop;
$("#pop-link").addEventListener("keydown", (e) => { if (e.key === "Enter") addLinkFromPop(); });

// --- Tema ---
function renderThemeList() {
  const list = $("#themeList");
  list.innerHTML = "";
  for (const [key, t] of Object.entries(THEMES)) {
    if (!t._preview) t._preview = getTexture(key).toDataURL("image/jpeg", 0.8);
    list.append(h("button", {
      class: "theme-opt" + (S.theme === key ? " on" : ""),
      onclick: () => {
        S.theme = key;
        renderThemeList();
        S.dirty = true;
        lastThumb = 0;
        scheduleSave();
      },
    }, h("div", { class: "sw", style: `background-image:url(${t._preview})` }), h("span", {}, t.name)));
  }
}

// --- Exportar ---
$("#expFormat").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  S.exportFmt = b.dataset.fmt;
  $$("#expFormat button").forEach((x) => x.classList.toggle("on", x === b));
  $("#expDownload").textContent = "Baixar " + b.textContent;
});

function renderToCanvas(scale = 2, maxSide = 0) {
  stepPhysics();
  const b = contentBounds();
  if (!b) return null;
  const pad = 70;
  b.x0 -= pad; b.y0 -= pad; b.x1 += pad; b.y1 += pad;
  const w = b.x1 - b.x0, hh = b.y1 - b.y0;
  let k = scale;
  if (maxSide) k = Math.min(k, maxSide / Math.max(w, hh));
  k = Math.min(k, 8000 / Math.max(w, hh), Math.sqrt(60e6 / (w * hh)));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(hh * k));
  const x = c.getContext("2d");
  x.setTransform(k, 0, 0, k, -b.x0 * k, -b.y0 * k);
  drawScene(x, b, k, false);
  return c;
}

$("#expDownload").onclick = () => {
  const c = renderToCanvas(2);
  if (!c) { toast("O quadro está vazio"); return; }
  const fmt = S.exportFmt;
  c.toBlob((blob) => {
    downloadBlob(blob, `${safeFileName(S.name)}.${fmt === "jpeg" ? "jpg" : fmt}`);
    closePops();
  }, "image/" + fmt, 0.92);
};

$("#expCopy").onclick = async () => {
  const c = renderToCanvas(1.5);
  if (!c) { toast("O quadro está vazio"); return; }
  try {
    const blob = await new Promise((res) => c.toBlob(res, "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    toast("Imagem copiada");
  } catch {
    toast("O navegador não deixou copiar a imagem");
  }
  closePops();
};

function exportProject(rec) {
  const blob = new Blob([JSON.stringify({ app: "quadro-investigacao", version: 1, board: rec })], { type: "application/json" });
  downloadBlob(blob, `${safeFileName(rec.name)}.quadro.json`);
}

$("#expProject").onclick = () => { exportProject(currentRecord()); closePops(); };
$("#expImport").onclick = () => { closePops(); $("#fileProject").click(); };
$("#boardImport").onclick = () => $("#fileProject").click();

$("#fileProject").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const data = JSON.parse(await readFileAsText(f));
    const src = data.board || data;
    if (!Array.isArray(src.objects)) throw new Error("formato");
    const rec = { ...newBoardRecord(src.name || "Quadro importado"), ...src, id: uid(), updated: Date.now() };
    await flushSave();
    await Store.put(rec);
    loadRecord(rec);
    closeBoards();
    toast("Projeto aberto");
  } catch {
    toast("Arquivo de projeto inválido");
  }
});

// --- Zoom ---
$("#zoomIn").onclick = () => setZoom(S.cam.z * 1.25);
$("#zoomOut").onclick = () => setZoom(S.cam.z / 1.25);
$("#zoomVal").onclick = () => setZoom(1);
$("#zoomFit").onclick = () => fitAll();

// --- Ajuda ---
function openHelp() { $("#help").classList.add("open"); }
$("#btnHelp").onclick = openHelp;
$("#helpClose").onclick = () => $("#help").classList.remove("open");
$("#help").addEventListener("pointerdown", (e) => { if (e.target.id === "help") $("#help").classList.remove("open"); });

// ============================================================
// Modal genérico
// ============================================================
function ask({ title, text = "", value = null, ok = "OK", danger = false }) {
  return new Promise((resolve) => {
    const m = $("#modal");
    $("#modalTitle").textContent = title;
    $("#modalText").textContent = text;
    $("#modalText").style.display = text ? "" : "none";
    const inp = $("#modalInput");
    inp.style.display = value === null ? "none" : "";
    inp.value = value || "";
    const okBtn = $("#modalOk");
    okBtn.textContent = ok;
    okBtn.className = "btn " + (danger ? "danger" : "primary");
    m.classList.add("open");
    setTimeout(() => (value === null ? okBtn : inp).focus(), 0);
    if (value !== null) inp.select();
    const done = (v) => {
      m.classList.remove("open");
      okBtn.onclick = $("#modalCancel").onclick = m.onkeydown = m.onpointerdown = null;
      resolve(v);
    };
    okBtn.onclick = () => done(value === null ? true : inp.value.trim());
    $("#modalCancel").onclick = () => done(null);
    m.onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); okBtn.click(); }
    };
    m.onpointerdown = (e) => { if (e.target === m) done(null); };
  });
}

// ============================================================
// Gaveta de quadros
// ============================================================
async function openBoards() {
  await flushSave();
  await renderBoardList();
  $("#boardsDrawer").classList.add("open");
}
function closeBoards() { $("#boardsDrawer").classList.remove("open"); }

$("#btnBoards").onclick = () => ($("#boardsDrawer").classList.contains("open") ? closeBoards() : openBoards());
$("#boardsClose").onclick = closeBoards;

$("#boardNew").onclick = async () => {
  const name = await ask({ title: "Novo quadro", text: "Dê um nome ao caso.", value: "Novo caso", ok: "Criar" });
  if (!name) return;
  await createBoard(name, false);
  closeBoards();
};

async function renameCurrent() {
  const name = await ask({ title: "Renomear quadro", value: S.name, ok: "Salvar" });
  if (!name) return;
  S.name = name;
  $("#boardName").textContent = name;
  document.title = name + " · Quadro de Investigação";
  await saveNow();
  if ($("#boardsDrawer").classList.contains("open")) renderBoardList();
}
$("#boardName").onclick = renameCurrent;

async function renderBoardList() {
  const list = $("#boardList");
  const all = (await Store.all()).sort((a, b) => b.updated - a.updated);
  list.innerHTML = "";
  for (const b of all) {
    const act = (label, fn, cls) => h("button", { class: cls || "", onclick: (e) => { e.stopPropagation(); fn(); } }, label);
    list.append(h("div", { class: "board-item" + (b.id === S.boardId ? " current" : ""), onclick: () => openBoard(b.id) },
      h("div", { class: "thumb", style: b.thumb ? `background-image:url(${b.thumb})` : "" }),
      h("div", {},
        h("div", { class: "bname", title: b.name }, b.name),
        h("div", { class: "bmeta" }, `${fmtDateTime(b.updated)} · ${(b.objects || []).length} itens`),
        h("div", { class: "bacts" },
          act("Renomear", async () => {
            if (b.id === S.boardId) return renameCurrent();
            const name = await ask({ title: "Renomear quadro", value: b.name, ok: "Salvar" });
            if (!name) return;
            b.name = name;
            await Store.put(b);
            renderBoardList();
          }),
          act("Duplicar", async () => {
            const src = b.id === S.boardId ? currentRecord() : b;
            await Store.put({ ...src, id: uid(), name: src.name + " (cópia)", created: Date.now(), updated: Date.now() });
            renderBoardList();
          }),
          act("Exportar", () => exportProject(b.id === S.boardId ? currentRecord() : b)),
          act("Excluir", async () => {
            const okDel = await ask({ title: "Excluir quadro?", text: `"${b.name}" será apagado deste computador. Isso não pode ser desfeito.`, ok: "Excluir", danger: true });
            if (!okDel) return;
            await Store.del(b.id);
            if (b.id === S.boardId) {
              clearTimeout(saveTimer);
              saveTimer = 0;
              const rest = (await Store.all()).sort((x, y) => y.updated - x.updated);
              if (rest.length) loadRecord(rest[0]);
              else await createBoard("Novo caso", false);
            }
            renderBoardList();
          }, "del"),
        ),
      ),
    ));
  }
}

// ============================================================
// Painel de propriedades
// ============================================================
const NOTE_COLORS = ["#f7dc6f", "#f8b5c8", "#a9dcf5", "#b8e6a6", "#f9c28b", "#ffffff"];
const INK_COLORS = ["#c0392b", "#1d1d1f", "#1f4e9c", "#2e7d32", "#7b1fa2", "#e67e22"];
const PIN_COLORS = ["#d64541", "#2e86de", "#27ae60", "#f1c40f", "#8e44ad", "#2d2d2d", "#f5f5f5"];
const STRING_COLORS = ["#c62828", "#1565c0", "#2e7d32", "#f9a825", "#6a1b9a", "#212121", "#f5f5f5"];
const TAPE_COLORS = ["#efe3bf", "#f5f5f5", "#ffd54f", "#90caf9", "#ef9a9a", "#a5d6a7"];

const insp = $("#inspector");

function touched() {
  S.dirty = true;
  wakeAll();
  scheduleSave();
  renderTimelineSoon();
}

function field(label, ...kids) {
  return h("div", { class: "field" }, h("label", {}, label), ...kids);
}

function fText(t, key, label, { multi = false, ph = "", rows = 3 } = {}) {
  const inp = multi ? h("textarea", { rows, placeholder: ph }) : h("input", { type: "text", placeholder: ph });
  inp.value = t[key] || "";
  inp.addEventListener("input", () => { t[key] = inp.value; touched(); });
  inp.addEventListener("change", commit);
  return field(label, inp);
}

function fColor(t, key, label, palette, def, after) {
  const cur = t[key] || def;
  const box = h("div", { class: "swatches" });
  for (const c of palette) {
    box.append(h("button", {
      class: "swatch" + (c.toLowerCase() === String(cur).toLowerCase() ? " on" : ""),
      style: `background:${c}`, title: c,
      onclick: () => { t[key] = c; if (after) after(c); touched(); commit(); renderInspector(); },
    }));
  }
  const ci = h("input", { type: "color", title: "Outra cor" });
  ci.value = /^#[0-9a-f]{6}$/i.test(cur) ? cur : "#c62828";
  ci.addEventListener("input", () => { t[key] = ci.value; if (after) after(ci.value); touched(); });
  ci.addEventListener("change", commit);
  box.append(ci);
  return field(label, box);
}

function fRange(t, key, label, min, max, step, def, after) {
  const r = h("input", { type: "range", min, max, step });
  r.value = t[key] ?? def;
  r.addEventListener("input", () => { t[key] = parseFloat(r.value); if (after) after(t[key]); touched(); });
  r.addEventListener("change", commit);
  return field(label, r);
}

function fSeg(t, key, label, options, def) {
  const cur = t[key] ?? def;
  const seg = h("div", { class: "seg" });
  for (const [val, txt] of options) {
    seg.append(h("button", {
      class: val === cur ? "on" : "",
      onclick: () => { t[key] = val; touched(); commit(); renderInspector(); },
    }, txt));
  }
  return field(label, seg);
}

function fDate(o, withTime = true) {
  const d = h("input", { type: "date" });
  d.value = o.date || "";
  d.addEventListener("change", () => { o.date = d.value || undefined; if (!o.date) delete o.date; touched(); commit(); });
  const kids = [d];
  if (withTime) {
    const t = h("input", { type: "time" });
    t.value = o.time || "";
    t.addEventListener("change", () => { o.time = t.value || ""; touched(); commit(); });
    kids.push(t);
  }
  return field(withTime ? "Data e hora (aparece na linha do tempo)" : "Data", h("div", { class: "inline" }, ...kids));
}

function fUrl(o, label = "Link (abre no navegador)") {
  const inp = h("input", { type: "url", placeholder: "https://…" });
  inp.value = o.url || "";
  inp.addEventListener("input", () => { o.url = inp.value.trim(); touched(); });
  inp.addEventListener("change", () => {
    if (o.url) {
      const n = normalizeUrl(o.url);
      if (!n) { toast("Endereço inválido"); o.url = ""; inp.value = ""; }
      else { o.url = n; inp.value = n; }
    }
    commit();
    renderInspector();
    syncLinkThumb(o);
  });
  return field(label, inp);
}

function inspTitle(title, sub) {
  return h("div", { class: "insp-title" }, h("h3", {}, title), sub ? h("small", {}, sub) : null);
}

function actionBtn(label, fn, cls = "") {
  return h("button", { class: "btn " + cls, onclick: fn }, label);
}

function renderInspector() {
  const active = document.activeElement;
  if (active && insp.contains(active) && isTyping(active)) active.blur();
  insp.innerHTML = "";

  if (S.selString) {
    const s = S.strings.find((x) => x.id === S.selString);
    if (!s) { insp.classList.remove("open"); return; }
    insp.classList.add("open");
    insp.append(
      inspTitle("Linha", !s.a || !s.b ? "ponta solta" : ""),
      fText(s, "label", "Rótulo", { ph: "Ex.: viu juntos" }),
      fColor(s, "color", "Cor", STRING_COLORS, "#c62828", (c) => { S.stringColor = c; }),
      fSeg(s, "mode", "Tensão", [["slack", "Frouxa"], ["taut", "Esticada"], ["elastic", "Elástica"]], "slack"),
      fRange(s, "size", "Espessura", 1, 7, 0.2, 2.6),
      h("div", { class: "insp-actions" }, actionBtn("Excluir linha", deleteSelection, "danger full")),
    );
    return;
  }

  const objs = selectedObjects();
  if (!objs.length) { insp.classList.remove("open"); return; }
  insp.classList.add("open");

  if (objs.length > 1) {
    insp.append(
      inspTitle(`${objs.length} itens selecionados`),
      h("p", { class: "hint" }, "Arraste para mover juntos. Os cantos redimensionam o grupo."),
      h("div", { class: "insp-actions" },
        actionBtn("Trazer p/ frente", () => reorder(true)),
        actionBtn("Enviar p/ trás", () => reorder(false)),
        actionBtn("Endireitar", () => { objs.forEach((o) => (o.angle = 0)); commit(); S.dirty = true; }),
        actionBtn("Duplicar", duplicateSelection),
        actionBtn("Excluir", deleteSelection, "danger full"),
      ),
    );
    return;
  }

  const o = objs[0];
  const T = TYPES[o.type];
  const parts = [inspTitle(T.name, o.clip ? "recortado" : "")];
  const repaint = () => { S.dirty = true; };

  switch (o.type) {
    case "note":
      parts.push(fText(o, "text", "Texto", { multi: true, ph: "Escreva no recado" }), fColor(o, "color", "Cor do papel", NOTE_COLORS, "#f7dc6f"));
      break;
    case "photo":
      parts.push(
        fSeg(o, "style", "Estilo", [["polaroid", "Polaroid"], ["torn", "Rasgada"], ["plain", "Contorno"]], "polaroid"),
        fText(o, "caption", "Legenda", { ph: "Aparece escrita à mão embaixo" }),
        h("button", { class: "btn", onclick: () => { S.replaceTarget = o.id; $("#fileReplace").click(); } }, "Trocar foto"),
      );
      break;
    case "label":
      parts.push(fText(o, "text", "Texto", { multi: true, rows: 2 }), fColor(o, "color", "Cor da tinta", INK_COLORS, "#c0392b"));
      break;
    case "stamp":
      parts.push(fText(o, "text", "Texto do carimbo", { multi: true, rows: 2 }), fColor(o, "color", "Cor da tinta", INK_COLORS, "#c0392b"));
      break;
    case "mark":
      parts.push(
        fSeg(o, "kind", "Marca", [["q", "?"], ["ex", "!!!"], ["x", "✕"], ["circle", "◯"]], "q"),
        fColor(o, "color", "Cor", INK_COLORS, "#d1302b"),
      );
      break;
    case "news":
      parts.push(fText(o, "text", "Manchete", { multi: true, rows: 2 }), fText(o, "body", "Texto da matéria", { multi: true, rows: 4, ph: "Opcional" }));
      break;
    case "plate":
      parts.push(fText(o, "text", "Nome ou número do caso"));
      break;
    case "calendar":
      parts.push(fDate(o, true), fText(o, "text", "Anotação", { ph: "Opcional" }));
      break;
    case "a4":
      parts.push(fText(o, "text", "Relatório (a 1ª linha vira título)", { multi: true, rows: 8 }));
      break;
    case "event":
      parts.push(fDate(o, true), fText(o, "text", "O que aconteceu", { multi: true, rows: 3 }));
      break;
    case "link":
      parts.push(fUrl(o, "Endereço"), fText(o, "title", "Título", { ph: youtubeId(o.url) ? "Vídeo do YouTube" : urlDomain(o.url) }));
      if (youtubeId(o.url)) parts.push(fSeg(o, "thumb", "Miniatura do vídeo", [[true, "Mostrar"], [false, "Esconder"]], true));
      break;
    case "doc":
      parts.push(
        h("button", { class: "btn primary", onclick: () => openDocEditor(o) }, "Abrir documento"),
        fSeg(o, "cols", "Texto no quadro", [[1, "1 coluna"], [2, "2 colunas"]], 2),
        fSeg(o, "paper", "Papel", [["aged", "Envelhecido"], ["white", "Branco"]], "aged"),
      );
      if (o.img) parts.push(fSeg(o, "bw", "Foto", [[true, "Preto e branco"], [false, "Colorida"]], true));
      break;
    case "pin":
      parts.push(fColor(o, "color", "Cor da tachinha", PIN_COLORS, "#d64541", (c) => { S.pinColor = c; }));
      break;
    case "arrow":
      parts.push(
        fColor(o, "color", "Cor", INK_COLORS, "#c62828", (c) => { S.arrowColor = c; }),
        fRange(o, "size", "Espessura", 2, 18, 1, 6, (v) => { S.arrowSize = v; }),
      );
      break;
    case "tape":
      parts.push(
        fColor(o, "color", "Cor", TAPE_COLORS, "#efe3bf", (c) => { S.tapeColor = c; }),
        fRange(o, "opacity", "Opacidade", 0.15, 0.95, 0.05, 0.6, (v) => { S.tapeOpacity = v; }),
        fRange(o, "thick", "Largura", 18, 110, 1, 44, (v) => { S.tapeThick = v; }),
      );
      break;
    case "pen":
      parts.push(
        fColor(o, "color", "Cor", INK_COLORS, "#1d1d1f", (c) => { S.penColor = c; }),
        fRange(o, "size", "Espessura", 1, 24, 1, 4, (v) => { S.penSize = v; }),
      );
      break;
  }

  if (o.type !== "link") parts.push(fUrl(o));
  if (T.paper && o.type !== "event" && o.type !== "calendar") parts.push(fDate(o, true));
  if (T.pin && o.type !== "pin") parts.push(fColor(o, "pinColor", "Cor da tachinha", PIN_COLORS, "#d64541", (c) => { S.pinColor = c; }));

  const url = effectiveUrl(o);
  const acts = h("div", { class: "insp-actions" });
  if (url) {
    acts.append(h("button", { class: "btn link full", title: url, onclick: () => openUrl(url), html: icon("external") + "<span>Abrir link</span>" }));
  }
  acts.append(
    actionBtn("Trazer p/ frente", () => reorder(true)),
    actionBtn("Enviar p/ trás", () => reorder(false)),
    actionBtn("Endireitar", () => { o.angle = 0; commit(); repaint(); }),
    actionBtn("Duplicar", duplicateSelection),
  );
  if (o.clip) acts.append(actionBtn("Desfazer recorte", () => { delete o.clip; commit(); repaint(); renderInspector(); }, "full"));
  acts.append(actionBtn("Excluir", deleteSelection, "danger full"));
  parts.push(acts);
  insp.append(...parts);
}

$("#fileReplace").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  const o = IDX.get(S.replaceTarget);
  if (!f || !o) return;
  try {
    const { url, w, h: hh } = await downscaleDataURL(await readFileAsDataURL(f));
    const id = uid();
    S.images[id] = url;
    await ensureImage(id);
    const k = Math.min(2, 280 / Math.max(w, hh));
    o.img = id;
    o.iw = Math.round(w * k);
    o.ih = Math.round(hh * k);
    delete o.clip;
    commit();
    S.dirty = true;
  } catch {
    toast("Não consegui abrir a imagem");
  }
});

// ============================================================
// Linha do tempo
// ============================================================
function toggleTimeline() {
  S.timeline = !S.timeline;
  $("#timeline").classList.toggle("open", S.timeline);
  $("#btnTimeline").classList.toggle("on", S.timeline);
  document.body.classList.toggle("tl-open", S.timeline);
  renderTimeline();
}
$("#tlClose").onclick = toggleTimeline;

const dateKey = (o) => o.date + "T" + (o.time || "00:00");

function datedObjects() {
  return S.objects.filter((o) => o.date).sort((a, b) => dateKey(a).localeCompare(dateKey(b)));
}

let tlTimer = 0;
function renderTimelineSoon() {
  if (!S.timeline) return;
  clearTimeout(tlTimer);
  tlTimer = setTimeout(renderTimeline, 250);
}

function renderTimeline() {
  if (!S.timeline) return;
  const track = $("#tlTrack");
  const scroll = track.scrollLeft;
  track.innerHTML = "";
  const items = datedObjects();
  if (!items.length) {
    track.append(h("div", { class: "tl-empty" }, "Nenhum item com data ainda. Crie um “Novo evento” ou dê uma data a qualquer ficha no painel lateral."));
    return;
  }
  const times = items.map((o) => Date.parse(dateKey(o)) || 0);
  const t0 = times[0], span = times[times.length - 1] - t0 || 1;
  const minGap = 184;
  const base = Math.max(track.clientWidth - 200, (items.length - 1) * minGap);
  const xs = [];
  times.forEach((t, i) => {
    const px = 90 + ((t - t0) / span) * base;
    xs.push(i ? Math.max(px, xs[i - 1] + minGap) : 90);
  });
  const inner = h("div", { class: "tl-inner", style: `width:${xs[xs.length - 1] + 110}px` }, h("div", { class: "tl-axis" }));
  items.forEach((o, i) => {
    inner.append(h("div", {
      class: "tl-ev" + (S.sel.has(o.id) ? " sel" : ""), style: `left:${xs[i]}px`, "data-id": o.id,
      onclick: () => focusObject(o),
    },
      h("div", { class: "d" }, fmtDate(o.date) + (o.time ? " · " + o.time : "")),
      h("div", { class: "dot" }),
      h("div", { class: "card" }, h("b", {}, objTitle(o)), h("span", {}, TYPES[o.type].name)),
    ));
  });
  track.append(inner);
  track.scrollLeft = scroll;
}

function highlightTimeline() {
  if (!S.timeline) return;
  $$(".tl-ev").forEach((el) => el.classList.toggle("sel", S.sel.has(el.dataset.id)));
}

function focusObject(o) {
  S.sel = new Set([o.id]);
  S.selString = null;
  onSelChange();
  animateCam(o.x, o.y, Math.max(S.cam.z, 0.8));
}

$("#tlNewEvent").onclick = () => addObject({ type: "event", text: "O que aconteceu?", date: todayIso(), time: "" });

$("#tlArrange").onclick = () => {
  const items = datedObjects();
  if (!items.length) { toast("Nenhum item com data"); return; }
  const [cx, cy] = viewCenter();
  const gap = 340;
  const x0 = cx - ((items.length - 1) * gap) / 2;
  items.forEach((o, i) => {
    o.x = x0 + i * gap;
    o.y = cy + (i % 2 ? 30 : -30);
  });
  commit();
  S.dirty = true;
  fitAll();
};

// ============================================================
// Início
// ============================================================
window.addEventListener("resize", resize);
window.addEventListener("beforeunload", () => { if (saveTimer) saveNow(); });
document.addEventListener("visibilitychange", () => { if (document.hidden && saveTimer) saveNow(); });

async function init() {
  resize();
  setTool("select");
  await Store.open();
  if (Store.fallback) toast("IndexedDB indisponível: usando armazenamento reduzido");
  let last = null;
  try { last = localStorage.getItem("quadroInvestigacao.last"); } catch {}
  const all = await Store.all();
  let rec = (last && all.find((b) => b.id === last)) || all.sort((a, b) => b.updated - a.updated)[0];
  if (rec) loadRecord(rec);
  else await createBoard("Meu primeiro caso", true);
  requestAnimationFrame(frame);
}

init();
