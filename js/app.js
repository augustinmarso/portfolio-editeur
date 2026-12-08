// Éditeur en ligne du portfolio : projets, planches, vidéos, pages ; aperçu en direct, annuler, versions,
// corbeille, édition par lot, puis publication en un commit sur le dépôt du portfolio.
import { OWNER, REPO, SITE, THEMES, RAW_BASE, MOCK, PATHS } from "./config.js";
import * as gh from "./github.js";
import { lock, unlock, MIN_CODE } from "./crypto.js";
import { load, changedFiles, textsIndex, usedMedia, validate, repoPath, slugify, emptyText, displayOrder, plateNumbers, plateHidden, plateSize, fileName, LEGENDE_MAX } from "./model.js";
import { S, change, undo, redo, backTo, reset, refresh, subscribe, loadDraft, clearDraft, setDirtyCheck } from "./store.js";
import { plate, thumb, poster, sizeOf, mb, filigrane, FILIGRANE } from "./media.js";
import { $, $$, h, toast, modal, confirmBox, sortable, debounce, keepMedia } from "./dom.js";
import { SCHEMAS, form, setPlateResolver } from "./forms.js";
import { projectPreview, pagePreview } from "./preview.js";
import { statsView } from "./stats.js";
import { mergeRemote } from "./merge.js";

// ---------- état de l'interface ----------
const ui = {
  route: { kind: "home" }, // home | project(slug) | page(name) | accueil | versions | corbeille | statistiques
  filter: "toutes", // planches affichées : toutes | produit | processus
  sel: new Set(), // planches sélectionnées (src)
  anchor: null,
  previewOn: localStorage.getItem("ed:preview") !== "0",
  previewDevice: localStorage.getItem("ed:device") ?? "ordinateur",
  previewView: "produit",
  search: "",
  deploy: null, // { sha, status, conclusion, url }
};

const titleOf = (p) => S.docs.site.titles?.[p.slug] ?? p.title;
// projet masqué : gardé dans l'éditeur, absent du site (site.json → masques, lu par src/lib/projects.ts)
const isHidden = (slug, docs = S.docs) => (docs.site.masques ?? []).includes(slug);
function toggleHidden(p) {
  const slug = p.slug, hide = !isHidden(slug);
  change(`${titleOf(p)} : ${hide ? "masqué" : "affiché"}`, (d) => {
    d.site.masques = (d.site.masques ?? []).filter((s) => s !== slug);
    if (hide) d.site.masques.push(slug);
    if (!d.site.masques.length) delete d.site.masques;
  });
  toast(hide ? "Projet masqué : il disparaîtra du site à la publication" : "Projet de nouveau affiché");
}
const project = (slug = ui.route.slug) => S.docs.projects.find((p) => p.slug === slug);
const rawUrl = (path, ref = S.base.sha) => `${RAW_BASE}/${ref}/${path.split("/").map(encodeURIComponent).join("/")}`;
const blobUrls = new WeakMap();
function urlOf(src) {
  const path = src.startsWith("public/") ? src : repoPath(src);
  const b = S.uploads.get(path);
  if (!b) return rawUrl(path);
  if (!blobUrls.has(b)) blobUrls.set(b, URL.createObjectURL(b));
  return blobUrls.get(b);
}

function pending() {
  const files = changedFiles(S.docs, S.base);
  const used = usedMedia(S.docs);
  const media = [...S.uploads].filter(([p]) => used.has(p)).map(([path, blob]) => ({ path, blob }));
  return { files, media };
}
// « slug numéro » (images d'étapes de la page processus) → miniature de la planche
const plateOf = (v) => {
  const [slug, n] = String(v ?? "").trim().split(/\s+/);
  const img = S.docs?.projects.find((p) => p.slug === slug)?.images[Number(n)];
  return img && n !== undefined && n !== "" ? img : null;
};
setPlateResolver((v) => { const img = plateOf(v); return img ? urlOf(img.sm ?? img.src) : null; });
setDirtyCheck(() => { const p = pending(); return p.files.length + p.media.length > 0; });

// ---------- connexion ----------
// En ligne : on entre avec le code d'accès. Le jeton GitHub est rangé chiffré par ce code dans le dépôt du
// portfolio (editeur/acces.json) et déchiffré ici ; « se souvenir » garde le jeton sur l'appareil, qui s'ouvre
// ensuite directement. Le jeton n'est demandé qu'une fois, pour créer le code (ou quand il expire).
// Sur ce PC via outils/local.mjs : jeton de `gh`, sans rien demander (et pas de code : ce jeton-là ouvre tout le compte).
const TOKEN_KEY = "ed:token"; // jeton gardé sur cet appareil (« se souvenir »)
const LOCAL = !MOCK && ["localhost", "127.0.0.1"].includes(location.hostname); // lancé par outils/local.mjs
let TOKEN = null;
localStorage.removeItem("ed:code"); // très ancienne version : code gardé en clair
// Augustin ne se compte pas dans les statistiques : l'éditeur en ligne et le site partagent ce réglage (même domaine)
localStorage.setItem("umami.disabled", "1");

function screen(...children) {
  document.body.replaceChildren(h("div", { class: "login" }, h("h1", {}, "Éditeur du portfolio"), ...children.filter(Boolean)));
}
const garde = (t, oui) => (oui ? localStorage : sessionStorage).setItem(TOKEN_KEY, t);

async function tokenFromCode(code) {
  const raw = await gh.readPublic(PATHS.acces);
  if (!raw) throw Object.assign(new Error("Aucun code d'accès n'a encore été créé."), { noCode: true });
  return unlock(JSON.parse(raw), code);
}

function codeScreen(error) {
  const input = h("input", { type: "password", placeholder: "code d'accès", autocomplete: "current-password", spellcheck: "false" });
  const remember = h("input", { type: "checkbox", checked: true });
  const btn = h("button", { class: "primary" }, "Entrer");
  const go = async () => {
    if (!input.value) return;
    btn.disabled = true;
    btn.textContent = "Vérification…";
    try {
      TOKEN = await tokenFromCode(input.value);
      garde(TOKEN, remember.checked);
      start();
    } catch (e) {
      if (e.noCode) return loginScreen("Aucun code d'accès n'existe encore : entrer une première fois avec un jeton GitHub, l'éditeur proposera ensuite de créer le code.");
      codeScreen(e.message);
    }
  };
  btn.onclick = go;
  input.addEventListener("keydown", (e) => e.key === "Enter" && go());
  screen(
    error && h("p", { class: "error" }, error),
    h("label", { class: "field" }, h("span", {}, "code d'accès"), input),
    h("label", { class: "check" }, remember, "se souvenir sur cet appareil"),
    btn,
    h("p", { class: "hint" }, h("a", { href: "#", onclick: (e) => { e.preventDefault(); loginScreen(); } }, "Entrer avec un jeton GitHub"), " (première fois, jeton expiré ou code oublié)."));
  input.focus();
}

function loginScreen(error) {
  const tokenUrl =
    "https://github.com/settings/personal-access-tokens/new?name=" + encodeURIComponent("Éditeur du portfolio") +
    "&description=" + encodeURIComponent("Modifier le portfolio depuis portfolio-editeur") +
    `&target_name=${OWNER}&expires_in=366&contents=write`;
  const input = h("input", { type: "password", placeholder: "github_pat_…", autocomplete: "off", spellcheck: "false" });
  const go = () => {
    const t = input.value.trim();
    if (!t) return;
    TOKEN = t;
    garde(t, true);
    start();
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && go());
  screen(
    h("p", { class: "muted" }, `Modifie ${OWNER}/${REPO} directement sur GitHub ; chaque publication met le site à jour en 1 à 2 minutes.`),
    error && h("p", { class: "error" }, error),
    h("ol", {},
      h("li", {}, h("a", { href: tokenUrl, target: "_blank", rel: "noreferrer" }, "Créer un jeton GitHub ↗"), " (jeton « fine-grained »)."),
      h("li", {}, "Repository access : « Only select repositories » → ", h("b", {}, REPO), "."),
      h("li", {}, "Permissions : ", h("b", {}, "Contents : Read and write"), " ; en option ", h("b", {}, "Actions : Read-only"), " pour voir dans l'éditeur quand le site est à jour."),
      h("li", {}, "Copier le jeton et le coller ici.")),
    h("label", { class: "field" }, h("span", {}, "jeton"), input),
    h("p", { class: "hint" }, "Une seule fois : l'éditeur propose ensuite un code d'accès, et le jeton ne sera plus demandé, ici ni ailleurs."),
    h("button", { class: "primary", onclick: go }, "Ouvrir l'éditeur"),
    h("p", { class: "hint" }, h("a", { href: "#", onclick: (e) => { e.preventDefault(); codeScreen(); } }, "J'ai un code d'accès")));
  input.focus();
}

// Crée ou change le code : chiffre le jeton de la session et l'enregistre dans le dépôt.
async function createCode(first) {
  const res = await modal((close) => {
    const a = h("input", { type: "password", autocomplete: "new-password", placeholder: `au moins ${MIN_CODE} caractères` });
    const b = h("input", { type: "password", autocomplete: "new-password" });
    const err = h("p", { class: "error" });
    const ok = () => {
      if (a.value.length < MIN_CODE) return (err.textContent = `Au moins ${MIN_CODE} caractères (une petite phrase marche bien).`);
      // le fichier chiffré est public : on écarte les codes faciles à essayer (chiffres seuls, peu de caractères différents)
      if (/^\d+$/.test(a.value) || new Set(a.value.toLowerCase()).size < 7) return (err.textContent = "Code trop facile à deviner : mélanger plusieurs mots ou caractères différents.");
      if (a.value !== b.value) return (err.textContent = "Les deux codes ne sont pas identiques.");
      close({ code: a.value });
    };
    b.addEventListener("keydown", (e) => e.key === "Enter" && ok());
    setTimeout(() => a.focus());
    return h("div", {},
      h("h2", {}, first ? "Créer un code d'accès" : "Changer le code d'accès"),
      h("p", { class: "muted" }, "Avec ce code, plus besoin du jeton GitHub : il est gardé chiffré dans le dépôt et seul le code permet de l'ouvrir, depuis n'importe quel appareil."),
      h("label", { class: "field" }, h("span", {}, "code"), a),
      h("label", { class: "field" }, h("span", {}, "confirmer"), b),
      h("p", { class: "hint" }, "Le fichier chiffré est public : un code long empêche de le deviner. Code oublié : entrer avec un jeton et en créer un autre."),
      !first && h("p", { class: "hint" }, "L'ancienne version chiffrée reste dans l'historique du dépôt. Si l'ancien code a pu être vu, supprime aussi le jeton sur GitHub (Settings → Personal access tokens), crée-en un nouveau et entre avec lui avant d'enregistrer le nouveau code."),
      err,
      h("div", { class: "row end" }, h("button", { onclick: () => close(null) }, first ? "Plus tard" : "Annuler"), h("button", { class: "primary", onclick: ok }, "Enregistrer le code")));
  });
  if (!res) return;
  toast("Chiffrement du jeton…");
  try {
    const box = await lock(TOKEN, res.code);
    await gh.commitFiles({
      parent: await gh.headSha(),
      files: [{ path: PATHS.acces, text: JSON.stringify(box, null, 2) + "\n" }],
      message: "Code d'accès de l'éditeur (jeton chiffré)",
    });
    S.hasCode = true;
    renderTop();
    toast("Code d'accès enregistré ✓");
  } catch (e) {
    toast(`Code non enregistré : ${e.message}`, "error");
  }
}

// Lien d'accès : …/portfolio-editeur/#cle=… ouvre l'éditeur sans code. La clé n'est que dans le lien (le # n'est
// jamais envoyé au serveur) ; elle ouvre editeur/lien.json, le jeton chiffré. Nouveau lien = l'ancien ne marche plus.
const CLE = location.hash.match(/^#cle=([\w-]+)$/)?.[1];
if (CLE) history.replaceState(null, "", location.pathname + location.search); // la clé ne reste pas affichée

async function createLink() {
  if (!(await confirmBox("Créer un lien d'accès ?", "Toute personne qui a ce lien pourra modifier et publier le portfolio, sans code. Un nouveau lien remplace l'ancien, qui ne marchera plus.", "Créer le lien"))) return;
  toast("Création du lien…");
  try {
    const cle = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, "-").replace(/\//g, "_");
    const box = await lock(TOKEN, cle, 1000); // clé tirée au hasard (192 bits) : pas besoin de ralentir les essais
    await gh.commitFiles({ parent: await gh.headSha(), files: [{ path: PATHS.lien, text: JSON.stringify(box, null, 2) + "\n" }], message: "Lien d'accès de l'éditeur (jeton chiffré)" });
    const url = `${location.origin}${location.pathname}${location.search}#cle=${cle}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    modal((close) => {
      const input = h("input", { readonly: true, value: url, onclick: (e) => e.target.select() });
      return h("div", {},
        h("h2", {}, "Lien d'accès"),
        h("p", { class: "muted" }, "Copié dans le presse-papiers. Ouvrir ce lien suffit pour entrer dans l'éditeur, sur n'importe quel appareil."),
        h("label", { class: "field" }, h("span", {}, "lien"), input),
        h("div", { class: "row end" }, h("button", { class: "primary", onclick: () => close(null) }, "Fermer")));
    });
  } catch (e) {
    toast(`Lien non créé : ${e.message}`, "error");
  }
}

// ---------- démarrage ----------
async function start() {
  TOKEN ??= localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
  if (!TOKEN && CLE) {
    try {
      const raw = await gh.readPublic(PATHS.lien);
      if (!raw) throw new Error("Ce lien d'accès n'existe plus.");
      TOKEN = await unlock(JSON.parse(raw), CLE);
      garde(TOKEN, true);
    } catch (e) {
      return codeScreen(e.message === "Code incorrect." ? "Ce lien d'accès a été remplacé par un plus récent." : e.message);
    }
  }
  // Sur ce PC (outils/local.mjs) : jeton de `gh`, pas de code ni d'écran de connexion.
  if (!TOKEN && LOCAL) TOKEN = await fetch("/jeton", { cache: "no-store" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  if (!TOKEN) return codeScreen();
  gh.setToken(TOKEN);
  document.body.replaceChildren(h("div", { class: "loading" }, h("p", {}, "Connexion à GitHub…"), h("progress", {})));
  try {
    const info = await gh.repoInfo();
    if (!info.permissions?.push) throw new Error(`Ce jeton ne peut pas écrire dans ${OWNER}/${REPO} (il faut « Contents : Read and write »).`);
  } catch (e) {
    TOKEN = null;
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    return loginScreen(e.status === 401 ? "Le jeton GitHub est refusé (expiré ou supprimé) : en créer un nouveau, puis recréer le code d'accès." : e.message);
  }
  const draft = await loadDraft();
  let resume = false;
  if (draft) {
    resume = await modal((close) =>
      h("div", {},
        h("h2", {}, "Reprendre le brouillon ?"),
        h("p", { class: "muted" }, `Des modifications non publiées ont été gardées le ${new Date(draft.savedAt).toLocaleString("fr-FR")}.`),
        h("div", { class: "row end" },
          h("button", { onclick: async () => { if (await confirmBox("Jeter le brouillon ?", "Ces modifications seront perdues.", "Jeter", true)) { await clearDraft(); close(false); } } }, "Jeter le brouillon"),
          h("button", { class: "primary", onclick: () => close(true) }, "Reprendre")))
    );
  }
  const progress = h("progress", { max: 1, value: 0 });
  document.body.replaceChildren(h("div", { class: "loading" }, h("p", {}, "Chargement du portfolio…"), progress));
  try {
    const sha = resume ? draft.baseSha : await gh.headSha();
    const base = await load(sha, (n, total) => { progress.max = total; progress.value = n; });
    if (resume) {
      for (const [p, b] of draft.uploads) S.uploads.set(p, b);
      reset(base, draft.docs);
      S.undo = draft.undo ?? [];
    } else reset(base);
  } catch (e) {
    document.body.replaceChildren(h("div", { class: "loading" }, h("p", { class: "error" }, `Chargement impossible : ${e.message}`), h("button", { onclick: start }, "Réessayer")));
    return;
  }
  S.hasCode = PATHS.acces in S.base.tree.files;
  shell();
  route();
  window.addEventListener("hashchange", route);
  subscribe((soft) => (soft ? chrome() : render()));
  render();
  // en ligne sans code encore : on propose de le créer avec le jeton de cette session
  if (!S.hasCode && !(PATHS.lien in S.base.tree.files) && !LOCAL) createCode(true);
}

// ---------- squelette ----------
function shell() {
  document.body.replaceChildren(
    h("header", { id: "top" }),
    h("div", { id: "layout" },
      h("aside", { id: "side" }),
      h("section", { id: "main", tabindex: "-1" }),
      h("section", { id: "preview" },
        h("div", { class: "preview-bar" },
          h("span", { id: "preview-label" }, "aperçu"),
          h("span", { class: "seg" },
            ...["ordinateur", "téléphone"].map((d) => h("button", { dataset: { device: d }, onclick: () => { ui.previewDevice = d; localStorage.setItem("ed:device", d); schedulePreview(true); } }, d)))),
        h("div", { id: "frame-wrap" }, h("iframe", { id: "frame", title: "Aperçu de la page" })))),
    h("div", { id: "toast" })
  );
  window.addEventListener("message", (e) => {
    if (e.data?.previewView) { ui.previewView = e.data.previewView; schedulePreview(); }
  });
  new ResizeObserver(() => scaleFrame()).observe($("#frame-wrap"));
}

function route() {
  const [kind, arg] = decodeURIComponent(location.hash.slice(1)).split("/");
  if (kind === "projet" && project(arg)) ui.route = { kind: "project", slug: arg };
  else if (kind === "page" && SCHEMAS[arg]) ui.route = { kind: "page", name: arg };
  else if (["versions", "corbeille", "accueil", "statistiques"].includes(kind)) ui.route = { kind };
  else ui.route = { kind: "home" };
  ui.sel.clear();
  render();
  $("#main")?.scrollTo(0, 0);
}
const go = (hash) => (location.hash = hash);

function render() {
  if (!$("#main")) return;
  if (ui.route.kind === "project" && !project()) ui.route = { kind: "home" };
  chrome();
  const main = $("#main");
  const y = main.scrollTop;
  const view =
    ui.route.kind === "project" ? projectView() :
    ui.route.kind === "page" ? pageView() :
    ui.route.kind === "accueil" ? accueilView() :
    ui.route.kind === "versions" ? versionsView() :
    ui.route.kind === "statistiques" ? statsView({ token: TOKEN, projects: S.docs.projects, titleOf, base: new URL(SITE).pathname }) :
    ui.route.kind === "corbeille" ? corbeilleView() : homeView();
  keepMedia(main, view); // planches déjà affichées gardées : pas de rechargement, pas de clignotement
  main.replaceChildren(view);
  main.scrollTop = y;
}

// en-tête + barre latérale + aperçu (assez léger pour chaque frappe)
function chrome() {
  renderTop();
  renderSide();
  schedulePreview();
}

function renderTop() {
  const { files, media } = pending();
  const n = files.length + media.length;
  const u = S.undo.at(-1), r = S.redo.at(-1);
  const dep = ui.deploy;
  $("#top").replaceChildren(...[
    h("a", { class: "brand", href: "#" }, "Éditeur du portfolio"),
    MOCK && h("span", { class: "chip err" }, "mode essai (faux GitHub local)"),
    h("span", { class: `chip ${n ? "warn" : "ok"}` }, n ? `${n} modification${n > 1 ? "s" : ""} non publiée${n > 1 ? "s" : ""} · brouillon gardé` : "à jour avec le site"),
    dep && h("a", { class: `chip ${dep.untracked ? "" : dep.conclusion === "success" ? "ok" : dep.conclusion ? "err" : "busy"}`, href: dep.url, target: "_blank", rel: "noreferrer",
        title: dep.untracked ? "Ajouter la permission « Actions : Read-only » au jeton pour suivre le déploiement ici" : undefined },
      dep.untracked ? "publié · déploiement à suivre sur GitHub ↗" : dep.conclusion === "success" ? "en ligne ✓" : dep.conclusion ? "échec du déploiement ↗" : "déploiement en cours…"),
    h("span", { class: "sp" }),
    h("button", { class: "ghost", disabled: !u, title: u ? `Annuler : ${u.label} (Ctrl+Z)` : "Rien à annuler", onclick: doUndo }, "↶ annuler"),
    h("button", { class: "ghost", disabled: !r, title: r ? `Rétablir : ${r.label} (Ctrl+Maj+Z)` : "Rien à rétablir", onclick: doRedo }, "↷ rétablir"),
    h("button", { class: `ghost ${ui.previewOn ? "on" : ""}`, title: "Afficher ou masquer l'aperçu (Ctrl+P)", onclick: togglePreview }, "aperçu"),
    h("button", { class: "ghost", title: "Raccourcis clavier (?)", onclick: shortcuts }, "?"),
    h("button", { class: "primary", disabled: !n, title: "Publier en ligne (Ctrl+S)", onclick: publish }, "Publier"),
    !LOCAL && h("button", { class: "ghost small", title: S.hasCode ? "Changer le code d'accès" : "Créer un code d'accès (plus besoin du jeton)", onclick: () => createCode(!S.hasCode) }, "code d'accès"),
    !LOCAL && h("button", { class: "ghost small", title: "Créer un lien qui ouvre l'éditeur sans code", onclick: createLink }, "lien d'accès"),
    !LOCAL && h("button", { class: "ghost small", title: "Fermer la session sur cet appareil", onclick: logout }, "déconnexion"),
  ].filter(Boolean));
  document.body.classList.toggle("no-preview", !ui.previewOn);
  document.title = `${n ? "● " : ""}Éditeur du portfolio`;
}

function projectDirty(p) {
  const b = S.base.docs.projects.find((x) => x.slug === p.slug);
  return !b || JSON.stringify(b) !== JSON.stringify(p) || (S.base.docs.site.titles?.[p.slug] !== S.docs.site.titles?.[p.slug]) || isHidden(p.slug, S.base.docs) !== isHidden(p.slug);
}

function renderSide() {
  const side = $("#side");
  const y = side.scrollTop;
  const q = ui.search.toLowerCase();
  const list = h("ol", { class: "projects" },
    S.docs.projects.map((p) =>
      h("li", { dataset: { key: p.slug }, hidden: !!q && !titleOf(p).toLowerCase().includes(q), class: [ui.route.slug === p.slug && "sel", isHidden(p.slug) && "masque"].filter(Boolean).join(" "), title: isHidden(p.slug) ? "masqué : absent du site" : undefined, onclick: () => go(`projet/${p.slug}`) },
        p.cover ? h("img", { src: urlOf(p.cover.src), alt: "", loading: "lazy" }) : h("span", { class: "noimg" }),
        h("span", { class: "t" }, titleOf(p)),
        projectDirty(p) && h("span", { class: "dot", title: "modifié" }),
        h("span", { class: "n" }, p.images.length))));
  const pages = S.base ? Object.keys(SCHEMAS) : [];
  const pageDirty = (k) => JSON.stringify(S.docs.pages[k]) !== JSON.stringify(S.base.docs.pages[k]);
  // filtrer sans redessiner : le champ garde le curseur
  const search = h("input", {
    type: "search", placeholder: "chercher un projet", value: ui.search,
    oninput: (e) => {
      ui.search = e.target.value;
      const s = ui.search.toLowerCase();
      $$("#side .projects li").forEach((li) => (li.hidden = !!s && !li.textContent.toLowerCase().includes(s)));
    },
  });
  const fresh = [
    h("div", { class: "side-head" }, h("span", {}, `Projets (${S.docs.projects.length}${S.docs.site.masques?.length ? `, ${S.docs.site.masques.length} masqué${S.docs.site.masques.length > 1 ? "s" : ""}` : ""})`), h("button", { class: "small", onclick: newProject }, "+ nouveau")),
    search,
    h("p", { class: "hint" }, "Glisser pour changer l'ordre sur le site."),
    list,
    h("div", { class: "side-head" }, h("span", {}, "Pages")),
    h("ol", { class: "links" },
      h("li", { class: ui.route.kind === "accueil" ? "sel" : "", onclick: () => go("accueil") }, "accueil (vue de l'index)",
        JSON.stringify(S.docs.site.accueil) !== JSON.stringify(S.base?.docs.site.accueil) && h("span", { class: "dot" })),
      pages.map((k) =>
        h("li", { class: ui.route.name === k ? "sel" : "", onclick: () => go(`page/${k}`) }, k, pageDirty(k) && h("span", { class: "dot" })))),
    h("div", { class: "side-head" }, h("span", {}, "Outils")),
    h("ol", { class: "links" },
      h("li", { class: ui.route.kind === "statistiques" ? "sel" : "", onclick: () => go("statistiques") }, "statistiques de visite"),
      h("li", { class: ui.route.kind === "versions" ? "sel" : "", onclick: () => go("versions") }, "versions et historique"),
      h("li", { class: ui.route.kind === "corbeille" ? "sel" : "", onclick: () => go("corbeille") }, "corbeille", S.docs.corbeille.projets.length ? h("span", { class: "n" }, S.docs.corbeille.projets.length) : null),
      h("li", { onclick: () => window.open(`${SITE}/?ne-pas-compter`, "_blank") }, "site en ligne ↗")),
  ];
  const holder = h("div", {}, fresh);
  keepMedia(side, holder); // vignettes gardées : la liste est redessinée à chaque frappe
  side.replaceChildren(...holder.childNodes);
  sortable(list, "li", (order) =>
      change("Ordre des projets", (d) => d.projects.sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug))));
  side.scrollTop = y;
}

// ---------- aperçu ----------
let lastDoc = "", lastVue = "";
const schedulePreview = debounce((force) => drawPreview(force), 200);
function drawPreview(force) {
  if (!ui.previewOn) return;
  let html, label;
  if (ui.route.kind === "project") {
    const p = project();
    const video = (S.docs.site.videos ?? []).includes(p.slug) ? { src: urlOf(`public/videos/${p.slug}.mp4`), poster: urlOf(`public/videos/${p.slug}.jpg`) } : null;
    const list = S.docs.projects.filter((x) => !isHidden(x.slug));
    const k = list.indexOf(p), nx = list[(k + 1) % list.length];
    html = projectPreview({ project: p, title: titleOf(p), urlOf, video, embeds: S.docs.embeds[p.slug], index: Math.max(k, 0), count: list.length,
      next: nx && nx !== p ? { title: titleOf(nx), cover: nx.cover && urlOf(nx.cover.src) } : null });
    label = `aperçu · ${titleOf(p)} · ${ui.previewView}`;
  } else if (ui.route.kind === "page") {
    html = pagePreview(ui.route.name, S.docs.pages[ui.route.name], (v) => { const img = plateOf(v); return img && urlOf(img.sm ?? img.src); });
    label = `aperçu · page ${ui.route.name}`;
  } else {
    html = "";
    label = "aperçu : choisir un projet ou une page";
  }
  $("#preview-label").textContent = label;
  $$("#preview .seg button").forEach((b) => b.classList.toggle("on", b.dataset.device === ui.previewDevice));
  const frame = $("#frame");
  const vue = ui.route.kind === "project" ? `${ui.route.slug}:${ui.previewView}` : "";
  // on ne fait défiler que quand on passe de produit à processus (ou l'inverse) sur le même projet
  const goVue = () => {
    if (vue === lastVue) return;
    const meme = vue.split(":")[0] === lastVue.split(":")[0];
    lastVue = vue;
    if (!meme) return;
    const d = frame.contentDocument;
    if (ui.previewView === "produit") d?.getElementById("produit")?.scrollIntoView();
    else d?.defaultView?.scrollTo(0, 0);
  };
  if (html === lastDoc && !force) return scaleFrame(), goVue();
  lastDoc = html;
  scaleFrame();
  // Page déjà chargée : on ne remplace que son contenu en gardant images et défilement (recharger
  // l'iframe faisait un flash blanc et re-téléchargeait toutes les images à chaque frappe).
  const doc = frame.contentDocument;
  if (!force && html && frame.dataset.ready && doc?.head?.querySelector("style")) {
    const body = doc.importNode(new DOMParser().parseFromString(html, "text/html").body, true);
    body.querySelectorAll("script").forEach((s) => s.remove()); // le script de la page est déjà actif
    keepMedia(doc.body, body);
    doc.body.replaceChildren(...body.childNodes);
    return goVue();
  }
  delete frame.dataset.ready;
  frame.onload = () => { frame.dataset.ready = "1"; goVue(); };
  frame.srcdoc = html;
}
function scaleFrame() {
  const wrap = $("#frame-wrap"), frame = $("#frame");
  if (!wrap || !frame) return;
  const w = ui.previewDevice === "téléphone" ? 390 : 1280;
  const k = Math.min(1, wrap.clientWidth / w);
  frame.style.width = `${w}px`;
  frame.style.height = `${wrap.clientHeight / k}px`;
  frame.style.transform = `scale(${k})`;
  frame.style.marginLeft = `${Math.max(0, (wrap.clientWidth - w * k) / 2)}px`;
}
function togglePreview() {
  ui.previewOn = !ui.previewOn;
  localStorage.setItem("ed:preview", ui.previewOn ? "1" : "0");
  renderTop();
  if (ui.previewOn) drawPreview(true);
}

// ---------- accueil ----------
function homeView() {
  const { files, media } = pending();
  const { errors, warnings } = validate(S.docs);
  return h("div", { class: "page" },
    h("h1", {}, "Bonjour"),
    h("p", { class: "muted" }, `Version chargée : ${S.base.sha.slice(0, 7)} du ${new Date(S.base.tree.date).toLocaleString("fr-FR")}. Choisir un projet ou une page à gauche.`),
    h("div", { class: "stats" },
      stat(S.docs.projects.length, "projets"),
      stat(S.docs.projects.reduce((n, p) => n + p.images.length, 0), "planches"),
      stat(S.docs.projects.reduce((n, p) => n + p.images.filter((i) => i.proc).length, 0), "en processus"),
      stat(files.length + media.length, "modifications à publier")),
    errors.length ? h("div", { class: "box err" }, h("b", {}, "À corriger avant de publier"), h("ul", {}, errors.map((e) => h("li", {}, e)))) : null,
    warnings.length ? h("details", { class: "box" }, h("summary", {}, `${warnings.length} remarque${warnings.length > 1 ? "s" : ""} (légendes ou textes manquants)`), h("ul", {}, warnings.map((e) => h("li", {}, e)))) : null,
    files.length + media.length
      ? h("div", { class: "box" }, h("b", {}, "En attente de publication"),
          h("ul", {}, files.map((f) => h("li", {}, f.text === null ? `suppression de ${f.path}` : f.path)), media.map((m) => h("li", {}, `${m.path} (${mb(m.blob.size)})`))))
      : null,
    h("div", { class: "box" }, h("b", {}, "Journal de la session"),
      S.undo.length ? h("ol", { class: "journal" }, S.undo.map((u, n) => h("li", {}, h("span", {}, u.label), h("span", { class: "muted" }, new Date(u.t).toLocaleTimeString("fr-FR")), h("button", { class: "ghost small", onclick: () => { backTo(n); toast("Retour à cette étape"); } }, "revenir avant"))).reverse())
        : h("p", { class: "muted" }, "Aucune modification pour l'instant.")));
}
const stat = (n, label) => h("div", { class: "stat" }, h("b", {}, n), h("span", {}, label));

// ---------- projet ----------
function projectView() {
  const p = project();
  const slug = p.slug;
  const txt = (key, label, opts = {}) =>
    h("label", { class: "field" }, h("span", {}, label),
      h(opts.area ? "textarea" : "input", {
        rows: opts.area ? 7 : undefined,
        value: opts.area ? undefined : p.text[key] ?? "",
        placeholder: opts.placeholder,
        oninput: (e) => change(`${titleOf(p)} : ${label}`, (d) => {
          const t = d.projects.find((x) => x.slug === slug).text;
          const v = e.target.value;
          if (opts.optional && !v.trim()) delete t[key];
          else t[key] = opts.nullable && !v.trim() ? null : v;
        }, { coalesce: `${slug}.${key}`, soft: true }),
      }, opts.area ? p.text[key] ?? "" : null));

  const themes = new Set([...THEMES, ...(p.text.themes ?? [])]);
  const isVideo = (S.docs.site.videos ?? []).includes(slug);
  const embeds = S.docs.embeds[slug] ?? [];

  return h("div", { class: "page" },
    h("div", { class: "row" },
      h("input", {
        class: "title-input", value: titleOf(p), "aria-label": "titre",
        oninput: (e) => change(`Titre de ${p.slug}`, (d) => { d.site.titles = { ...d.site.titles, [slug]: e.target.value }; }, { coalesce: `${slug}.title`, soft: true }),
      }),
      h("span", { class: "sp" }),
      h("a", { class: "button ghost", href: `${SITE}/projets/${slug}/`, target: "_blank", rel: "noreferrer" }, "voir en ligne ↗"),
      h("button", { class: "ghost", "aria-pressed": String(isHidden(slug)), onclick: () => toggleHidden(p) }, isHidden(slug) ? "afficher sur le site" : "masquer du site"),
      h("button", { class: "danger", onclick: () => removeProject(p) }, "retirer le projet")),
    h("p", { class: "hint" }, isHidden(slug) ? "Projet masqué : il n'apparaît ni dans l'index ni à son adresse, mais reste ici avec ses planches et ses textes." : `adresse : /projets/${slug}/`),

    h("div", { class: "grid2" },
      txt("year", "année", { nullable: true }),
      txt("context", "contexte", { nullable: true, placeholder: "projet personnel, ENSAAMA…" }),
      txt("team", "équipe", { optional: true }),
      txt("ensaama", "lien ENSAAMA (sur le mot « ENSAAMA » du contexte)", { optional: true, placeholder: "https://ensaama.net/…" })),
    h("div", { class: "field" }, h("span", {}, "thèmes"),
      h("div", { class: "chips" }, [...themes].map((t) =>
        h("button", {
          class: `chip-btn ${(p.text.themes ?? []).includes(t) ? "on" : ""}`,
          onclick: () => change(`${titleOf(p)} : thèmes`, (d) => {
            const x = d.projects.find((x) => x.slug === slug).text;
            x.themes = x.themes?.includes(t) ? x.themes.filter((y) => y !== t) : [...(x.themes ?? []), t];
          }),
        }, t)),
        h("button", { class: "chip-btn add", onclick: async () => {
          const t = prompt("Nouveau thème :")?.trim().toLowerCase();
          if (t) change(`${titleOf(p)} : thèmes`, (d) => { const x = d.projects.find((x) => x.slug === slug).text; x.themes = [...new Set([...(x.themes ?? []), t])]; });
        } }, "+"))),
    txt("accroche", "grande phrase (en gros au-dessus des images)", { optional: true, placeholder: "une phrase qui dit le projet" }),
    txt("intro", "texte de présentation", { area: true }),
    notesEditor(p),

    h("h2", {}, "Index"),
    h("div", { class: "media-row" },
      mediaBox("vignette de l'index", p.cover, "Changer depuis un fichier", (f) => setCover(slug, f, "_covers")),
      mediaBox("image au survol (l'objet en usage)", p.hover, p.hover ? "Changer" : "Ajouter", (f) => setHover(slug, f),
        p.hover && (() => change(`${titleOf(p)} : image de survol retirée`, (d) => { d.projects.find((x) => x.slug === slug).hover = null; })))),

    h("h2", {}, "Vidéos"),
    h("div", { class: "media-row" },
      h("div", { class: "media-box" },
        h("span", { class: "muted" }, "vidéo de présentation (téléphone, onglet produit)"),
        isVideo ? h("video", { src: urlOf(`public/videos/${slug}.mp4`), poster: urlOf(`public/videos/${slug}.jpg`), muted: true, controls: true, preload: "none" }) : h("div", { class: "empty-media" }, "aucune"),
        h("div", { class: "row" },
          filePick("video/mp4,video/webm", isVideo ? "Remplacer" : "Ajouter une vidéo", (f) => setVideo(slug, f[0])),
          isVideo && h("button", { class: "ghost small", onclick: () => change(`${titleOf(p)} : vidéo retirée`, (d) => { d.site.videos = d.site.videos.filter((s) => s !== slug); }) }, "retirer")))),
    embedsEditor(p, embeds),

    platesEditor(p)
  );
}

// Textes du processus, un par étape de la méthode (text.notesEtapes, « 1 » à « 5 » → paragraphes) :
// sur le site, ils passent au-dessus des planches de leur étape. Une ligne vide sépare les paragraphes.
function notesEditor(p) {
  const slug = p.slug;
  return h("details", { class: "box", open: Object.keys(p.text.notesEtapes ?? {}).length > 0 },
    h("summary", {}, "textes du processus, par étape"),
    h("p", { class: "hint" }, "Chaque texte passe au-dessus des planches de son étape. Une ligne vide sépare les paragraphes."),
    stepTitles().map((titre, k) => {
      const n = String(k + 1);
      return h("label", { class: "field" }, h("span", {}, `${n}. ${titre}`),
        h("textarea", {
          rows: 3,
          oninput: (e) => change(`${titleOf(p)} : texte de l'étape ${n}`, (d) => {
            const t = d.projects.find((x) => x.slug === slug).text;
            const paras = e.target.value.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
            const notes = { ...(t.notesEtapes ?? {}) };
            if (paras.length) notes[n] = paras; else delete notes[n];
            if (Object.keys(notes).length) t.notesEtapes = notes; else delete t.notesEtapes;
          }, { coalesce: `${slug}.notes${n}`, soft: true }),
        }, (p.text.notesEtapes?.[n] ?? []).join("\n\n")));
    }));
}

function mediaBox(label, img, pickLabel, onFile, onRemove) {
  return h("div", { class: "media-box" },
    h("span", { class: "muted" }, label),
    img ? h("img", { src: urlOf(img.src), alt: "" }) : h("div", { class: "empty-media" }, "aucune"),
    h("div", { class: "row" }, filePick("image/*", pickLabel, (f) => onFile(f[0])), onRemove && h("button", { class: "ghost small", onclick: onRemove }, "retirer")));
}

function filePick(accept, label, onFiles, multiple = false) {
  const input = h("input", { type: "file", accept, multiple, hidden: true, onchange: (e) => { if (e.target.files.length) onFiles([...e.target.files]); e.target.value = ""; } });
  return h("span", {}, input, h("button", { class: "small", onclick: () => input.click() }, label));
}

const parseYouTube = (s) => s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/)?.[1] ?? s.trim();

function embedsEditor(p, embeds) {
  const slug = p.slug;
  const edit = (label, fn, opts) => change(`${titleOf(p)} : ${label}`, (d) => { d.embeds[slug] ??= []; fn(d.embeds[slug]); if (!d.embeds[slug].length) delete d.embeds[slug]; }, opts);
  return h("div", { class: "list" },
    h("div", { class: "list-head" }, h("span", {}, `vidéos YouTube (${embeds.length}) — jamais copiées, lues depuis YouTube`),
      h("button", { class: "small", onclick: () => {
        const url = prompt("Lien de la vidéo YouTube :");
        if (url) edit("vidéo YouTube ajoutée", (l) => l.push({ youtube: parseYouTube(url), title: "", credit: "vidéo : … (youtube)", vertical: /shorts\//.test(url) }));
      } }, "+ ajouter")),
    embeds.map((e, n) =>
      h("div", { class: "embed" },
        h("img", { src: `https://i.ytimg.com/vi/${e.youtube}/mqdefault.jpg`, alt: "" }),
        h("div", { class: "fields-stack" },
          h("label", { class: "field" }, h("span", {}, "lien ou identifiant"), h("input", { value: e.youtube, oninput: (ev) => edit("vidéo YouTube", (l) => (l[n].youtube = parseYouTube(ev.target.value)), { coalesce: `${slug}.yt${n}`, soft: true }) })),
          h("label", { class: "field" }, h("span", {}, "titre"), h("input", { value: e.title, oninput: (ev) => edit("vidéo YouTube", (l) => (l[n].title = ev.target.value), { coalesce: `${slug}.ytt${n}`, soft: true }) })),
          h("label", { class: "field" }, h("span", {}, "crédit affiché"), h("input", { value: e.credit, oninput: (ev) => edit("vidéo YouTube", (l) => (l[n].credit = ev.target.value), { coalesce: `${slug}.ytc${n}`, soft: true }) })),
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: e.vertical, onchange: (ev) => edit("vidéo YouTube", (l) => (l[n].vertical = ev.target.checked)) }), "vidéo verticale")),
        h("div", { class: "col" },
          h("button", { class: "ghost small", disabled: n === 0, onclick: () => edit("ordre des vidéos", (l) => l.splice(n - 1, 0, ...l.splice(n, 1))) }, "↑"),
          h("button", { class: "ghost small", disabled: n === embeds.length - 1, onclick: () => edit("ordre des vidéos", (l) => l.splice(n + 1, 0, ...l.splice(n, 1))) }, "↓"),
          h("button", { class: "ghost small danger-text", onclick: () => edit("vidéo YouTube retirée", (l) => l.splice(n, 1)) }, "✕")))));
}

// ---------- planches ----------
// Rangées comme sur le site : processus par étape (s'étonner → transmettre), puis produit,
// avec le même numéro « pl. NN » (les planches masquées n'en ont pas).
function platesEditor(p) {
  const slug = p.slug;
  const all = p.images;
  const visible = displayOrder(p).filter((i) => ui.filter === "toutes" || i.proc === (ui.filter === "processus"));
  for (const s of [...ui.sel]) if (!all.some((i) => i.src === s)) ui.sel.delete(s);
  const nProc = all.filter((i) => i.proc).length;
  const coverName = S.docs.site.covers?.[slug];
  const nums = plateNumbers(p);
  const steps = stepTitles();
  const groupOf = (i) => (i.proc ? `e${i.etape || 0}` : "produit");
  const groups = [
    ...steps.map((t, k) => ({ key: `e${k + 1}`, title: `${String(k + 1).padStart(2, "0")} · ${t}`, proc: true, step: k + 1 })),
    { key: "e0", title: "processus · à classer", proc: true, step: 0, onlyIfFull: true },
    { key: "produit", title: "produit", proc: false, step: 0 },
  ].filter((g) => ui.filter === "toutes" || g.proc === (ui.filter === "processus"));

  const items = [];
  for (const g of groups) {
    const inside = visible.filter((i) => groupOf(i) === g.key);
    if (g.onlyIfFull && !inside.length) continue;
    items.push(groupHead(p, g, inside));
    items.push(...inside.map((img) => plateCard(p, img, { nums, coverName, visible })));
    if (!inside.length) items.push(groupDrop(slug, g, h("div", { class: "group-empty" }, "aucune planche : « + images » ou glisser des planches ici")));
  }
  const grid = h("div", { class: "grid", id: "plates" }, items, dropZone(slug));

  sortable(grid, ".card", (keys) => change(`${titleOf(p)} : ordre des planches`, (d) => {
    const pr = d.projects.find((x) => x.slug === slug);
    // les planches masquées par le filtre gardent leur place ; les visibles prennent le nouvel ordre
    const vis = new Set(keys);
    const byKey = Object.fromEntries(pr.images.map((i) => [i.src, i]));
    const queue = keys.map((k) => byKey[k]);
    pr.images = pr.images.map((i) => (vis.has(i.src) ? queue.shift() : i));
  }));

  const selCount = ui.sel.size;
  const sel = () => [...ui.sel];
  const others = S.docs.projects.filter((x) => x.slug !== slug);
  return h("div", {},
    h("div", { class: "row plates-head" },
      h("h2", {}, `Planches (${all.length})`),
      h("span", { class: "seg big" },
        ...[["toutes", all.length], ["produit", all.length - nProc], ["processus", nProc]].map(([f, c]) =>
          h("button", { class: ui.filter === f ? "on" : "", onclick: () => { ui.filter = f; ui.sel.clear(); if (f !== "toutes") ui.previewView = f; render(); } }, `${f} ${c}`))),
      h("span", { class: "sp" }),
      completeness(all),
      h("span", { class: "hint" }, "case : cocher plusieurs · glisser sur une étape : ranger · glisser sur une planche : réordonner · M : masquer")),
    selCount
      ? h("div", { class: "batch" },
          h("b", {}, `${selCount} sélectionnée${selCount > 1 ? "s" : ""}`),
          h("button", { class: "small", onclick: () => setProc(slug, sel(), false) }, "→ produit"),
          ...steps.map((t, k) => h("button", { class: "small", title: `→ processus, étape ${k + 1}`, onclick: () => assignGroup(slug, sel(), { proc: true, step: k + 1, title: t }) }, `${k + 1} · ${t}`)),
          h("button", { class: "small", onclick: () => setSize(slug, sel(), "grande") }, "grande"),
          h("button", { class: "small", onclick: () => setSize(slug, sel(), "petite") }, "petite"),
          h("button", { class: "small", onclick: () => setHidden(slug, sel(), !sel().every((s) => plateHidden(p, { src: s }))) }, "masquer / afficher"),
          h("button", { class: "small", onclick: () => toggleInspiration(slug, sel()) }, "« Inspiration : »"),
          h("button", { class: "small", onclick: () => watermark(slug, sel()) }, "filigrane"),
          h("button", { class: "small", onclick: () => moveSel(slug, "start") }, "⇤ au début"),
          h("button", { class: "small", onclick: () => moveSel(slug, "end") }, "à la fin ⇥"),
          h("select", { onchange: (e) => { if (e.target.value) moveToProject(slug, e.target.value); } },
            h("option", { value: "" }, "déplacer vers le projet…"), others.map((o) => h("option", { value: o.slug }, titleOf(o)))),
          h("button", { class: "small", onclick: () => { const t = prompt("Légende pour toutes les planches sélectionnées :"); if (t != null) change(`${titleOf(p)} : légendes`, (d) => d.projects.find((x) => x.slug === slug).images.forEach((i) => ui.sel.has(i.src) && (i.caption = t))); } }, "légende commune"),
          h("button", { class: "small danger", onclick: () => removePlates(slug, sel()) }, "retirer"),
          h("span", { class: "sp" }),
          h("button", { class: "ghost small", onclick: () => { ui.sel.clear(); render(); } }, "tout désélectionner (Échap)"))
      : null,
    grid);
}

function plateCard(p, img, { nums, coverName, visible }) {
  const slug = p.slug;
  const file = fileName(img.src);
  const name = file.replace(/\.[^.]+$/, "");
  const hidden = plateHidden(p, img);
  const lire = p.text.lire?.[file];
  const count = h("span", { class: "count" });
  const showCount = (s) => { count.textContent = `${s.length}/${LEGENDE_MAX}`; count.classList.toggle("long", s.length > LEGENDE_MAX); };
  showCount(img.caption ?? "");
  const pdfInput = h("input", { type: "file", accept: "application/pdf", hidden: true, onchange: (e) => { if (e.target.files[0]) setLire(slug, img, e.target.files[0]); e.target.value = ""; } });
  return h("div", { class: `card ${img.proc ? "proc" : ""} ${ui.sel.has(img.src) ? "selected" : ""} ${hidden ? "hidden" : ""}`, dataset: { key: img.src } },
    h("span", { class: "num" }, hidden ? "masquée" : `pl. ${nums.get(img.src)}`),
    h("input", { type: "checkbox", class: "tick", title: "Cocher (plusieurs planches à la fois)", checked: ui.sel.has(img.src),
      onclick: (e) => { e.stopPropagation(); e.target.checked ? ui.sel.add(img.src) : ui.sel.delete(img.src); ui.anchor = img.src; render(); } }),
    coverName === name && h("span", { class: "cov" }, "vignette"),
    lire && h("a", { class: "pdf", href: urlOf(lire), target: "_blank", rel: "noreferrer", title: "PDF ouvert au clic sur le site" }, "lire (pdf)"),
    h("button", { class: "pick", title: "Sélectionner (Ctrl/Maj + clic pour plusieurs)", onclick: (e) => pickCard(e, img.src, visible) },
      h("img", { src: urlOf(img.sm ?? img.src), alt: "", loading: "lazy" })),
    h("div", { class: "seg" },
      h("button", { class: img.proc ? "" : "on", onclick: () => setProc(slug, [img.src], false) }, "produit"),
      h("button", { class: img.proc ? "on" : "", onclick: () => setProc(slug, [img.src], true) }, "processus")),
    img.proc && stepSelect(img.etape, (v) => setStep(slug, [img.src], v)),
    h("div", { class: "seg size", title: "Taille sur le site : grande = pleine largeur, petite = demi-largeur" },
      ["grande", "petite"].map((t) => h("button", { class: plateSize(p, img) === t ? "on" : "", onclick: () => setSize(slug, [img.src], t) }, t))),
    h("div", { class: "cap-wrap" },
      h("textarea", {
        class: "cap", rows: 2, placeholder: "légende courte",
        oninput: (e) => { showCount(e.target.value); change(`${titleOf(p)} : légende`, (d) => { d.projects.find((x) => x.slug === slug).images.find((i) => i.src === img.src).caption = e.target.value; }, { coalesce: `${slug}.cap.${img.src}`, soft: true }); },
      }, img.caption),
      count),
    h("div", { class: "acts" },
      h("button", { class: "ghost small", title: "Ajouter ou retirer « Inspiration : » devant la légende", onclick: () => toggleInspiration(slug, [img.src]) }, "inspiration"),
      h("button", { class: "ghost small", title: "Ne plus montrer cette planche sur le site (le fichier reste)", onclick: () => setHidden(slug, [img.src], !hidden) }, hidden ? "afficher" : "masquer"),
      h("button", { class: "ghost small", title: "Copie avec le filigrane « reproduction interdite »", onclick: () => watermark(slug, [img.src]) }, "filigrane")),
    h("div", { class: "acts" },
      pdfInput,
      lire
        ? h("button", { class: "ghost small", title: "Retirer le PDF lié", onclick: () => setLire(slug, img, null) }, "pdf ✕")
        : h("button", { class: "ghost small", title: "Un clic sur la planche ouvrira ce PDF", onclick: () => pdfInput.click() }, "+ pdf"),
      h("button", { class: "ghost small", onclick: () => coverFromPlate(slug, img) }, "vignette"),
      h("a", { class: "ghost small", href: urlOf(img.src), target: "_blank", rel: "noreferrer" }, "ouvrir"),
      h("button", { class: "ghost small danger-text", onclick: () => removePlates(slug, [img.src]) }, "retirer")));
}

// En-tête de rubrique : titre, nombre, « tout cocher », ajout d'images directement dans cette étape.
function groupHead(p, g, inside) {
  const slug = p.slug;
  const keys = inside.map((i) => i.src);
  const allOn = keys.length && keys.every((k) => ui.sel.has(k));
  const input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: (e) => { addPlates(slug, [...e.target.files], g); e.target.value = ""; } });
  return groupDrop(slug, g, h("div", { class: "group-head" },
    h("span", {}, g.title), h("span", { class: "rule" }), h("span", {}, `${inside.length} pl.`),
    keys.length ? h("button", { class: "ghost small", onclick: () => { keys.forEach((k) => (allOn ? ui.sel.delete(k) : ui.sel.add(k))); render(); } }, allOn ? "tout décocher" : "tout cocher") : null,
    input, h("button", { class: "ghost small", title: "Choisir plusieurs images, rangées directement ici", onclick: () => input.click() }, "+ images")));
}

// Dépôt sur une rubrique : des fichiers (ajoutés dans cette étape) ou des planches glissées (la sélection entière
// si la planche glissée est cochée).
function groupDrop(slug, g, el) {
  el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove("over");
    if (e.dataTransfer.files.length) return addPlates(slug, [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")), g);
    const key = e.dataTransfer.getData("text/plain");
    if (key) assignGroup(slug, ui.sel.has(key) ? [...ui.sel] : [key], g);
  });
  return el;
}

function assignGroup(slug, srcs, g) {
  if (!srcs.length) return;
  const n = srcs.length;
  change(`${titleOf(project(slug))} : ${n > 1 ? `${n} planches` : "planche"} → ${g.proc ? (g.step ? g.title : "à classer") : "produit"}`, (d) =>
    d.projects.find((x) => x.slug === slug).images.forEach((i) => { if (srcs.includes(i.src)) { i.proc = g.proc; if (g.proc) i.etape = g.step; } }));
  ui.previewView = g.proc ? "processus" : "produit";
}

// Taille sur le site : « grande » (pleine largeur) ou « petite » (demi-largeur), rangée par nom de fichier.
function setSize(slug, srcs, size) {
  const files = srcs.map(fileName);
  const s = srcs.length > 1 ? "s" : "";
  change(`${titleOf(project(slug))} : ${s ? `${srcs.length} planches` : "planche"} en ${size}`, (d) => {
    const t = d.projects.find((x) => x.slug === slug).text;
    const [on, off] = size === "grande" ? ["grandes", "petites"] : ["petites", "grandes"];
    t[on] = [...new Set([...(t[on] ?? []), ...files])];
    t[off] = (t[off] ?? []).filter((f) => !files.includes(f));
  });
}

// Masquer : la planche reste dans le projet (et le dépôt) mais n'est plus montrée (text.masquees).
function setHidden(slug, srcs, hide) {
  const files = srcs.map(fileName);
  const s = srcs.length > 1 ? "s" : "";
  change(`${titleOf(project(slug))} : ${s ? `${srcs.length} planches` : "planche"} ${hide ? "masquée" : "affichée"}${s}`, (d) => {
    const t = d.projects.find((x) => x.slug === slug).text;
    const set = new Set(t.masquees ?? []);
    files.forEach((f) => (hide ? set.add(f) : set.delete(f)));
    t.masquees = [...set];
  });
}

const INSPI = "Inspiration : ";
function toggleInspiration(slug, srcs) {
  const imgs = project(slug).images.filter((i) => srcs.includes(i.src));
  const add = !imgs.every((i) => i.caption?.startsWith(INSPI));
  change(`${titleOf(project(slug))} : « Inspiration »`, (d) => d.projects.find((x) => x.slug === slug).images.forEach((i) => {
    if (!srcs.includes(i.src)) return;
    const bare = (i.caption ?? "").replace(/^Inspiration\s*:\s*/, "");
    i.caption = add ? INSPI + bare : bare;
  }));
}

// Remplace chaque planche par une copie filigranée (nouveau fichier numéroté ; l'ancien reste dans le dépôt).
async function watermark(slug, srcs) {
  const p = project(slug);
  if (srcs.length > 1 && !(await confirmBox(`Filigraner ${srcs.length} planches ?`, `« ${FILIGRANE} » en travers de chaque image.`, "Filigraner"))) return;
  const done = [];
  for (const [k, src] of srcs.entries()) {
    toast(`Filigrane ${k + 1}/${srcs.length}…`);
    try {
      const { full, sm } = await plate(await filigrane(await blobOf(src)));
      const name = String(nextNumber(slug)).padStart(2, "0");
      const fullPath = `public/projects/${slug}/${name}.${full.ext}`;
      S.uploads.set(fullPath, full.blob);
      let smSrc;
      if (sm) { const smPath = `public/projects/${slug}/${name}-sm.${sm.ext}`; S.uploads.set(smPath, sm.blob); smSrc = smPath.slice(6); }
      done.push([src, { src: fullPath.slice(6), sm: smSrc, width: full.width, height: full.height }]);
    } catch (e) {
      toast(`${fileName(src)} : ${e.message}`, "error");
    }
  }
  if (!done.length) return;
  for (const [old, nu] of done) if (ui.sel.delete(old)) ui.sel.add(nu.src);
  change(`${titleOf(p)} : filigrane sur ${done.length} planche${done.length > 1 ? "s" : ""}`, (d) => {
    const pr = d.projects.find((x) => x.slug === slug);
    for (const [old, nu] of done) {
      const i = pr.images.find((x) => x.src === old);
      Object.assign(i, nu);
      if (!nu.sm) delete i.sm;
      // ce qui est rangé par nom de fichier suit la planche
      const [a, b] = [fileName(old), fileName(nu.src)];
      if (pr.text.masquees) pr.text.masquees = pr.text.masquees.map((f) => (f === a ? b : f));
      if (pr.text.lire?.[a]) { pr.text.lire = { ...pr.text.lire, [b]: pr.text.lire[a] }; delete pr.text.lire[a]; }
      if (d.site.covers?.[slug] === a.replace(/\.[^.]+$/, "")) d.site.covers = { ...d.site.covers, [slug]: b.replace(/\.[^.]+$/, "") };
    }
  });
  toast("Filigrane ajouté — Ctrl+Z pour annuler");
}

// PDF lisible au clic sur la planche (text.lire, comme le dépliant du Kit Fables).
function setLire(slug, img, file) {
  const key = fileName(img.src);
  let path;
  if (file) {
    const base = file.name.replace(/\.pdf$/i, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "document";
    path = `public/projects/${slug}/${base}.pdf`;
    S.uploads.set(path, file);
  }
  change(`${titleOf(project(slug))} : ${file ? "PDF à lire ajouté" : "PDF à lire retiré"}`, (d) => {
    const t = d.projects.find((x) => x.slug === slug).text;
    t.lire = { ...t.lire };
    if (file) t.lire[key] = path.slice(6);
    else delete t.lire[key];
  });
}

function pickCard(e, src, visible) {
  const keys = visible.map((i) => i.src);
  if (e.shiftKey && ui.anchor && keys.includes(ui.anchor)) {
    const [a, b] = [keys.indexOf(ui.anchor), keys.indexOf(src)].sort((x, y) => x - y);
    keys.slice(a, b + 1).forEach((k) => ui.sel.add(k));
  } else if (e.ctrlKey || e.metaKey) {
    ui.sel.has(src) ? ui.sel.delete(src) : ui.sel.add(src);
    ui.anchor = src;
  } else {
    const only = ui.sel.size === 1 && ui.sel.has(src);
    ui.sel.clear();
    if (!only) ui.sel.add(src);
    ui.anchor = src;
  }
  render();
}

// Étapes de la méthode (page processus) : titres dans l'ordre, numérotés à partir de 1.
const stepTitles = () => (S.docs.pages.processus?.etapes ?? []).map((e) => e.titre);
const MIN_PRODUIT = 6;

// Menu d'étape d'une planche du processus (value -1 : menu d'action sans valeur courante).
function stepSelect(value, onPick, placeholder = "étape : à classer") {
  return h("select", { class: "step", onchange: (e) => onPick(Number(e.target.value)) },
    h("option", { value: 0, selected: value === 0 || value === -1 }, placeholder),
    stepTitles().map((t, i) => h("option", { value: i + 1, selected: value === i + 1 }, `${i + 1}. ${t}`)));
}

function setStep(slug, srcs, etape) {
  const p = project(slug);
  change(`${titleOf(p)} : ${srcs.length > 1 ? `${srcs.length} planches` : "planche"} → ${etape ? stepTitles()[etape - 1] : "à classer"}`, (d) =>
    d.projects.find((x) => x.slug === slug).images.forEach((i) => srcs.includes(i.src) && (i.etape = etape)));
}

// Ce qui manque au projet : 6 planches produit et au moins une planche par étape.
function completeness(all) {
  const nProd = all.filter((i) => !i.proc).length;
  const steps = stepTitles().map((t, k) => [t, all.filter((i) => i.proc && i.etape === k + 1).length]);
  const loose = all.filter((i) => i.proc && !i.etape).length;
  return h("span", { class: "completeness", title: "objectif : 6 planches produit et au moins une planche par étape" },
    h("b", { class: nProd >= MIN_PRODUIT ? "ok" : "ko" }, `produit ${nProd}/${MIN_PRODUIT}`),
    steps.map(([t, c], k) => h("b", { class: c ? "ok" : "ko", title: t }, `${k + 1}·${c}`)),
    loose ? h("b", { class: "ko" }, `${loose} à classer`) : null);
}

function setProc(slug, srcs, proc) {
  const p = project(slug);
  change(`${titleOf(p)} : ${srcs.length > 1 ? `${srcs.length} planches` : "planche"} → ${proc ? "processus" : "produit"}`, (d) =>
    d.projects.find((x) => x.slug === slug).images.forEach((i) => srcs.includes(i.src) && (i.proc = proc)));
  if (srcs.length === 1) ui.previewView = proc ? "processus" : "produit";
}

function moveSel(slug, where) {
  change(`${titleOf(project(slug))} : déplacement de planches`, (d) => {
    const pr = d.projects.find((x) => x.slug === slug);
    const picked = pr.images.filter((i) => ui.sel.has(i.src));
    const rest = pr.images.filter((i) => !ui.sel.has(i.src));
    pr.images = where === "start" ? [...picked, ...rest] : [...rest, ...picked];
  });
}
function nudgeSel(slug, delta) {
  change(`${titleOf(project(slug))} : déplacement de planches`, (d) => {
    const imgs = d.projects.find((x) => x.slug === slug).images;
    const idx = imgs.map((i, n) => (ui.sel.has(i.src) ? n : -1)).filter((n) => n >= 0);
    if (!idx.length || (delta < 0 && idx[0] === 0) || (delta > 0 && idx.at(-1) === imgs.length - 1)) return;
    for (const n of delta < 0 ? idx : idx.reverse()) [imgs[n], imgs[n + delta]] = [imgs[n + delta], imgs[n]];
  }, { coalesce: `${slug}.nudge` });
}

function moveToProject(slug, target) {
  const n = ui.sel.size;
  change(`${n} planche${n > 1 ? "s" : ""} déplacée${n > 1 ? "s" : ""} vers ${titleOf(project(target))}`, (d) => {
    const from = d.projects.find((x) => x.slug === slug);
    const to = d.projects.find((x) => x.slug === target);
    to.images.push(...from.images.filter((i) => ui.sel.has(i.src)));
    from.images = from.images.filter((i) => !ui.sel.has(i.src));
  });
  ui.sel.clear();
  toast(`Déplacé vers ${titleOf(project(target))}`);
  render();
}

async function removePlates(slug, srcs) {
  const p = project(slug);
  if (srcs.length >= p.images.length) return toast("Un projet garde au moins une planche (sinon, retirer le projet).", "error");
  if (srcs.length > 1 && !(await confirmBox(`Retirer ${srcs.length} planches ?`, "Elles restent dans la corbeille (rien n'est effacé du dépôt).", "Retirer", true))) return;
  change(`${titleOf(p)} : ${srcs.length > 1 ? `${srcs.length} planches retirées` : "planche retirée"}`, (d) => {
    const pr = d.projects.find((x) => x.slug === slug);
    pr.images = pr.images.filter((i) => !srcs.includes(i.src));
  });
  srcs.forEach((s) => ui.sel.delete(s));
  toast("Retiré — Ctrl+Z pour annuler");
}

function dropZone(slug) {
  const input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: (e) => { addPlates(slug, [...e.target.files]); e.target.value = ""; } });
  const z = h("div", { class: "drop", onclick: () => input.click() }, input, "Déposer des images ici", h("br"), h("small", {}, "ou cliquer pour choisir — converties en WebP 2000 px dans le navigateur"));
  z.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); z.classList.add("over"); } });
  z.addEventListener("dragleave", () => z.classList.remove("over"));
  z.addEventListener("drop", (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); z.classList.remove("over"); addPlates(slug, [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"))); });
  return z;
}

// prochain numéro libre dans public/projects/<slug>/
function nextNumber(slug) {
  const dir = `public/projects/${slug}/`;
  const names = [...Object.keys(S.base.tree.files), ...S.uploads.keys(), ...S.docs.projects.flatMap((p) => p.images.map((i) => repoPath(i.src)))]
    .filter((p) => p.startsWith(dir))
    .map((p) => Number(p.slice(dir.length).match(/^(\d+)/)?.[1] ?? 0));
  return Math.max(0, ...names) + 1;
}
const stamp = () => Date.now().toString(36);

async function addPlates(slug, files, g = null) {
  if (!files.length) return;
  const p = project(slug);
  const added = [];
  for (const [k, f] of files.entries()) {
    toast(`Préparation ${k + 1}/${files.length} : ${f.name}…`);
    try {
      const { full, sm } = await plate(f);
      const name = String(nextNumber(slug)).padStart(2, "0");
      const fullPath = `public/projects/${slug}/${name}.${full.ext}`;
      S.uploads.set(fullPath, full.blob);
      let smSrc;
      if (sm) { const smPath = `public/projects/${slug}/${name}-sm.${sm.ext}`; S.uploads.set(smPath, sm.blob); smSrc = smPath.slice(6); }
      if (full.blob.size > 20 * 1048576) toast(`${f.name} pèse ${mb(full.blob.size)} : lourd pour le site.`, "error");
      added.push({ src: fullPath.slice(6), ...(smSrc && { sm: smSrc }), width: full.width, height: full.height, caption: "", proc: g ? g.proc : ui.filter === "processus", etape: g?.proc ? g.step : 0 });
    } catch (e) {
      toast(`${f.name} : ${e.message}`, "error");
    }
  }
  if (!added.length) return;
  change(`${titleOf(p)} : ${added.length} planche${added.length > 1 ? "s" : ""} ajoutée${added.length > 1 ? "s" : ""}`, (d) => d.projects.find((x) => x.slug === slug).images.push(...added));
  if (!p.cover) await coverFromPlate(slug, added[0]);
  toast(`${added.length} planche${added.length > 1 ? "s" : ""} ajoutée${added.length > 1 ? "s" : ""}`);
}

async function blobOf(src) {
  const path = repoPath(src);
  return S.uploads.get(path) ?? (await (await fetch(rawUrl(path))).blob());
}

async function coverFromPlate(slug, img) {
  toast("Création de la vignette…");
  const t = await thumb(await blobOf(img.src));
  const path = `public/projects/${slug}/thumb-${stamp()}.${t.ext}`;
  S.uploads.set(path, t.blob);
  const name = img.src.split("/").pop().replace(/\.[^.]+$/, "");
  change(`${titleOf(project(slug))} : vignette de l'index`, (d) => {
    d.projects.find((x) => x.slug === slug).cover = { src: path.slice(6), width: t.width, height: t.height };
    d.site.covers = { ...d.site.covers, [slug]: name };
  });
  toast("Vignette choisie");
}
async function setCover(slug, file) {
  const t = await thumb(file);
  const path = `public/projects/${slug}/thumb-${stamp()}.${t.ext}`;
  S.uploads.set(path, t.blob);
  change(`${titleOf(project(slug))} : vignette de l'index`, (d) => {
    d.projects.find((x) => x.slug === slug).cover = { src: path.slice(6), width: t.width, height: t.height };
    d.site.covers = { ...d.site.covers, [slug]: "_covers" };
  });
}
async function setHover(slug, file) {
  const t = await thumb(file);
  const path = `public/projects/${slug}/hover-${stamp()}.${t.ext}`;
  S.uploads.set(path, t.blob);
  change(`${titleOf(project(slug))} : image de survol`, (d) => { d.projects.find((x) => x.slug === slug).hover = { src: path.slice(6), width: t.width, height: t.height }; });
}
async function setVideo(slug, file) {
  if (!file) return;
  if (file.size > 95 * 1048576) return toast(`Vidéo trop lourde (${mb(file.size)}) : GitHub refuse au-delà de 100 Mo. La compresser d'abord.`, "error");
  toast("Préparation de la vidéo…");
  try {
    const jpg = await poster(file);
    S.uploads.set(`public/videos/${slug}.mp4`, file);
    S.uploads.set(`public/videos/${slug}.jpg`, jpg);
    blobUrls.delete(file);
    change(`${titleOf(project(slug))} : vidéo`, (d) => { d.site.videos = [...new Set([...(d.site.videos ?? []), slug])]; });
    toast(`Vidéo prête (${mb(file.size)})`);
  } catch (e) {
    toast(e.message, "error");
  }
}

// ---------- projets : création, retrait ----------
async function newProject() {
  const title = await modal((close) => {
    const i = h("input", { placeholder: "Titre du projet", onkeydown: (e) => e.key === "Enter" && close(i.value.trim()) });
    setTimeout(() => i.focus());
    return h("div", {}, h("h2", {}, "Nouveau projet"), h("label", { class: "field" }, h("span", {}, "titre"), i),
      h("p", { class: "hint" }, "Il arrive en tête de l'index ; ajouter ensuite au moins une planche."),
      h("div", { class: "row end" }, h("button", { onclick: () => close(null) }, "Annuler"), h("button", { class: "primary", onclick: () => close(i.value.trim()) }, "Créer")));
  });
  if (!title) return;
  let slug = slugify(title) || "projet";
  const taken = (s) => S.docs.projects.some((p) => p.slug === s) || Object.keys(S.base.tree.files).some((p) => p.startsWith(`public/projects/${s}/`)) || S.docs.corbeille.projets.some((x) => x.project.slug === s);
  for (let k = 2; taken(slug); k++) slug = `${slugify(title)}-${k}`;
  change(`Nouveau projet : ${title}`, (d) => {
    d.projects.unshift({ slug, title, cover: null, hover: null, images: [], text: { slug, ...emptyText() } });
    d.site.titles = { ...d.site.titles, [slug]: title };
  });
  go(`projet/${slug}`);
}

async function removeProject(p) {
  if (!(await confirmBox(`Retirer « ${titleOf(p)} » du site ?`, "Il part dans la corbeille de l'éditeur, d'où on peut le remettre. Ses images restent dans le dépôt.", "Retirer", true))) return;
  const slug = p.slug;
  change(`Projet retiré : ${titleOf(p)}`, (d) => {
    const pr = d.projects.find((x) => x.slug === slug);
    d.corbeille.projets.unshift({
      retireLe: new Date().toISOString(),
      project: pr,
      titre: d.site.titles?.[slug],
      couverture: d.site.covers?.[slug],
      embeds: d.embeds[slug],
      video: (d.site.videos ?? []).includes(slug),
    });
    d.projects = d.projects.filter((x) => x.slug !== slug);
    delete d.embeds[slug];
    if (d.site.titles) delete d.site.titles[slug];
    if (d.site.covers) delete d.site.covers[slug];
    d.site.videos = (d.site.videos ?? []).filter((s) => s !== slug);
    if (d.site.masques) { d.site.masques = d.site.masques.filter((s) => s !== slug); if (!d.site.masques.length) delete d.site.masques; }
  });
  go("");
  toast("Projet retiré — Ctrl+Z pour annuler");
}

// ---------- pages ----------
function pageView() {
  const name = ui.route.name;
  const titles = { processus: "Page processus", cv: "CV", contact: "Contact et réseaux", pourquoi: "Pourquoi — manifeste" };
  const urls = { processus: "/processus/", cv: "/cv/", contact: "/contact/", pourquoi: "/pourquoi/" };
  if (!S.docs.pages[name] || !Object.keys(S.docs.pages[name]).length)
    return h("div", { class: "page" }, h("h1", {}, titles[name]), h("p", { class: "error" }, `Le fichier src/data/pages/${name}.json manque dans le dépôt.`));
  return h("div", { class: "page" },
    h("div", { class: "row" }, h("h1", {}, titles[name]), h("span", { class: "sp" }), h("a", { class: "button ghost", href: SITE + urls[name], target: "_blank", rel: "noreferrer" }, "voir en ligne ↗")),
    form(SCHEMAS[name], ["pages", name], render));
}

// ---------- accueil ----------
// Vue de la page d'accueil du site (site.json → accueil, lu par src/lib/accueil.ts du portfolio) :
// une vue par défaut (le plateau sans réglage), et des périodes (dates incluses) où une autre vue la remplace.
// Le site ne montre que cette vue : plus de bouton pour passer de l'une à l'autre.
const VUES = { plateau: "plateau", index: "index (canvas)", cercle: "cercle" };
const jourLocal = () => new Date().toLocaleDateString("sv-SE");
function vueDuJour(a, jour) {
  const p = a?.periodes?.find((x) => (!x.du || x.du <= jour) && (!x.au || jour <= x.au));
  return p?.vue ?? a?.vue ?? "plateau";
}
function accueilView() {
  const a = S.docs.site.accueil ?? {};
  const periodes = a.periodes ?? [];
  // modifie une copie de site.accueil ; retire le réglage s'il revient à « plateau sans période »
  const maj = (label, fn) => change(label, (d) => {
    const x = structuredClone(d.site.accueil ?? {});
    fn(x);
    if (!x.periodes?.length) delete x.periodes;
    if (x.vue === "plateau" && !x.periodes) delete d.site.accueil; else d.site.accueil = x;
  });
  const choix = (valeur, surChoix) =>
    h("div", { class: "row" }, Object.entries(VUES).map(([v, nom]) =>
      h("button", { class: `chip-btn ${valeur === v ? "on" : ""}`, onclick: () => surChoix(v) }, nom)));
  const aujourdhui = jourLocal();
  return h("div", { class: "page" },
    h("div", { class: "row" }, h("h1", {}, "Accueil : vue de l'index"), h("span", { class: "sp" }), h("a", { class: "button ghost", href: SITE + "/", target: "_blank", rel: "noreferrer" }, "voir en ligne ↗")),
    h("p", { class: "muted" }, "Choisir la seule vue que montre la page d'accueil : le plateau, l'index (le canvas) ou le cercle. Le site n'a pas de bouton pour passer de l'une à l'autre. Une période remplace la vue par défaut entre deux dates (incluses), à la date du visiteur."),
    h("div", { class: "box" },
      h("h2", { style: "margin-top:0" }, "Vue par défaut"),
      choix(a.vue ?? "plateau", (v) => maj(`Accueil : ${VUES[v]} par défaut`, (x) => { x.vue = v; }))),
    h("div", { class: "box" },
      h("h2", { style: "margin-top:0" }, "Périodes"),
      periodes.length ? null : h("p", { class: "muted" }, "Aucune période : la vue par défaut sert toute l'année."),
      periodes.map((p, i) =>
        h("div", { class: "row", style: "margin:8px 0" },
          choix(p.vue, (v) => maj(`Accueil : période en ${VUES[v]}`, (x) => { x.periodes[i].vue = v; })),
          h("label", {}, "du ", h("input", { type: "date", value: p.du ?? "", onchange: (e) => maj("Accueil : début de période", (x) => { x.periodes[i].du = e.target.value || undefined; }) })),
          h("label", {}, "au ", h("input", { type: "date", value: p.au ?? "", onchange: (e) => maj("Accueil : fin de période", (x) => { x.periodes[i].au = e.target.value || undefined; }) })),
          p.du && p.au && p.du > p.au && h("span", { class: "chip err" }, "la fin est avant le début"),
          h("button", { class: "ghost small", onclick: () => maj("Accueil : période retirée", (x) => { x.periodes.splice(i, 1); }) }, "retirer"))),
      h("button", { class: "small", onclick: () => maj("Accueil : période ajoutée", (x) => {
        const fin = new Date(Date.now() + 6 * 864e5).toLocaleDateString("sv-SE");
        x.periodes = [...(x.periodes ?? []), { vue: "index", du: aujourdhui, au: fin }];
      }) }, "+ ajouter une période (une semaine dès aujourd'hui)")),
    h("p", {}, "Aujourd'hui (", aujourdhui, "), l'accueil montre : ", h("b", {}, VUES[vueDuJour(S.docs.site.accueil, aujourdhui)]), "."));
}

// ---------- versions ----------
let commitsCache = null;
function versionsView() {
  const box = h("div", { class: "box" }, h("p", { class: "muted" }, "Chargement des versions…"));
  const view = h("div", { class: "page" },
    h("h1", {}, "Versions et historique"),
    h("p", { class: "muted" }, "Chaque publication est une version du dépôt. Restaurer charge le contenu de cette version dans l'éditeur (textes, ordre, planches, pages) ; on vérifie dans l'aperçu, puis on publie. Ctrl+Z annule la restauration."),
    box,
    h("h2", {}, "Journal de cette session"),
    S.undo.length
      ? h("ol", { class: "journal" }, S.undo.map((u, n) => h("li", {}, h("span", {}, u.label), h("span", { class: "muted" }, new Date(u.t).toLocaleTimeString("fr-FR")), h("button", { class: "ghost small", onclick: () => { backTo(n); toast("Retour à cette étape"); } }, "revenir avant"))).reverse())
      : h("p", { class: "muted" }, "Aucune modification pour l'instant."));
  (commitsCache ?? gh.commits(40)).then((list) => {
    commitsCache = Promise.resolve(list);
    box.replaceChildren(h("ol", { class: "versions" }, list.map((c) =>
      h("li", { class: c.sha === S.base.sha ? "current" : "" },
        h("div", {},
          h("b", {}, c.commit.message.split("\n")[0]),
          h("span", { class: "muted" }, ` — ${new Date(c.commit.author.date).toLocaleString("fr-FR")} · ${c.commit.author.name}`),
          c.sha === S.base.sha && h("span", { class: "chip ok" }, "version chargée")),
        h("div", { class: "row" },
          h("a", { class: "ghost small", href: c.html_url, target: "_blank", rel: "noreferrer" }, "détail ↗"),
          h("button", { class: "small", onclick: () => restoreVersion(c) }, "restaurer ce contenu"))))));
  }).catch((e) => box.replaceChildren(h("p", { class: "error" }, e.message)));
  return view;
}

async function restoreVersion(c) {
  if (!(await confirmBox("Restaurer cette version ?", `« ${c.commit.message.split("\n")[0]} » — le contenu actuel de l'éditeur est remplacé (Ctrl+Z pour revenir).`, "Restaurer"))) return;
  toast("Chargement de la version…");
  try {
    const old = await load(c.sha);
    change(`Restauration de la version ${c.sha.slice(0, 7)}`, (d) => Object.assign(d, structuredClone(old.docs)));
    toast("Version restaurée — vérifier puis publier");
  } catch (e) {
    toast(e.message, "error");
  }
}

// ---------- corbeille ----------
function corbeilleView() {
  const used = new Set(S.docs.projects.flatMap((p) => p.images.map((i) => repoPath(i.src))));
  for (const x of S.docs.corbeille.projets) for (const i of x.project.images) used.add(repoPath(i.src));
  const orphans = {};
  for (const path of [...Object.keys(S.base.tree.files), ...S.uploads.keys()]) {
    const m = path.match(/^public\/projects\/([^/]+)\/(\d+)\.(webp|gif|jpg|png)$/);
    if (m && !used.has(path)) (orphans[m[1]] ??= []).push(path);
  }
  const has = (p) => p in S.base.tree.files || S.uploads.has(p);
  return h("div", { class: "page" },
    h("h1", {}, "Corbeille"),
    h("p", { class: "muted" }, "Rien n'est effacé du dépôt : les projets et planches retirés se remettent d'un clic."),
    h("h2", {}, `Projets retirés (${S.docs.corbeille.projets.length})`),
    S.docs.corbeille.projets.length
      ? h("ol", { class: "versions" }, S.docs.corbeille.projets.map((x, n) =>
          h("li", {},
            h("div", { class: "row" }, x.project.cover && h("img", { class: "mini", src: urlOf(x.project.cover.src), alt: "" }),
              h("b", {}, x.titre ?? x.project.title), h("span", { class: "muted" }, ` — retiré le ${new Date(x.retireLe).toLocaleString("fr-FR")} · ${x.project.images.length} planches`)),
            h("div", { class: "row" },
              h("button", { class: "small", onclick: () => restoreProject(n) }, "remettre sur le site"),
              h("button", { class: "ghost small danger-text", onclick: async () => { if (await confirmBox("Oublier ce projet ?", "Il disparaît de la corbeille de l'éditeur (ses images restent dans l'historique du dépôt).", "Oublier", true)) change("Corbeille vidée d'un projet", (d) => d.corbeille.projets.splice(n, 1)); } }, "oublier")))))
      : h("p", { class: "muted" }, "Aucun."),
    h("h2", {}, "Planches retirées"),
    Object.keys(orphans).length
      ? Object.entries(orphans).map(([folder, paths]) =>
          h("div", { class: "box" },
            h("b", {}, `${titleOf(project(folder) ?? { slug: folder, title: folder })} (${paths.length})`),
            h("div", { class: "grid small" }, paths.sort().map((path) => {
              const sm = path.replace(/\.(\w+)$/, "-sm.$1");
              return h("div", { class: "card" },
                h("img", { src: urlOf(has(sm) ? sm : path), alt: "", loading: "lazy" }),
                h("select", { onchange: (e) => e.target.value && restorePlate(path, has(sm) ? sm : null, e.target.value) },
                  h("option", { value: "" }, "remettre dans…"),
                  S.docs.projects.map((p) => h("option", { value: p.slug }, titleOf(p)))));
            }))))
      : h("p", { class: "muted" }, "Aucune."));
}

function restoreProject(n) {
  const x = S.docs.corbeille.projets[n];
  if (S.docs.projects.some((p) => p.slug === x.project.slug)) return toast("Un projet porte déjà cet identifiant.", "error");
  change(`Projet remis : ${x.titre ?? x.project.title}`, (d) => {
    const [it] = d.corbeille.projets.splice(n, 1);
    d.projects.unshift(it.project);
    if (it.titre) d.site.titles = { ...d.site.titles, [it.project.slug]: it.titre };
    if (it.couverture) d.site.covers = { ...d.site.covers, [it.project.slug]: it.couverture };
    if (it.embeds) d.embeds[it.project.slug] = it.embeds;
    if (it.video) d.site.videos = [...(d.site.videos ?? []), it.project.slug];
  });
  toast("Projet remis en tête de l'index");
}

async function restorePlate(path, smPath, slug) {
  const { width, height } = await sizeOf(urlOf(path));
  change(`Planche remise dans ${titleOf(project(slug))}`, (d) =>
    d.projects.find((p) => p.slug === slug).images.push({ src: path.slice(6), ...(smPath && { sm: smPath.slice(6) }), width, height, caption: "", proc: false }));
  toast("Planche remise à la fin du projet");
}

// ---------- publication ----------
async function publish() {
  const { files, media } = pending();
  if (!files.length && !media.length) return toast("Rien à publier.");
  const { errors, warnings } = validate(S.docs);
  const auto = autoMessage();
  const ok = await modal((close) => {
    const msg = h("textarea", { rows: 2 }, auto);
    const total = media.reduce((n, m) => n + m.blob.size, 0);
    return h("div", {},
      h("h2", {}, "Publier en ligne"),
      errors.length
        ? h("div", { class: "box err" }, h("b", {}, "À corriger d'abord"), h("ul", {}, errors.map((e) => h("li", {}, e))))
        : h("p", { class: "muted" }, "Un seul envoi sur GitHub ; le site se met à jour en 1 à 2 minutes."),
      h("details", { class: "box", open: files.length + media.length <= 8 },
        h("summary", {}, `${files.length} fichier${files.length > 1 ? "s" : ""} de données · ${media.length} média${media.length > 1 ? "s" : ""} (${mb(total)})`),
        h("ul", {}, files.map((f) => h("li", {}, f.text === null ? `supprimé : ${f.path}` : f.path)), media.map((m) => h("li", {}, `${m.path} — ${mb(m.blob.size)}`)))),
      warnings.length ? h("details", { class: "box" }, h("summary", {}, `${warnings.length} remarque${warnings.length > 1 ? "s" : ""} (n'empêche pas de publier)`), h("ul", {}, warnings.map((w) => h("li", {}, w)))) : null,
      h("label", { class: "field" }, h("span", {}, "description de la version"), msg),
      h("div", { class: "row end" },
        h("button", { onclick: () => close(null) }, "Annuler"),
        h("button", { class: "primary", disabled: errors.length > 0, onclick: () => close(msg.value.trim() || auto) }, "Publier")));
  });
  if (!ok) return;

  const bar = h("progress", { max: 1, value: 0 });
  const line = h("p", { class: "muted" }, "Vérification de la version en ligne…");
  const dlg = h("dialog", {}, h("h2", {}, "Publication…"), line, bar);
  document.body.append(dlg);
  dlg.showModal();
  try {
    const head = await gh.headSha();
    let data = files;
    if (head !== S.base.sha) {
      // Le site a changé ailleurs depuis l'ouverture : on fusionne (seul ce qu'on a modifié ici remplace la
      // version en ligne), au lieu de renvoyer nos fichiers entiers qui effaceraient ces changements.
      line.textContent = "Le site a changé ailleurs : fusion avec la version en ligne…";
      const now = await gh.treeOf(head);
      const moved = (p) => p in now.files && now.files[p] !== S.base.tree.files[p];
      const want = [...new Set([...files.map((f) => f.path), PATHS.projects, PATHS.site])].filter(moved);
      const remote = Object.fromEntries(await Promise.all(want.map(async (p) => [p, await gh.readText(p, head)])));
      const m = mergeRemote({ files, before: S.base.serialized, remote, baseTree: S.base.tree.files, nowTree: now.files, paths: PATHS, textsIndex });
      const clash = [...m.conflicts, ...media.filter((f) => moved(f.path)).map((f) => f.path)];
      if (clash.length) {
        dlg.close();
        const force = await confirmBox("Modifié aussi ailleurs", `Ceci a changé ici et aussi en ligne depuis l'ouverture de l'éditeur : ${clash.join(", ")}. Pour ces éléments seulement, la version de l'éditeur remplacera celle en ligne ; tout le reste modifié ailleurs est gardé. Pour garder la version en ligne : Annuler, puis recharger l'éditeur.`, "Publier quand même", true);
        if (!force) return dlg.remove();
        dlg.showModal();
      }
      data = m.files;
    }
    const all = [...data.map((f) => (f.text === null ? { path: f.path, remove: true } : f)), ...media];
    if (!all.length) {
      dlg.close();
      dlg.remove();
      reset(await load(head));
      return toast("Déjà à jour : ces changements sont déjà en ligne.");
    }
    const sha = await gh.commitFiles({
      parent: head,
      files: all,
      message: `${ok}\n\nDepuis l'éditeur en ligne (portfolio-editeur).`,
      onProgress: (n, t, p) => { bar.max = t; bar.value = n; line.textContent = `Envoi ${n}/${t} : ${p}`; },
    });
    line.textContent = "Rechargement…";
    const base = await load(sha);
    S.uploads.clear();
    commitsCache = null;
    reset(base);
    await clearDraft();
    dlg.close();
    dlg.remove();
    toast("Publié ✓ — le site se met à jour");
    watchDeploy(sha);
  } catch (e) {
    dlg.close();
    dlg.remove();
    toast(`Publication impossible : ${e.message}`, "error");
  }
}

function autoMessage() {
  const labels = [...new Set(S.undo.map((u) => u.label))];
  if (!labels.length) return "Modifications depuis l'éditeur";
  return labels.length <= 3 ? labels.join(" ; ") : `${labels.slice(-3).join(" ; ")} (+${labels.length - 3})`;
}

async function watchDeploy(sha) {
  ui.deploy = { sha, url: `https://github.com/${OWNER}/${REPO}/actions` };
  renderTop();
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60000 && ui.deploy?.sha === sha) {
    await new Promise((r) => setTimeout(r, 8000));
    try {
      const run = (await gh.runsFor(sha)).workflow_runs?.[0];
      if (run) {
        ui.deploy = { sha, url: run.html_url, conclusion: run.status === "completed" ? run.conclusion : null };
        renderTop();
        if (run.status === "completed") {
          toast(run.conclusion === "success" ? "Le site est à jour ✓" : "Le déploiement a échoué — voir le détail", run.conclusion === "success" ? "" : "error");
          return;
        }
      }
    } catch (e) {
      // jeton sans la permission « Actions : Read-only » : on ne peut pas suivre, on renvoie vers la page Actions
      if (e.status === 403 || e.status === 404) {
        ui.deploy = { sha, url: ui.deploy.url, untracked: true };
        renderTop();
        return;
      }
    }
  }
}

// ---------- clavier ----------
function doUndo() { const l = undo(); toast(l ? `Annulé : ${l}` : "Rien à annuler"); }
function doRedo() { const l = redo(); toast(l ? `Rétabli : ${l}` : "Rien à rétablir"); }

document.addEventListener("keydown", (e) => {
  if (!S.base || $("dialog[open]")) return;
  const mod = e.ctrlKey || e.metaKey;
  const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
  if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); return publish(); }
  if (mod && e.key.toLowerCase() === "p") { e.preventDefault(); return togglePreview(); }
  if (mod && !typing && e.key.toLowerCase() === "z") { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
  if (mod && !typing && e.key.toLowerCase() === "y") { e.preventDefault(); return doRedo(); }
  if (typing) return;
  if (e.key === "?") return shortcuts();
  if (ui.route.kind !== "project") return;
  const slug = ui.route.slug;
  const p = project();
  if (mod && e.key.toLowerCase() === "a") {
    e.preventDefault();
    p.images.filter((i) => ui.filter === "toutes" || i.proc === (ui.filter === "processus")).forEach((i) => ui.sel.add(i.src));
    return render();
  }
  if (e.key === "Escape" && ui.sel.size) { ui.sel.clear(); return render(); }
  if (!ui.sel.size) return;
  const sel = [...ui.sel];
  if (e.key === "1") setProc(slug, sel, false);
  else if (e.key === "2") setProc(slug, sel, true);
  else if (e.key === "m" || e.key === "M") setHidden(slug, sel, !sel.every((s) => plateHidden(project(slug), { src: s })));
  else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removePlates(slug, sel); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); nudgeSel(slug, -1); }
  else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); nudgeSel(slug, 1); }
  else if (e.key === "Home") moveSel(slug, "start");
  else if (e.key === "End") moveSel(slug, "end");
});

window.addEventListener("beforeunload", (e) => {
  // le brouillon est gardé, mais on prévient quand même s'il reste des envois en attente
  if (S.base && S.uploads.size && pending().media.length) e.preventDefault();
});

function shortcuts() {
  const rows = [
    ["Ctrl + Z", "annuler"], ["Ctrl + Maj + Z / Ctrl + Y", "rétablir"], ["Ctrl + S", "publier"], ["Ctrl + P", "afficher / masquer l'aperçu"],
    ["clic, Ctrl + clic, Maj + clic", "sélectionner une, plusieurs, une suite de planches"], ["Ctrl + A", "sélectionner toutes les planches affichées"],
    ["1 / 2", "sélection → produit / processus"], ["M", "masquer / afficher la sélection"], ["← →", "déplacer la sélection"], ["Début / Fin", "sélection au début / à la fin"],
    ["Suppr", "retirer la sélection (corbeille)"], ["Échap", "désélectionner"],
  ];
  modal((close) => h("div", {}, h("h2", {}, "Raccourcis"), h("table", { class: "keys" }, rows.map(([k, v]) => h("tr", {}, h("td", {}, h("kbd", {}, k)), h("td", {}, v)))), h("div", { class: "row end" }, h("button", { class: "primary", onclick: () => close() }, "Fermer"))));
}

async function logout() {
  if (!(await confirmBox("Se déconnecter ?", "Il faudra retaper le code d'accès sur cet appareil. Le brouillon reste gardé.", "Se déconnecter"))) return;
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  location.reload();
}

start();
