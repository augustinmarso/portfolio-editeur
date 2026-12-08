// Aperçu en direct : la page telle qu'elle sera sur le site (mêmes colonnes, police, onglets),
// redessinée à chaque modification dans une iframe isolée.
import { FONT } from "./config.js";
import { displayOrder, plateNumbers, plateHidden, plateSize } from "./model.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const rich = (s) => esc(s).replace(/\[(\d+)\]/g, "<sup>$1</sup>").replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, "<u>$1</u>");

const CSS = `
@font-face { font-family: Scoutie; src: url(${FONT}) format("woff2"); font-weight: 100 900; }
* { box-sizing: border-box; }
body { margin: 0; font: 400 18px/1.4 Scoutie, system-ui, sans-serif; color: #0a0a0a; background: #fff; letter-spacing: -0.01em; }
.muted { color: #737373; }
.bar { position: sticky; top: 0; z-index: 2; display: flex; justify-content: space-between; align-items: baseline; padding: 12px 24px; background: #fff; font-weight: 600; font-size: 18px; }
.bar nav { display: flex; gap: 20px; } .bar nav span { color: #737373; } .bar nav span.on { color: #0a0a0a; }
main { padding: 16px 24px 64px; }
.cols { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,2fr); gap: 40px; }
.side { position: sticky; top: 64px; align-self: start; }
h1 { margin: 0; font-size: 48px; font-weight: 700; line-height: .95; letter-spacing: -0.03em; text-transform: lowercase; }
.tabs { margin-top: 24px; display: flex; gap: 20px; font-weight: 600; }
.tabs a { color: #737373; text-decoration: none; border-bottom: 2px solid transparent; padding-bottom: 2px; cursor: pointer; }
.tabs a.on { color: #0a0a0a; border-color: #0a0a0a; }
dl { margin: 32px 0 0; display: grid; gap: 4px; font-weight: 600; } dl div { display: flex; gap: 8px; } dt { color: #737373; flex-shrink: 0; } dd { margin: 0; }
.side dt { padding-top: 4px; font: 400 11px/1.4 ui-monospace, monospace; text-transform: uppercase; letter-spacing: .12em; }
.intro { margin-top: 32px; line-height: 1.6; max-width: 65ch; white-space: pre-line; }
.plates { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 32px 16px; }
.main { display: grid; gap: 48px; align-content: start; } .main section { display: grid; gap: 24px; }
.cols.acc { grid-template-rows: auto 1fr; } .cols.acc .side { grid-row: 1 / span 2; } .cols.acc .main { grid-column: 2; }
.accroche { grid-column: 2; grid-row: 1; margin: 0 auto; padding: 96px 0; max-width: 56rem; text-align: center; text-wrap: balance; font-size: 48px; font-weight: 700; line-height: 1.05; letter-spacing: -0.03em; }
.ref { display: inline-block; margin: 12px 0 0; padding: 2px 6px; border: 1px solid currentColor; font: 400 11px/16px ui-monospace, monospace; text-transform: uppercase; letter-spacing: .12em; }
.notes { display: grid; gap: 12px; max-width: 65ch; line-height: 1.6; } .notes p { margin: 0; }
h2#produit { margin: 0; padding-top: 16px; border-top: 1px solid #e5e5e5; font-size: 30px; font-weight: 700; letter-spacing: -0.02em; }
.cartouche { margin: 64px 0 0; display: grid; grid-template-columns: repeat(8, minmax(0,1fr)); gap: 0; border-left: 1px solid #e0709a; border-top: 1px solid #e0709a; font: 400 10px/1.25 ui-monospace, monospace; text-transform: uppercase; }
.cartouche div { display: block; padding: 6px 8px; border-right: 1px solid #e0709a; border-bottom: 1px solid #e0709a; } .cartouche .w2 { grid-column: span 2; } .cartouche dd { margin-top: 2px; text-transform: none; } .cartouche dt { color: #737373; }
.next { margin-top: 48px; padding-top: 24px; border-top: 1px solid #e5e5e5; display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; font-weight: 600; }
.next p { margin: 0; font-size: 48px; font-weight: 700; text-transform: lowercase; letter-spacing: -0.03em; } .next img { height: 112px; width: auto; }
.plates > figure, .plates > p { width: 100%; } .plates > figure.petite { width: calc(50% - 8px); }
figure { margin: 0; } figure img, figure video { display: block; width: 100%; height: auto; background: #f4f4f4; }
figcaption { margin-top: 12px; font: 400 13px/1.6 ui-monospace, monospace; color: #737373; }
figcaption .pl { display: inline-block; margin-right: 8px; padding: 0 4px; border: 1px solid currentColor; font: 400 10px/16px ui-monospace, monospace; text-transform: uppercase; letter-spacing: .12em; vertical-align: 1px; }
.yt { position: relative; aspect-ratio: 16/9; background: #111 center/cover; } .yt.v { aspect-ratio: 9/16; max-width: 240px; }
.yt::after { content: "▶"; position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-size: 40px; }
.empty { color: #737373; font-weight: 600; }
.hero { padding-top: 48px; } .hero p { font-weight: 600; color: #737373; margin: 0; }
.hero h1 { font-size: 88px; text-transform: none; letter-spacing: -0.05em; margin-top: 16px; max-width: 18ch; }
ol.steps { list-style: none; padding: 0; margin: 80px 0 0; display: grid; gap: 64px; font-weight: 600; font-size: 20px; }
ol.steps li { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,2fr); gap: 40px; }
ol.steps h2 { margin: 0; font-size: 30px; display: flex; gap: 16px; } ol.steps h2 span { color: #737373; }
ol.steps p { margin: 0; font-weight: 400; line-height: 1.6; max-width: 62ch; } ol.steps p.muted { margin-top: 12px; font-size: 18px; }
.cv h2 { font-size: 30px; margin: 0 0 24px; } .cv section { margin-bottom: 56px; }
.cv .line { display: grid; grid-template-columns: 11rem 1fr; gap: 24px; margin-bottom: 16px; font-weight: 600; font-size: 20px; }
.cv .detail { display: block; margin-top: 4px; font-weight: 400; color: #737373; }
.cv a { color: inherit; text-decoration: underline; text-underline-offset: 4px; }
.manif section { margin-bottom: 72px; font-weight: 600; font-size: 20px; } .manif h2 { font-size: 30px; margin: 0 0 24px; }
.manif p { font-weight: 400; line-height: 1.6; max-width: 62ch; }
.quote { margin: 64px 0; font-size: 34px; font-weight: 600; line-height: 1.2; max-width: 30ch; } .quote small { display: block; margin-top: 12px; font-size: 16px; color: #737373; }
.shelf { display: flex; align-items: flex-end; gap: 3px; flex-wrap: wrap; } .shelf span { writing-mode: vertical-rl; transform: rotate(180deg); font-size: 11px; font-weight: 600; padding: 6px 2px; overflow: hidden; }
.contact { font-weight: 600; font-size: 20px; max-width: 40ch; } .contact p { margin: 0 0 16px; }
@media (max-width: 700px) {
  .bar { padding: 12px 16px; flex-wrap: wrap; font-size: 16px; } .bar nav { gap: 14px; }
  main { padding: 16px; } .cols, ol.steps li, .cv .line { grid-template-columns: 1fr; gap: 16px; }
  .side { position: static; } h1 { font-size: 36px; }
  .cols.acc .side, .cols.acc .main, .accroche { grid-column: 1; grid-row: auto; } .accroche { padding: 56px 0; font-size: 30px; text-align: left; }
  .cartouche { grid-template-columns: repeat(2, minmax(0,1fr)); } .next p { font-size: 30px; } .next img { display: none; } .hero h1 { font-size: 44px; } .quote { font-size: 24px; }
}
`;

const header = (active) => `<div class="bar"><span>augustin marsollier</span><nav>${["index", "processus", "pourquoi", "cv", "contact"].map((l) => `<span class="${l === active ? "on" : ""}">${l}</span>`).join("")}</nav></div>`;
const doc = (body, active) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${CSS}</style></head><body>${header(active)}<main>${body}</main>
<script>document.addEventListener("click", (e) => { const t = e.target.closest("[data-view]"); if (t) { document.getElementById("produit")?.scrollIntoView({ behavior: "smooth" }); parent.postMessage({ previewView: t.dataset.view }, "*"); } });</script></body></html>`;

// Page projet d'un seul tenant, comme project-view.tsx : grande phrase, colonne de texte, processus rangé
// par étape (textes de l'étape puis planches deux par deux), puis « produit final », cartouche et projet suivant.
export function projectPreview({ project, title, urlOf, video, embeds, index = 0, count = 1, next }) {
  const t = project.text;
  const nums = plateNumbers(project);
  const order = displayOrder(project).filter((i) => !plateHidden(project, i));
  const proc = order.filter((i) => i.proc);
  const prod = order.filter((i) => !i.proc);
  const groups = [];
  for (const i of proc) {
    const last = groups.at(-1);
    if (last?.step === (i.etape || 0)) last.plates.push(i);
    else groups.push({ step: i.etape || 0, plates: [i] });
  }
  const words = project.slug.split("-").filter((w) => w.length > 2);
  const code = (words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? project.slug).slice(0, 3)).toUpperCase().slice(0, 4);
  const ref = ["AM", code, t.year?.slice(-2)].filter(Boolean).join("-");
  const serial = `${String(index + 1).padStart(2, "0")}/${count}`;
  const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : "");
  const fig = (i) => `<figure class="${plateSize(project, i)}"><img src="${esc(urlOf(i.sm ?? i.src))}" width="${i.width}" height="${i.height}" alt="">${i.caption ? `<figcaption><span class="pl">pl. ${nums.get(i.src)}</span>${esc(i.caption.toLowerCase())}${t.logiciels?.[i.src.split("/").pop()] ? ` · logiciel : ${esc(t.logiciels[i.src.split("/").pop()].toLowerCase())}` : ""}${t.lire?.[i.src.split("/").pop()] ? ` <u>lire (pdf)</u>` : ""}</figcaption>` : ""}</figure>`;
  const media =
    (video ? `<figure style="margin-top:48px;max-width:260px"><video src="${esc(video.src)}" poster="${esc(video.poster)}" muted controls style="border-radius:24px"></video></figure>` : "") +
    (embeds ?? []).map((e) => `<figure style="margin-top:48px"><div class="yt ${e.vertical ? "v" : ""}" style="background-image:url(https://i.ytimg.com/vi/${esc(e.youtube)}/hqdefault.jpg)"></div><figcaption>${esc(e.credit)}</figcaption></figure>`).join("");
  const body = `<div class="cols${t.accroche ? " acc" : ""}">
  ${t.accroche ? `<p class="accroche">${esc(t.accroche)}</p>` : ""}
  <div class="side">
    <h1>${esc(title)}</h1>
    <p class="ref">réf. ${esc(ref)} · n° ${serial}</p>${t.enCours ? ` <span class="ref">en cours</span>` : ""}
    ${groups.length ? `<div class="tabs"><a data-view="produit" class="on">produit final ↓</a></div>` : ""}
    <dl>${row("commencé en", esc(t.year))}${row("contexte", esc(t.context?.toLowerCase()))}${row("équipe", esc(t.team?.toLowerCase()))}${row("thèmes", esc((t.themes ?? []).join(", ")))}${row("planches", order.length)}</dl>
    ${t.intro ? `<p class="intro">${esc(t.intro)}</p>` : ""}${media}
  </div>
  <div class="main">
    ${groups.map((g) => `<section>${g.step && t.notesEtapes?.[g.step]?.length ? `<div class="notes">${t.notesEtapes[g.step].map((x) => `<p>${esc(x)}</p>`).join("")}</div>` : ""}<div class="plates">${g.plates.map(fig).join("")}</div></section>`).join("")}
    ${groups.length ? `<h2 id="produit">produit final</h2>` : ""}
    <div class="plates prod">${prod.length ? prod.map(fig).join("") : `<p class="empty">pas encore de planche produit pour ce projet.</p>`}</div>
    <dl class="cartouche"><div class="w2"><dt>titre</dt><dd>${esc(title)}</dd></div><div><dt>réf.</dt><dd>${esc(ref)}</dd></div><div><dt>commencé en</dt><dd>${esc(t.year)}</dd></div><div><dt>dessiné par</dt><dd>a. marsollier</dd></div><div><dt>format · unités</dt><dd>A4 ISO 216 · mm</dd></div><div><dt>projection</dt><dd>ISO 5456-2</dd></div><div><dt>norme · feuille</dt><dd>NF EN ISO 7200 · ${serial}</dd></div></dl>
    ${next ? `<div class="next"><div><span class="muted">projet suivant</span><p>${esc(next.title)}</p></div>${next.cover ? `<img src="${esc(next.cover)}" alt="">` : ""}</div>` : ""}
  </div></div>`;
  return doc(body, null);
}

export function pagePreview(name, p, plateUrl = () => null) {
  if (name === "processus")
    return doc(`<div class="hero"><p>${esc(p.surtitre)}</p><h1>${esc(p.titre)}</h1>${p.allersRetours ? `<p style="margin-top:20px;max-width:52ch">↺ ${esc(p.allersRetours)}</p>` : ""}${p.intro ? `<p style="color:#0a0a0a;margin-top:32px;font-size:24px;max-width:52ch">${esc(p.intro)}</p>` : ""}</div><ol class="steps">${(p.etapes ?? [])
      .map((e, n) => `<li><h2><span>${String(n + 1).padStart(2, "0")}</span>${esc(e.titre)}</h2><div>${(e.sousEtapes ?? []).length ? `<p class="muted" style="margin:0 0 16px;font:14px ui-monospace,monospace;text-transform:uppercase;letter-spacing:.04em">${e.sousEtapes.map((t, k) => `${n + 1}.${k + 1} ${esc(t)}`).join(" &nbsp; ")}</p>` : ""}<p>${esc(e.texte)}</p>${e.image && plateUrl(e.image) ? `<img src="${esc(plateUrl(e.image))}" alt="" style="margin-top:20px;width:100%;max-width:420px;border-radius:16px;display:block">` : e.note ? `<p style="margin-top:20px;font-size:28px;font-weight:600;line-height:1.1">« ${esc(e.note)} »</p>` : ""}<p class="muted">${esc(e.outils)}</p>${e.livrables ? `<p style="margin-top:8px;font-size:18px"><span class="muted" style="font:13px ui-monospace,monospace;text-transform:uppercase;display:block">jalon ${n + 1} · à valider ensemble</span>${esc(e.livrables)}</p>` : ""}${(e.exemples ?? []).length ? `<p class="muted" style="font-size:14px">exemples : ${e.exemples.map(esc).join(" · ")}</p>` : ""}</div></li>`).join("")}</ol>
      ${p.inspirations ? `<p class="muted" style="margin-top:96px;max-width:62ch">${esc(p.inspirations)}</p>` : ""}`, "processus");
  if (name === "cv")
    return doc(`<div class="cv">${(p.sections ?? []).map((s) => `<section><h2>${esc(s.title)}</h2>${(s.items ?? [])
      .map((i) => `<div class="line"><span class="muted">${esc(i.when)}</span><span>${i.href ? `<a>${esc(i.what)}</a>` : esc(i.what)}${i.logos ? " ▪▪▪" : ""}${i.detail ? `<span class="detail">${esc(i.detail)}</span>` : ""}</span></div>`).join("")}</section>`).join("")}</div>`, "cv");
  if (name === "contact")
    return doc(`<div class="contact"><p>${(p.identite ?? []).map(esc).join("<br>")}</p><p>${esc(p.telephone?.affichage)} — ${esc(p.email)}<br>appel visio → google meet</p>
      <p class="muted">formulaire : ${p.formspree ? `formspree ${esc(p.formspree)}` : "ouvre la messagerie"}</p><p>${(p.reseaux ?? []).map((r) => esc(r.label)).join(", ")}</p></div>`, "contact");
  if (name === "pourquoi")
    return doc(`<div class="hero"><p>manifeste · dsaa ensaama · 2026</p><h1>${rich(p.titre)}</h1></div>
      <div class="quote">${esc(p.exergue?.texte)}<small>${esc(p.exergue?.source)}</small></div>
      <div class="manif">${(p.sections ?? []).map((s) => `<section><h2>${esc(s.titre)}</h2>${(s.paragraphes ?? []).map((x) => `<p>${rich(x)}</p>`).join("")}${(s.liste ?? [])
        .map((x) => `<p><b>${esc(x.nom)}</b> <span class="muted">${esc(x.detail)}</span>${x.texte ? `<br>${esc(x.texte)}` : ""}</p>`).join("")}</section>`).join("")}
      <section><h2>notes</h2>${(p.notes ?? []).map((n, i) => `<p><span class="muted">${i + 1}</span> <b>${esc(n.terme)}</b> : ${esc(n.texte)}</p>`).join("")}</section>
      <section><h2>ouvrages</h2><div class="shelf">${(p.ouvrages ?? []).map((o) => `<span style="background:${esc(o.couleur)};color:${esc(o.encre)};height:${Number(o.h) || 200}px;width:${Number(o.l) || 24}px">${esc(o.titre)}</span>`).join("")}</div></section></div>`, "pourquoi");
  return doc("", null);
}
