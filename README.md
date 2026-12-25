# Loon pour Claude

Ce plugin donne à Claude un assistant **Booking** et **Release** pour Loon
(https://loonapp.fr) : trouver des salles et des festivals, écrire et suivre
tes mails de démarchage, savoir qui relancer, gérer tes dates et tournées,
ta base presse et tes campagnes. Claude agit avec **ton propre compte Loon**,
et **rien ne part sans ton clic** : chaque mail s'ouvre d'abord dans ton
navigateur, tu relis, tu cliques sur **Envoyer**.

Il marche dans **Claude Code** : l'onglet **Code** de l'application Claude
(Mac / Windows) ou Claude Code dans un terminal. (Pas encore sur claude.ai dans
le navigateur ni sur téléphone.)

## 1. Installer Node.js (une seule fois)

Le plugin a besoin de Node.js, version 20 ou plus récente.

1. Va sur https://nodejs.org et télécharge la version **LTS** (le gros bouton).
2. Lance l'installateur et accepte les choix par défaut.
3. Redémarre Claude s'il était ouvert.

Pour vérifier : dans un terminal, `node --version` doit afficher `v20…` ou plus.
Si Node manque, le plugin t'affiche un message au démarrage de Claude.

## 2. Installer Claude

- **Application Claude** (le plus simple) : https://claude.ai/download, puis
  connecte-toi et ouvre l'onglet **Code**.
- **Ou Claude Code dans un terminal** : https://claude.com/claude-code (suis
  l'installation indiquée, puis tape `claude`).

## 3. Ajouter le plugin Loon

Dans une conversation Claude Code (application, onglet Code, ou terminal),
tape ces deux lignes, une par une :

```
/plugin marketplace add ChalkyOrg/loon-plugins
/plugin install loon@loon-plugins
```

Dans l'application, tu peux aussi passer par le bouton **+** → **Add plugins**
(Ajouter des plugins), ajouter le catalogue `ChalkyOrg/loon-plugins`, puis
installer **loon**. Pas besoin de compte GitHub.

Redémarre ensuite la conversation (ou Claude) pour que le plugin soit chargé.

## 4. Te connecter à Loon

Écris simplement à Claude :

> connecte-moi à Loon

Une page Loon s'ouvre dans ton navigateur. Connecte-toi si besoin, puis clique
sur **Autoriser**. C'est tout : Claude est connecté à ton compte. Si tu fais
partie de plusieurs groupes, Claude te demande lequel utiliser.

### Si la page ne s'ouvre pas : coller un jeton

1. Ouvre https://app.loonapp.fr/settings/api (**Réglages › Accès API**).
2. Crée un jeton (nom : par exemple « Claude »), copie-le.
3. Dis à Claude « je veux coller un jeton Loon » : il te donne une ligne qui
   commence par `!`, à taper toi-même dans la zone de message. Elle lit le
   jeton dans ton presse-papiers, sans que Claude le voie.

Ne colle jamais ce jeton dans la conversation et ne le partage avec personne :
il donne accès à ton compte.

## 5. Exemples de demandes

- « Quels festivals dois-je relancer ? »
- « Trouve des salles rock de 200 à 500 places autour de Lyon. »
- « Trouve des festivals stoner en France pour cet été, avec les deadlines. »
- « Écris un premier mail à la salle Le Marché Gare avec notre modèle FR. »
- « Où en sont nos demandes de dates pour le printemps ? »
- « Prépare une campagne presse pour notre single, avec les radios rock. »

Claude te montre toujours la liste et un aperçu avant d'envoyer quoi que ce
soit, et attend ton accord.

## Chercher des salles, festivals, assos

Demande simplement :

> trouve des salles punk à Rennes et Nantes

> trouve des festivals hardcore en Belgique pour 2027

> trouve les assos qui programment du metal à Lille, et qui booke au Grand Mix

Claude cherche dans les sources ouvertes (OpenStreetMap, MusicBrainz, VNPF pour
les Pays-Bas), lit les sites des lieux, trie ce qui correspond vraiment à ton
style, puis cherche les emails, les orgas et les programmateurs. Tout ce qu'il
trouve va **directement dans Loon** :

- les nouvelles fiches arrivent avec le statut **« à vérifier »** ;
- une fiche que vous avez déjà n'est que **complétée** (champs vides) : jamais
  renommée, jamais changée de statut, jamais supprimée ; si Claude trouve un
  email différent du vôtre, il te le signale et Loon garde le vôtre ;
- quand il n'est pas sûr qu'une salle trouvée soit la même qu'une des vôtres,
  il n'écrit rien et te pose la question à la fin.

Ce que la recherche apprend (quelle salle programme quel style, quelles sources
ont déjà été lues, quelles zones ont été couvertes) est gardé dans Loon et
**partagé avec tout ton groupe** : si un membre a déjà cherché des salles punk
à Rennes ces 90 derniers jours, Claude ne refait pas le même travail (dis
« force » pour relancer quand même).

Une recherche **n'envoie aucun mail**. Pour Instagram et Facebook, Claude lit
mieux les pages si l'extension **Claude in Chrome** est connectée ; sans elle,
la recherche marche quand même et note ce qui reste à lire.

## Mettre à jour

Tape dans Claude Code :

```
/plugin marketplace update loon-plugins
```

puis redémarre Claude. Pour ne plus y penser, active la mise à jour
automatique du catalogue `loon-plugins` dans `/plugin` › **Marketplaces**.

## Désinstaller, se déconnecter

- Déconnecter Claude de Loon : dis « déconnecte-moi de Loon », ou révoque le
  jeton « loon-cli … » dans **Réglages › Accès API** sur
  https://app.loonapp.fr/settings/api.
- Désinstaller le plugin : `/plugin uninstall loon@loon-plugins`.

## Confidentialité

Le plugin parle directement à Loon depuis ton ordinateur, avec ton jeton
(gardé dans `~/.config/loon/config.json`, lisible par toi seul). Il n'y a ni
mot de passe ni secret dans le plugin.
