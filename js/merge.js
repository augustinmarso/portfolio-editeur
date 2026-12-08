// Publication alors que le dépôt a changé ailleurs depuis l'ouverture de l'éditeur (autre appareil, autre
// onglet, Claude…) : au lieu de tout remplacer, on fusionne. L'éditeur ne réécrit que ce que l'on y a modifié ;
// le reste garde la version en ligne. Un projet (son entrée dans projects.json + son texte, liés par l'ordre
// des planches) est une seule pièce : modifié des deux côtés, c'est la version de l'éditeur qui gagne et on le
// signale. Fichiers JSON objets (site, pages, vidéos…) : fusion clé par clé.
// Pur (sans réseau ni DOM) : testé par outils/test-fusion.mjs.
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const parse = (t) => (t == null ? null : JSON.parse(t));
const json = (x) => JSON.stringify(x, null, 2) + "\n";
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);

// Fusion clé par clé, en descendant dans les objets (titres, vignettes… rangés par projet).
function mergeObj(b, e, r, where, conflicts) {
  const m = { ...r };
  for (const k of new Set([...Object.keys(b), ...Object.keys(e), ...Object.keys(r)])) {
    if (eq(e[k], b[k])) continue; // pas touché dans l'éditeur : version en ligne
    if (eq(r[k], b[k]) || eq(r[k], e[k])) {
      if (k in e) m[k] = e[k];
      else delete m[k];
    } else if ([b[k], e[k], r[k]].every(isObj)) m[k] = mergeObj(b[k], e[k], r[k], `${where} › ${k}`, conflicts);
    else {
      conflicts.push(`${where} › ${k}`); // changé des deux côtés : l'éditeur gagne
      if (k in e) m[k] = e[k];
      else delete m[k];
    }
  }
  return m;
}

// files : [{ path, text }] modifiés dans l'éditeur (text null = supprimer) ; before : contenu de chaque fichier à
// l'ouverture (même format) ; remote : contenu en ligne des fichiers qui ont changé ailleurs ;
// baseTree / nowTree : chemin → sha à l'ouverture / en ligne ; paths : { projects, site, textsDir, textsIndex } ;
// textsIndex(slugs) : contenu de l'index des textes. Renvoie { files, conflicts } (conflicts : slugs ou fichiers).
export function mergeRemote({ files, before, remote, baseTree, nowTree, paths, textsIndex }) {
  const changedRemote = (p) => nowTree[p] !== baseTree[p];
  const mine = new Map(files.map((f) => [f.path, f.text]));
  const out = new Map(mine);
  const conflicts = [];
  const textOf = (s) => `${paths.textsDir}${s}.json`;
  const isText = (p) => p.startsWith(paths.textsDir) && p.endsWith(".json") && !p.slice(paths.textsDir.length).includes("/");

  // --- projets : entrée de projects.json + texte, ensemble ---
  const P = paths.projects;
  const B = parse(before[P]) ?? [];
  const E = mine.has(P) ? parse(mine.get(P)) : B;
  const R = changedRemote(P) ? parse(remote[P]) ?? [] : B;
  const bm = new Map(B.map((p) => [p.slug, p])), em = new Map(E.map((p) => [p.slug, p])), rm = new Map(R.map((p) => [p.slug, p]));
  const textSlugs = [...mine.keys()].filter(isText).map((p) => p.slice(paths.textsDir.length, -5));
  const all = new Set([...bm.keys(), ...em.keys(), ...rm.keys(), ...textSlugs]);
  const touched = (s) => !eq(em.get(s), bm.get(s)) || mine.has(textOf(s));
  const remoteTouched = (s) => !eq(rm.get(s), bm.get(s)) || changedRemote(textOf(s));
  const result = new Map();
  for (const s of all) {
    if (!touched(s)) {
      if (rm.has(s)) result.set(s, rm.get(s));
      continue;
    }
    if (em.has(s)) result.set(s, em.get(s));
    if (!remoteTouched(s)) continue;
    conflicts.push(s);
    // la version de l'éditeur gagne pour ce projet : son texte aussi, même s'il n'y a pas touché
    if (em.has(s) && !mine.has(textOf(s))) out.set(textOf(s), before[textOf(s)] ?? null);
  }
  // ordre : celui de l'éditeur s'il l'a changé (projets ajoutés ailleurs à la fin), sinon celui en ligne
  const order = (l) => l.map((p) => p.slug);
  let ord = eq(order(E), order(B)) ? order(R) : [...order(E), ...order(R).filter((s) => !em.has(s) && !bm.has(s))];
  ord = [...new Set([...ord, ...result.keys()])].filter((s) => result.has(s));
  const merged = ord.map((s) => result.get(s));
  if (!eq(merged, R)) out.set(P, JSON.stringify(merged, null, 2));
  else out.delete(P);

  // --- index des textes : refait d'après les textes en ligne, plus et moins ceux de l'éditeur ---
  if (mine.has(paths.textsIndex) && changedRemote(paths.textsIndex)) {
    const now = new Set(Object.keys(nowTree).filter(isText).map((p) => p.slice(paths.textsDir.length, -5)));
    for (const [p, t] of out) if (isText(p)) (t === null ? now.delete : now.add).call(now, p.slice(paths.textsDir.length, -5));
    out.set(paths.textsIndex, textsIndex([...now].sort()));
  }

  // --- autres fichiers modifiés des deux côtés ---
  for (const [p, t] of mine) {
    if (p === P || p === paths.textsIndex || isText(p) || !changedRemote(p)) continue;
    const b = parse(before[p]), e = parse(t), r = parse(remote[p]);
    if (![b, e, r].every(isObj)) {
      conflicts.push(p); // pas un objet JSON des deux côtés : la version de l'éditeur gagne
      continue;
    }
    const m = mergeObj(b, e, r, p.split("/").pop(), conflicts);
    out.set(p, json(m));
  }
  // l'ordre de site.json suit toujours celui des projets
  const siteText = out.get(paths.site) ?? (changedRemote(paths.site) ? remote[paths.site] : before[paths.site]);
  const site = parse(siteText);
  if (site && !eq(site.order, ord)) out.set(paths.site, json({ ...site, order: ord }));
  else if (site && !mine.has(paths.site)) out.delete(paths.site);
  return { files: [...out].map(([path, text]) => ({ path, text })), conflicts };
}
