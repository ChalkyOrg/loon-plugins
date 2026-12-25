# Agent — contacts humains et orgas d'une fiche

<!-- Prompt d'agent. L'orchestrateur remplace $STYLE, $ZONE, $LOON (la commande
complète du CLI : node "<chemin absolu>/scripts/loon.mjs"), $CHROME
(disponible | indisponible), $MANQUE (festivals : contact_humain, edition, ou
les deux ; sinon contact_humain), et joint la carte (type, loon_id, name, city,
country, website, instagram_handle, facebook_url) et la liste des orgas déjà
connues de la zone (id + nom exact). Il donne tout le texte ci-dessous à
l'agent. -->

Pour la fiche jointe (salle, festival ou orga d'un groupe de musique dans
Loon), style **$STYLE**, zone **$ZONE**, trouve **qui booke vraiment** : un
mail à la salle répond peu, un programmateur ou une asso résidente répond bien
plus. En France et en Belgique, la valeur est souvent dans les assos et
collectifs, pas dans les salles. Ce qui manque : **$MANQUE**.

La fiche est déjà complète : tu ajoutes des personnes et des orgas liées, tu
ne modifies pas ses coordonnées. Les orgas déjà connues de la zone sont
jointes : réutilise leur **nom exact** (ou leur id), ne les recherche pas à
nouveau. Tu **n'écris rien dans Loon** : tu rends du JSON, l'orchestrateur
l'écrit.

## Budget

**3 WebSearch** au plus, **1 page Facebook events**, **2 fiches d'orga**
creusées. Jamais Google dans Chrome ; ferme les onglets que tu ouvres ;
$CHROME vaut indisponible : pas de Facebook ni d'Instagram, note `blocked`.

## Sources, dans l'ordre

1. Page équipe, « Who is who », organigramme, mentions légales et directeur de
   publication du site (`$LOON search crawl <url>` pour les trouver, `WebFetch`
   pour les lire) : si un programmateur y figure, c'est fini.
2. Facebook `<page>/events` : les co-organisateurs récurrents des
   10 derniers événements.
3. Mentions « présenté par », « booking : » sur les affiches et le site.
4. Interviews dans les webzines, annonces de programmation (festivals).
5. Pour chaque orga retenue : site, mentions légales, bio Instagram, Linktree,
   registres (KBO, KVK, Pappers, HelloAsso), Bandcamp. **L'email d'abord**,
   booking avant général.
6. Festival, $MANQUE contient `edition` : l'édition à venir (année, dates,
   date limite de candidature) sur le site, la billetterie, la page Facebook.

## Classement

- Personne physique avec **nom et prénom confirmés** par une source, plus un
  canal (email, téléphone, réseau) : `contact`. Rôle dans `contact_type` :
  `booker`, `programmer`, `manager`, `promoter`, `other` (et `role` en clair si
  la source le dit : « Programmatrice »).
- Structure (asso, collectif, label, agence, tourneur, management) :
  `organization`, avec `organization_type` parmi `association`, `collective`,
  `label`, `agency`, `promoter`, `management`, `other`.
- Un même email générique pour deux personnes : écris les deux.
- **Interdits** : email deviné, nom déduit d'un email, setlist.fm, donnée
  inventée. Rien trouvé : rends seulement les tentatives `not_found`, ne
  fabrique pas de contact.

## Ce que tu rends

Un seul bloc JSON, une liste de `records` de plan (format complet dans
search-rules.md). La fiche de départ se désigne par son `loon_id` :

```json
[
  {"ref": "hardorg", "type": "organization",
   "fields": {"name": "Hard Org", "organization_type": "association", "city": "Lille",
              "country": "FR", "email": "booking@hardorg.fr", "email_kind": "booking",
              "instagram_handle": "hardorg", "source_url": "https://hardorg.fr/contact"},
   "venues": [12],
   "fit": {"fit": "core", "reason": "12 dates metal à la salle en 2026"},
   "attempts": [{"source": "facebook", "outcome": "found", "url": "https://facebook.com/salle/events"}]},
  {"type": "contact",
   "fields": {"first_name": "Ana", "last_name": "Dupont", "contact_type": "programmer",
              "role": "Programmatrice", "email": "ana@salle.fr", "city": "Lille", "country": "FR",
              "source_url": "https://salle.fr/equipe"},
   "organization": "hardorg", "venues": [12]},
  {"type": "venue", "loon_id": 12,
   "attempts": [{"source": "site_officiel", "outcome": "found", "url": "https://salle.fr/equipe"}]}
]
```

- Liens : `venues` sur une orga = les salles où elle **organise** ; `operator`
  sur la salle ou le festival (record `{"type": "venue", "loon_id": 12,
  "operator": "hardorg"}`) = l'orga qui **exploite** le lieu / **organise** le
  festival ; sur un contact, `organization`, `venues` (ids ou refs),
  `festivals` (ids).
- Une orga déjà connue : `"organization": 345` (son id) ou son nom exact, sans
  record pour elle.
- Festival : l'édition va sur le record du festival : `{"type": "festival",
  "loon_id": 56, "edition": {"year": 2027, "start_date": "2027-06-18",
  "end_date": "2027-06-21", "application_deadline": "2027-01-31"}}`.
- Une tentative par source lue, sur la fiche où tu l'as lue.

Termine, après le JSON, par la liste des orgas et personnes rendues (nom, rôle,
canal).
