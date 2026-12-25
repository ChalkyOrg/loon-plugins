# Release — base presse et campagnes

Rappel : `loon …` = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`. Les règles
de sécurité de SKILL.md s'appliquent : **aucun envoi, envoi test ou
programmation sans le go explicite de l'utilisateur**, et `--yes` seulement
après ce go.

## Base presse

```sh
loon press-outlets list --q "radio"                 # médias (--status, --limit)
loon press-contacts list --q "rock"                 # journalistes, programmateurs radio…
loon press-contacts get 31
loon press-contacts create --data '{"name":"Ana Martin","email":"ana@media.fr","outlet_id":4,"language":"fr","tags":["rock"]}'
loon press-contacts update 31 --data '{"notes":"Préfère les liens d’écoute privés"}'
loon press-collections list                         # listes de contacts presse
loon api POST '/groups/{group}/press_contact_collections/<id>/add_contacts' --data '{"contact_ids":[31,32]}'
```

Champs d'un contact presse : `name`, `first_name`, `last_name`, `email`,
`phone`, `role`, `outlet_id` / `outlet_name`, `media_type`, `status`,
`language`, `country`, `tags`, `notes`. Avant d'en créer un, cherche s'il
existe déjà (`--q` sur l'email ou le nom).

## Campagne : construire → aperçu → test → envoi

1. **Créer** (brouillon) :
   ```sh
   loon campaigns create --data '{"name":"Single mars 2027","subject":"{{band_name}} — nouveau single","body_html":"<p>Bonjour {{first_name}},</p>…","mailbox_id":2,"signature_id":1}'
   ```
   Champs : `name`, `subject`, `body_html`, `body_text`, `sender_name`,
   `project_id` (l'album / single dans Loon), `mailbox_id`, `signature_id`,
   `variable_fallbacks` (valeur par défaut d'une variable : `{"first_name":"à toi"}`).
   Rédige le texte avec l'utilisateur ; montre-le avant de l'enregistrer.
   Variables d'une campagne (remplies par destinataire à l'envoi) :
   `first_name`, `last_name`, `contact_name`, `outlet_name`, `media_type`,
   `release_title`, `band_name`, `group_name`, `release_date` — aucune autre
   (une variable inconnue fait échouer l'envoi à ce destinataire).
2. **Destinataires** :
   ```sh
   loon campaign-recipients create --campaign 7 --data '{"press_contact_ids":[31,32,40]}'
   loon campaign-recipients list --campaign 7
   loon campaign-recipients delete 55 --campaign 7 --yes   # après accord
   ```
   Les contacts sans email ou déjà présents sont ignorés (`skipped`).
3. **Aperçu** (libre, rien ne part) :
   ```sh
   loon campaigns preview 7 --index 0 --open     # comme le reçoit le destinataire n° 0
   ```
4. **Envoi test** (à la propre adresse de l'utilisateur) — demande d'abord :
   « Je t'envoie un test à ton adresse ? » puis
   ```sh
   loon campaigns test-send 7 --yes
   ```
5. **Envoi** ou **programmation** — uniquement après un « oui, envoie » écrit,
   une fois que l'utilisateur a vu : le nombre de destinataires, le sujet, un
   aperçu, l'adresse d'envoi.
   ```sh
   loon campaigns send 7 --yes
   loon campaigns schedule 7 --at 2027-03-10T09:00:00+01:00 --yes
   ```
   Annuler une programmation : `loon api POST '/groups/{group}/release_campaigns/7/unschedule'`
   (demande d'abord).

## Suivi

```sh
loon campaigns get 7                         # statut, compteurs
loon campaign-recipients list --campaign 7   # par destinataire : status, ouvertures, réponses
loon campaign-recipients update 55 --campaign 7 --data '{"outcome":"interested","coverage_note":"Passage radio le 12/03"}'
```

`outcome` : pending, interested, published, declined, no_response.

Champs de suivi d'un destinataire : `outcome`, `quote_fr`, `quote_en`,
`published_url`, `coverage_note`, `needs_action`, `needs_action_note`.

## Ce qui reste dans l'app web

L'éditeur visuel de campagne et les statistiques détaillées :
https://app.loonapp.fr/release/campaigns/<id> (le lien « Ouvrir dans Loon »
de l'aperçu y mène).
