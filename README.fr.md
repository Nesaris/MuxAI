# MuxAI

Interface web auto-hébergée pour parler à tes IA depuis un navigateur : **Claude Code**, **Codex**, **Ollama** et toute **API compatible OpenAI** (Grok, OpenRouter, Mistral, LM Studio…).

Le serveur tourne en continu chez toi ou sur un VPS. Une réponse lancée continue côté serveur même si tu fermes l'onglet.

- **Zéro dépendance** : Node.js ≥ 20, un `server.js`, un `public/index.html`, un `agent/muxai-agent.js`.
- **Choix du modèle en cascade** : connecteur → famille (Fable, Opus, Sonnet, Haiku…) → version. Seuls les connecteurs configurés apparaissent.
- **Appareils** : un petit agent à lancer sur un autre poste (macOS, Linux, Windows) pour que MuxAI y pilote Claude Code ou Codex, avec ses fichiers et ses outils.
- **Outils MCP** : définis une fois (Blender, fichiers…), activés par connecteur.
- **Atelier média** : un skill intégré (à cocher dans le menu des skills d'une conversation) pour le montage vidéo, la 3D et les images, entièrement en ligne de commande, sans jamais regarder l'écran : ffmpeg pour couper, assembler, sous-titrer et mettre de la musique, Blender en arrière-plan piloté en Python, ImageMagick et Inkscape pour les images. L'IA vérifie ce qui est installé et demande avant d'installer quoi que ce soit, contrôle son travail (mesures, planches d'images, petits rendus) et renvoie le résultat. Vidéos, sons et fichiers 3D jusqu'à 50 Mo dans les deux sens, lus directement dans la conversation.
- **Agents** : des profils avec leurs consignes, et éventuellement un modèle attitré.
- **Projets** : instructions, contexte et dossier de travail communs à un groupe de conversations.
- **Multi-comptes** : le premier compte créé est administrateur.
- **Historique** : recherche plein texte ; clic droit sur une conversation (ou bouton « … ») pour renommer, déplacer vers un projet, archiver, exporter en Markdown ou supprimer.
- **Réponses mises en forme** : Markdown complet (listes imbriquées, cases à cocher, tableaux, blocs de code avec bouton « Copier ») et formules mathématiques dessinées par le navigateur (MathML), sans bibliothèque.

## Lancer

```bash
git clone https://github.com/Nesaris/MuxAI.git && cd MuxAI && node server.js
```

Ouvre http://127.0.0.1:8787, crée le compte administrateur, puis ajoute un connecteur.

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8787` | Port d'écoute |
| `HOST` | `127.0.0.1` | `0.0.0.0` pour écouter sur le réseau |
| `MUXAI_DATA` | `./data` | Dossier des données (comptes, conversations, clés) |
| `MUXAI_SECURE` | — | `1` pour forcer le cookie `Secure` (HTTPS) |
| `MUXAI_TRUST_PROXY` | — | `1` : le relais directement connecté est de confiance. Ou ses plages : `172.16.0.0/12,10.0.0.0/8` |
| `MUXAI_KEY` | — | Clé maîtresse : chiffre la base et les conversations (AES-256-GCM). La perdre, c’est perdre les données |
| `MUXAI_HOSTS` | — | Noms d’hôte acceptés, séparés par des virgules. En local, seuls `localhost` et `127.0.0.1` le sont |
| `MUXAI_SESSION_HOURS`, `MUXAI_IDLE_MINUTES` | `12`, `60` | Durée d’une session et fermeture après inactivité |
| `MUXAI_SETUP_TOKEN` | — | Jeton demandé pour créer le premier compte. Vide : tiré au démarrage et écrit dans le journal, dès que `HOST` n’est pas `127.0.0.1` |

## Connecteurs

**Ajout guidé.** « Ajouter un connecteur » affiche une carte par service. Les logos sont téléchargés automatiquement au premier affichage (site officiel du service, sinon les services publics de favicons de DuckDuckGo puis Google), puis gardés dans `data/logos`. Une initiale s'affiche si tout échoue ; le terminal du serveur indique pourquoi (lignes `[logo]`).

- **Claude Code / Codex** : MuxAI vérifie que le CLI est installé, lance sa commande de connexion (`claude setup-token` ou `codex login`) et ouvre la page de connexion dans un nouvel onglet. Tu te connectes, tu copies ce que la page te donne à la fin (un code pour Claude ; pour Codex, l'adresse `http://localhost:1455/auth/callback?...` si la page finale ne se charge pas) et tu le colles dans MuxAI. Le connecteur est créé puis testé avec un vrai message. Le bouton « Reconnecter » refait la même chose sur un connecteur existant. Nécessite `script` sous Linux (présent par défaut) ou `python3` sous macOS (fourni avec les outils Xcode : `xcode-select --install`).
- **Ollama** : détecté automatiquement s'il tourne sur le serveur.
- **Grok, OpenAI, OpenRouter, Mistral** : ces API n'ont pas de page de connexion ; il faut coller une clé (lien « Obtenir une clé » fourni).
- **Autre** : formulaire complet pour toute API compatible OpenAI. Les réglages avancés de chaque connecteur restent accessibles avec le crayon.

| Type | Ce qu'il faut |
|---|---|
| Claude Code | `claude` installé sur la machine qui l'exécute (ce serveur ou un appareil) |
| Codex | `codex` installé sur la machine qui l'exécute |
| Ollama | L'URL du serveur, ex. `http://127.0.0.1:11434` |
| API compatible OpenAI | URL de base (`…/v1`) + clé API. Ex. Grok : `https://api.x.ai/v1` |

**Connexion du compte (CLI).** Soit le CLI est déjà connecté sur la machine, soit tu colles ses identifiants dans le connecteur, sous forme de variables d'environnement. Pour Claude Code : lance `claude setup-token` une fois, puis colle `CLAUDE_CODE_OAUTH_TOKEN=<jeton>`. Pour reconnecter plus tard, il suffit de remplacer le jeton dans le connecteur.

**Liste des modèles (CLI).** Les CLI ne savent pas lister les modèles. Deux options, cumulables :
- une clé API (Anthropic ou OpenAI) sur le connecteur, utilisée uniquement pour charger la liste à jour ;
- une liste manuelle, un modèle par ligne : `identifiant` ou `identifiant = Nom affiché`.

Ollama et les API compatibles OpenAI fournissent leur liste automatiquement.

MuxAI reprend la session du CLI d'un message à l'autre. Si tu changes de modèle ou de connecteur en cours de conversation, l'historique est rejoué dans le prompt.

## Claude Code et Codex sur le serveur MuxAI : tâches internes seulement

Le serveur MuxAI tourne en production. Claude Code y fait seulement les petites tâches internes : le titre des conversations et le test du connecteur. Il tourne alors sans aucun outil (`--tools ""`), sans serveur MCP, dans un dossier vide. Il ne travaille jamais sur un dépôt, ne publie pas et n'est proposé dans aucune conversation. Codex du serveur ne lance aucune tâche, faute d'option qui retire tous ses outils. Le contrôle à distance (`claude remote-control`) sur le serveur n'existe plus. Le travail sur les projets se fait sur les machines reliées.

## IA et machine

En haut d'une conversation, on choisit l'IA (Claude Code, Codex, Ollama…), puis la machine où elle tourne. Le choix est retenu par la conversation et par son projet : la conversation suivante du projet démarre sur la même machine. Si cette machine est hors ligne, MuxAI le dit au-dessus de la zone de saisie et garde le message en attente. Il part dès que la machine revient. MuxAI ne bascule jamais vers une autre machine.

Chaque appareil relié où Claude Code ou Codex est détecté apparaît dans ce menu, même sans connecteur : le choisir crée le connecteur (administrateurs).

**Ollama sur un appareil** : Ollama → « Agir sur un appareil… » lance Claude Code sur la machine choisie avec un modèle Ollama à la place du compte Anthropic. Le modèle local travaille alors avec les fichiers et les commandes de cette machine. Il faut Ollama 0.14 ou plus, joignable depuis cette machine (par exemple `OLLAMA_HOST=0.0.0.0`), et son adresse vue depuis la machine (`http://192.0.2.10:11434`). Les petits modèles utilisent moins bien les outils.

## Messages en attente

Pendant une réponse, on peut écrire et envoyer : le message attend sous la réponse, avec « Envoyer maintenant », « Modifier » et « Retirer ». Arrêter la réponse envoie aussitôt le premier message en attente. « Envoyer maintenant » arrête la réponse en cours et envoie ce message-là. Six chiffres seuls, envoyés alors qu'une demande sensible attend son code, ne partent pas vers l'IA : MuxAI propose de les mettre dans la zone de validation, ou de les envoyer quand même.

## Appareils

Dans **Appareils → Nouvel appareil**, MuxAI affiche une commande courte à coller sur le poste, selon son système :

```bash
curl -fsSL https://ton-muxai/i/<code> | sh          # macOS et Linux
irm https://ton-muxai/i/<code>.ps1 | iex            # Windows (PowerShell)
```

La commande est valable 30 minutes. Elle vérifie Node.js (20 ou plus), installe l'agent dans `~/.muxai`, enregistre l'adresse du serveur et le jeton, puis lance l'agent et le relance à chaque ouverture de session (launchd sur macOS, systemd utilisateur sur Linux, tâche planifiée sur Windows). La page passe à « Appareil relié et en ligne » dès qu'il se connecte. « Relier à nouveau » génère une nouvelle commande et invalide l'ancienne liaison.

L'agent ouvre une connexion sortante vers le serveur : rien à ouvrir sur le poste. Il n'exécute que `claude` et `codex`. Il tourne en arrière-plan, terminal fermé, et repart au redémarrage (à l’ouverture de session sur macOS et Windows).

Sur l’appareil : `muxai stop` le coupe et il ne repart pas tout seul, `muxai start` le relance, `muxai status` dit où il en est, `muxai remove` le retire.

Crée ensuite un connecteur Claude Code ou Codex qui « s'exécute sur » cet appareil. Hors de ton réseau local, MuxAI doit être servi en HTTPS derrière un nom de domaine : sinon le jeton de l'appareil circule en clair.

Lancement manuel possible : `node muxai-agent.js --server <url> --token <jeton> [--dir <dossier>] [--allow <commande>]`.

Vérifié sous Linux uniquement (installation, connexion, retrait). Les scripts macOS (launchd) et Windows (PowerShell, tâche planifiée) n'ont pas été exécutés.

## Outils MCP

« Outils MCP → Ajouter un outil » ouvre un catalogue de serveurs MCP prêts à ajouter : Blender, Autodesk Fusion, Adobe, Canva, Figma, Google Workspace, Microsoft 365, Notion, Airtable, Asana, monday.com, GitHub, Linear, Atlassian, Sentry, Supabase, Vercel, Stripe, Hugging Face, navigateur (Playwright) et fichiers. Chaque fiche indique ce qu'il faut installer sur la machine, la commande ou l'adresse utilisée, et un lien vers la documentation du projet. L'ajout l'active directement sur les connecteurs Claude Code / Codex cochés. Un outil lancé par une commande (`npx`, `uvx`…) tourne sur un appareil relié : l'image Docker ne contient ni npm ni npx, et MuxAI refuse de le rattacher à un connecteur de ce serveur.

Pour les outils qui demandent quelque chose sur la machine, la fiche donne une commande courte hébergée par MuxAI (`curl -fsSL https://ton-domaine/m/blender-xxxxxxxx | sh`, ou `irm …ps1 | iex` sous Windows). Elle vérifie ce qui est déjà installé, demande avant d'installer ce qui manque, puis connecte l'outil. Valable 30 minutes. Vérifiée sous Linux uniquement.

Un serveur MCP est lancé par le CLI, sur la machine où celui-ci tourne (ce serveur ou un appareil relié) : ses prérequis doivent y être installés.

- **Applications locales** (Blender, Fusion) : l'application doit être ouverte sur la machine, avec son module ou son réglage MCP activé.
- **Services avec compte** (Canva, Figma, Notion, Adobe…) : ils passent par la passerelle `mcp-remote`, qui ouvre le navigateur de la machine à la première utilisation pour te connecter. Sur un serveur sans écran, cette connexion ne peut pas se faire : utilise un appareil.
- **Personnalisé** : n'importe quel serveur MCP, par commande ou par adresse (HTTP ou SSE, avec en-têtes).

Pour Claude Code, les outils des serveurs activés sont autorisés automatiquement (`--allowedTools mcp__<nom>`).

Seul le passage de la configuration au CLI a été vérifié (avec un CLI simulé). Aucun de ces serveurs MCP n'a été lancé pour de vrai depuis MuxAI. L'adresse du serveur Adobe vient d'un article tiers, pas de la documentation d'Adobe.

## GitHub

Dans **GitHub**, connecte le compte (bouton « Se connecter avec GitHub », ou un jeton), puis coche les organisations entières ou les dépôts, un par un, que les IA peuvent publier. Rien n'est ouvert par défaut.

**Aucune IA ne pousse sur GitHub sans ton accord.** Le jeton reste dans la base scellée du serveur et dans ses propres commandes git. Aucun processus d'IA ne le reçoit : pas de fichier, pas de variable, pas de credential helper. Une IA ne peut donc pas lancer `git push` elle-même avec ce compte. Pour publier, elle lance `muxai-push "message"` sur sa machine reliée (agent version 7 ou plus). La commande valide son travail, envoie ses commits au serveur sous forme de bundle git, avec un ticket qui ne vit que le temps de sa réponse, puis attend. Le serveur compare le bundle à GitHub et ouvre une demande de validation au-dessus de la zone de saisie : dépôt, version, commits, fichiers changés, machine et conversation.
- Publication normale : Valider / Refuser.
- Publication sensible (fichier supprimé, nouveau dépôt, workflow CI modifié, gros retrait de code) : le code à 6 chiffres reçu sur Telegram, à recopier dans MuxAI.

Une fois la demande validée, c'est le serveur qui pousse, en avance rapide seulement, jamais en force. `muxai-push` répond en une ligne : poussé, refusé, expiré, ou, au bout d'une minute sans réponse, « envoyée pour validation ». L'IA rend alors la main : elle ne reste pas à attendre ni à vérifier (chaque vérification coûterait des jetons). MuxAI pousse dès que tu valides, même une heure plus tard, et te l'indique.

## Économie de jetons
- **Effort** (menu +, pour Claude Code et Codex) : Auto, Faible, Moyen, Élevé, Extra, Max. Gardé par conversation et par projet. Plus d'effort donne des réponses plus approfondies, mais plus lentes et plus coûteuses.
- **Réponses courtes** (Réglages, activé par défaut) : les IA vont droit au but, sans préambule ni récapitulatif.
- Les sessions Claude Code et Codex reprennent là où elles en étaient : l'historique n'est pas renvoyé à chaque message.
- Seuls les outils MCP cochés sont chargés. Une IA qui attend une validation ne consomme rien.

## Telegram

Dans le Hub, pose le jeton de @BotFather dans **MuxAI → Réglages → Token du bot Telegram**. Quand MuxAI est publié en HTTPS, le bouton du bot ouvre la mini-application (`/miniapp`) : choisis une conversation, elle s’ouvre dans la discussion Telegram, où la réponse s’écrit en direct, outils compris. `/chat` liste tes conversations, `/new` en ouvre une. Ce sont les mêmes conversations que sur le web.

Un compte Telegram n’est relié qu’en passant par la mini-application, session MuxAI ouverte, signature de Telegram vérifiée ; un inconnu qui écrit au bot n’obtient que la marche à suivre. Installé seul : variables `TELEGRAM_BOT_TOKEN` et `MUXAI_PUBLIC_URL` (adresse HTTPS publique).

## Mode vocal (VOX)

Avec VOX installé dans le même Hub (puis MuxAI redéployé), le bouton d’envoi devient le bouton du mode vocal quand le champ est vide. On parle à l’IA de la conversation, elle répond à voix haute, phrase par phrase pendant qu’elle écrit, dans la même conversation. Mains libres ou toucher pour parler ; parler pendant la réponse l’interrompt. Les voix (importées depuis un fichier audio, ou ElevenLabs) se règlent dans VOX ; la voix, la vitesse et la langue se choisissent dans les réglages du mode vocal. Sur Telegram, un message vocal reçoit sa réponse en texte et en vocal.

Installé seul : `MUXAI_VOX_URL` (adresse de VOX) et `MUXAI_VOX_JETON` (jeton de service que le Hub dérive pour MuxAI).

## Hub Nesaris

Dans le [Hub](https://github.com/Nesaris/Hub) : **Extensions → MuxAI → Installer**. Les comptes se créent depuis **Comptes services** ; le premier est administrateur.

Si le Hub a une IA (page IA : Ollama, fournisseurs par clé), MuxAI reçoit le connecteur **IA du Hub** à son déploiement : toutes ces IA s’y choisissent comme des modèles, sans rien saisir. Le Hub le tient à jour ; il ne s’efface ni ne se modifie dans MuxAI, et disparaît si le Hub retire le lien. Installé seul, MuxAI fonctionne sans.

## Docker

L’adresse d’écoute et le mode proxy se règlent dans un fichier `.env` à côté de `docker-compose.yml` : `MUXAI_BIND=10.0.0.5:8180`, `MUXAI_TRUST_PROXY=1`.

```bash
docker compose up -d --build
```

Les identifiants des CLI sont gardés dans le volume `muxai-home` (ou passés par le connecteur, voir plus haut). Pour un Ollama sur l'hôte : `http://host.docker.internal:11434`.

## systemd

```bash
sudo useradd -r -m -d /home/muxai muxai
sudo mkdir -p /opt/muxai /var/lib/muxai && sudo cp -r server.js package.json public agent /opt/muxai/
sudo chown -R muxai: /opt/muxai /var/lib/muxai
sudo cp deploy/muxai.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now muxai
```

## Sécurité

- **Mets MuxAI derrière HTTPS** (Caddy, nginx, Traefik) dès qu'il sort de `127.0.0.1`, surtout avec des appareils : leur jeton transite à chaque requête. Désactive la mise en tampon du proxy pour le streaming (`proxy_buffering off` sous nginx).
- Un connecteur CLI **exécute des commandes** sur l'appareil relié (sur le serveur MuxAI, seulement des tâches internes sans outils). Ils sont réservés aux administrateurs par défaut. Le mode de permission de Claude Code et le bac à sable de Codex se règlent par connecteur.
- L'agent d'appareil refuse toute commande hors de sa liste `--allow`. Quiconque contrôle le serveur MuxAI peut toutefois faire agir le CLI sur l'appareil : ne relie un poste qu'à un serveur que tu maîtrises.
- Sans dossier de travail défini sur le projet, les CLI locaux s'exécutent dans `data/workspace`.
- Mots de passe en Argon2id (scrypt renforcé avant Node 24.7), 12 caractères minimum, verrou après dix échecs par adresse et par compte. Sessions de 12 heures, fermées après une heure d’inactivité, cookie `HttpOnly` + `SameSite=Strict` (préfixe `__Host-` en HTTPS), origine identique exigée, CSP stricte. Détail et limites connues : [SECURITY.md](SECURITY.md). Les clés, jetons et variables sont stockés en clair dans `data/db.json` (droits `600`) et ne sont jamais renvoyés au navigateur : protège ce dossier et sauvegarde-le. Les jetons d'appareil sont stockés hachés.
- Les inscriptions sont fermées par défaut.

## État

Vérifié de bout en bout avec des services simulés : comptes, projets, agents, streaming Ollama et API compatible OpenAI, exécution locale et sur appareil (agent réel, CLI simulé), arrêt d'une réponse distante, passage des outils MCP et des variables au CLI, menu des modèles, interface bureau et mobile.

À valider sur une vraie installation :
- La connexion guidée a été testée avec un CLI simulé sous Linux. Le format réel de `claude setup-token`, la sortie de `codex login` et le fonctionnement de `script` sous macOS n'ont pas été vérifiés. En cas d'échec, « Voir ce que répond le CLI » montre la sortie brute, et le jeton peut toujours être collé à la main dans les réglages du connecteur.
- Claude Code et Codex ont été testés contre des CLI simulés qui reproduisent leur format de sortie, pas contre les vrais binaires.
- Le passage des MCP à Codex (`-c mcp_servers.…`) et la reprise de session Codex n'ont pas été testés du tout.
- Le chargement des modèles via les API Anthropic et OpenAI n'a pas été testé avec une vraie clé.
- L'agent d'appareil n'a été testé que sous Linux. Sous Windows, si `claude` est un fichier `.cmd`, indique le chemin complet du `.exe` dans le connecteur.
- L'image Docker n'a pas été construite.

## Suite possible

- Pièces jointes et images.
- Proxy Ollama via un appareil (modèles locaux d'un autre poste).
- Interface en anglais.
