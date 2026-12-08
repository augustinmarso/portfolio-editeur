// Test de js/merge.js (fusion à la publication) : node outils/test-fusion.mjs
import assert from "node:assert/strict";
import { mergeRemote } from "../js/merge.js";

const paths = { projects: "p.json", site: "site.json", textsDir: "t/", textsIndex: "t/index.ts" };
const textsIndex = (s) => s.join(",");
const j = (x) => JSON.stringify(x, null, 2) + "\n";
const pj = (l) => JSON.stringify(l, null, 2);
const imgs = (n) => Array.from({ length: n }, (_, i) => ({ src: `/x/${i}.webp` }));
const B = [{ slug: "montre", images: imgs(8) }, { slug: "pied", images: imgs(3) }];
const before = { "p.json": pj(B), "t/montre.json": j({ captions: Array(8).fill("") }), "t/pied.json": j({ captions: ["a", "b", "c"] }), "site.json": j({ order: ["montre", "pied"], titles: {} }) };
const baseTree = { "p.json": "1", "t/montre.json": "1", "t/pied.json": "1", "site.json": "1", "t/index.ts": "1" };

// 1. Ailleurs : la montre passe à 17 planches. Dans l'éditeur : on réordonne Pied-à-terre.
//    → la montre garde ses 17 planches, Pied-à-terre prend l'ordre de l'éditeur, pas de conflit.
{
  const R = [{ slug: "montre", images: imgs(17) }, B[1]];
  const E = [B[0], { slug: "pied", images: [...imgs(3)].reverse() }];
  const r = mergeRemote({
    files: [{ path: "p.json", text: pj(E) }, { path: "t/pied.json", text: j({ captions: ["c", "b", "a"] }) }],
    before, remote: { "p.json": pj(R) }, baseTree, nowTree: { ...baseTree, "p.json": "2", "t/montre.json": "2" }, paths, textsIndex,
  });
  const f = Object.fromEntries(r.files.map((x) => [x.path, x.text]));
  assert.deepEqual(r.conflicts, []);
  const P = JSON.parse(f["p.json"]);
  assert.equal(P[0].images.length, 17);
  assert.deepEqual(P[1].images, E[1].images);
  assert.ok(!("t/montre.json" in f), "le texte de la montre en ligne n'est pas touché");
  assert.ok("t/pied.json" in f);
}

// 2. Ailleurs : la montre passe à 17 planches. Dans l'éditeur : une légende de la montre change.
//    → conflit signalé sur « montre », l'éditeur gagne pour ce projet (entrée et texte ensemble).
{
  const R = [{ slug: "montre", images: imgs(17) }, B[1]];
  const r = mergeRemote({
    files: [{ path: "t/montre.json", text: j({ captions: ["x", ...Array(7).fill("")] }) }],
    before, remote: { "p.json": pj(R) }, baseTree, nowTree: { ...baseTree, "p.json": "2", "t/montre.json": "2" }, paths, textsIndex,
  });
  const f = Object.fromEntries(r.files.map((x) => [x.path, x.text]));
  assert.deepEqual(r.conflicts, ["montre"]);
  assert.equal(JSON.parse(f["p.json"])[0].images.length, 8);
}

// 3. site.json : un titre changé ailleurs, un autre dans l'éditeur → les deux gardés ; projet ajouté ailleurs gardé.
//    (même titre changé des deux côtés : l'éditeur gagne, signalé)
{
  const R = [...B, { slug: "neuf", images: imgs(1) }];
  const r = mergeRemote({
    files: [{ path: "site.json", text: j({ order: ["montre", "pied"], titles: { pied: "Pied" } }) }],
    before,
    remote: { "p.json": pj(R), "site.json": j({ order: ["montre", "pied", "neuf"], titles: { montre: "Montre" }, accueil: "plateau" }) },
    baseTree, nowTree: { ...baseTree, "p.json": "2", "site.json": "2" }, paths, textsIndex,
  });
  const f = Object.fromEntries(r.files.map((x) => [x.path, x.text]));
  const s = JSON.parse(f["site.json"]);
  assert.deepEqual(s.titles, { montre: "Montre", pied: "Pied" });
  assert.equal(s.accueil, "plateau");
  assert.deepEqual(s.order, ["montre", "pied", "neuf"]);
  assert.ok(!("p.json" in f));
  assert.deepEqual(r.conflicts, []);
}
console.log("fusion : 3 cas OK");
