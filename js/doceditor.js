"use strict";

// Editor de documento: abre a folha centralizada, estilo Word.
// O texto é guardado como blocos simples ({t, r: [{s, b, i, u, a}]}) para poder
// ser desenhado no quadro e nunca carregar HTML de fora.
const DocEd = { o: null, timer: 0, openedAt: 0 };
const docWrap = $("#docEditor");
const docBody = $("#docBody");
const docTitle = $("#docTitle");
const docPage = $("#docPage");

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function runToHtml(r) {
  let s = escHtml(r.s).replace(/\n/g, "<br>");
  if (r.u) s = `<u>${s}</u>`;
  if (r.i) s = `<i>${s}</i>`;
  if (r.b) s = `<b>${s}</b>`;
  if (r.a) {
    const u = normalizeUrl(r.a);
    if (u) s = `<a href="${escHtml(u)}" title="Ctrl+clique para abrir">${s}</a>`;
  }
  return s;
}

function blocksToHtml(blocks) {
  let html = "", list = null;
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const b of blocks || []) {
    const inner = b.r.map(runToHtml).join("") || "<br>";
    if (b.t === "ul" || b.t === "ol") {
      if (list !== b.t) { closeList(); html += `<${b.t}>`; list = b.t; }
      html += `<li>${inner}</li>`;
      continue;
    }
    closeList();
    html += b.t === "h" ? `<h2>${inner}</h2>` : b.t === "q" ? `<blockquote>${inner}</blockquote>` : `<p>${inner}</p>`;
  }
  closeList();
  return html;
}

function htmlToBlocks(root) {
  const blocks = [];
  let cur = null;
  const start = (t) => { cur = { t, r: [] }; blocks.push(cur); };
  const addText = (s, st, t) => {
    if (!s) return;
    if (!cur) start(t);
    const last = cur.r[cur.r.length - 1];
    if (last && !!last.b === !!st.b && !!last.i === !!st.i && !!last.u === !!st.u && (last.a || null) === (st.a || null)) {
      last.s += s;
      return;
    }
    const run = { s };
    if (st.b) run.b = 1;
    if (st.i) run.i = 1;
    if (st.u) run.u = 1;
    if (st.a) run.a = st.a;
    cur.r.push(run);
  };
  const HEAD = { H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1 };

  function walk(node, st, t) {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { addText(n.nodeValue.replace(/[\s ]+/g, " "), st, t); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (tag === "BR") { addText("\n", st, t); continue; }
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "IMG") continue;
      if (tag === "UL" || tag === "OL") {
        const lt = tag === "UL" ? "ul" : "ol";
        for (const li of n.children) { cur = null; start(lt); walk(li, st, lt); }
        cur = null;
        continue;
      }
      if (tag === "P" || tag === "DIV" || tag === "LI" || tag === "BLOCKQUOTE" || HEAD[tag]) {
        let bt = HEAD[tag] ? "h" : tag === "BLOCKQUOTE" ? "q" : t;
        if (!(cur && !cur.r.length && cur.t === bt)) { cur = null; start(bt); }
        walk(n, st, bt);
        cur = null;
        continue;
      }
      const ns = { ...st };
      if (tag === "B" || tag === "STRONG") ns.b = true;
      if (tag === "I" || tag === "EM") ns.i = true;
      if (tag === "U") ns.u = true;
      if (tag === "A" && n.getAttribute("href")) ns.a = normalizeUrl(n.getAttribute("href"));
      if (tag === "SPAN" || tag === "FONT") {
        const fw = n.style.fontWeight;
        if (fw === "bold" || +fw >= 600) ns.b = true;
        if (n.style.fontStyle === "italic") ns.i = true;
        if ((n.style.textDecoration || n.style.textDecorationLine || "").includes("underline")) ns.u = true;
      }
      walk(n, ns, t);
    }
  }
  walk(root, {}, "p");

  // limpeza: tira espaços nas pontas e blocos vazios no fim
  for (const b of blocks) {
    if (b.r.length) b.r[0].s = b.r[0].s.replace(/^ +/, "");
    const last = b.r[b.r.length - 1];
    if (last) last.s = last.s.replace(/[ \n]+$/, "");
    b.r = b.r.filter((r) => r.s);
  }
  while (blocks.length && !blocks[blocks.length - 1].r.length) blocks.pop();
  return blocks;
}

const blocksPlain = (blocks) => (blocks || []).map((b) => b.r.map((r) => r.s).join("")).join("\n");

function docSync() {
  const o = DocEd.o;
  if (!o) return;
  clearTimeout(DocEd.timer);
  o.title = docTitle.value.trim();
  o.blocks = htmlToBlocks(docBody);
  o.plain = blocksPlain(o.blocks);
  let href = null;
  for (const b of o.blocks) for (const r of b.r) if (!href && r.a) href = r.a;
  if (href) o.href = href; else delete o.href;
  o.rev = (o.rev || 0) + 1;
  touched();
  updateDocCount();
}

function docSyncSoon() {
  clearTimeout(DocEd.timer);
  DocEd.timer = setTimeout(docSync, 250);
}

function updateDocCount() {
  const words = (docTitle.value + " " + docBody.innerText).trim().split(/\s+/).filter(Boolean).length;
  $("#docCount").textContent = words === 1 ? "1 palavra" : `${words} palavras`;
}

function renderDocImg() {
  const o = DocEd.o;
  const wrap = $("#docImgWrap");
  const has = !!(o.img && S.images[o.img]);
  wrap.classList.toggle("has", has);
  wrap.classList.toggle("bw", o.bw !== false);
  $("#docImg").src = has ? S.images[o.img] : "";
  $("#docImgBw").textContent = o.bw !== false ? "Ver colorida" : "Preto e branco";
}

function updateDocToolbar() {
  const o = DocEd.o;
  if (!o) return;
  $$("[data-cols]").forEach((b) => b.classList.toggle("on", +b.dataset.cols === (o.cols === 1 ? 1 : 2)));
  $$("[data-paper]").forEach((b) => b.classList.toggle("on", b.dataset.paper === (o.paper === "white" ? "white" : "aged")));
  docPage.classList.toggle("aged", o.paper !== "white");
  const inBody = docBody.contains(document.getSelection().anchorNode);
  const block = inBody ? String(document.queryCommandValue("formatBlock")).toLowerCase() : "";
  const state = (c) => inBody && document.queryCommandState(c);
  const on = {
    bold: state("bold"), italic: state("italic"), underline: state("underline"),
    ul: state("insertUnorderedList"), ol: state("insertOrderedList"),
    h: /^h\d/.test(block), q: block === "blockquote",
  };
  on.p = inBody && !on.h && !on.q && !on.ul && !on.ol;
  $$("[data-cmd]").forEach((b) => b.classList.toggle("on", !!on[b.dataset.cmd]));
}

function placeCaretAtEnd(el) {
  el.focus();
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

function openDocEditor(o) {
  if (!o || o.type !== "doc") return;
  closePops();
  DocEd.o = o;
  DocEd.openedAt = performance.now();
  docTitle.value = o.title || "";
  docBody.innerHTML = blocksToHtml(o.blocks);
  renderDocImg();
  updateDocToolbar();
  updateDocCount();
  docWrap.classList.add("open");
  document.execCommand("defaultParagraphSeparator", false, "p");
  $("#docScroll").scrollTop = 0;
  setTimeout(() => (o.title ? placeCaretAtEnd(docBody) : docTitle.focus()), 0);
}

function closeDocEditor() {
  const o = DocEd.o;
  if (!o) return;
  docSync();
  DocEd.o = null;
  docWrap.classList.remove("open");
  commit();
  S.sel = new Set([o.id]);
  S.selString = null;
  onSelChange();
}

function addDocument() {
  const o = addObject({ type: "doc", title: "", blocks: [], plain: "", cols: 2, paper: "aged", rev: 0 });
  openDocEditor(o);
}

// --- eventos ---
docBody.addEventListener("input", docSyncSoon);
docTitle.addEventListener("input", docSyncSoon);
docTitle.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); placeCaretAtEnd(docBody); }
});

// colar sempre como texto simples (evita lixo de formatação do Word/sites)
docBody.addEventListener("paste", (e) => {
  e.preventDefault();
  const t = e.clipboardData.getData("text/plain");
  if (t) document.execCommand("insertText", false, t);
});

docBody.addEventListener("click", (e) => {
  const a = e.target.closest("a");
  if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); openUrl(a.getAttribute("href")); }
});

document.addEventListener("selectionchange", () => { if (DocEd.o) updateDocToolbar(); });

$("#docClose").onclick = closeDocEditor;
$("#docScroll").addEventListener("pointerdown", (e) => {
  // clique no fundo escuro fecha (ignora o 2º clique de um duplo clique que abriu)
  if (e.target.id === "docScroll" && performance.now() - DocEd.openedAt > 450) closeDocEditor();
});

function ensureBodySelection() {
  const sel = document.getSelection();
  if (!docBody.contains(sel.anchorNode)) placeCaretAtEnd(docBody);
}

async function docCommand(cmd) {
  const o = DocEd.o;
  if (!o) return;
  if (cmd === "img") { $("#fileDocImg").click(); return; }
  ensureBodySelection();
  const block = String(document.queryCommandValue("formatBlock")).toLowerCase();
  switch (cmd) {
    case "bold":
    case "italic":
    case "underline":
      document.execCommand(cmd);
      break;
    case "p":
      document.execCommand("formatBlock", false, "<p>");
      break;
    case "h":
      document.execCommand("formatBlock", false, /^h\d/.test(block) ? "<p>" : "<h2>");
      break;
    case "q":
      document.execCommand("formatBlock", false, block === "blockquote" ? "<p>" : "<blockquote>");
      break;
    case "ul":
      document.execCommand("insertUnorderedList");
      break;
    case "ol":
      document.execCommand("insertOrderedList");
      break;
    case "link": {
      const sel = document.getSelection();
      const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const txt = range ? range.toString() : "";
      const url = await ask({ title: "Inserir link", text: txt ? `Texto: "${txt}"` : "", value: looksLikeUrl(txt) ? txt : "https://", ok: "Inserir" });
      const u = url && normalizeUrl(url);
      docBody.focus();
      if (range) { sel.removeAllRanges(); sel.addRange(range); }
      if (!u) { if (url) toast("Endereço inválido"); return; }
      if (range && !range.collapsed) document.execCommand("createLink", false, u);
      else document.execCommand("insertHTML", false, `<a href="${escHtml(u)}">${escHtml(u)}</a>&nbsp;`);
      break;
    }
  }
  docSyncSoon();
  updateDocToolbar();
}

$(".doc-tools").addEventListener("mousedown", (e) => {
  // não deixa o botão roubar a seleção do texto
  if (e.target.closest(".tb")) e.preventDefault();
});
$(".doc-tools").addEventListener("click", (e) => {
  const b = e.target.closest(".tb");
  if (!b || !DocEd.o) return;
  const o = DocEd.o;
  if (b.dataset.cmd) docCommand(b.dataset.cmd);
  else if (b.dataset.cols) { o.cols = +b.dataset.cols; touched(); updateDocToolbar(); }
  else if (b.dataset.paper) { o.paper = b.dataset.paper; touched(); updateDocToolbar(); }
});

$("#fileDocImg").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  const o = DocEd.o;
  if (!f || !o) return;
  try {
    const { url, w, h: hh } = await downscaleDataURL(await readFileAsDataURL(f));
    const id = uid();
    S.images[id] = url;
    await ensureImage(id);
    o.img = id;
    o.iw = w;
    o.ih = hh;
    renderDocImg();
    docSync();
  } catch {
    toast("Não consegui abrir a imagem");
  }
});

$("#docImgBw").onclick = () => {
  const o = DocEd.o;
  o.bw = o.bw === false;
  renderDocImg();
  touched();
};
$("#docImgDel").onclick = () => {
  const o = DocEd.o;
  delete o.img;
  delete o.iw;
  delete o.ih;
  renderDocImg();
  docSync();
};
