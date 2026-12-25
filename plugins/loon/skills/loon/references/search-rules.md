# Recherche — règles communes

Rappel : `loon …` = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`. Ces règles
valent pour les trois recherches ([salles](search-venues.md),
[festivals](search-festivals.md), [contacts et assos](search-contacts-orgs.md))
et pour chaque agent que tu lances.

## La mémoire est dans Loon, partagée par le groupe

Il n'y a pas de base locale : tout ce qu'une recherche apprend est écrit dans
Loon et sert au prochain membre du groupe qui cherche.

| Mémoire | Ressource CLI | Contenu |
|---|---|---|
| Pertinence par style | `style-fits` | une fiche (salle, festival, orga) × un style → `fit` + raison |
| Tentatives | `research-attempts` | une source lue pour une fiche → `found`, `not_found` ou `blocked` |
| Recherches | `search-runs` | zone × style × type, sources lancées (`ok`, `blocked`, `skipped`), stats |

Un dossier de travail temporaire pour le run est permis (ton scratchpad, ou
`${TMPDIR:-/tmp}/loon-search-<run>`) : candidats, sorties de `crawl`, plans.
Rien n'y survit au run ; ne t'en sers jamais comme mémoire d'un run à l'autre.

## Ce qui part dans Loon sans demander, et ce qui ne part jamais

L'utilisateur qui demande une recherche accepte qu'elle écrive dans Loon : pas
de go à redemander pour chaque lot. Mais `search apply` est le **seul** chemin
d'écriture, et il applique ces règles (ne les contourne jamais avec
`venues update`, `api PATCH`…) :

- **Rapprocher avant de créer** : site (domaine + chemin), Instagram, Facebook,
  puis nom + ville (similarité ≥ 0,6) ; orgas et festivals : nom exact de
  6 caractères ou plus. Un doute n'est **jamais** écrit : il revient dans
  `to_arbitrate`, à montrer à l'utilisateur.
- **Nouvelle fiche** : statut `to_verify` (orga : `active`). Une fiche
  nouvelle jugée `out` ou `closed` n'est pas créée.
- **Fiche existante** : seuls ses champs **vides** sont remplis. Jamais son
  nom, son statut, ses coordonnées. Un email, téléphone, site ou réseau
  différent sort en `divergences` : Loon garde sa valeur.
- **Fiche partagée par un autre groupe ou publique** : lecture seule (ni
  champ, ni fit, ni tentative, ni lien).
- **Genres** : seulement ceux de `loon genres list` ; les autres sont retirés
  et listés dans `genres_dropped`. Le style cherché est ajouté aux genres d'une
  fiche créée (ou sans genre) jugée `core` ou `occasional`.
- Rien n'est supprimé, rien n'est fusionné, aucun mail ne part d'une recherche.

## Pertinence (`fit`) — par style

| fit | Sens | Suite |
|---|---|---|
| `core` | programme ce style régulièrement | agents d'enrichissement, puis contacts |
| `occasional` | en programme parfois | agents d'enrichissement, puis contacts |
| `marginal` | rare ou très secondaire | gardée, pas d'agent |
| `out` | hors genre pour ce style | pas créée si nouvelle ; plus cherchée pour ce style |
| `closed` | fermé / festival arrêté | pas créée si nouvelle ; exclue pour tous les styles |
| `unknown` | pas tranché | à éviter : tranche avec les indices que tu as |

Toujours avec une **raison** courte, tirée de ce que tu as vu (« 6 dates punk
sur l'agenda 2026 », « discothèque, aucun concert »). Ne cite jamais une source
que tu n'as pas lue.

Indices pour trancher sans agent : les mots-clés du style relevés par
`search crawl` (`keywords`), les titres d'agenda (`agenda_titles`), le titre et
la description du site. Aucun indice de concerts (discothèque, salle des fêtes,
lieu d'art, site muet) → `out`. Une salle de musique sans site citée par
MusicBrainz ou un annuaire → `occasional` : un agent vérifiera qu'elle vit
encore. MusicBrainz dit « lieu fermé » (`closed` du candidat) → `closed`.

## Fiche complète

`search match` le calcule (`complete`, `missing`) :

- **Salle** : une adresse **et** un moyen de la joindre — son email, son
  téléphone ou son formulaire de contact, ou un contact lié avec email, ou son
  orga exploitante avec email.
- **Orga** : un email, un téléphone ou un formulaire, ou un contact lié avec email.
- **Festival** : un moyen de contact propre, ou celui de son orga, ou un contact lié.
- **Contact** : un email ou un téléphone.

Un DM Instagram / Facebook seul ne rend pas une fiche complète : note le handle,
une autre source sera lue plus tard.

**On n'envoie un agent d'enrichissement que sur une fiche `core` ou
`occasional`, à soi (pas `read_only`), incomplète et pas injoignable.** Jamais
sur une fiche complète (seule exception : la phase contacts, qui ajoute des
personnes sans toucher aux coordonnées).

## Sources et tentatives

Sources d'enrichissement (les seules acceptées pour une tentative) :
`site_officiel`, `instagram`, `facebook`, `linktree`, `registre`, `annuaire`,
`presse`, `websearch` ; et pour la découverte : `osm`, `musicbrainz`, `vnpf`.

| outcome | Quand |
|---|---|
| `found` | la source a apporté un moyen de contact ou l'adresse manquante |
| `not_found` | lue, rien d'utile |
| `blocked` | timeout, 403, CAPTCHA, connexion exigée, Chrome absent — ne compte pas comme échec |

- `search match` donne pour chaque fiche connue `attempts.next_source` (la
  prochaine source à lire, jamais une déjà `found` / `not_found`) et
  `attempts.unreachable`.
- **Injoignable** : 3 sources distinctes en `not_found` depuis moins d'un an
  (un échec plus ancien ne compte plus, la source peut être relue). On n'y
  renvoie plus d'agent, sauf demande explicite de l'utilisateur. Plus aucune
  source à lire (`next_source: null`) sans être injoignable : la fiche a donné
  ce qu'elle pouvait, n'y renvoie pas d'agent.
- Après un `search crawl`, note la tentative `site_officiel` de chaque fiche
  lue : `found` si le crawl a donné un email, un téléphone ou l'adresse
  manquante, `not_found` s'il n'a rien donné, `blocked` si `outcome` vaut
  `blocked`.

## Couverture d'une zone

`search discover` saute une source déjà lancée `ok` sur la même zone, le même
style et le même type, sur un rayon au moins aussi grand, par **n'importe quel
membre du groupe** depuis moins de 90 jours (`status: "skipped"`,
`covered_by`). La zone est reconnue par son lieu géocodé et son pays
(`zone.key`, par ex. « Rennes (FR) ») : « Rennes » et « Rennes, France » sont
la même zone. Un `--run` doit être la même recherche (zone, style, type),
sinon il est refusé ; une source déjà `ok` dans ce run n'y est jamais
rétrogradée. Dis-le à l'utilisateur (« OSM déjà
passé sur Rennes pour le punk le 12 novembre »). `--force` seulement s'il le
demande (« force », « relance quand même »).

## Plafonds des agents

| Agent | Plafond |
|---|---|
| Découverte salles ([discover](agents/discover.md)) | 15 WebSearch ; stop après 5 recherches sans nouveauté |
| Découverte festivals ([discover](agents/discover.md)) | 20 WebSearch |
| Enrichissement ([enrich](agents/enrich.md)) | 3 sources par fiche, 3 WebSearch par agent |
| Contacts ([enrich-contacts](agents/enrich-contacts.md)) | 3 WebSearch, 1 page Facebook events, 2 fiches d'orga |

Fenêtre de 3 à 4 agents en parallèle au plus. Chaque agent rend du JSON (des
`records` de plan, voir plus bas) : **c'est toi qui écris** avec `search apply`,
jamais l'agent.

## Interdits

- Email deviné (`booking@` + domaine « probable »), nom de personne déduit d'un
  email (`eduardo@…` ne fait pas un contact « Eduardo »).
- Google dans Chrome (CAPTCHA pour tout le réseau de l'utilisateur).
- setlist.fm comme source.
- Toute donnée inventée ou non vue. Un champ inconnu reste vide.

## Chrome (Claude in Chrome), optionnel

Instagram et Facebook se lisent mieux dans Chrome. Si les outils
`mcp__claude-in-chrome__*` ne sont pas disponibles ou qu'aucun navigateur n'est
connecté, la recherche tourne quand même : dis aux agents « Chrome
indisponible » ; ils notent `blocked` pour les sources qui en ont besoin, et
une prochaine recherche les reprendra. Après chaque agent qui a utilisé
Chrome, ferme les onglets restés ouverts.

## Le plan de `search apply`

```sh
loon search apply --file plan.json --run <run_id>      # --style si le plan n'en a pas
```

```json
{
  "style": "punk",
  "run_id": 42,
  "run": { "sources": { "websearch": "ok" } },
  "records": [
    { "ref": "chatnoir", "type": "venue",
      "fields": { "name": "Le Chat Noir", "city": "Rennes", "country": "FR",
                  "address": "12 rue de Saint-Malo", "zip_code": "35000",
                  "email": "booking@lechatnoir.fr", "email_kind": "booking",
                  "phone": "+33299000000", "website": "https://lechatnoir.fr",
                  "instagram_handle": "lechatnoir", "capacity": 150,
                  "genres": ["punk", "hardcore"],
                  "contact_form_url": "https://lechatnoir.fr/contact",
                  "source_url": "https://lechatnoir.fr/contact" },
      "fit": { "fit": "core", "reason": "Concerts punk chaque vendredi" },
      "attempts": [ { "source": "site_officiel", "outcome": "found", "url": "https://lechatnoir.fr/contact" } ],
      "organizers": ["kerozen"] },
    { "ref": "kerozen", "type": "organization",
      "fields": { "name": "Kerozen Prod", "organization_type": "association", "city": "Rennes",
                  "email": "kerozen@gmail.com" },
      "fit": { "fit": "core", "reason": "10 dates punk en 2026" } },
    { "type": "contact",
      "fields": { "first_name": "Ana", "last_name": "Dupont", "contact_type": "programmer",
                  "email": "ana@kerozen.fr", "city": "Rennes", "country": "FR" },
      "organization": "kerozen", "venues": ["chatnoir"] },
    { "type": "venue", "loon_id": 680, "fields": { "phone": "+33299310012" },
      "attempts": [ { "source": "instagram", "outcome": "not_found" } ] },
    { "type": "festival",
      "fields": { "name": "Punk Fest Rennes", "city": "Rennes", "country": "FR",
                  "website": "https://punkfest.fr" },
      "operator": "kerozen", "fit": { "fit": "core", "reason": "festival punk" },
      "edition": { "year": 2027, "start_date": "2027-06-18", "end_date": "2027-06-20",
                   "application_deadline": "2027-01-31" } }
  ]
}
```

**Désigner une fiche** :
- rien : `apply` la rapproche lui-même (le cas normal) ;
- `"loon_id": 680` : c'est cette fiche Loon (sortie de `search match`, ou
  arbitrage « c'est la même ») ;
- `"new": true` : à créer même si Loon a une fiche ressemblante (arbitrage
  « fiche distincte »).

**Champs** (`fields`) : `name`, `email`, `phone`, `website`,
`instagram_handle`, `facebook_url`, `address`, `zip_code`, `city`, `country`,
`language`, `latitude`, `longitude`, `notes`, et selon le type : `capacity`,
`genres` (salle), `genres` (festival), `organization_type` (orga :
`association`, `collective`, `label`, `agency`, `promoter`, `management`,
`other`), `first_name`, `last_name`, `role`, `contact_type` (`booker`,
`programmer`, `manager`, `promoter`, `other`), `tags`, `sources` (contact).
Aussi `contact_form_url` (va dans les notes), `email_kind` et `source_url`
(la page où la valeur a été vue — mets-la toujours). `apply` normalise :
téléphone en `+CC…` (sinon écarté), Instagram sans `@`, Facebook en URL,
pays en nom anglais, langue déduite du pays, code postal ajouté à l'adresse.
Une clé inconnue est ignorée et listée dans `unknown_fields`. `notes` : deux
phrases au plus, sans email ni URL.

**Liens** (une cible = un `ref` du plan, un nom exact, ou un id Loon) :

| Clé | Sur | Effet | Ne remplace jamais |
|---|---|---|---|
| `operator` | salle, festival | l'orga qui exploite la salle / organise le festival | un exploitant / organisateur déjà en place |
| `organizers` | salle | des orgas qui **organisent dans** la salle | — (ajout) |
| `venues` | orga | les salles où l'orga **organise** | — (ajout) |
| `organization` / `organizations` | contact | l'orga de la personne (la première devient principale si elle n'en a pas) | l'orga principale déjà en place |
| `venues` | contact | les salles pour lesquelles elle travaille | — (ajout) |
| `festivals` | contact | le contact du festival | un contact de festival déjà en place |

Un contact sans email, téléphone ni réseau n'est pas créé (`refused`). Une
édition : `year` entre 1990 et 2100, dates `AAAA-MM-JJ` ; sinon elle est sautée
(`editions_skipped`). Une édition existante ne reçoit que ses dates vides.

Une panne (réseau, session, 5xx) arrête `apply` (`interrupted`, code 1) :
relance le même plan, ce qui a été créé est reconnu, pas dupliqué, et une
tentative déjà notée n'est pas notée deux fois.

## Le récap à l'utilisateur

À la fin d'une recherche, en clair, sans JSON :

```
Recherche : salles punk · Rennes, Nantes · run 42 (et 43)
Sources : OSM ok · MusicBrainz ok · VNPF sauté (Pays-Bas seulement) · web 9 recherches
          OSM déjà passé sur Nantes le 12/11 par Camille : sauté
Loon : 14 créées (à vérifier) · 9 complétées · 6 liens · 31 pertinences · 52 tentatives
Pertinence : 8 core · 6 occasional · 4 marginal · 11 out · 2 fermées
À arbitrer : Le Bar'Hic (Rennes) ≈ « Bar Hic » (#412, ville inconnue) — même salle ?
Divergences : L'Ubu — email Loon contact@… / trouvé booking@…
Injoignables : Bar Fantôme (3 sources sans résultat)
Genres écartés : oi! (hors vocabulaire)
Téléphones écartés : Le Galion « 99 31 12 10 » (pas d'indicatif) — à vérifier
Sources bloquées : instagram (Chrome indisponible) — à reprendre
```

**Arbitrages** : présente chaque doute (la fiche trouvée, les candidates Loon,
la raison) ; quand l'utilisateur tranche, réécris l'enregistrement avec
`loon_id` (c'est la même) ou `new: true` (distincte) et relance `apply`.
**Divergences** : Loon a gardé sa valeur ; si l'utilisateur veut la nouvelle,
`loon venues update <id> --data '{"email":"…"}'` après son accord. Deux fiches
Loon en double se fusionnent dans l'app web, pas ici.
