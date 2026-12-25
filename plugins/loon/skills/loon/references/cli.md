# Référence des commandes `loon`

Généré par `scripts/build-loon-plugin.sh` depuis l'aide du CLI — ne pas modifier à la main.
Lancer toujours comme `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …` (voir SKILL.md).

## loon --help

```text
loon — Loon from the command line (Booking & Release)

Usage: loon [--env prod|local] [--group <id>] <command> [options]

Session
  login --web                                    Sign in through the browser (Autoriser in Loon)
  login [--email <e>] [--token <loon_pat_…>]   Sign in with a password, or paste a token
  logout                                         Forget (and revoke) this env's token
  whoami                                         The signed-in user
  groups list | groups use <id>                  Your groups / the default group

Resources (list | get <id> | create | update <id> | delete <id> --yes)
  contacts             Booking contacts
  organizations        Booking organizations
  venues               Booking venues
  festivals            Booking festivals
  festival-editions    Editions of a festival (needs --festival <id>)
  gigs                 Gigs (dates)
  requests             Booking requests (also: transition)
  tours                Tours
  messages             Booking messages (mails, DMs)
  collections          Booking collections
  templates            Email templates (also: preview)
  signatures           Email signatures (also: preview, default)
  mailboxes            Sender mailboxes and aliases
  genres               The closed vocabulary of booking genres
  style-fits           How records fit a style (also: put)
  research-attempts    Sources read on records, and their outcome
  search-runs          Log of searches (zone × style × type)
  press-outlets        Press outlets
  press-contacts       Press contacts
  press-collections    Press contact collections
  campaigns            Release email campaigns (also: preview, send, test-send, schedule)
  campaign-recipients  Recipients of a campaign (needs --campaign <id>)

Actions
  requests transition <id> --to <status> [--close-siblings]
  campaigns send <id> --yes | test-send <id> --yes | schedule <id> --at <ISO time> --yes
  campaigns preview <id> [--index <n>] [--open]
  templates preview <id|name> [--contact|--festival|--venue|--organization <id>] [--open]
  templates preview <id|name> --edit    Edit it in the browser, Valider saves it
  signatures preview <id|name> [--open | --edit] | signatures default [<id|name>|none]

Mail (booking)
  mail compose --contact|--festival|--venue|--organization <id> --template <id|name> [--open | --edit]
  mail send … --yes                     Composes the same mail, then sends it
  mail send … --edit                    Edit it in the browser; its Envoyer button sends it

--edit serves the page on 127.0.0.1 and waits (up to 30 min) for Valider,
Annuler or Ouvrir dans Loon in the browser.

Search (venues, festivals, organizations, contacts — see `loon search --help`)
  search geocode <zone>                 The zone as Nominatim places it
  search discover <osm|musicbrainz|vnpf> --zone <z> --style <genre> [--type venue|festival]
  search crawl <url>... [--style <genre>]   Emails, phone, address, socials of sites
  search match --file <f>               new | match | arbitrate against the group's records
  search apply --file <plan.json>       Writes a plan into Loon, prints the recap

Raw API
  api <METHOD> <path> [--data <json> | --file <f>] [--param k=v]...
      path is relative to /api/v1; {group} expands to the current group

Global options
  --env <prod|local>   Environment (default prod, or $LOON_ENV)
  --group <id>         Group for this command (default: `loon groups use`)
  -h, --help           Help (also per command: loon contacts --help)

Output is JSON on stdout; errors go to stderr with exit code 1.
```

## loon login --help

```text
loon login --web
loon login [--email <email>] [--token <loon_pat_…>]

--web opens Loon in the browser (Réglages › Accès API › Autoriser): once you
click Autoriser there, a token "loon-cli <hostname>" is created with your web
session and handed back to the CLI on 127.0.0.1. Refuser, or no answer within
10 minutes, exits 1 with nothing saved. The command waits for the browser: from
an agent, run it in the background.

--token - reads the token from stdin (keeps it out of the command line).

Without --token or --web, asks for your email and password and creates a token named
"loon-cli <hostname>". Leave the email empty to paste a token instead (Google /
Apple accounts: create one in Settings › API access). Tokens are stored per env
in ~/.config/loon/config.json (mode 600).
```

## loon mail --help

```text
loon mail compose <target> --template <id|name> [options]
loon mail send    <target> --template <id|name> [options] --yes

Builds a booking email exactly as the web composer prefills it: the template's
{{variables}} filled for the target, your default signature appended, sent
from the group's default mailbox. `compose` prints it (JSON: from, to,
subject, body_html, body_text, unresolved); `send` refuses while a {{variable}}
is unresolved, prints the mail and exits 1 without --yes.

Target (exactly one)
  --contact <id> | --festival <id> [--edition <id>] | --venue <id> | --organization <id>

Options
  --template <id|name>       Template (exact name, case-insensitive)
  --mailbox <id|email>       Sender mailbox / alias (default: the group's default)
  --signature <id|name|none> Signature (default: your preference, see `loon signatures default`)
  --to <address>             Recipient address (default: the target's email)
  --subject <s>              Replaces the template's subject (variables allowed)
  --html-file <f.html>       Replaces the template's HTML body (variables allowed)
  --var k=v                  Sets / overrides a variable (repeatable)
  --request <id>             Links the message to a booking request
  --open                     Writes an HTML preview and opens it in the browser
  --edit                     Opens the mail in an editable page served on 127.0.0.1 and
                             waits (up to 30 min): compose prints your version after
                             Valider; send sends it when you click Envoyer (no --yes
                             needed); Annuler exits 1 with nothing sent; Ouvrir dans Loon
                             (contact targets) hands it over as a draft of the web composer
  --yes                      (send) Really send
```

## loon api --help

```text
loon api <METHOD> <path> [--data '<json>' | --file <f.json|->] [--param k=v]...

Calls any endpoint. <path> is relative to /api/v1 (a leading /v1 is accepted);
{group} expands to the current group. Example:
  loon api POST '/groups/{group}/booking_requests/42/transition' --data '{"status":"confirmed"}'
```

## loon groups --help

```text
loon groups list
loon groups use <id>

Lists your groups / sets the default group of this env.
```

## loon search --help

```text
loon search geocode <zone> [--radius <km>]
loon search discover <osm|musicbrainz|vnpf> --zone <zone> --style <genre> [--type venue|festival]
                     [--radius <km>] [--run <id>] [--force]
loon search crawl <url>... [--style <genre>] [--country <CC>] [--city <city>]
loon search match --file <candidates.json|-> [--style <genre>]
loon search apply --file <plan.json|-> [--run <id>] [--style <genre>]

The helpers of a venue / festival / organization / contact search; the search
memory lives in Loon (resources style-fits, research-attempts, search-runs).

geocode   The zone as Nominatim places it (centre, box, local names).
discover  Candidates of one source around the zone (OSM: venues; MusicBrainz:
          venues or festivals; VNPF: Dutch venues or festivals). The search is
          logged in a search run (--run <id> adds to it, else a new one is
          created: its id is in the output). A source already run "ok" on the
          same zone, style and type by anyone of the group within 90 days is
          skipped (status "skipped", covered_by) unless --force. A source that
          does not answer is "blocked", never an error. Default radius 12 km.
crawl     Reads each site (home + up to 5 contact / agenda pages) and prints
          ranked emails, phone (+CC), address (checked against --city and
          --country), socials, capacity, contact form, agenda titles and the
          style's keyword counts. Never writes anything.
match     Decides for each candidate (an array, or { candidates | records })
          against the group's records: new | match | arbitrate (with the
          candidates and the reason), plus for a match: read_only, fit for
          --style, missing fields, attempts and the next source to read,
          unreachable (3 distinct not_found sources).
apply     Writes a plan into Loon (see references/search-rules.md of the
          plugin): creates new records (status to_verify, organizations
          active), only fills the empty fields of existing ones, never their
          name / status / coordinates, never a shared or public record; links,
          festival editions, style fits, research attempts; closes the run
          (--run, or the plan's run_id) with its stats. Prints the recap.
          Doubtful matches are never written: they come back in to_arbitrate.
          A record new to Loon judged out or closed is not created.
```

## loon contacts --help

```text
loon contacts — Booking contacts

Usage:
  loon contacts list [--q <v>] [--status <v>] [--param k=v]...
  loon contacts get <id>
  loon contacts create --data '<json>' | --file <f.json|->
  loon contacts update <id> --data '<json>' | --file <f.json|->
  loon contacts delete <id> --yes

API: /v1/groups/{group}/booking_contacts
```

## loon organizations --help

```text
loon organizations — Booking organizations

Usage:
  loon organizations list [--q <v>] [--status <v>] [--param k=v]...
  loon organizations get <id>
  loon organizations create --data '<json>' | --file <f.json|->
  loon organizations update <id> --data '<json>' | --file <f.json|->
  loon organizations delete <id> --yes

API: /v1/groups/{group}/booking_organizations
```

## loon venues --help

```text
loon venues — Booking venues

Usage:
  loon venues list [--q <v>] [--status <v>] [--param k=v]...
  loon venues get <id>
  loon venues create --data '<json>' | --file <f.json|->
  loon venues update <id> --data '<json>' | --file <f.json|->
  loon venues delete <id> --yes

API: /v1/groups/{group}/booking_venues
```

## loon festivals --help

```text
loon festivals — Booking festivals

Usage:
  loon festivals list [--q <v>] [--status <v>] [--param k=v]...
  loon festivals get <id>
  loon festivals create --data '<json>' | --file <f.json|->
  loon festivals update <id> --data '<json>' | --file <f.json|->
  loon festivals delete <id> --yes

API: /v1/groups/{group}/booking_festivals
```

## loon festival-editions --help

```text
loon festival-editions — Editions of a festival (needs --festival <id>)

Usage:
  loon festival-editions list --festival <id> [--param k=v]...
  loon festival-editions get <id> --festival <id>
  loon festival-editions create --festival <id> --data '<json>' | --file <f.json|->
  loon festival-editions update <id> --festival <id> --data '<json>' | --file <f.json|->
  loon festival-editions delete <id> --festival <id> --yes

API: /v1/groups/{group}/booking_festivals/{festival}/editions
```

## loon gigs --help

```text
loon gigs — Gigs (dates)

Usage:
  loon gigs list [--from <v>] [--to <v>] [--param k=v]...
  loon gigs get <id>
  loon gigs create --data '<json>' | --file <f.json|->
  loon gigs update <id> --data '<json>' | --file <f.json|->
  loon gigs delete <id> --yes

API: /v1/groups/{group}/booking_gigs
```

## loon requests --help

```text
loon requests — Booking requests (also: transition)

Usage:
  loon requests list [--status <v>] [--booking_type <v>] [--festival_edition_id <v>] [--active <v>] [--archived <v>] [--param k=v]...
  loon requests get <id>
  loon requests create --data '<json>' | --file <f.json|->
  loon requests update <id> --data '<json>' | --file <f.json|->
  loon requests delete <id> --yes
  loon requests transition <id> --to <status> [--close-siblings]

API: /v1/groups/{group}/booking_requests
```

## loon tours --help

```text
loon tours — Tours

Usage:
  loon tours list [--param k=v]...
  loon tours get <id>
  loon tours create --data '<json>' | --file <f.json|->
  loon tours update <id> --data '<json>' | --file <f.json|->
  loon tours delete <id> --yes

API: /v1/groups/{group}/booking_tours
```

## loon messages --help

```text
loon messages — Booking messages (mails, DMs)

Usage:
  loon messages list [--mailbox_id <v>] [--contact_id <v>] [--festival_id <v>] [--venue_id <v>] [--organization_id <v>] [--booking_request_id <v>] [--unlinked <v>] [--archived <v>] [--param k=v]...
  loon messages get <id>
  loon messages create --data '<json>' | --file <f.json|->
  loon messages update <id> --data '<json>' | --file <f.json|->
  loon messages delete <id> --yes

API: /v1/groups/{group}/booking_messages
```

## loon collections --help

```text
loon collections — Booking collections

Usage:
  loon collections list [--entity_type <v>] [--param k=v]...
  loon collections create --data '<json>' | --file <f.json|->
  loon collections update <id> --data '<json>' | --file <f.json|->
  loon collections delete <id> --yes

API: /v1/groups/{group}/booking_collections
```

## loon templates --help

```text
loon templates — Email templates (also: preview)

Usage:
  loon templates list [--purpose <v>] [--target <v>] [--language <v>] [--param k=v]...
  loon templates get <id>
  loon templates create --data '<json>' | --file <f.json|->
  loon templates update <id> --data '<json>' | --file <f.json|->
  loon templates delete <id> --yes
  loon templates create --name <n> [--subject <s>] [--html-file <f.html>] [--purpose <p>] [--target <t>] [--language <l>]
  loon templates update <id> [--name <n>] [--subject <s>] [--html-file <f.html>] [--purpose <p>] [--target <t>] [--language <l>]
      (or --data / --file as for any resource; the plain body is derived server-side)
  loon templates preview <id|name> [--contact|--festival [--edition <id>]|--venue|--organization <id>]
                        [--signature <id|name|none>] [--var k=v]... [--open]
  loon templates preview <id|name> [--signature <id|name|none>] --edit
      (edit the subject and body in the browser; Valider saves them to the template)

  purpose: first_contact, follow_up, festival_application, reply, press, other
  target:  contact, festival, venue, organization, any
  language: a code such as fr, en (empty string clears a field)

API: /v1/groups/{group}/email_templates
```

## loon signatures --help

```text
loon signatures — Email signatures (also: preview, default)

Usage:
  loon signatures list [--param k=v]...
  loon signatures get <id>
  loon signatures create --data '<json>' | --file <f.json|->
  loon signatures update <id> --data '<json>' | --file <f.json|->
  loon signatures delete <id> --yes
  loon signatures preview <id|name> [--open]
  loon signatures preview <id|name> --edit   (edit it in the browser; Valider saves it)
  loon signatures default                 (your default signature in this group)
  loon signatures default <id|name|none>  (sets / clears it)

API: /v1/groups/{group}/signatures
```

## loon mailboxes --help

```text
loon mailboxes — Sender mailboxes and aliases

Usage:
  loon mailboxes list [--param k=v]...
  loon mailboxes get <id>
  loon mailboxes update <id> --data '<json>' | --file <f.json|->

API: /v1/groups/{group}/mailboxes
```

## loon genres --help

```text
loon genres — The closed vocabulary of booking genres

Usage:
  loon genres list [--param k=v]...

API: /v1/booking_genres
```

## loon style-fits --help

```text
loon style-fits — How records fit a style (also: put)

Usage:
  loon style-fits list [--style <v>] [--fittable_type <v>] [--param k=v]...
  loon style-fits put --data '{"fits":[{"fittable_type":"venue","fittable_id":12,"style":"punk","fit":"core","reason":"…"}]}'
      (batch upsert, one fit per record and style; fit: core occasional marginal out closed unknown)
  list: --param fittable_ids[]=12 (repeatable) to read given records

API: /v1/groups/{group}/booking_style_fits
```

## loon research-attempts --help

```text
loon research-attempts — Sources read on records, and their outcome

Usage:
  loon research-attempts list [--researchable_type <v>] [--researchable_id <v>] [--source <v>] [--outcome <v>] [--param k=v]...
  loon research-attempts create --data '<json>' | --file <f.json|->
  loon research-attempts create --data '{"attempts":[{"researchable_type":"venue","researchable_id":12,"source":"site_officiel","outcome":"not_found"}]}'
      (batch; outcome: found not_found blocked)
  list: --param researchable_ids[]=12 (repeatable, with --researchable_type); --param limit=1000 (default 500)

API: /v1/groups/{group}/booking_research_attempts
```

## loon search-runs --help

```text
loon search-runs — Log of searches (zone × style × type)

Usage:
  loon search-runs list [--zone_name <v>] [--style <v>] [--entity_type <v>] [--since <v>] [--param k=v]...
  loon search-runs get <id>
  loon search-runs create --data '<json>' | --file <f.json|->
  loon search-runs update <id> --data '<json>' | --file <f.json|->
  update: only sources / stats (merged into the stored ones) and finished_at

API: /v1/groups/{group}/booking_search_runs
```

## loon press-outlets --help

```text
loon press-outlets — Press outlets

Usage:
  loon press-outlets list [--q <v>] [--status <v>] [--limit <v>] [--param k=v]...
  loon press-outlets get <id>
  loon press-outlets create --data '<json>' | --file <f.json|->
  loon press-outlets update <id> --data '<json>' | --file <f.json|->
  loon press-outlets delete <id> --yes

API: /v1/groups/{group}/press_outlets
```

## loon press-contacts --help

```text
loon press-contacts — Press contacts

Usage:
  loon press-contacts list [--q <v>] [--status <v>] [--limit <v>] [--param k=v]...
  loon press-contacts get <id>
  loon press-contacts create --data '<json>' | --file <f.json|->
  loon press-contacts update <id> --data '<json>' | --file <f.json|->
  loon press-contacts delete <id> --yes

API: /v1/groups/{group}/press_contacts
```

## loon press-collections --help

```text
loon press-collections — Press contact collections

Usage:
  loon press-collections list [--param k=v]...
  loon press-collections create --data '<json>' | --file <f.json|->
  loon press-collections update <id> --data '<json>' | --file <f.json|->
  loon press-collections delete <id> --yes

API: /v1/groups/{group}/press_contact_collections
```

## loon campaigns --help

```text
loon campaigns — Release email campaigns (also: preview, send, test-send, schedule)

Usage:
  loon campaigns list [--param k=v]...
  loon campaigns get <id>
  loon campaigns create --data '<json>' | --file <f.json|->
  loon campaigns update <id> --data '<json>' | --file <f.json|->
  loon campaigns delete <id> --yes
  loon campaigns preview <id> [--index <n>] [--open]   (the email of recipient n, default 0)
  loon campaigns send <id> --yes
  loon campaigns test-send <id> --yes      (sends a test to your own address)
  loon campaigns schedule <id> --at <ISO time> --yes

API: /v1/groups/{group}/release_campaigns
```

## loon campaign-recipients --help

```text
loon campaign-recipients — Recipients of a campaign (needs --campaign <id>)

Usage:
  loon campaign-recipients list --campaign <id> [--param k=v]...
  loon campaign-recipients create --campaign <id> --data '<json>' | --file <f.json|->
  loon campaign-recipients update <id> --campaign <id> --data '<json>' | --file <f.json|->
  loon campaign-recipients delete <id> --campaign <id> --yes

API: /v1/groups/{group}/release_campaigns/{campaign}/recipients
```
