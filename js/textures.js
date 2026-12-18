"use strict";

// Texturas de fundo geradas por código (repetíveis, sem imagens externas).
const THEMES = {
  cork: { name: "Cortiça", holes: true },
  white: { name: "Quadro branco", holes: false },
  brick: { name: "Parede de tijolo", holes: false },
  chalk: { name: "Lousa", holes: false },
};

const TEX_SIZE = 512;
const texCache = {};

// Desenha f(x, y) e as cópias nas bordas, para a textura emendar sem costura.
function wrapDraw(x, y, r, f) {
  const S = TEX_SIZE;
  for (const dx of [0, -S, S]) {
    if (dx && (x + dx < -r || x + dx > S + r)) continue;
    for (const dy of [0, -S, S]) {
      if (dy && (y + dy < -r || y + dy > S + r)) continue;
      f(x + dx, y + dy);
    }
  }
}

function makeCork(ctx, rnd) {
  const S = TEX_SIZE;
  ctx.fillStyle = "#b8775a";
  ctx.fillRect(0, 0, S, S);
  // manchas largas
  for (let i = 0; i < 40; i++) {
    const x = rnd() * S, y = rnd() * S, r = 30 + rnd() * 70;
    wrapDraw(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      const c = rnd() < 0.5 ? "120,60,35" : "220,160,120";
      g.addColorStop(0, `rgba(${c},0.10)`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  const cols = ["#a8603f", "#cf9471", "#8f4f33", "#d9a27e", "#b56b4b", "#7a4128", "#e3b592", "#9a5a3c", "#c4825f"];
  for (let i = 0; i < 14000; i++) {
    const x = rnd() * S, y = rnd() * S;
    const r = 0.5 + Math.pow(rnd(), 2.2) * 3.2;
    ctx.fillStyle = cols[(rnd() * cols.length) | 0];
    ctx.globalAlpha = 0.45 + rnd() * 0.5;
    const rx = r * (0.7 + rnd() * 0.6), ry = r * (0.7 + rnd() * 0.6), a = rnd() * Math.PI;
    wrapDraw(x, y, r + 1, (px, py) => {
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, a, 0, TAU);
      ctx.fill();
    });
  }
  // furinhos escuros
  for (let i = 0; i < 900; i++) {
    const x = rnd() * S, y = rnd() * S, r = 0.4 + rnd() * 1.1;
    ctx.fillStyle = "#4e2716";
    ctx.globalAlpha = 0.35 + rnd() * 0.4;
    wrapDraw(x, y, r, (px, py) => { ctx.beginPath(); ctx.arc(px, py, r, 0, TAU); ctx.fill(); });
  }
  ctx.globalAlpha = 1;
}

function makeWhiteboard(ctx, rnd) {
  const S = TEX_SIZE;
  ctx.fillStyle = "#f2f3f0";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S, y = rnd() * S, r = 60 + rnd() * 140;
    wrapDraw(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(120,130,140,${0.025 + rnd() * 0.03})`);
      g.addColorStop(1, "rgba(120,130,140,0)");
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  // marcas de apagador
  ctx.lineCap = "round";
  for (let i = 0; i < 18; i++) {
    const x = rnd() * S, y = rnd() * S, len = 40 + rnd() * 120, a = (rnd() - 0.5) * 0.6;
    ctx.strokeStyle = `rgba(110,120,135,${0.025 + rnd() * 0.03})`;
    ctx.lineWidth = 8 + rnd() * 20;
    wrapDraw(x, y, len, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.025)" : "rgba(255,255,255,0.5)";
    ctx.fillRect(rnd() * S, rnd() * S, 1, 1);
  }
}

function makeBrick(ctx, rnd) {
  const S = TEX_SIZE, bw = 128, bh = 64, gap = 7;
  ctx.fillStyle = "#b3a796";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)";
    ctx.fillRect(rnd() * S, rnd() * S, 2, 2);
  }
  const cols = [[156, 74, 50], [168, 85, 59], [142, 67, 45], [177, 96, 63], [127, 59, 40], [150, 70, 52]];
  for (let row = 0; row < S / bh; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let col = -1; col <= S / bw; col++) {
      const x = col * bw + off + gap / 2, y = row * bh + gap / 2;
      const w = bw - gap, hh = bh - gap;
      const c = cols[(rnd() * cols.length) | 0];
      const v = (rnd() - 0.5) * 22;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, hh, 3);
      ctx.clip();
      const g = ctx.createLinearGradient(x, y, x, y + hh);
      g.addColorStop(0, `rgb(${c[0] + v + 10},${c[1] + v + 6},${c[2] + v + 4})`);
      g.addColorStop(1, `rgb(${c[0] + v - 12},${c[1] + v - 8},${c[2] + v - 6})`);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, hh);
      for (let k = 0; k < 260; k++) {
        const t = rnd();
        ctx.fillStyle = t < 0.4 ? "rgba(60,20,10,0.25)" : t < 0.8 ? "rgba(230,170,140,0.18)" : "rgba(30,10,5,0.35)";
        const r = 0.5 + rnd() * 2;
        ctx.beginPath();
        ctx.arc(x + rnd() * w, y + rnd() * hh, r, 0, TAU);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(40,15,8,0.35)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, hh);
      ctx.restore();
    }
  }
}

function makeChalk(ctx, rnd) {
  const S = TEX_SIZE;
  ctx.fillStyle = "#2c3a32";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 30; i++) {
    const x = rnd() * S, y = rnd() * S, r = 50 + rnd() * 140;
    wrapDraw(x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(230,240,235,${0.02 + rnd() * 0.04})`);
      g.addColorStop(1, "rgba(230,240,235,0)");
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  ctx.lineCap = "round";
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S, y = rnd() * S, len = 50 + rnd() * 160, a = (rnd() - 0.5) * 0.5;
    ctx.strokeStyle = `rgba(220,235,228,${0.02 + rnd() * 0.035})`;
    ctx.lineWidth = 10 + rnd() * 26;
    wrapDraw(x, y, len, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = rnd() < 0.6 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.08)";
    ctx.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
  }
}

function getTexture(theme) {
  if (texCache[theme]) return texCache[theme];
  const c = document.createElement("canvas");
  c.width = c.height = TEX_SIZE;
  const ctx = c.getContext("2d");
  const rnd = seeded(hashStr(theme) + 7);
  ({ cork: makeCork, white: makeWhiteboard, brick: makeBrick, chalk: makeChalk }[theme] || makeCork)(ctx, rnd);
  texCache[theme] = c;
  return c;
}

const patCache = new WeakMap();
function getPattern(ctx, theme) {
  let m = patCache.get(ctx);
  if (!m) { m = {}; patCache.set(ctx, m); }
  if (!m[theme]) m[theme] = ctx.createPattern(getTexture(theme), "repeat");
  return m[theme];
}
