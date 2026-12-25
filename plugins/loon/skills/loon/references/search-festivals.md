# Chercher des festivals

« Trouve des festivals hardcore en Belgique pour 2027 », « des fests stoner
autour de Lyon », « où candidater cet été en metal ? ».

Rappel : `loon …` = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`. Lis
d'abord [search-rules.md](search-rules.md). Même cascade que
[search-venues.md](search-venues.md), avec ces différences.

## 0. Préparer

Comme pour les salles : `whoami`, style dans `loon genres list`, zones, Chrome.
Note l'**année** visée si l'utilisateur en donne une (sinon : la prochaine
édition).

## 1. Découverte sans IA

```sh
loon search discover musicbrainz --zone "Belgique" --style hardcore --type festival --radius 150
loon search discover vnpf --zone "Pays-Bas" --style hardcore --type festival --run <run_id>   # NL seulement
```

OSM ne connaît pas les festivals. Pour un pays ou une région, prends un rayon
large (100 à 200 km). MusicBrainz renvoie un festival par nom, l'année retirée.

## 2. Découverte complémentaire — un agent par zone, toujours

Les annuaires couvrent mal les petits festivals : lance un agent par zone avec
[agents/discover.md](agents/discover.md) (type `festival`, plafond
20 WebSearch), avec la liste des festivals déjà connus (`loon festivals list
--q …` et les candidats). Il rapporte l'organisateur (`operator`) et l'édition
à venir quand il les voit.

## 3. Rapprocher et crawler

```sh
loon search match --file candidates.json --style hardcore
loon search crawl https://fest.example … --style hardcore --country BE
```

Comme pour les salles. Un festival se rapproche par site, réseaux, ou nom
exact (6 caractères ou plus).

## 4. Trancher la pertinence — toi

`core`, `occasional`, `marginal`, `out`, ou `closed` (festival arrêté : pas
d'édition depuis deux ans ou annonce de fin). Pas de série de concerts en salle
présentée comme festival sans site ni organisateur. Premier plan, avec
`edition` quand l'année et les dates sont connues, puis `search apply`.

## 5. Enrichir — fiches pertinentes incomplètes

Cartes = festivals `core` / `occasional`, à soi, incomplets, pas injoignables
(`search match`). [agents/enrich.md](agents/enrich.md), 1 à 2 festivals par
agent. Ce que l'agent cherche en priorité : l'organisateur et son email
(booking avant général), l'édition à venir (année, dates, date limite de
candidature), le formulaire de candidature des groupes (`contact_form_url`).

## 6. Contacts humains et édition à venir

Pour les festivals `core` complets **sans contact lié** (`contact_id` vide) ou
**sans édition à venir** (`loon festival-editions list --festival <id>`), lance
[agents/enrich-contacts.md](agents/enrich-contacts.md), une carte par agent, en
lui disant ce qui manque (`contact_humain`, `edition`, ou les deux).

Si l'agent ne trouve pas l'édition, Loon sait aussi la chercher :
`loon api POST '/groups/{group}/booking_festivals/<id>/editions/discover'` —
c'est une **suggestion** à montrer à l'utilisateur, pas à créer d'office.

## 7. Récap

Comme pour les salles, avec les éditions créées ou complétées
(`editions`) et sautées (`editions_skipped`, année ou date invalide). Les dates
limites de candidature proches méritent une ligne à part : « Deadline du
Ieperfest : 31 janvier ».
