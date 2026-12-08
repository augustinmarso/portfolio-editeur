# Éditeur du portfolio

Éditeur en ligne du portfolio d'Augustin Marsollier : https://augustinmarso.github.io/portfolio-editeur/

Il modifie directement le dépôt [augustinmarso/portfolio](https://github.com/augustinmarso/portfolio) par l'API GitHub.
Chaque publication est **un seul commit** sur `main` : GitHub Pages reconstruit alors le site (1 à 2 minutes).
Ce dépôt-ci ne contient que l'éditeur (HTML, CSS et JavaScript sans dépendance ni compilation).

## Sur ce PC : sans code ni connexion

Double-cliquer sur `ouvrir-editeur.cmd` : l'éditeur s'ouvre dans Chrome sur http://localhost:5330 avec la connexion
GitHub de `gh` (`gh auth login`, une seule fois). Pas de code, pas d'écran de connexion. Fermer la fenêtre noire l'arrête.

## En ligne : lien d'accès (sans code)

Bouton « lien d'accès » dans l'éditeur : il crée un lien `…/portfolio-editeur/#cle=…` (copié dans le presse-papiers).
Ouvrir ce lien suffit pour entrer, sur n'importe quel appareil, sans code ni écran de connexion ; l'appareil reste
ensuite connecté. La clé n'existe que dans le lien (la partie après `#` n'est jamais envoyée au serveur) : elle
déchiffre le jeton rangé dans `editeur/lien.json` du dépôt du portfolio. **Qui a le lien peut publier** : ne le
partager qu'aux bonnes personnes. Lien qui a fuité : recréer un lien (l'ancien ne marche plus) ; s'il a pu servir,
supprimer aussi le jeton sur GitHub et en recréer un.

## En ligne : code d'accès

On entre avec un **code d'accès** (au moins 10 caractères). Coché « se souvenir sur cet appareil », l'éditeur
s'ouvre ensuite directement sur cet appareil ; ailleurs, on tape le code.

Comment ça marche : le jeton GitHub (voir plus bas) est chiffré dans le navigateur avec le code (PBKDF2-SHA256,
1 200 000 itérations → AES-GCM 256) et rangé dans le dépôt du portfolio, `editeur/acces.json`. Ce fichier est
public mais illisible sans le code ; il n'est pas servi par le site. Changer le code : bouton « code d'accès ».
Code oublié ou jeton expiré : « Entrer avec un jeton GitHub », puis recréer un code. Sur ce PC (`ouvrir-editeur.cmd`),
pas de code : le jeton de `gh` ouvre tout le compte, il n'est jamais chiffré dans le dépôt.

## Le jeton GitHub (une seule fois, puis à chaque expiration)

Il faut un jeton GitHub « fine-grained » :

1. https://github.com/settings/personal-access-tokens/new
2. Repository access : *Only select repositories* → `portfolio`.
3. Permissions : **Contents : Read and write** ; en option **Actions : Read-only**, pour que l'éditeur affiche quand le site est à jour après une publication.
4. Coller le jeton dans l'éditeur (lien « Entrer avec un jeton GitHub ») : il propose aussitôt de créer le code d'accès.

## Ce qu'on peut faire

- **Projets** : créer, réordonner (glisser dans la liste), retirer (corbeille), titre, année, contexte, équipe, lien ENSAAMA, thèmes, texte.
- **Planches** : ajouter (glisser des images : conversion en WebP 2000 px + variante 1000 px dans le navigateur, GIF gardés tels quels), réordonner, légender, classer **produit / processus**, choisir la vignette de l'index, image de survol, déplacer vers un autre projet.
- **Édition par lot** : clic, Ctrl + clic, Maj + clic pour sélectionner ; puis produit / processus, début / fin, légende commune, déplacer vers un projet, retirer.
- **Vidéos** : vidéo de présentation (mp4, affiche tirée automatiquement de la vidéo), vidéos YouTube (lien, titre, crédit, verticale).
- **Pages** : processus, cv, contact et réseaux, pourquoi (manifeste, notes, étagère d'ouvrages).
- **Aperçu en direct** de la page (ordinateur ou téléphone), onglets produit / processus cliquables.
- **Annuler / rétablir** (Ctrl + Z / Ctrl + Maj + Z), journal de la session, **brouillon** gardé dans le navigateur tant qu'on n'a pas publié.
- **Versions** : historique des publications, restauration du contenu d'une ancienne version.
- **Corbeille** : projets retirés et planches qui ne sont plus utilisées, remis d'un clic (rien n'est effacé du dépôt).
- **Publication** (Ctrl + S) : vérifie d'abord ce qui casserait le site (projet sans planche ou sans vignette, lien YouTube invalide…), prévient si un fichier a été modifié ailleurs entre-temps, puis suit le déploiement.

Raccourcis : touche `?` dans l'éditeur.

## Statistiques de visite

Le site est mesuré par [Umami Cloud](https://cloud.umami.is) : sans cookie ni donnée personnelle, donc sans bandeau
(`src/lib/mesure.ts` et `src/components/mesure.tsx` du portfolio). Umami relève les pages vues, visiteurs, visites,
durée, rebond, provenance, pays, villes, langues, appareils, navigateurs, systèmes et tailles d'écran ; le site envoie
en plus des événements : ronds glissés du plateau (`glisse`), vue d'accueil affichée, images agrandies (`zoom`), PDF,
liens sortants, e-mail, vidéos YouTube, changement de couleurs, message de contact, page lue jusqu'en bas.

Rubrique « statistiques de visite » de l'éditeur : chiffres et courbe par période (24 h à 1 an), filtre par projet,
classements. Elle lit Umami par le **lien de partage** du site (lecture seule, un seul site), collé une fois dans
l'éditeur : il est rangé chiffré dans `editeur/stats.json` du dépôt du portfolio, une boîte par jeton GitHub (le jeton
sert de clé). Un nouvel appareil connecté avec le même jeton le retrouve seul ; avec un autre jeton, recoller le lien.
Lien qui a fuité : le supprimer dans Umami (Edit → Share URL) et en créer un autre.

Les visites d'Augustin ne comptent pas : ouvrir l'éditeur en ligne pose `umami.disabled` dans le navigateur (même
domaine que le site) ; ailleurs, ouvrir une fois https://augustinmarso.github.io/portfolio/?ne-pas-compter (le lien
« site en ligne ↗ » de l'éditeur le fait aussi). Effacer les données du site dans le navigateur annule ce réglage.

## Fichiers du portfolio touchés

`src/data/projects.json`, `src/data/texts/*.json` (+ `index.ts`), `src/data/site.json`, `src/data/embeds.json`,
`src/data/pages/*.json`, `src/data/corbeille.json`, et les médias ajoutés dans `public/projects/<projet>/` et `public/videos/`.

## Essayer sans risque (sur cet ordinateur)

Un faux GitHub local rejoue l'API sur une copie du dépôt :

```bash
git clone https://github.com/augustinmarso/portfolio.git ../portfolio-copie
node outils/mock-github.mjs ../portfolio-copie 5331
python -m http.server 5330
```

Puis ouvrir http://localhost:5330/?mock=http://localhost:5331 avec n'importe quel jeton. Le mode essai ne s'active que sur `localhost`.
