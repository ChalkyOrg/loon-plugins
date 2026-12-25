# Mails, modèles, signatures, boîtes d'envoi

Rappel : `loon …` = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`.

## Comment un mail est composé

`mail compose` / `mail send` construisent le mail comme le compositeur web :
le modèle, ses `{{variables}}` remplies pour la cible, la signature par défaut
de l'utilisateur ajoutée, envoyé depuis la boîte par défaut du groupe.

Cible (une seule) : `--contact <id>` | `--festival <id> [--edition <id>]` |
`--venue <id>` | `--organization <id>`.

Options : `--template <id|nom>` (obligatoire, nom exact), `--mailbox <id|email>`,
`--signature <id|nom|none>`, `--to <adresse>`, `--subject <s>`,
`--html-file <f.html>`, `--var nom=valeur` (répétable), `--request <id>`,
`--open` (aperçu statique), `--edit` (aperçu modifiable).

- `mail compose` : imprime le mail (from, to, subject, body_html, body_text,
  `unresolved`), n'envoie rien.
- `mail send … --edit` : **la façon d'envoyer**. Page modifiable sur
  127.0.0.1, bouton **Envoyer** = confirmation. En arrière-plan.
- `mail send … --yes` : envoi direct, **seulement** après un « oui, envoie »
  écrit de l'utilisateur pour ce mail précis.
- `send` refuse tant qu'une `{{variable}}` n'est pas résolue. Le même mail
  renvoyé deux fois n'est envoyé qu'une fois (clé d'idempotence).

## Variables

Les mêmes noms que dans l'app web :

- toujours : `{{band_name}}` (le groupe), `{{epk_url}}` (lien du kit presse
  publié, vide sinon), `{{recipient_name}}` ;
- contact : `contact_name`, `contact_first_name`, `contact_last_name`,
  `contact_role`, `contact_email` ;
- salle : `venue_name`, `venue_city`, `venue_country`, `venue_capacity` ;
- festival : `festival_name`, `festival_city`, `festival_country`, et avec
  `--edition` : `festival_year`, `festival_dates`, `festival_deadline` ;
- orga : `organization_name`, `organization_city`, `organization_country`,
  `organization_type`.

Les variables d'un autre type de cible restent non résolues. `mail compose` liste celles qui restent dans `unresolved` : remplis-les avec
`--var nom=valeur`, ou fais choisir l'utilisateur. Ne devine pas une valeur
factuelle (date, cachet, lien).

## Modèles

Chaque modèle a un **but** (`purpose`: first_contact, follow_up,
festival_application, reply, press, other), une **cible** (`target`: contact,
festival, venue, organization, any) et une **langue** (`language`: fr, en…),
tous facultatifs.

```sh
loon templates list --purpose first_contact --target venue --language fr
loon templates get 12
loon templates preview 12 --venue 5 --open        # rendu pour une cible
loon templates preview 12 --edit                  # modifier dans le navigateur (Valider enregistre) — arrière-plan
loon templates create --name "Premier contact salle FR" --subject 'Concert {{band_name}} — {{venue_name}}' \
  --html-file modele.html --purpose first_contact --target venue --language fr
loon templates update 12 --subject 'Nouveau sujet' --language fr
```

Écrire un modèle pour l'utilisateur : rédige le HTML (paragraphes `<p>`, pas
de signature dedans — elle est ajoutée à l'envoi), écris-le dans un fichier
temporaire, `templates create`, puis `templates preview <id> --open` pour
qu'il le voie. Modifier un modèle existant : annonce-le d'abord ; supprimer :
demande (`delete … --yes`).

## Signatures

```sh
loon signatures list
loon signatures default              # la signature par défaut de l'utilisateur
loon signatures default 2            # la changer (none = aucune)
loon signatures preview 1 --open
loon signatures preview 1 --edit     # modifier dans le navigateur — arrière-plan
```

## Boîtes d'envoi

```sh
loon mailboxes list    # id, email_address, channel_type, is_default, status
```

Seules les boîtes email `connected` peuvent envoyer. « No default email
mailbox » → demande de quelle adresse envoyer (`--mailbox`), ou renvoie vers
l'app web pour connecter une boîte (Booking › Messagerie).

## Pages `--edit` (navigateur)

- **Valider** / **Envoyer** : le CLI continue avec la version modifiée.
- **Annuler** : `{"cancelled": true}`, code 1, rien n'est écrit ni envoyé.
- **Ouvrir dans Loon** : modèles et signatures ouvrent leur éditeur web ; un
  mail à un **contact** devient un brouillon du compositeur web
  (`handed_off`). Pas de lien pour salle / festival / orga.
- Sans clic en 30 minutes : code 1, rien n'est fait.
