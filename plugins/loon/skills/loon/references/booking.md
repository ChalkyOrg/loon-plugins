# Booking

Rappel : `loon …` = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`. Les règles
de sécurité de SKILL.md s'appliquent à tout ce qui suit.

## Le modèle en deux mots

- **Entités** : `contacts` (personnes), `venues` (salles), `festivals` (et
  leurs `festival-editions`, une par année), `organizations` (assos, tourneurs,
  orgas qui programment). Les `collections` sont des listes de l'utilisateur.
- **Demande** (`requests`) : le suivi d'un démarchage, un fil par cible.
  - `booking_type: "venue_booking"` (salle / orga / contact) :
    draft → contacted → to_follow_up / negotiating → confirmed → played.
  - `booking_type: "festival_application"` (une édition de festival) :
    draft → applied → to_follow_up / shortlisted → accepted → played.
  - Fins : played, cancelled, incompatible, rejected, closed (« classée »).
  - Chaque demande donne ses `allowed_transitions` : n'en propose pas d'autre.
- **Relance** : une demande `contacted` / `applied` a une échéance
  `next_follow_up_at` = dernier mail sortant + `follow_up_after_days` jours
  (s'il n'y a pas eu de réponse). Passée l'échéance, Loon la met en
  `to_follow_up`. Une réponse reçue annule la relance.
- **Un mail envoyé avec `--request <id>`** est rattaché à la demande : il
  compte comme contact (brouillon → contactée / candidature envoyée) et lance
  le compte à rebours de relance. **Sans `--request`, le mail n'est rattaché à
  rien** et la demande ne bouge pas : pour un premier mail, crée d'abord la
  demande.
- **Dates** (`gigs`) : pending → confirmed → played, ou cancelled. Une
  demande gagnée (confirmed / accepted) crée sa date. **Tournées** (`tours`)
  regroupent des dates.

## Chercher

```sh
loon venues list --q "rock"                     # nom, ville… ; --status
loon festivals list --q "jazz"
loon organizations list --q "asso"
loon contacts list --q dupont
loon festival-editions list --festival 7        # années d'un festival (dates, deadline)
loon genres list                                # vocabulaire fermé des genres
```

Autour d'un lieu (rayon en km, 200 par défaut) — salles, orgas, contacts ;
convertis une ville en latitude / longitude toi-même :

```sh
loon api GET '/groups/{group}/booking_venues/nearby' --param latitude=45.76 --param longitude=4.84 --param radius=80
loon api GET '/groups/{group}/booking_organizations/nearby' --param latitude=45.76 --param longitude=4.84
loon api GET '/groups/{group}/booking_contacts/nearby' --param latitude=45.76 --param longitude=4.84
```

Prochaine édition d'un festival inconnue : `loon festival-editions list
--festival <id>` ; s'il n'y a rien, Loon peut chercher (IA + web) :
`loon api POST '/groups/{group}/booking_festivals/<id>/editions/discover'`
(renvoie une suggestion à faire valider par l'utilisateur avant de la créer).

Présente les résultats en tableau court : nom, ville, capacité / dates,
email présent ou non, demande déjà en cours ou non.

Ces commandes lisent ce que **Loon a déjà**. Pour **trouver de nouvelles**
salles, festivals, assos ou personnes (web, sources ouvertes) et les écrire
dans Loon : [search-rules.md](search-rules.md) puis
[search-venues.md](search-venues.md), [search-festivals.md](search-festivals.md)
ou [search-contacts-orgs.md](search-contacts-orgs.md).

## Demandes

```sh
loon requests list --active true                          # en cours
loon requests list --booking_type festival_application --active true
loon requests list --status to_follow_up
loon requests get 42                                      # détail + allowed_transitions
loon requests transition 42 --to negotiating              # changer de statut
loon requests transition 42 --to confirmed --close-siblings   # gagnée : clôt les autres demandes de la même date
```

Avant une transition « finale » (confirmed, accepted, cancelled, rejected,
closed), dis ce que ça va faire et demande confirmation.

Créer une demande (statut brouillon par défaut) :

```sh
loon requests create --data '{"booking_type":"venue_booking","venue_id":5}'
loon requests create --data '{"booking_type":"venue_booking","organization_id":9,"contact_id":42}'
loon requests create --data '{"booking_type":"festival_application","festival_edition_id":70}'
# options : "follow_up_after_days": 10, "notes": "...", "deadline_on": "2027-01-31", "gig_id": 3
```

Une erreur « déjà une demande » → montre la demande existante au lieu d'en
créer une autre.

## Premier mail à une salle / un festival (le parcours type)

1. **Cible** : retrouve la salle (`venues list --q`) ou le festival et son
   édition (`festival-editions list --festival <id>`). Vérifie qu'il y a une
   adresse email (sinon demande-la, ou `--to`).
2. **Demande** : existe-t-elle déjà ? (`requests list` puis filtre sur
   `venue_id` / `festival_edition_id`). Sinon crée-la (brouillon).
3. **Modèle** : choisis par but, cible et langue :
   ```sh
   loon templates list --purpose first_contact --target venue --language fr
   loon templates list --purpose festival_application --target festival --language fr
   ```
   Plusieurs résultats → propose-les (nom + sujet) ; aucun → élargis
   (`--target any`, sans `--language`) puis propose d'en écrire un (voir
   mail-and-templates.md). Langue : celle de la cible (`language` de la salle
   / du festival, ou le pays).
4. **Brouillon** : vérifie les variables sans rien envoyer :
   ```sh
   loon mail compose --venue 5 --template 12 --request 88
   loon mail compose --festival 7 --edition 70 --template "Candidature FR" --request 89
   ```
   `unresolved` non vide → remplis avec `--var nom=valeur` ou demande à
   l'utilisateur.
5. **Envoi** : propose l'aperçu modifiable, **en arrière-plan** :
   ```sh
   loon mail send --venue 5 --template 12 --request 88 --edit
   ```
   Dis : « L'aperçu s'ouvre dans ton navigateur : relis, corrige si besoin et
   clique **Envoyer** — rien ne part avant ton clic. » Quand la commande se
   termine : JSON du message = envoyé ; `{"cancelled": true}` = annulé, rien
   n'est parti ; « No answer from the preview » = 30 min sans clic.
6. Confirme : envoyé à qui, depuis quelle adresse, la demande est passée en
   « contactée » / « candidature envoyée », relance prévue le …

Plusieurs cibles : prépare tout (liste, modèle, un aperçu), demande le go, puis
une commande `--edit` à la fois.

## Relances

« Qui dois-je relancer ? », « quels festivals dois-je relancer ? » :

```sh
loon requests list --active true
```

Garde les demandes en `to_follow_up`, plus celles en `contacted` / `applied`
dont `next_follow_up_at` est passé (pour les festivals :
`booking_type == "festival_application"`). Pour chacune : cible
(`venue_name` / `festival_name` + `festival_year`), dernier envoi
(`last_outbound_at`), `festival_deadline` si proche. Trie par urgence.

Relancer = même parcours que le premier mail avec un modèle
`--purpose follow_up` et `--request <id>` (la demande repasse en contactée et
l'échéance repart).

## Réponses

```sh
loon requests list --active true      # unread_reply: true / last_inbound = réponse à traiter
loon messages list --booking_request_id 42
loon messages list --unlinked true    # mails reçus rattachés à rien
loon messages get 1234                # corps complet (body_text)
```

Résume la réponse, propose la suite (transition, réponse avec un modèle
`--purpose reply`), ne change rien sans accord.

## Dates et tournées

```sh
loon gigs list --from 2027-01-01 --to 2027-06-30
loon gigs get 3
loon gigs update 3 --data '{"status":"confirmed","fee":400,"show_time":"21:00"}'
loon tours list
loon tours get 2
```

Champs utiles d'une date : `date`, `venue_id`, `festival_edition_id`,
`tour_id`, `fee`, `status`, horaires (`get_in_time`, `soundcheck_time`,
`doors_time`, `show_time`, `curfew_time`). Annuler une date ou en supprimer
une : demande toujours d'abord.

## Ce qui reste dans l'app web

Connecter une boîte mail, Instagram / Messenger, le kit presse (EPK), le
Kanban : renvoie l'utilisateur vers https://app.loonapp.fr/booking.
