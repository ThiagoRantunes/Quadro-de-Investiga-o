"use strict";

// Linhas vermelhas como cordas de verdade: cadeia de partículas (integração de Verlet)
// com gravidade e restrições de distância. As pontas presas seguem as tachinhas.
const GRAVITY = 0.45;
const DAMPING = 0.985;
const SEG_LEN = 26;

const ropeIdealN = (len) => clamp(Math.round(len / SEG_LEN), 6, 36);

function ropeLength(P) {
  let l = 0;
  for (let i = 1; i < P.length; i++) l += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y);
  return l;
}

function ropeInit(s, A, B) {
  const len = s.a && s.b ? Math.hypot(B[0] - A[0], B[1] - A[1]) : s.len || Math.hypot(B[0] - A[0], B[1] - A[1]);
  const n = ropeIdealN(len);
  s._pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(A[0], B[0], t), y = lerp(A[1], B[1], t);
    s._pts.push({ x, y, px: x, py: y });
  }
  s._still = 0;
  s._sleep = false;
}

// Redistribui as partículas ao longo da forma atual (quando a distância muda muito).
function ropeResample(s, n) {
  const P = s._pts;
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y));
  const total = cum[cum.length - 1] || 1;
  const out = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const target = (total * i) / n;
    while (j < P.length - 2 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = clamp((target - cum[j]) / seg, 0, 1);
    const x = lerp(P[j].x, P[j + 1].x, t), y = lerp(P[j].y, P[j + 1].y, t);
    const px = lerp(P[j].px, P[j + 1].px, t), py = lerp(P[j].py, P[j + 1].py, t);
    out.push({ x, y, px, py });
  }
  s._pts = out;
}

// A e B: posição fixa da ponta ([x, y]) ou null quando a ponta está solta.
// Retorna o quanto a corda se mexeu (para saber quando ela "dormiu").
function ropeStep(s, A, B) {
  let P = s._pts;
  let n = P.length - 1;
  const both = !!(s.a && s.b && A && B);
  let rest;
  if (both) {
    const d = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const ideal = ropeIdealN(d);
    if (Math.abs(ideal - n) > Math.max(3, n * 0.4)) {
      ropeResample(s, ideal);
      P = s._pts;
      n = P.length - 1;
    }
    const slack = s.mode === "taut" ? 1.0 : s.mode === "elastic" ? 1.03 : 1.2;
    rest = Math.max(d * slack, 2) / n;
  } else {
    rest = (s.len || 120) / n;
  }

  let moved = 0;
  for (let i = 0; i <= n; i++) {
    const p = P[i];
    const vx = (p.x - p.px) * DAMPING, vy = (p.y - p.py) * DAMPING;
    p.px = p.x;
    p.py = p.y;
    p.x += vx;
    p.y += vy + GRAVITY;
  }

  const elastic = s.mode === "elastic";
  const stiff = elastic ? 0.32 : 1;
  const iters = elastic ? 8 : 24;
  const pinEnds = () => {
    if (A) { P[0].x = A[0]; P[0].y = A[1]; }
    if (B) { P[n].x = B[0]; P[n].y = B[1]; }
  };
  for (let k = 0; k < iters; k++) {
    pinEnds();
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      // corda não resiste a compressão: só corrige quando está esticada demais
      // (senão a sobra de linha faz zigue-zague em vez de pender)
      if (d <= rest) continue;
      const diff = ((d - rest) / d) * stiff;
      const wa = i === 0 && A ? 0 : 1;
      const wb = i + 1 === n && B ? 0 : 1;
      const ws = wa + wb;
      if (!ws) continue;
      a.x += (dx * diff * wa) / ws;
      a.y += (dy * diff * wa) / ws;
      b.x -= (dx * diff * wb) / ws;
      b.y -= (dy * diff * wb) / ws;
    }
  }
  pinEnds();
  for (const p of P) moved = Math.max(moved, Math.abs(p.x - p.px) + Math.abs(p.y - p.py));
  return moved;
}

// Corta a corda no segmento i, no ponto (hx, hy). Devolve as metades que ainda
// estão presas a alguma ficha; cada uma fica com uma ponta solta pendurada.
function splitRope(s, i, hx, hy) {
  const P = s._pts;
  const cp = (p) => ({ x: p.x, y: p.y, px: p.px, py: p.py });
  const left = P.slice(0, i + 1).map(cp);
  left.push({ x: hx, y: hy, px: hx, py: hy });
  const right = [{ x: hx, y: hy, px: hx, py: hy }, ...P.slice(i + 1).map(cp)];
  const base = { color: s.color, mode: s.mode, size: s.size };
  const out = [];
  if (s.a) {
    const piece = { ...base, id: uid(), a: s.a, b: null, label: s.label || "", len: ropeLength(left), _pts: left };
    ropeResample(piece, clamp(Math.round(piece.len / SEG_LEN), 2, 36));
    out.push(piece);
  }
  if (s.b) {
    const piece = { ...base, id: uid(), a: null, b: s.b, label: s.a ? "" : s.label || "", len: ropeLength(right), _pts: right };
    ropeResample(piece, clamp(Math.round(piece.len / SEG_LEN), 2, 36));
    out.push(piece);
  }
  return out;
}

function ropePath(ctx, P) {
  ctx.beginPath();
  ctx.moveTo(P[0].x, P[0].y);
  for (let i = 1; i < P.length - 1; i++) {
    const mx = (P[i].x + P[i + 1].x) / 2, my = (P[i].y + P[i + 1].y) / 2;
    ctx.quadraticCurveTo(P[i].x, P[i].y, mx, my);
  }
  ctx.lineTo(P[P.length - 1].x, P[P.length - 1].y);
}

function drawFray(ctx, tip, prev, color, w) {
  const a = Math.atan2(tip.y - prev.y, tip.x - prev.x);
  ctx.strokeStyle = color;
  ctx.lineWidth = w * 0.45;
  for (const da of [-0.5, 0, 0.45]) {
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x + Math.cos(a + da) * 6, tip.y + Math.sin(a + da) * 6);
    ctx.stroke();
  }
}

function drawString(ctx, s, selected) {
  const P = s._pts;
  if (!P || P.length < 2) return;
  const w = s.size || 2.6;
  const color = s.color || "#c62828";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (selected) {
    ctx.strokeStyle = "rgba(26,140,255,0.55)";
    ctx.lineWidth = w + 8;
    ropePath(ctx, P);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(2, 4);
  ctx.strokeStyle = "rgba(0,0,0,0.28)";
  ctx.lineWidth = w + 0.6;
  ropePath(ctx, P);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ropePath(ctx, P);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = w * 0.35;
  ropePath(ctx, P);
  ctx.stroke();
  const n = P.length - 1;
  if (!s.a) drawFray(ctx, P[0], P[1], color, w);
  if (!s.b) drawFray(ctx, P[n], P[n - 1], color, w);

  if (s.label) {
    const m = P[Math.floor(P.length / 2)];
    ctx.font = `17px ${F_HAND}`;
    const tw = ctx.measureText(s.label).width;
    const bw = tw + 18, bh = 28;
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(-0.03);
    ctx.shadowColor = "rgba(0,0,0,0.3)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#fffdf5";
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#222";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s.label, 0, 1);
    ctx.restore();
  }
}
