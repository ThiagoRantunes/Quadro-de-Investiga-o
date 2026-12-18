"use strict";

// ---------- Fontes (todas do sistema, funciona offline) ----------
const F_HAND = '"Ink Free","Segoe Print","Bradley Hand","Comic Sans MS",cursive';
const F_MARK = '"Segoe Print","Ink Free","Comic Sans MS",cursive';
const F_TYPE = '"Courier New",Courier,monospace';
const F_STAMP = '"Arial Black",Impact,"Segoe UI",sans-serif';
const F_SERIF = 'Georgia,"Times New Roman",serif';
const F_SANS = '"Segoe UI",system-ui,sans-serif';

// paper: papel com sombra e recortável pela tesoura. pin: tem tachinha (aceita linhas).
const TYPES = {
  photo: { name: "Foto", paper: true, pin: true, bgOf: (o) => (o.style === "torn" ? "#f3efe6" : "#fbfaf6") },
  note: { name: "Papel adesivo", paper: true, pin: true },
  label: { name: "Placa", paper: true, pin: true, bg: "#fbf7ee" },
  news: { name: "Recorte de jornal", paper: true, pin: true, bg: "#ebe5d6" },
  plate: { name: "Placa do caso", paper: true, pin: true, bg: "#1f1f22" },
  calendar: { name: "Calendário", paper: true, pin: true, bg: "#ffffff" },
  a4: { name: "Folha A4", paper: true, pin: true, bg: "#fdfdfb" },
  event: { name: "Evento", paper: true, pin: true, bg: "#fffef8" },
  link: { name: "Link", paper: true, pin: true, bg: "#fdfcf7" },
  doc: { name: "Documento", paper: true, pin: true, bgOf: (o) => (o.paper === "white" ? "#fbfaf7" : "#ece4d0") },
  pin: { name: "Tachinha", pin: true },
  stamp: { name: "Carimbo" },
  mark: { name: "Marca" },
  arrow: { name: "Seta" },
  tape: { name: "Fita adesiva" },
  pen: { name: "Desenho" },
};

const MCTX = document.createElement("canvas").getContext("2d");
const IMG = new Map(); // id da imagem -> HTMLImageElement

function shade(hex, amt) {
  let c = String(hex || "#888").replace("#", "");
  if (c.length === 3) c = c.split("").map((x) => x + x).join("");
  const n = parseInt(c, 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (v) => clamp(Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt)), 0, 255);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

// ---------- Layout (tamanho intrínseco de cada peça) ----------
function measureLines(lines) {
  let w = 0;
  for (const l of lines) w = Math.max(w, MCTX.measureText(l).width);
  return w;
}

const LAYOUT = {
  note(o) {
    const w = 210, h = 210;
    let size = 34, lines = [];
    const words = String(o.text || "").split(/\s+/);
    for (; size >= 12; size -= 2) {
      MCTX.font = `${size}px ${F_HAND}`;
      lines = wrapText(MCTX, o.text || "", w - 36);
      // só aceita o tamanho se nenhuma palavra precisar ser quebrada no meio
      if (lines.length * size * 1.2 <= h - 50 && measureLines(words) <= w - 36) break;
    }
    return { w, h, lines, size };
  },
  photo(o) {
    const iw = o.iw || 240, ih = o.ih || 180;
    let cap = [], capH = 40;
    if (o.caption) {
      MCTX.font = `24px ${F_HAND}`;
      cap = wrapText(MCTX, o.caption, iw - 8);
      capH = 22 + cap.length * 28;
    }
    if (o.style === "torn") {
      // recorte: a imagem vai quase até a borda rasgada, sobrando uma fibra branca irregular
      const pad = 6;
      const w = iw + pad * 2, h = ih + pad * 2 + (cap.length ? capH - 8 : 0);
      const rnd = seeded(hashStr(o.id || "foto") + 3);
      const iy = -h / 2 + pad + ih / 2;
      const inner = tornRect(iw, ih, rnd, 5).map(([x, y]) => [x, y + iy]);
      return { w, h, iw, ih, cap, torn: true, pad, poly: tornRect(w, h, rnd, 7), inner };
    }
    if (o.style === "plain") {
      // contorno: borda branca que segue o formato da imagem (como um adesivo recortado)
      const sw = iw + ST_B * 2, sh = ih + ST_B * 2;
      return { w: sw, h: sh + (cap.length ? 8 + cap.length * 28 : 0), iw, ih, sw, sh, cap, sticker: true };
    }
    return { w: iw + 28, h: ih + 14 + capH, iw, ih, cap };
  },
  label(o) {
    MCTX.font = `bold 40px ${F_MARK}`;
    const lines = String(o.text || " ").split("\n");
    return { w: Math.max(120, measureLines(lines) + 64), h: lines.length * 50 + 44, lines };
  },
  stamp(o) {
    MCTX.font = `40px ${F_STAMP}`;
    const lines = String(o.text || " ").toUpperCase().split("\n");
    return { w: measureLines(lines) + 60, h: lines.length * 48 + 36, lines };
  },
  mark(o) {
    const sz = { q: [110, 160], ex: [160, 160], x: [150, 150], circle: [260, 180] }[o.kind] || [140, 140];
    return { w: sz[0], h: sz[1] };
  },
  news(o) {
    const w = 300;
    MCTX.font = `bold 27px ${F_SERIF}`;
    const hl = wrapText(MCTX, o.text || "MANCHETE", w - 36);
    MCTX.font = `15px ${F_SERIF}`;
    const body = o.body ? wrapText(MCTX, o.body, w - 36) : [];
    const h = 72 + hl.length * 31 + 12 + (body.length ? body.length * 19 : 6 * 13) + 22;
    return { w, h, hl, body };
  },
  plate(o) {
    const w = 360;
    MCTX.font = `bold 30px ${F_TYPE}`;
    const lines = wrapText(MCTX, (o.text || "").toUpperCase(), w - 50);
    return { w, h: 74 + lines.length * 38 + 22, lines };
  },
  calendar(o) {
    MCTX.font = `15px ${F_HAND}`;
    const lines = o.text ? wrapText(MCTX, o.text, 150).slice(0, 2) : [];
    return { w: 180, h: 214 + lines.length * 18, lines };
  },
  a4(o) {
    const w = 320, h = 452;
    MCTX.font = `15px ${F_TYPE}`;
    const lines = wrapText(MCTX, o.text || "", w - 52).slice(0, 20);
    return { w, h, lines };
  },
  event(o) {
    const w = 270;
    MCTX.font = `24px ${F_HAND}`;
    const lines = wrapText(MCTX, o.text || "Evento", w - 40);
    return { w, h: 66 + lines.length * 30 + 14, lines };
  },
  link(o) {
    if (o.thumb !== false && youtubeId(o.url)) return linkVideoLayout(o);
    const w = 310;
    MCTX.font = `bold 17px ${F_SANS}`;
    const tl = wrapText(MCTX, o.title || urlDomain(o.url) || "Link", w - 92).slice(0, 3);
    MCTX.font = `13px ${F_SANS}`;
    let u = String(o.url || "").replace(/^https?:\/\//, "");
    if (MCTX.measureText(u).width > w - 92) {
      while (u.length > 4 && MCTX.measureText(u + "…").width > w - 92) u = u.slice(0, -1);
      u += "…";
    }
    return { w, h: Math.max(96, 34 + tl.length * 22 + 30), tl, u };
  },
  pin() { return { w: 30, h: 30 }; },
  arrow(o) { return { w: o.len || 160, h: o.thick || 40 }; },
  tape(o) { return { w: o.len || 160, h: o.thick || 44 }; },
  pen(o) { return { w: o.w || 10, h: o.h || 10 }; },

  doc(o) {
    const { w, pad, gap } = DOC;
    const inner = w - 2 * pad;
    MCTX.font = `bold 22px ${F_SERIF}`;
    const title = o.title ? wrapText(MCTX, o.title, inner) : [];
    let y = 36;
    let img = null;
    if (o.img) {
      img = { y, h: Math.min(320, Math.round((inner * (o.ih || 3)) / (o.iw || 4))) };
      y += img.h + 12;
    }
    const titleY = y;
    y += Math.max(1, title.length) * 27 + 6;
    const ruleY = y;
    y += 12;
    const cols = o.cols === 1 ? 1 : 2;
    const colW = cols === 1 ? inner : (inner - gap) / 2;
    const blocks = o.blocks || [];
    const empty = !blocks.some((b) => b.r.some((r) => r.s.trim()));
    const lines = empty ? [] : layoutRich(blocks, colW);
    const split = splitColumns(lines, cols, DOC.maxBody);
    const bodyY = y;
    y += (empty ? 150 : split.height) + (split.truncated ? 24 : 0) + 36;
    const h = Math.max(y, 280);
    // borda de baixo rasgada
    const rnd = seeded(hashStr(o.id || "doc") + 11);
    const poly = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2 - 18]];
    for (let x = w / 2 - 6; x > -w / 2 + 4; x -= 7 + rnd() * 11) poly.push([x, h / 2 - 4 - rnd() * 17]);
    poly.push([-w / 2, h / 2 - 15]);
    return { w, h, title, titleY, ruleY, img, cols, colW, bodyY, columns: split.columns, truncated: split.truncated, empty, poly };
  },
};

// ---------- Foto com contorno ----------
// A borda é a silhueta da imagem (canal alfa) "engordada" e pintada de branco.
// Imagens sem transparência viram um retângulo de cantos arredondados.
const ST_B = 7; // espessura da borda, em unidades do quadro
const ST_R = 2; // resolução do recorte (pixels por unidade), para ficar nítido no zoom
const STICKER = new Map();

function getSticker(o, L) {
  const img = IMG.get(o.img);
  if (!img || !img.complete || !img.naturalWidth) return null;
  const key = `${o.img}|${L.iw}|${L.ih}`;
  let st = STICKER.get(key);
  if (!st) {
    const b = ST_B * ST_R, iw = L.iw * ST_R, ih = L.ih * ST_R;
    const W = Math.ceil(iw + 2 * b), H = Math.ceil(ih + 2 * b);
    const sil = document.createElement("canvas");
    sil.width = W;
    sil.height = H;
    sil.getContext("2d").drawImage(img, b, b, iw, ih);
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const x = c.getContext("2d");
    for (const r of [b, b * 0.66, b * 0.33]) {
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * TAU;
        x.drawImage(sil, Math.cos(a) * r, Math.sin(a) * r);
      }
    }
    x.globalCompositeOperation = "source-in";
    x.fillStyle = "#fdfdfb";
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = "source-over";
    x.drawImage(sil, 0, 0);
    // ponto mais alto do contorno, para a tachinha ficar sobre a imagem e não no vazio
    let top = 0, px = W / 2;
    try {
      const d = x.getImageData(0, 0, W, H).data;
      for (let y = 0; y < H; y++) {
        let sx = 0, n = 0;
        for (let xx = 0; xx < W; xx++) if (d[(y * W + xx) * 4 + 3] > 60) { sx += xx; n++; }
        if (n) { top = y; px = sx / n; break; }
      }
    } catch {}
    st = { canvas: c, top: top / ST_R, x: (px - W / 2) / ST_R };
    STICKER.set(key, st);
  }
  return st;
}

// Contorno de um retângulo centrado com recuos aleatórios, como papel rasgado à mão.
function tornRect(w, h, rnd, amp, step = 7) {
  const pts = [];
  const edge = (x0, y0, x1, y1, nx, ny) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 0; i < n; i++) {
      const t = (i + rnd() * 0.6) / n;
      const d = rnd() < 0.1 ? amp * (1.4 + rnd() * 0.6) : rnd() * amp; // de vez em quando uma "mordida" maior
      pts.push([x0 + (x1 - x0) * t + nx * d, y0 + (y1 - y0) * t + ny * d]);
    }
  };
  edge(-w / 2, -h / 2, w / 2, -h / 2, 0, 1);
  edge(w / 2, -h / 2, w / 2, h / 2, -1, 0);
  edge(w / 2, h / 2, -w / 2, h / 2, 0, -1);
  edge(-w / 2, h / 2, -w / 2, -h / 2, 1, 0);
  return pts;
}

// ---------- Texto rico do documento (blocos -> linhas no canvas) ----------
const DOC = { w: 400, pad: 24, gap: 16, maxBody: 1150 };

function runFont(kind, r) {
  const size = kind === "h" ? 16 : 13;
  return `${r.i || kind === "q" ? "italic " : ""}${r.b || kind === "h" ? "bold " : ""}${size}px ${F_SERIF}`;
}

function layoutRich(blocks, width) {
  const lines = [];
  let olN = 0;
  blocks.forEach((bk) => {
    const kind = bk.t;
    const lh = kind === "h" ? 21 : 17.5;
    const indent = kind === "ul" || kind === "ol" ? 16 : kind === "q" ? 12 : 0;
    olN = kind === "ol" ? olN + 1 : 0;
    if (kind === "h" && lines.length) lines.push({ h: 6, items: [] });
    const mk = (bullet) => ({ h: lh, items: [], indent, kind, bullet, w: 0 });
    let line = mk(kind === "ul" ? "•" : kind === "ol" ? olN + "." : null);
    let x = 0;
    const push = () => { line.w = indent + x; lines.push(line); line = mk(null); x = 0; };
    for (const r of bk.r) {
      const font = runFont(kind, r);
      MCTX.font = font;
      const space = MCTX.measureText(" ").width;
      for (const tok of r.s.split(/(\s+)/)) {
        if (!tok) continue;
        if (/^\s+$/.test(tok)) {
          const breaks = (tok.match(/\n/g) || []).length;
          for (let i = 0; i < breaks; i++) push();
          if (!breaks && x > 0) x += space;
          continue;
        }
        const ww = MCTX.measureText(tok).width;
        if (x > 0 && indent + x + ww > width) push();
        line.items.push({ x: indent + x, s: tok, font, w: ww, u: !!(r.u || r.a), a: !!r.a });
        x += ww;
      }
    }
    push();
    lines.push({ h: 5, items: [] });
  });
  while (lines.length && !lines[lines.length - 1].items.length) lines.pop();
  return lines;
}

function splitColumns(lines, cols, maxH) {
  const total = lines.reduce((s, l) => s + l.h, 0);
  const columns = [];
  let truncated = false;
  let i = 0;
  const target = cols === 1 ? maxH : Math.min(maxH, Math.ceil(total / 2) + 10);
  for (let c = 0; c < cols; c++) {
    const col = [];
    let acc = 0;
    while (i < lines.length && !col.length && !lines[i].items.length) i++; // coluna não começa com espaço
    const limit = c === cols - 1 ? maxH : target;
    while (i < lines.length && acc + lines[i].h <= limit) { acc += lines[i].h; col.push(lines[i++]); }
    columns.push({ lines: col, h: acc });
  }
  if (i < lines.length) truncated = true;
  return { columns, truncated, height: Math.max(0, ...columns.map((c) => c.h)) };
}

// Cartão de vídeo: miniatura 16:9 em cima, título e endereço embaixo
function linkVideoLayout(o) {
  const w = 330, pad = 12;
  const tw = w - pad * 2, th = Math.round((tw * 9) / 16);
  const tx = pad + 44, tmax = w - tx - pad;
  MCTX.font = `bold 16px ${F_SANS}`;
  const tl = wrapText(MCTX, o.title || "Vídeo do YouTube", tmax).slice(0, 3);
  MCTX.font = `12px ${F_SANS}`;
  let u = String(o.url || "").replace(/^https?:\/\/(www\.)?/, "");
  if (MCTX.measureText(u).width > tmax) {
    while (u.length > 4 && MCTX.measureText(u + "…").width > tmax) u = u.slice(0, -1);
    u += "…";
  }
  const ty = pad + th + 14;
  const h = ty + Math.max(36, tl.length * 20 + 22) + 10;
  return { w, h, tl, u, video: { pad, tw, th, tx, ty } };
}

function layout(o) {
  const key = [o.type, o.text, o.caption, o.title, o.url, o.date, o.time, o.kind, o.len, o.thick, o.w, o.h, o.iw, o.ih, o.body, o.rev, o.cols, o.img, o.style, o.thumb].join("\u0001");
  if (o._L && o._Lk === key) return o._L;
  o._L = (LAYOUT[o.type] || LAYOUT.pin)(o);
  o._Lk = key;
  return o._L;
}

function drawPlay(ctx, x, y, r) {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,.55)";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.85)";
  ctx.lineWidth = Math.max(1.5, r * 0.08);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(x - r * 0.3, y - r * 0.42);
  ctx.lineTo(x + r * 0.48, y);
  ctx.lineTo(x - r * 0.3, y + r * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawLinkVideo(ctx, o, L) {
  const { w, h } = L;
  const V = L.video;
  const x0 = -w / 2 + V.pad, y0 = -h / 2 + V.pad;
  // miniatura
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x0, y0, V.tw, V.th, 4);
  ctx.clip();
  const im = o.img ? IMG.get(o.img) : null;
  if (im && im.complete && im.naturalWidth) {
    const k = Math.max(V.tw / im.naturalWidth, V.th / im.naturalHeight);
    const dw = im.naturalWidth * k, dh = im.naturalHeight * k;
    ctx.drawImage(im, x0 + (V.tw - dw) / 2, y0 + (V.th - dh) / 2, dw, dh);
  } else {
    const g = ctx.createLinearGradient(0, y0, 0, y0 + V.th);
    g.addColorStop(0, "#2b2b2e");
    g.addColorStop(1, "#151517");
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, V.tw, V.th);
    ctx.fillStyle = "rgba(255,255,255,.45)";
    ctx.font = `13px ${F_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("carregando miniatura…", 0, y0 + V.th - 18);
  }
  // leve vinheta para o play destacar
  const vg = ctx.createRadialGradient(0, y0 + V.th / 2, V.th * 0.2, 0, y0 + V.th / 2, V.tw * 0.7);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,.22)");
  ctx.fillStyle = vg;
  ctx.fillRect(x0, y0, V.tw, V.th);
  ctx.restore();
  ctx.strokeStyle = "rgba(0,0,0,.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, V.tw - 1, V.th - 1);
  drawPlay(ctx, 0, y0 + V.th / 2, 30);

  // ícone de vídeo ao lado do título
  const ix = -w / 2 + V.pad, iy = -h / 2 + V.ty;
  ctx.fillStyle = "#e02b20";
  ctx.beginPath();
  ctx.roundRect(ix, iy, 34, 24, 7);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(ix + 13, iy + 6.5);
  ctx.lineTo(ix + 23, iy + 12);
  ctx.lineTo(ix + 13, iy + 17.5);
  ctx.closePath();
  ctx.fill();

  const tx = -w / 2 + V.tx;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#1d1d1f";
  ctx.font = `bold 16px ${F_SANS}`;
  L.tl.forEach((l, i) => ctx.fillText(l, tx, iy + 10 + i * 20));
  const uy = iy + 10 + L.tl.length * 20 + 4;
  ctx.fillStyle = "#1a73e8";
  ctx.font = `12px ${F_SANS}`;
  ctx.fillText(L.u, tx, uy);
  ctx.fillRect(tx, uy + 7, ctx.measureText(L.u).width, 1);
}

// ---------- Transformações ----------
function localToWorld(o, lx, ly) {
  const s = o.s || 1;
  const [rx, ry] = rot(lx * s, ly * s, o.angle || 0);
  return [o.x + rx, o.y + ry];
}
function worldToLocal(o, wx, wy) {
  const s = o.s || 1;
  const [rx, ry] = rot(wx - o.x, wy - o.y, -(o.angle || 0));
  return [rx / s, ry / s];
}
function shapePoly(o) {
  const L = layout(o);
  return o.clip || L.poly || rectPoly(L.w, L.h);
}
function worldPoly(o) {
  return shapePoly(o).map(([x, y]) => localToWorld(o, x, y));
}
function worldBounds(o) {
  return polyBounds(worldPoly(o));
}

function pinLocal(o) {
  if (o.type === "pin") return [0, 0];
  const L = layout(o);
  const off = o.type === "label" ? 15 : 17;
  if (L.sticker && !o.clip) {
    const st = getSticker(o, L);
    return st ? [st.x, -L.h / 2 + st.top + 14] : [0, -L.h / 2 + off];
  }
  if (!o.clip) return [0, -L.h / 2 + off];
  const [cx, cy] = polyCentroid(o.clip);
  let top = Infinity;
  const p = o.clip;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [x1, y1] = p[j], [x2, y2] = p[i];
    if ((x1 <= cx && x2 >= cx) || (x2 <= cx && x1 >= cx)) {
      const y = x1 === x2 ? Math.min(y1, y2) : y1 + ((cx - x1) / (x2 - x1)) * (y2 - y1);
      top = Math.min(top, y);
    }
  }
  return [cx, Math.min(cy, top + off)];
}
function pinWorld(o) {
  const [lx, ly] = pinLocal(o);
  return localToWorld(o, lx, ly);
}
function hasPin(o) { return !!(TYPES[o.type] && TYPES[o.type].pin); }

function effectiveUrl(o) {
  if (o.type === "link") return o.url || null;
  if (o.type === "doc") return o.url || o.href || findUrl(o.plain) || null;
  return o.url || findUrl(o.text) || findUrl(o.caption) || findUrl(o.body) || null;
}

function objTitle(o) {
  const t = o.type === "link" ? (o.title || urlDomain(o.url))
    : o.type === "doc" ? (o.title || o.plain || "")
    : (o.text || o.caption || "");
  const first = String(t).split("\n")[0].trim();
  return first || TYPES[o.type].name;
}

// ---------- Desenho ----------
function pathPoly(ctx, poly) {
  ctx.beginPath();
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function centeredLines(ctx, lines, cy, lh, x = 0) {
  const y0 = cy - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, x, y0 + i * lh));
}

const DRAW = {
  note(ctx, o, L) {
    const { w, h } = L;
    ctx.fillStyle = "rgba(0,0,0,0.045)";
    ctx.fillRect(-w / 2, -h / 2, w, 30);
    const g = ctx.createLinearGradient(w / 2 - 34, h / 2 - 34, w / 2, h / 2);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.12)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2 - 34);
    ctx.lineTo(w / 2, h / 2);
    ctx.lineTo(w / 2 - 34, h / 2);
    ctx.fill();
    ctx.fillStyle = "#3b3324";
    ctx.font = `${L.size}px ${F_HAND}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    centeredLines(ctx, L.lines, 10, L.size * 1.2);
  },

  photo(ctx, o, L) {
    const img = IMG.get(o.img);
    if (L.sticker) {
      const top = -L.h / 2;
      const st = getSticker(o, L);
      if (st) ctx.drawImage(st.canvas, -L.sw / 2, top, L.sw, L.sh);
      else {
        ctx.fillStyle = "#555";
        ctx.beginPath();
        ctx.roundRect(-L.sw / 2, top, L.sw, L.sh, ST_B);
        ctx.fill();
      }
      if (L.cap.length) {
        ctx.shadowColor = "transparent";
        ctx.font = `24px ${F_HAND}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.lineWidth = 6;
        ctx.strokeStyle = "#fdfdfb";
        ctx.fillStyle = "#222";
        L.cap.forEach((l, i) => {
          const y = top + L.sh + 18 + i * 28;
          ctx.strokeText(l, 0, y);
          ctx.fillText(l, 0, y);
        });
      }
      return;
    }
    if (L.torn) {
      const x = -L.iw / 2, y = -L.h / 2 + L.pad;
      ctx.save();
      pathPoly(ctx, L.inner);
      ctx.clip();
      if (img && img.complete && img.naturalWidth) ctx.drawImage(img, x, y, L.iw, L.ih);
      else { ctx.fillStyle = "#555"; ctx.fillRect(x, y, L.iw, L.ih); }
      ctx.restore();
      ctx.strokeStyle = "rgba(90,70,40,0.18)";
      ctx.lineWidth = 0.8;
      pathPoly(ctx, L.inner);
      ctx.stroke();
      if (L.cap.length) {
        ctx.fillStyle = "#2b2b2b";
        ctx.font = `24px ${F_HAND}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        L.cap.forEach((l, i) => ctx.fillText(l, 0, y + L.ih + 22 + i * 28));
      }
      return;
    }
    const x = -L.w / 2 + 14, y = -L.h / 2 + 14;
    if (img && img.complete && img.naturalWidth) {
      ctx.drawImage(img, x, y, L.iw, L.ih);
    } else {
      ctx.fillStyle = "#555";
      ctx.fillRect(x, y, L.iw, L.ih);
    }
    ctx.strokeStyle = "rgba(0,0,0,0.12)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, L.iw - 1, L.ih - 1);
    if (L.cap.length) {
      ctx.fillStyle = "#2b2b2b";
      ctx.font = `24px ${F_HAND}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      L.cap.forEach((l, i) => ctx.fillText(l, 0, y + L.ih + 26 + i * 28));
    }
  },

  label(ctx, o, L) {
    ctx.fillStyle = "rgba(120,90,50,0.06)";
    ctx.fillRect(-L.w / 2, -L.h / 2, L.w, L.h);
    ctx.fillStyle = o.color || "#c0392b";
    ctx.font = `bold 40px ${F_MARK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    centeredLines(ctx, L.lines, 10, 50);
  },

  stamp(ctx, o, L) {
    const c = o.color || "#c0392b";
    const { w, h } = L;
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = c;
    ctx.lineWidth = 5;
    ctx.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8);
    ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2 + 11, -h / 2 + 11, w - 22, h - 22);
    ctx.fillStyle = c;
    ctx.font = `40px ${F_STAMP}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    centeredLines(ctx, L.lines, 2, 48);
    // falhas de tinta
    const rnd = seeded(hashStr(o.id));
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    for (let i = 0; i < 40; i++) {
      ctx.beginPath();
      ctx.arc((rnd() - 0.5) * w, (rnd() - 0.5) * h, 0.6 + rnd() * 1.8, 0, TAU);
      ctx.fill();
    }
  },

  mark(ctx, o, L) {
    const c = o.color || "#d1302b";
    ctx.fillStyle = c;
    ctx.strokeStyle = c;
    ctx.lineCap = "round";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (o.kind === "q") {
      ctx.font = `bold 150px ${F_MARK}`;
      ctx.fillText("?", 0, 6);
    } else if (o.kind === "ex") {
      ctx.font = `bold 120px ${F_MARK}`;
      ctx.fillText("!!!", 0, 6);
    } else if (o.kind === "x") {
      ctx.lineWidth = 15;
      const r = L.w / 2 - 14;
      ctx.beginPath();
      ctx.moveTo(-r, -r);
      ctx.quadraticCurveTo(4, -6, r, r);
      ctx.moveTo(r, -r);
      ctx.quadraticCurveTo(-6, 2, -r, r);
      ctx.stroke();
    } else {
      ctx.lineWidth = 7;
      const rx = L.w / 2 - 10, ry = L.h / 2 - 10;
      const rnd = seeded(hashStr(o.id));
      ctx.beginPath();
      const turns = 1.12, steps = 80, start = -0.6;
      for (let i = 0; i <= steps; i++) {
        const t = start + (i / steps) * TAU * turns;
        const k = 1 + Math.sin(i * 0.21) * 0.025 + (rnd() - 0.5) * 0.008 + (i / steps) * 0.05;
        const x = Math.cos(t) * rx * k, y = Math.sin(t) * ry * k;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
  },

  news(ctx, o, L) {
    const { w, h } = L;
    const x0 = -w / 2 + 18;
    let y = -h / 2 + 36;
    ctx.fillStyle = "rgba(90,70,30,0.05)";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = "#222";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold 13px ${F_SERIF}`;
    ctx.fillText("G A Z E T A   D A   C I D A D E", 0, y);
    y += 13;
    ctx.fillRect(x0, y, w - 36, 1.5);
    ctx.font = `10px ${F_SERIF}`;
    ctx.fillStyle = "#555";
    ctx.fillText(o.date ? fmtDate(o.date) : "EDIÇÃO EXTRA", 0, y + 11);
    y += 30;
    ctx.fillStyle = "#151515";
    ctx.font = `bold 27px ${F_SERIF}`;
    ctx.textAlign = "left";
    L.hl.forEach((l) => { ctx.fillText(l, x0, y + 8); y += 31; });
    y += 6;
    if (L.body.length) {
      ctx.font = `15px ${F_SERIF}`;
      ctx.fillStyle = "#333";
      L.body.forEach((l) => { ctx.fillText(l, x0, y + 6); y += 19; });
    } else {
      const colW = (w - 36 - 12) / 2;
      ctx.fillStyle = "rgba(40,40,40,0.28)";
      for (let i = 0; i < 6; i++) {
        ctx.fillRect(x0, y + i * 13, colW * (i === 5 ? 0.6 : 1), 6);
        ctx.fillRect(x0 + colW + 12, y + i * 13, colW * (i === 4 ? 0.7 : 1), 6);
      }
    }
  },

  plate(ctx, o, L) {
    const { w, h } = L;
    ctx.strokeStyle = "#4a4a4f";
    ctx.lineWidth = 3;
    ctx.strokeRect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16);
    ctx.strokeStyle = "rgba(255,255,255,0.04)";
    ctx.lineWidth = 1;
    for (let y = -h / 2 + 12; y < h / 2 - 10; y += 6) {
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 10, y);
      ctx.lineTo(w / 2 - 10, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#cfcfcf";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold 13px ${F_SANS}`;
    ctx.fillText("C A S O", 0, -h / 2 + 44);
    ctx.fillStyle = "#f4f4f4";
    ctx.font = `bold 30px ${F_TYPE}`;
    L.lines.forEach((l, i) => ctx.fillText(l, 0, -h / 2 + 84 + i * 38));
  },

  calendar(ctx, o, L) {
    const { w, h } = L;
    const d = o.date ? new Date(o.date + "T12:00:00") : null;
    ctx.fillStyle = "#c0392b";
    ctx.fillRect(-w / 2, -h / 2, w, 56);
    ctx.fillStyle = "#3a3a3a";
    for (let i = 0; i < 6; i++) {
      const x = -w / 2 + 22 + i * ((w - 44) / 5);
      ctx.beginPath();
      ctx.arc(x, -h / 2 + 8, 4, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold 19px ${F_SANS}`;
    ctx.fillText(d ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}` : "Sem data", 0, -h / 2 + 34);
    ctx.fillStyle = "#222";
    ctx.font = `bold 86px ${F_SANS}`;
    ctx.fillText(d ? String(d.getDate()) : "–", 0, -h / 2 + 118);
    ctx.fillStyle = "#777";
    ctx.font = `16px ${F_SANS}`;
    ctx.fillText(d ? WEEKDAYS[d.getDay()] : "", 0, -h / 2 + 178);
    if (L.lines.length) {
      ctx.fillStyle = "#c0392b";
      ctx.font = `15px ${F_HAND}`;
      L.lines.forEach((l, i) => ctx.fillText(l, 0, -h / 2 + 204 + i * 18));
    }
  },

  a4(ctx, o, L) {
    const { w, h } = L;
    ctx.fillStyle = "#222";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    L.lines.forEach((l, i) => {
      ctx.font = i === 0 ? `bold 15px ${F_TYPE}` : `15px ${F_TYPE}`;
      ctx.fillText(l, -w / 2 + 26, -h / 2 + 44 + i * 19.5);
    });
    if (!o.text) {
      ctx.fillStyle = "rgba(0,0,0,0.08)";
      for (let i = 0; i < 14; i++) ctx.fillRect(-w / 2 + 26, -h / 2 + 50 + i * 24, (w - 52) * (i % 4 === 3 ? 0.55 : 1), 2);
    }
  },

  event(ctx, o, L) {
    const { w, h } = L;
    ctx.strokeStyle = "rgba(60,120,200,0.35)";
    ctx.lineWidth = 1;
    for (let y = -h / 2 + 82; y < h / 2 - 4; y += 30) {
      ctx.beginPath();
      ctx.moveTo(-w / 2, y);
      ctx.lineTo(w / 2, y);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(210,60,60,0.55)";
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h / 2 + 52);
    ctx.lineTo(w / 2, -h / 2 + 52);
    ctx.stroke();
    ctx.fillStyle = "#b03a2e";
    ctx.font = `bold 17px ${F_TYPE}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const when = o.date ? fmtDate(o.date) + (o.time ? "  " + o.time : "") : "sem data";
    ctx.fillText(when, -w / 2 + 18, -h / 2 + 36);
    ctx.fillStyle = "#222";
    ctx.font = `24px ${F_HAND}`;
    L.lines.forEach((l, i) => ctx.fillText(l, -w / 2 + 20, -h / 2 + 72 + i * 30));
  },

  link(ctx, o, L) {
    if (L.video) return drawLinkVideo(ctx, o, L);
    const { w, h } = L;
    const bx = -w / 2 + 16, by = -h / 2 + 16;
    ctx.fillStyle = "#1a73e8";
    ctx.beginPath();
    ctx.roundRect(bx, by, 48, 48, 10);
    ctx.fill();
    // corrente
    ctx.save();
    ctx.translate(bx + 24, by + 24);
    ctx.rotate(-Math.PI / 4);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(-14, -5.5, 16, 11, 5.5);
    ctx.roundRect(-2, -5.5, 16, 11, 5.5);
    ctx.stroke();
    ctx.restore();
    const tx = -w / 2 + 78;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#1d1d1f";
    ctx.font = `bold 17px ${F_SANS}`;
    L.tl.forEach((l, i) => ctx.fillText(l, tx, -h / 2 + 28 + i * 22));
    const uy = -h / 2 + 28 + L.tl.length * 22 + 6;
    ctx.fillStyle = "#1a73e8";
    ctx.font = `13px ${F_SANS}`;
    ctx.fillText(L.u, tx, uy);
    ctx.fillRect(tx, uy + 8, ctx.measureText(L.u).width, 1);
  },

  pin() {},

  doc(ctx, o, L, k) {
    const { w, h } = L;
    const top = -h / 2, left = -w / 2 + DOC.pad, inner = w - 2 * DOC.pad;
    const tiny = k * 13 < 3.2; // muito longe para ler: desenha só as linhas cinzas
    const ink = "#24201b";
    if (o.paper !== "white") {
      const rnd = seeded(hashStr(o.id || "doc"));
      for (let i = 0; i < 4; i++) {
        const x = (rnd() - 0.5) * w, y = (rnd() - 0.5) * h, r = 40 + rnd() * 90;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(150,105,45,0.10)");
        g.addColorStop(1, "rgba(150,105,45,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    const bar = (x, y, bw, bh = 5) => { ctx.fillRect(x, y, bw, bh); };
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    // título
    if (L.title.length) {
      ctx.fillStyle = "#1c1a17";
      if (tiny) L.title.forEach((l, i) => bar(left, top + L.titleY + 6 + i * 27, Math.min(inner, l.length * 11), 12));
      else {
        ctx.font = `bold 22px ${F_SERIF}`;
        L.title.forEach((l, i) => ctx.fillText(l, left, top + L.titleY + 20 + i * 27));
      }
    } else {
      ctx.fillStyle = "rgba(40,30,20,0.35)";
      ctx.font = `italic bold 20px ${F_SERIF}`;
      if (!tiny) ctx.fillText("Documento sem título", left, top + L.titleY + 20);
    }
    ctx.fillStyle = "rgba(30,25,20,0.55)";
    ctx.fillRect(left, top + L.ruleY, inner, 1.3);

    // foto
    if (L.img) {
      const im = IMG.get(o.img);
      const dy = top + L.img.y, dh = L.img.h;
      if (im && im.complete && im.naturalWidth) {
        const sr = inner / dh, ir = im.naturalWidth / im.naturalHeight;
        let sx = 0, sy = 0, sw = im.naturalWidth, sh = im.naturalHeight;
        if (ir > sr) { sw = sh * sr; sx = (im.naturalWidth - sw) / 2; } else { sh = sw / sr; sy = (im.naturalHeight - sh) / 2; }
        ctx.save();
        if (o.bw !== false) ctx.filter = "grayscale(1) contrast(1.08) sepia(0.18)";
        ctx.drawImage(im, sx, sy, sw, sh, left, dy, inner, dh);
        ctx.restore();
      } else {
        ctx.fillStyle = "#8a8378";
        ctx.fillRect(left, dy, inner, dh);
      }
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.lineWidth = 1;
      ctx.strokeRect(left + 0.5, dy + 0.5, inner - 1, dh - 1);
    }

    // corpo em colunas
    const y0 = top + L.bodyY;
    if (L.empty) {
      ctx.fillStyle = "rgba(40,30,20,0.13)";
      for (let c = 0; c < L.cols; c++) {
        const x0 = left + c * (L.colW + DOC.gap);
        for (let i = 0; i < 7; i++) bar(x0, y0 + 6 + i * 17, L.colW * (i === 6 ? 0.55 : 1));
      }
      ctx.fillStyle = "rgba(40,30,20,0.55)";
      ctx.font = `italic 14px ${F_SERIF}`;
      ctx.textAlign = "center";
      if (!tiny) ctx.fillText("Clique para escrever", 0, y0 + 142);
      ctx.textAlign = "left";
    }
    if (L.cols === 2 && !L.empty) {
      ctx.fillStyle = "rgba(30,25,20,0.18)";
      ctx.fillRect(left + L.colW + DOC.gap / 2 - 0.5, y0, 1, Math.max(...L.columns.map((c) => c.h)));
    }
    L.columns.forEach((col, ci) => {
      const x0 = left + ci * (L.colW + DOC.gap);
      let y = y0;
      for (const line of col.lines) {
        if (tiny) {
          if (line.items.length) {
            ctx.fillStyle = line.kind === "h" ? "rgba(30,25,20,0.55)" : "rgba(30,25,20,0.3)";
            bar(x0 + line.indent, y + line.h * 0.35, Math.max(4, line.w - line.indent), line.h * 0.38);
          }
        } else {
          if (line.kind === "q" && line.items.length) {
            ctx.fillStyle = "rgba(30,25,20,0.3)";
            ctx.fillRect(x0 + 2, y + 2, 2, line.h);
          }
          if (line.bullet) {
            ctx.fillStyle = ink;
            ctx.font = `13px ${F_SERIF}`;
            ctx.fillText(line.bullet, x0 + 2, y + line.h - 4.5);
          }
          for (const it of line.items) {
            ctx.font = it.font;
            ctx.fillStyle = it.a ? "#1a4fa0" : ink;
            ctx.fillText(it.s, x0 + it.x, y + line.h - 4.5);
            if (it.u) ctx.fillRect(x0 + it.x, y + line.h - 3, it.w, 1);
          }
        }
        y += line.h;
      }
    });
    if (L.truncated) {
      const fy = y0 + Math.max(...L.columns.map((c) => c.h));
      ctx.fillStyle = "rgba(40,30,20,0.7)";
      ctx.font = `italic 13px ${F_SERIF}`;
      ctx.textAlign = "right";
      if (!tiny) ctx.fillText("continua… (clique para ler)", left + inner, fy + 17);
    }
  },

  arrow(ctx, o, L) {
    const c = o.color || "#c62828";
    const w = L.w;
    const bend = Math.min(18, w * 0.06);
    const x0 = -w / 2 + 6, x1 = w / 2 - 6;
    ctx.strokeStyle = c;
    ctx.lineWidth = o.size || 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.quadraticCurveTo(0, -bend, x1, 0);
    ctx.stroke();
    const a = Math.atan2(bend, x1); // tangente no fim da curva
    const hl = Math.min(30, w * 0.3);
    ctx.beginPath();
    ctx.moveTo(x1 - Math.cos(a - 0.45) * hl, -Math.sin(a - 0.45) * hl);
    ctx.lineTo(x1, 0);
    ctx.lineTo(x1 - Math.cos(a + 0.45) * hl, -Math.sin(a + 0.45) * hl);
    ctx.stroke();
  },

  tape(ctx, o, L) {
    const { w, h } = L;
    const rnd = seeded(hashStr(o.id));
    const pts = [];
    const jag = () => (rnd() - 0.5) * 7;
    const n = Math.max(2, Math.round(w / 14));
    for (let i = 0; i <= n; i++) pts.push([-w / 2 + (i / n) * w, -h / 2 + (rnd() - 0.5) * 1.6]);
    for (let i = 1; i < 6; i++) pts.push([w / 2 + jag(), -h / 2 + (i / 6) * h]);
    for (let i = n; i >= 0; i--) pts.push([-w / 2 + (i / n) * w, h / 2 + (rnd() - 0.5) * 1.6]);
    for (let i = 5; i > 0; i--) pts.push([-w / 2 + jag(), -h / 2 + (i / 6) * h]);
    pathPoly(ctx, pts);
    ctx.globalAlpha = o.opacity ?? 0.6;
    ctx.fillStyle = o.color || "#efe3bf";
    ctx.fill();
    const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    g.addColorStop(0, "rgba(255,255,255,0.35)");
    g.addColorStop(0.5, "rgba(255,255,255,0.05)");
    g.addColorStop(1, "rgba(0,0,0,0.06)");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.globalAlpha = 1;
  },

  pen(ctx, o) {
    const p = o.pts || [];
    if (!p.length) return;
    ctx.strokeStyle = o.color || "#1d1d1f";
    ctx.lineWidth = o.size || 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    if (p.length === 1) ctx.lineTo(p[0][0] + 0.1, p[0][1]);
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
      ctx.quadraticCurveTo(p[i][0], p[i][1], mx, my);
    }
    if (p.length > 1) ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
    ctx.stroke();
  },
};

// k = quantos pixels de tela vale 1 unidade do mundo (sombras não seguem a transformação)
function drawObject(ctx, o, k) {
  const T = TYPES[o.type];
  if (!T || o.type === "pin") return;
  const L = layout(o);
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.rotate(o.angle || 0);
  ctx.scale(o.s || 1, o.s || 1);
  const sk = k * (o.s || 1);
  if (L.sticker) {
    // sem papel retangular por trás: a sombra acompanha o próprio contorno
    if (o.clip) { pathPoly(ctx, o.clip); ctx.clip(); }
    ctx.shadowColor = "rgba(0,0,0,0.38)";
    ctx.shadowBlur = 9 * sk;
    ctx.shadowOffsetX = 1.5 * sk;
    ctx.shadowOffsetY = 4.5 * sk;
    DRAW.photo(ctx, o, L, sk);
  } else if (T.paper) {
    const poly = o.clip || L.poly || rectPoly(L.w, L.h);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.38)";
    ctx.shadowBlur = 12 * sk;
    ctx.shadowOffsetX = 2 * sk;
    ctx.shadowOffsetY = 6 * sk;
    pathPoly(ctx, poly);
    ctx.fillStyle = o.type === "note" ? (o.color || "#f7dc6f") : T.bgOf ? T.bgOf(o) : T.bg;
    ctx.fill();
    ctx.restore();
    ctx.save();
    pathPoly(ctx, poly);
    ctx.clip();
    DRAW[o.type](ctx, o, L, sk);
    ctx.restore();
  } else {
    if (o.type === "arrow" || o.type === "pen" || o.type === "tape") {
      ctx.shadowColor = "rgba(0,0,0,0.25)";
      ctx.shadowBlur = 4 * sk;
      ctx.shadowOffsetY = 2 * sk;
    }
    DRAW[o.type](ctx, o, L);
  }
  ctx.restore();
}

function drawPin(ctx, x, y, color, sz) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sz, sz);
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.beginPath();
  ctx.ellipse(3.5, 5.5, 8, 6.5, 0.4, 0, TAU);
  ctx.fill();
  const g = ctx.createRadialGradient(-2.6, -3.2, 0.5, 0, 0, 9);
  g.addColorStop(0, shade(color, 0.55));
  g.addColorStop(0.35, color);
  g.addColorStop(1, shade(color, -0.45));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 8.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.beginPath();
  ctx.ellipse(-3, -3.6, 2.6, 1.7, -0.6, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function pinSize(o) { return clamp(o.s || 1, 0.7, 1.7); }

function drawHole(ctx, x, y) {
  ctx.fillStyle = "rgba(40,18,8,0.75)";
  ctx.beginPath();
  ctx.arc(x, y, 1.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(255,220,190,0.25)";
  ctx.beginPath();
  ctx.arc(x + 0.8, y + 1, 1.4, 0, Math.PI);
  ctx.fill();
}
