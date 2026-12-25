# Chercher des salles

« Trouve des salles punk à Rennes », « des lieux metal autour de Lyon et
Grenoble », « complète nos salles stoner en Belgique ».

Rappel : `loon …` = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`. Lis
d'abord [search-rules.md](search-rules.md) : écriture, pertinence, complétude,
sources, plafonds, interdits et format du plan y sont définis.

Tu es l'**orchestrateur** : la cascade fait le maximum sans IA (sources
ouvertes, crawl), tu tranches la pertinence toi-même, et les agents ne
traitent que les fiches pertinentes incomplètes.

## 0. Préparer

1. `loon whoami` (connexion, groupe).
2. Le **style** : un genre de `loon genres list` (« stoner » → `stoner rock`
   s'il existe ; sinon le plus proche, et dis-le). Les **zones** : une ou
   plusieurs villes / régions.
3. Chrome : regarde si les outils Claude in Chrome sont disponibles et un
   navigateur connecté. Sinon, continue (voir search-rules).
4. Annonce en une ligne : « Je cherche des salles punk à Rennes et Nantes ;
   ce que je trouve part dans Loon (nouvelles fiches à vérifier, fiches
   existantes seulement complétées). »

## 1. Découverte sans IA — par zone

```sh
loon search discover osm --zone "Rennes" --style punk                # crée le run → run_id
loon search discover musicbrainz --zone "Rennes" --style punk --run <run_id>
loon search discover vnpf --zone "Rennes" --style punk --run <run_id>  # Pays-Bas seulement, sinon sauté
```

- Un run par zone. Les zones peuvent tourner en parallèle.
- `--radius <km>` (12 par défaut) pour une région ou une grande ville.
- `status: "skipped"` + `covered_by` : déjà couvert < 90 jours, note-le pour le
  récap. `blocked` : la source ne répond pas, ce n'est pas une erreur — relance
  la commande une fois en fin de run.
- Garde les `candidates` de chaque sortie dans ton dossier de travail.

## 2. Rapprocher avec Loon

Réunis les candidats d'une zone dans un fichier, puis :

```sh
loon search match --file candidates.json --style punk
```

Pour chaque candidat : `new`, `match` (avec `loon_id`, `read_only`, `fit` déjà
connu pour le style, `complete`, `missing`, `attempts`) ou `arbitrate`. Un même
lieu vu par OSM et MusicBrainz : fusionne les deux candidats toi-même avant
(même site ou même nom + ville), en gardant les champs de chacun.

- `match` `read_only` : rien à écrire, mentionne-la si elle est pertinente.
- `match` avec un `fit` pour ce style et `complete: true` : rien à faire.
- `arbitrate` : ne l'écris pas ; elle ira dans le récap.

## 3. Crawler les sites

Pour les `new` avec un site, et les `match` à soi incomplètes dont le site n'a
pas encore été lu (`site_officiel` absent de `attempts.tried`) :

```sh
loon search crawl https://lechatnoir.fr https://ubu.example --style punk --country FR --city Rennes
```

Une commande par ville (l'adresse est vérifiée contre `--city`) ; jusqu'à une
vingtaine d'URL par appel. Le crawl n'écrit rien : reporte ses emails (le
premier est le meilleur : booking > programmation > générique), téléphone,
adresse, réseaux, capacité et formulaire dans les `fields` du plan, avec la
tentative `site_officiel` (voir search-rules). Si la source de découverte
(OSM…) et le crawl donnent deux emails différents, garde le mieux classé
(booking > programmation > générique) ; à rang égal, celui du crawl.

## 4. Découverte complémentaire — un agent par zone, seulement si besoin

Si OSM et MusicBrainz laissent une zone pauvre pour ce style (en pratique :
moins d'une dizaine de lieux plausibles, ou aucun lieu DIY / bar à concerts),
lance **un** agent par zone avec [agents/discover.md](agents/discover.md)
(type `venue`, plafond 15 WebSearch). Joins-lui la liste des lieux déjà connus
(candidats + `loon venues list --q <ville>`) pour qu'il ne les recherche pas.
Ses candidats repassent par les étapes 2 et 3. Note `"run": {"sources":
{"websearch": "ok"}}` dans le plan.

## 5. Trancher la pertinence — toi, sans agent

Pour chaque candidat `new` et chaque `match` sans `fit` pour ce style :
`core`, `occasional`, `marginal`, `out` ou `closed`, avec une raison (indices :
search-rules). Ne laisse rien sans décision.

Puis écris un **premier plan** et applique-le :

```sh
loon search apply --file plan-1.json --run <run_id>
```

- les `new` (sauf `out` / `closed`, qui ne sont pas créées) avec leurs champs
  de découverte et de crawl, leur `fit`, leurs tentatives ;
- les `match` avec `loon_id`, les champs trouvés (seuls les vides seront
  remplis), leur `fit`, leurs tentatives ;
- les orgas exploitantes connues (`operator`) si une source les donne.

Lis le récap : `created`, `enriched`, `to_arbitrate`, `divergences`, `refused`.

## 6. Enrichir — agents, uniquement sur les fiches pertinentes incomplètes

Refais un `search match` sur les fiches `core` / `occasional` du run (les
`new` sont maintenant dans Loon). Les **cartes** à enrichir sont celles qui
ont `complete: false`, `read_only: false` et `attempts.unreachable: false`.
**N'envoie jamais un agent sur autre chose que ces cartes.**

Une carte = `{type, loon_id, name, city, country, website, instagram_handle,
facebook_url, missing, attempts.tried, attempts.next_source, fit}`.

| Cartes | Prompt | Par agent |
|---|---|---|
| Salles `core` | [agents/enrich.md](agents/enrich.md) | 1 |
| Salles `occasional` | idem | 2 à 3 |
| Petits bars sans site | idem | 2 |
| Orgas / contacts à compléter | idem | jusqu'à 4 |

Fenêtre glissante de 3 à 4 agents, relancée dès qu'un agent finit. Chaque agent
rend des `records` de plan : écris-les dans un fichier et applique-les tout de
suite (`search apply --file … --run <run_id> --style punk`). Une fiche encore
incomplète repart sur la source suivante au tour d'après (nouveau `search
match`) ; au plus **2 tours** d'agent par fiche et par run. Elle devient
injoignable après 3 sources sans résultat.

## 7. Contacts humains — seulement les fiches pertinentes complètes

Un mail à la salle répond peu ; un programmateur ou une asso résidente bien
plus. Pour les salles `core` / `occasional` complètes **sans personne liée**
(`contact_id` vide et `secondary_contact_ids` vide dans `loon venues get <id>`),
lance [agents/enrich-contacts.md](agents/enrich-contacts.md), une carte par
agent, avec les orgas déjà connues de la zone (`loon organizations list --q
<ville>`). Applique ses `records` comme ci-dessus. Ce sont les seules fiches
complètes qu'un agent touche, et seulement pour y ajouter des personnes et des
orgas : leurs coordonnées restent intactes.

## 8. Récap

Relance une fois les sources `blocked`. Puis le récap à l'utilisateur (format
dans search-rules), arbitrages et divergences compris. Le run est clos par le
dernier `apply` (`finished_at`, stats).

## Reprise

Une recherche interrompue se reprend sans état local : relance `discover` avec
le même `--run` (les sources faites sont sautées), puis `match` — les fiches
déjà écrites reviennent en `match`, avec leurs pertinences et leurs tentatives.
