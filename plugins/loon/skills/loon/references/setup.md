# Connexion et réglages

Rappel : `loon …` ci-dessous = `node "${CLAUDE_SKILL_DIR}/scripts/loon.mjs" …`
(chemin du skill, voir SKILL.md).

## 1. Vérifier l'état

```sh
loon whoami
```

- JSON avec `user` → connecté. `group_id` donne le groupe par défaut (ou `null`).
- `Not logged in (env prod) — run loon login` ou
  `Token invalid or revoked — run loon login` → étape 2.
- `node: command not found` / erreur de syntaxe au lancement → Node.js manque
  ou est trop ancien (il faut la version 20 ou plus) : dis à l'utilisateur
  d'installer la version **LTS** depuis https://nodejs.org puis de redémarrer
  Claude. Vérifie avec `node --version`.

## 2. Se connecter (« connecte-moi à Loon »)

**Toujours en arrière-plan** (`run_in_background`), parce que la commande
attend le navigateur. Lis sa sortie **tout de suite** après l'avoir lancée
(elle imprime l'URL de connexion sur stderr), puis **de nouveau quand elle se
termine** (le résultat) :

```sh
loon login --web
```

Dis à l'utilisateur, avant ou pendant :
> Une page Loon va s'ouvrir dans ton navigateur. Connecte-toi si besoin, puis
> clique sur **Autoriser**. Je t'attends ici (10 minutes maximum).

Si le navigateur ne s'ouvre pas, donne à l'utilisateur l'URL lue dans cette
première sortie, pour qu'il l'ouvre lui-même.

Résultats :
- Code 0, JSON avec `user`, `groups`, `group_id` → connecté. Un nouveau jeton
  « loon-cli <nom de l'ordi> » existe dans Réglages › Accès API.
- `Sign-in refused in the browser` → il a cliqué Refuser : rien n'est créé.
  Demande s'il veut réessayer.
- `No answer from the browser` → 10 minutes sans clic : relance si besoin.

### Secours : coller un jeton

Si la connexion par le navigateur est impossible (navigateur sur une autre
machine, pare-feu…) :
**Tu ne demandes jamais le jeton et tu ne le vois jamais** : c'est
l'utilisateur qui lance la commande lui-même, le jeton passe par son
presse-papiers.
1. L'utilisateur ouvre https://app.loonapp.fr/settings/api (Réglages › Accès
   API), crée un jeton (nom : par ex. « Claude »), le copie.
2. Donne-lui la ligne à taper **lui-même** dans la zone de message de Claude
   Code (le `!` en tête la lance dans son terminal), avec le vrai chemin du CLI
   à la place de `<chemin>` (celui que tu utilises pour lancer `loon`) :
   - macOS : `! pbpaste | node "<chemin>/scripts/loon.mjs" login --token -`
   - Windows : `! powershell -c Get-Clipboard | node "<chemin>/scripts/loon.mjs" login --token -`
3. Ensuite, vérifie avec `loon whoami`.
Si l'utilisateur colle quand même un jeton dans la conversation, ne le répète
pas, ne l'utilise pas : conseille-lui de le révoquer (Réglages › Accès API) et
d'en créer un autre avec la méthode ci-dessus.

(`loon login` sans option demande email + mot de passe dans un terminal
interactif : ne l'utilise pas depuis Claude.)

## 3. Choisir le groupe

Après la connexion, si `group_id` est `null` et qu'il y a plusieurs groupes :

```sh
loon groups list            # id + nom de chaque groupe
loon groups use <id>        # groupe par défaut pour les commandes suivantes
```

Demande à l'utilisateur lequel utiliser (« Tu veux travailler pour quel
groupe : Les Hérons ou Side project ? »). Pour une seule commande dans un
autre groupe : `--group <id>`.

## 4. Se déconnecter

```sh
loon logout                 # révoque le jeton créé par le CLI et l'oublie
```

L'utilisateur peut aussi révoquer n'importe quel jeton dans Réglages › Accès
API (le CLI demandera alors de se reconnecter).

## Environnements

Par défaut tout va en production (`https://app.loonapp.fr`). `--env local`
n'est utile qu'aux développeurs de Loon.
