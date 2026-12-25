# Chercher des contacts et des assos

« Trouve les assos qui programment du punk à Nantes », « qui booke au Chat
Noir ? », « trouve des programmateurs pour nos salles core ».

Rappel : `loon …` = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`. Lis
d'abord [search-rules.md](search-rules.md).

En France et en Belgique, la valeur est souvent dans les assos et collectifs
qui organisent dans plusieurs salles, plus que dans les salles elles-mêmes : un
mail à une asso résidente ou à un programmateur répond bien mieux qu'un mail à
`contact@`.

## Deux points de départ

**Des fiches déjà dans Loon** (« qui booke au Chat Noir ? », « les contacts de
nos salles core ») : prends les salles, festivals ou orgas visés (`loon venues
get <id>`, `loon style-fits list --style <style> --fittable_type venue` pour les
`core`), garde celles qui n'ont pas de personne liée, et passe à l'étape 2.

**Une zone et un style** (« les assos punk de Nantes ») : étape 1 d'abord.

## 1. Trouver les structures — un agent par zone

[agents/discover.md](agents/discover.md) avec le type `organization` (plafond
15 WebSearch), avec les orgas et salles déjà connues de la zone (`loon
organizations list --q <ville>`, `loon venues list --q <ville>`). Il cherche les
collectifs, assos, promoteurs, labels qui organisent des concerts du style, et
les salles où ils organisent.

Un run se crée par un `discover` ; pour une recherche d'orgas sans source
ouverte, crée-le toi-même :

```sh
loon search-runs create --data '{"entity_type":"organization","style":"punk","zone_name":"Nantes"}'
```

puis `search match --file candidates.json --style punk`, ta décision de
pertinence pour chaque orga (`core` = organise régulièrement ce style), et
`search apply --run <run_id>`. Une orga se lie aux salles par `venues`
(« organise dans ») et, si elle exploite le lieu, par `operator` sur la salle.

## 2. Trouver les personnes — un agent par fiche

[agents/enrich-contacts.md](agents/enrich-contacts.md), une carte (salle,
festival ou orga) par agent, avec les orgas déjà connues de la zone (nom exact
à réutiliser). Fenêtre de 3 à 4 agents. Chacun rend des `records` : orgas
(avec `fit` et liens) et contacts (avec `organization`, `venues`,
`festivals`). Applique-les avec `search apply --run <run_id> --style <style>`.

Règles qui comptent ici :
- Une personne n'est écrite qu'avec un nom **et** un prénom confirmés par une
  source, et au moins un canal (email, téléphone, réseau). Sans canal, `apply`
  la refuse.
- Jamais de nom déduit d'un email ; jamais d'email deviné.
- Un email générique partagé par deux personnes : deux fiches, c'est permis
  (Loon refusera la seconde si l'email est déjà pris : elle sort dans
  `errors`, rien de grave).
- Les fiches de départ ne sont pas modifiées : on y ajoute des personnes et des
  orgas liées, pas de coordonnées.

## 3. Récap

Orgas créées et liées (« Kerozen Prod — organise dans : Le Chat Noir, L'Ubu »),
personnes créées (nom, rôle, orga), refusées faute de canal, à arbitrer. Ne
propose pas d'écrire à ces personnes dans la foulée : la recherche n'envoie
rien. Si l'utilisateur le demande ensuite, c'est le parcours de
[booking.md](booking.md) (demande, premier mail, `--edit`).
