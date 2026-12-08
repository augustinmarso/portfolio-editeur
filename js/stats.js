// Statistiques de visite du site, lues chez Umami Cloud (mesure sans cookie, voir src/lib/mesure.ts du portfolio).
// Accès en lecture seule par le « lien de partage » d'Umami : il ne permet que de lire les chiffres d'un seul site.
// Ce lien est quand même rangé chiffré dans le dépôt (editeur/stats.json) : une boîte par jeton GitHub qui l'a
// enregistré (le jeton, long et aléatoire, sert de clé), pour que chaque appareil connecté le retrouve tout seul.
import { PATHS, BRANCH, UMAMI_API, UMAMI_APP, SITE } from "./config.js";
import * as gh from "./github.js";
import { lock, unlock } from "./crypto.js";
import { h, toast, modal } from "./dom.js";

const PERIODES = [["24h", "24 heures", 1], ["7j", "7 jours", 7], ["30j", "30 jours", 30], ["90j", "3 mois", 90], ["1an", "1 an", 365]];
let periode = localStorage.getItem("ed:stats-periode") ?? "30j";
let projet = ""; // slug, ou vide : tout le site
let acces = null; // { slug, websiteId, token }

// ---- lien de partage : rangé chiffré dans le dépôt ----
async function boites() {
  const raw = await gh.readText(PATHS.stats, BRANCH).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
  return raw ? JSON.parse(raw).boites ?? [] : [];
}
async function lienRange(token) {
  for (const b of await boites()) {
    try { return await unlock(b, token); } catch {}
  }
  return null;
}
const slugDe = (lien) => lien.trim().match(/\/share\/([a-zA-Z0-9]{8,50})/)?.[1] ?? (/^[a-zA-Z0-9]{8,50}$/.test(lien.trim()) ? lien.trim() : null);

async function ouvre(slug) {
  const r = await fetch(`${UMAMI_API}/share/${slug}`, { cache: "no-store" });
  if (!r.ok) throw new Error(r.status === 404 ? "Ce lien de partage n'existe pas (ou plus) chez Umami." : `Umami ${r.status}`);
  const j = await r.json();
  if (!j.websiteId) throw new Error("Ce lien de partage ne montre pas un site.");
  return { slug, websiteId: j.websiteId, token: j.token };
}

async function api(path, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ""));
  const r = await fetch(`${UMAMI_API}/websites/${acces.websiteId}/${path}?${q}`, {
    cache: "no-store",
    headers: { "x-umami-share-token": acces.token, "x-umami-share-context": "1" },
  });
  if (r.status === 401) throw Object.assign(new Error("Umami refuse la lecture : dans le lien de partage, cocher toutes les rubriques."), { status: 401 });
  if (!r.ok) throw new Error(`Umami ${r.status} (${path})`);
  return r.json();
}

async function enregistrer(token, onDone) {
  const lien = await modal((close) => {
    const input = h("input", { placeholder: `${UMAMI_APP}/share/…` });
    const err = h("p", { class: "error" });
    const ok = async () => {
      const slug = slugDe(input.value);
      if (!slug) return (err.textContent = "Coller le lien de partage donné par Umami (il contient « /share/ »).");
      err.textContent = "";
      try { await ouvre(slug); close(slug); } catch (e) { err.textContent = e.message; }
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && ok());
    setTimeout(() => input.focus());
    return h("div", {},
      h("h2", {}, "Lien de partage Umami"),
      h("p", { class: "muted" }, "Dans Umami : Websites → le portfolio → Edit → Share URL, cocher toutes les rubriques, enregistrer, puis copier le lien ici."),
      h("label", { class: "field" }, h("span", {}, "lien"), input),
      h("p", { class: "hint" }, "Il est rangé chiffré dans le dépôt : seuls les appareils connectés à l'éditeur peuvent le relire."),
      err,
      h("div", { class: "row end" }, h("button", { onclick: () => close(null) }, "Annuler"), h("button", { class: "primary", onclick: ok }, "Enregistrer")));
  });
  if (!lien) return;
  toast("Enregistrement du lien…");
  try {
    const autres = [];
    for (const b of await boites()) {
      try { await unlock(b, token); } catch { autres.push(b); } // l'ancienne boîte de ce jeton est remplacée
    }
    const box = await lock(lien, token, 1000); // jeton GitHub = clé longue et aléatoire : pas besoin de ralentir les essais
    // shortcut: on garde les 4 dernières boîtes (jetons expirés compris) ; au-delà, l'appareil le plus ancien redemande le lien
    const boitesNeuves = [...autres.slice(-3), box];
    await gh.commitFiles({ parent: await gh.headSha(), files: [{ path: PATHS.stats, text: JSON.stringify({ boites: boitesNeuves }, null, 2) + "\n" }], message: "Statistiques : lien de lecture Umami (chiffré)" });
    acces = null;
    toast("Lien enregistré ✓");
    onDone();
  } catch (e) {
    toast(`Lien non enregistré : ${e.message}`, "error");
  }
}

// ---- affichage ----
const nf = new Intl.NumberFormat("fr-FR");
const duree = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")}`);
const drapeau = (cc) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
const pays = new Intl.DisplayNames(["fr"], { type: "region" });
const langue = new Intl.DisplayNames(["fr"], { type: "language" });
const nomPays = (cc) => { try { return `${drapeau(cc)} ${pays.of(cc)}`; } catch { return cc; } };
const nomLangue = (l) => { try { return langue.of(l); } catch { return l; } };

function tuile(valeur, label, avant) {
  const ecart = avant ? Math.round(((valeur - avant) / avant) * 100) : null;
  return h("div", { class: "stat" }, h("b", {}, typeof valeur === "number" ? nf.format(valeur) : valeur), h("span", {}, label),
    ecart !== null && Number.isFinite(ecart) && h("small", { class: ecart >= 0 ? "up" : "down", title: "par rapport à la période d'avant" }, `${ecart >= 0 ? "+" : ""}${ecart} %`));
}

// barres verticales : visiteurs (plein) et pages vues (clair), une par jour (ou par heure sur 24 h)
function courbe(pv, se, unit) {
  const ys = new Map(se.map((d) => [d.x, d.y]));
  const max = Math.max(1, ...pv.map((d) => d.y));
  const fmt = (x) => new Date(x.replace(" ", "T")).toLocaleString("fr-FR", unit === "hour" ? { hour: "2-digit", minute: "2-digit" } : unit === "month" ? { month: "short", year: "numeric" } : { weekday: "short", day: "numeric", month: "short" });
  return h("div", { class: "courbe", role: "img", "aria-label": "visites dans le temps" },
    pv.map((d) => h("div", { class: "jour", title: `${fmt(d.x)} : ${ys.get(d.x) ?? 0} visiteur(s), ${d.y} page(s) vue(s)` },
      h("i", { class: "pv", style: { height: `${(d.y / max) * 100}%` } }),
      h("i", { class: "vi", style: { height: `${((ys.get(d.x) ?? 0) / max) * 100}%` } }))));
}

function liste(titre, rows, { nom = (x) => x, vide = "rien pour l'instant", max = 10 } = {}) {
  const tot = Math.max(1, ...rows.map((r) => r.y));
  return h("div", { class: "box liste" }, h("b", {}, titre),
    rows.length
      ? h("ol", {}, rows.slice(0, max).map((r) => h("li", { title: String(r.x ?? "") }, h("span", { class: "barre", style: { width: `${(r.y / tot) * 100}%` } }), h("span", { class: "t" }, nom(r.x) || "(inconnu)"), h("b", {}, nf.format(r.y)))))
      : h("p", { class: "muted" }, vide));
}

const EVENEMENTS = [
  ["glisse", "rond", "Ronds glissés sur le plateau"],
  ["vue d'accueil", "vue", "Vues d'accueil affichées"],
  ["zoom", "image", "Images agrandies"],
  ["pdf", "fichier", "PDF ouverts"],
  ["lien sortant", "vers", "Liens vers d'autres sites"],
  ["vidéo YouTube", "titre", "Vidéos YouTube lancées"],
  ["bas de page", "page", "Pages lues jusqu'en bas"],
];

export function statsView({ token, projects, titleOf, base }) {
  const corps = h("div", {}, h("p", { class: "muted" }, "Chargement des statistiques…"));
  const slugDePage = (p) => p?.match(/\/projets\/([^/]+)/)?.[1];
  const titre = (slug) => { const p = projects.find((x) => x.slug === slug); return p ? titleOf(p) : slug; };
  const nomPage = (p) => {
    const s = slugDePage(p);
    if (s) return `${titre(s)}${/\/processus\/?$/.test(p) ? " (processus)" : ""}`;
    const court = p.replace(base, "").replace(/\/$/, "") || "/";
    return court === "/" ? "accueil" : court;
  };
  const view = h("div", { class: "page" },
    h("h1", {}, "Statistiques de visite"),
    h("p", { class: "muted" }, "Mesurées sur le site par Umami, sans cookie ni donnée personnelle. Les chiffres arrivent en direct."),
    h("p", { class: "hint" }, "Tes propres visites ne comptent pas dans les navigateurs où tu as ouvert l'éditeur en ligne. Sur un autre navigateur ou téléphone : ouvrir une fois ",
      h("a", { href: `${SITE}/?ne-pas-compter`, target: "_blank", rel: "noreferrer" }, `${SITE.replace("https://", "")}/?ne-pas-compter`), "."),
    h("div", { class: "row" },
      h("span", { class: "seg" }, PERIODES.map(([k, l]) => h("button", { class: k === periode ? "on" : "", onclick: () => { periode = k; localStorage.setItem("ed:stats-periode", k); dessine(); } }, l))),
      h("select", { onchange: (e) => { projet = e.target.value; dessine(); } },
        h("option", { value: "" }, "tout le site"),
        projects.map((p) => h("option", { value: p.slug, selected: p.slug === projet }, titleOf(p))))),
    corps);

  const titres = view.querySelectorAll(".seg button");
  async function dessine() {
    titres.forEach((b, i) => b.classList.toggle("on", PERIODES[i][0] === periode));
    corps.replaceChildren(h("p", { class: "muted" }, "Chargement des statistiques…"));
    try {
      if (!acces) {
        const slug = await lienRange(token);
        if (!slug) {
          corps.replaceChildren(h("div", { class: "box" },
            h("p", {}, "Pour afficher les visites ici, il faut une seule fois le lien de partage d'Umami (lecture seule)."),
            h("button", { class: "primary", onclick: () => enregistrer(token, dessine) }, "Coller le lien de partage")));
          return;
        }
        acces = await ouvre(slug);
      }
      const jours = PERIODES.find((p) => p[0] === periode)[2];
      const endAt = Date.now(), startAt = endAt - jours * 864e5;
      const unit = jours <= 1 ? "hour" : jours > 120 ? "month" : "day";
      const f = { startAt, endAt, ...(projet && { path: `c./projets/${projet}/` }) };
      const m = (type, limit = 50) => api("metrics", { ...f, type, limit });
      const [st, serie, pages, refs, paysL, villes, appareils, nav, os, ecrans, langues, evts, entrees] = await Promise.all([
        api("stats", f), api("pageviews", { ...f, unit, timezone: "Europe/Paris" }),
        m("path", 200), m("referrer"), m("country"), m("city"), m("device"), m("browser"), m("os"), m("screen"), m("language"), m("event"), m("entry"),
      ]);
      const details = await Promise.all(EVENEMENTS.map(([ev, prop]) =>
        api("event-data/values", { ...f, eventName: ev, propertyName: prop }).catch(() => [])));
      const parProjet = new Map();
      for (const r of pages) { const s = slugDePage(r.x); if (s) parProjet.set(s, (parProjet.get(s) ?? 0) + r.y); }
      const c = st.comparison ?? {};
      const visites = st.visits || 0;
      corps.replaceChildren(
        h("div", { class: "stats" },
          tuile(st.visitors, "visiteurs", c.visitors),
          tuile(visites, "visites", c.visits),
          tuile(st.pageviews, "pages vues", c.pageviews),
          tuile(visites ? duree(st.totaltime / visites) : "—", "durée moyenne d'une visite"),
          tuile(visites ? `${Math.round((st.bounces / visites) * 100)} %` : "—", "repartis après une seule page")),
        courbe(serie.pageviews ?? [], serie.sessions ?? [], unit),
        h("p", { class: "hint" }, "Barre foncée : visiteurs ; barre claire : pages vues. Survoler une barre pour le détail."),
        h("div", { class: "listes" },
          !projet && liste("Projets les plus vus", [...parProjet].map(([x, y]) => ({ x, y })).sort((a, b) => b.y - a.y), { nom: titre, max: 15 }),
          liste("Pages vues", pages, { nom: nomPage, max: 15 }),
          liste("Pages d'arrivée", entrees, { nom: nomPage }),
          liste("Venus de", refs, { vide: "accès direct seulement (adresse tapée, favori, appli)" }),
          liste("Pays", paysL, { nom: nomPays }),
          liste("Villes", villes),
          liste("Appareils", appareils, { nom: (d) => ({ desktop: "ordinateur", laptop: "ordinateur portable", mobile: "téléphone", tablet: "tablette" })[d] ?? d }),
          liste("Navigateurs", nav),
          liste("Systèmes", os),
          liste("Tailles d'écran", ecrans),
          liste("Langues", langues, { nom: nomLangue }),
          liste("Actions (événements)", evts),
          EVENEMENTS.map(([, , label], i) => liste(label, (details[i] ?? []).map((d) => ({ x: d.value, y: d.total })), { nom: { page: nomPage, rond: titre }[EVENEMENTS[i][1]] ?? ((x) => x) }))),
        h("p", {}, h("a", { class: "ghost small", href: `${UMAMI_APP}/share/${acces.slug}`, target: "_blank", rel: "noreferrer" }, "tableau complet chez Umami ↗"), " ",
          h("button", { class: "ghost small", onclick: () => enregistrer(token, dessine) }, "changer le lien de partage")));
    } catch (e) {
      if (e.status === 401) acces = null;
      corps.replaceChildren(h("div", { class: "box err" }, h("p", {}, `Statistiques indisponibles : ${e.message}`),
        h("div", { class: "row" }, h("button", { onclick: () => { acces = null; dessine(); } }, "Réessayer"), h("button", { class: "ghost", onclick: () => enregistrer(token, dessine) }, "changer le lien de partage"))));
    }
  }
  dessine();
  return view;
}
