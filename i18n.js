'use strict';
/* Interface languages. English is the source text and the fallback; each entry
   gives the same sentence in French, Spanish, German, Portuguese and Italian.
   Placeholders like {name} are filled at display time, never translated. */

const LANGS = ['en', 'fr', 'es', 'de', 'pt', 'it'];
const NAMES = { en: 'English', fr: 'Français', es: 'Español', de: 'Deutsch', pt: 'Português', it: 'Italiano' };

// [English, French, Spanish, German, Portuguese, Italian]
const ENTRIES = [
  // ── Server errors ──
  ['Server busy, try again in a moment', 'Serveur occupé, réessaie dans un instant', 'Servidor ocupado, inténtalo de nuevo en un momento', 'Server ausgelastet, versuche es gleich noch einmal', 'Servidor ocupado, tenta novamente daqui a pouco', 'Server occupato, riprova tra un attimo'],
  ['Too many attempts, try again in a few minutes', 'Trop de tentatives, réessaie dans quelques minutes', 'Demasiados intentos, inténtalo de nuevo en unos minutos', 'Zu viele Versuche, versuche es in ein paar Minuten noch einmal', 'Demasiadas tentativas, tenta novamente dentro de alguns minutos', 'Troppi tentativi, riprova tra qualche minuto'],
  ['Not found', 'Introuvable', 'No encontrado', 'Nicht gefunden', 'Não encontrado', 'Non trovato'],
  ['Password: 12 characters minimum', 'Mot de passe : 12 caractères minimum', 'Contraseña: 12 caracteres como mínimo', 'Passwort: mindestens 12 Zeichen', 'Palavra-passe: 12 caracteres no mínimo', 'Password: almeno 12 caratteri'],
  ['Name: 2 characters minimum', 'Nom : 2 caractères minimum', 'Nombre: 2 caracteres como mínimo', 'Name: mindestens 2 Zeichen', 'Nome: 2 caracteres no mínimo', 'Nome: almeno 2 caratteri'],
  ['This name is already taken', 'Ce nom est déjà pris', 'Este nombre ya está en uso', 'Dieser Name ist bereits vergeben', 'Este nome já está a ser usado', 'Questo nome è già in uso'],
  ['Sign-ups are closed', 'Les inscriptions sont fermées', 'Los registros están cerrados', 'Registrierungen sind geschlossen', 'As inscrições estão fechadas', 'Le registrazioni sono chiuse'],
  ['Wrong setup token', 'Jeton d’installation incorrect', 'Token de instalación incorrecto', 'Falsches Einrichtungstoken', 'Token de instalação incorreto', 'Token di installazione errato'],
  ['An account was just created: reload the page', 'Un compte vient d’être créé : recharge la page', 'Se acaba de crear una cuenta: recarga la página', 'Gerade wurde ein Konto erstellt: lade die Seite neu', 'Acabou de ser criada uma conta: recarrega a página', 'È appena stato creato un account: ricarica la pagina'],
  ['Wrong name or password', 'Nom ou mot de passe incorrect', 'Nombre o contraseña incorrectos', 'Falscher Name oder falsches Passwort', 'Nome ou palavra-passe incorretos', 'Nome o password errati'],
  ['Current password is wrong', 'Mot de passe actuel incorrect', 'La contraseña actual es incorrecta', 'Das aktuelle Passwort ist falsch', 'A palavra-passe atual está incorreta', 'La password attuale è errata'],
  ['You cannot delete your own account', 'Impossible de supprimer ton propre compte', 'No puedes eliminar tu propia cuenta', 'Du kannst dein eigenes Konto nicht löschen', 'Não podes eliminar a tua própria conta', 'Non puoi eliminare il tuo account'],
  ['Unknown role', 'Rôle inconnu', 'Rol desconocido', 'Unbekannte Rolle', 'Função desconhecida', 'Ruolo sconosciuto'],
  ['At least one administrator must remain', 'Il faut garder au moins un administrateur', 'Debe quedar al menos un administrador', 'Mindestens ein Administrator muss bleiben', 'Tem de ficar pelo menos um administrador', 'Deve restare almeno un amministratore'],
  ['The original account cannot be deleted from the Hub', 'Le compte d’origine ne se supprime pas depuis le Hub', 'La cuenta original no se puede eliminar desde el Hub', 'Das ursprüngliche Konto kann nicht über den Hub gelöscht werden', 'A conta original não pode ser eliminada a partir do Hub', 'L’account originale non si può eliminare dal Hub'],
  ['Name required', 'Nom requis', 'Nombre obligatorio', 'Name erforderlich', 'Nome obrigatório', 'Nome obbligatorio'],
  ['"{name}" runs with "{command}", which is not on this server: attach it to a connector on a linked device', '« {name} » se lance avec « {command} », absent de ce serveur : rattache-le à un connecteur sur un appareil relié', '«{name}» se ejecuta con «{command}», que no está en este servidor: asígnalo a un conector en un dispositivo vinculado', '„{name}“ startet mit „{command}“, das auf diesem Server fehlt: hänge es an einen Connector auf einem verknüpften Gerät', '«{name}» é executado com «{command}», que não existe neste servidor: associa-o a um conector num dispositivo ligado', '«{name}» si avvia con «{command}», assente su questo server: collegalo a un connettore su un dispositivo associato'],
  ['Invalid URL', 'URL invalide', 'URL no válida', 'Ungültige URL', 'URL inválido', 'URL non valido'],
  ['Invalid URL (http or https)', 'URL invalide (http ou https)', 'URL no válida (http o https)', 'Ungültige URL (http oder https)', 'URL inválido (http ou https)', 'URL non valido (http o https)'],
  ['Unknown type', 'Type inconnu', 'Tipo desconocido', 'Unbekannter Typ', 'Tipo desconhecido', 'Tipo sconosciuto'],
  ['URL required', 'URL requise', 'URL obligatoria', 'URL erforderlich', 'URL obrigatório', 'URL obbligatorio'],
  ['Connector managed by the Hub: remove the MuxAI AI link in the Hub', 'Connecteur tenu par le Hub : retire le lien IA de MuxAI dans le Hub', 'Conector gestionado por el Hub: quita el vínculo de IA de MuxAI en el Hub', 'Vom Hub verwalteter Connector: entferne die KI-Verknüpfung von MuxAI im Hub', 'Conector gerido pelo Hub: remove a ligação de IA do MuxAI no Hub', 'Connettore gestito dal Hub: rimuovi il collegamento IA di MuxAI nel Hub'],
  ['A connector uses this device: change it first', 'Un connecteur utilise cet appareil : modifie-le d’abord', 'Un conector usa este dispositivo: modifícalo primero', 'Ein Connector nutzt dieses Gerät: ändere ihn zuerst', 'Um conector usa este dispositivo: altera-o primeiro', 'Un connettore usa questo dispositivo: modificalo prima'],
  ['Name required (letters, digits, hyphens)', 'Nom requis (lettres, chiffres, tirets)', 'Nombre obligatorio (letras, cifras, guiones)', 'Name erforderlich (Buchstaben, Ziffern, Bindestriche)', 'Nome obrigatório (letras, algarismos, hífenes)', 'Nome obbligatorio (lettere, cifre, trattini)'],
  ['This name is already used', 'Ce nom est déjà utilisé', 'Este nombre ya se usa', 'Dieser Name wird bereits verwendet', 'Este nome já é usado', 'Questo nome è già usato'],
  ['Command required', 'Commande requise', 'Comando obligatorio', 'Befehl erforderlich', 'Comando obrigatório', 'Comando obbligatorio'],
  ['Link expired', 'Lien expiré', 'Enlace caducado', 'Link abgelaufen', 'Ligação expirada', 'Link scaduto'],
  ['Logo unavailable', 'Logo indisponible', 'Logotipo no disponible', 'Logo nicht verfügbar', 'Logótipo indisponível', 'Logo non disponibile'],
  ['Unknown service', 'Service inconnu', 'Servicio desconocido', 'Unbekannter Dienst', 'Serviço desconhecido', 'Servizio sconosciuto'],
  ['Could not start the sign-in: {detail}', 'Impossible de lancer la connexion : {detail}', 'No se pudo iniciar el inicio de sesión: {detail}', 'Anmeldung konnte nicht gestartet werden: {detail}', 'Não foi possível iniciar o início de sessão: {detail}', 'Impossibile avviare l’accesso: {detail}'],
  ['Sign-in not found', 'Connexion introuvable', 'Inicio de sesión no encontrado', 'Anmeldung nicht gefunden', 'Início de sessão não encontrado', 'Accesso non trovato'],
  ['Paste the full page address: it starts with http://localhost:{port}/callback', 'Colle l’adresse complète de la page : elle commence par http://localhost:{port}/callback', 'Pega la dirección completa de la página: empieza por http://localhost:{port}/callback', 'Füge die vollständige Seitenadresse ein: sie beginnt mit http://localhost:{port}/callback', 'Cola o endereço completo da página: começa por http://localhost:{port}/callback', 'Incolla l’indirizzo completo della pagina: inizia con http://localhost:{port}/callback'],
  ['The CLI did not accept this address. Restart the sign-in and try again.', 'Le CLI n’a pas accepté cette adresse. Relance la connexion et réessaie.', 'La CLI no aceptó esta dirección. Reinicia el inicio de sesión e inténtalo de nuevo.', 'Die CLI hat diese Adresse nicht akzeptiert. Starte die Anmeldung neu und versuche es erneut.', 'A CLI não aceitou este endereço. Reinicia o início de sessão e tenta novamente.', 'La CLI non ha accettato questo indirizzo. Riavvia l’accesso e riprova.'],
  ['Cancelled', 'Annulée', 'Cancelado', 'Abgebrochen', 'Cancelado', 'Annullato'],
  ['Remote control is only available for Claude Code on this server', 'Le contrôle à distance n’est disponible que pour Claude Code sur ce serveur', 'El control remoto solo está disponible para Claude Code en este servidor', 'Die Fernsteuerung ist nur für Claude Code auf diesem Server verfügbar', 'O controlo remoto só está disponível para o Claude Code neste servidor', 'Il controllo remoto è disponibile solo per Claude Code su questo server'],
  ['Could not start remote control: {detail}', 'Impossible de lancer le contrôle à distance : {detail}', 'No se pudo iniciar el control remoto: {detail}', 'Fernsteuerung konnte nicht gestartet werden: {detail}', 'Não foi possível iniciar o controlo remoto: {detail}', 'Impossibile avviare il controllo remoto: {detail}'],
  ['Update only available for Claude Code', 'Mise à jour disponible uniquement pour Claude Code', 'Actualización disponible solo para Claude Code', 'Update nur für Claude Code verfügbar', 'Atualização disponível apenas para o Claude Code', 'Aggiornamento disponibile solo per Claude Code'],
  ['GitHub is not connected', 'GitHub n’est pas connecté', 'GitHub no está conectado', 'GitHub ist nicht verbunden', 'O GitHub não está ligado', 'GitHub non è collegato'],
  ['GitHub cannot be reached from this server', 'GitHub est injoignable depuis ce serveur', 'No se puede acceder a GitHub desde este servidor', 'GitHub ist von diesem Server aus nicht erreichbar', 'O GitHub não está acessível a partir deste servidor', 'GitHub non è raggiungibile da questo server'],
  ['GitHub refuses this token (wrong, expired or revoked)', 'GitHub refuse ce jeton (faux, expiré ou révoqué)', 'GitHub rechaza este token (incorrecto, caducado o revocado)', 'GitHub lehnt dieses Token ab (falsch, abgelaufen oder widerrufen)', 'O GitHub recusa este token (errado, expirado ou revogado)', 'GitHub rifiuta questo token (errato, scaduto o revocato)'],
  ['GitHub answered {status}', 'GitHub a répondu {status}', 'GitHub respondió {status}', 'GitHub antwortete {status}', 'O GitHub respondeu {status}', 'GitHub ha risposto {status}'],
  ['Invalid name', 'Nom invalide', 'Nombre no válido', 'Ungültiger Name', 'Nome inválido', 'Nome non valido'],
  ['Invalid repository', 'Dépôt invalide', 'Repositorio no válido', 'Ungültiges Repository', 'Repositório inválido', 'Repository non valido'],
  ['This repository is not open to the AIs: tick it in GitHub', 'Ce dépôt n’est pas ouvert aux IA : coche-le dans GitHub', 'Este repositorio no está abierto a las IA: márcalo en GitHub', 'Dieses Repository ist für die KIs nicht freigegeben: hake es unter GitHub an', 'Este repositório não está aberto às IA: assinala-o em GitHub', 'Questo repository non è aperto alle IA: selezionalo in GitHub'],
  ['Could not copy the repository: {detail}', 'Copie du dépôt impossible : {detail}', 'No se pudo copiar el repositorio: {detail}', 'Repository konnte nicht kopiert werden: {detail}', 'Não foi possível copiar o repositório: {detail}', 'Impossibile copiare il repository: {detail}'],
  ['git error', 'erreur git', 'error de git', 'Git-Fehler', 'erro do git', 'errore git'],
  ['Working folder: absolute path expected', 'Dossier de travail : chemin absolu attendu', 'Carpeta de trabajo: se espera una ruta absoluta', 'Arbeitsordner: absoluter Pfad erwartet', 'Pasta de trabalho: é esperado um caminho absoluto', 'Cartella di lavoro: è previsto un percorso assoluto'],
  ['A reply is already running in this conversation', 'Une réponse est déjà en cours dans cette conversation', 'Ya hay una respuesta en curso en esta conversación', 'In dieser Unterhaltung läuft bereits eine Antwort', 'Já há uma resposta em curso nesta conversa', 'C’è già una risposta in corso in questa conversazione'],
  ['Pick a model for this conversation', 'Choisis un modèle pour cette conversation', 'Elige un modelo para esta conversación', 'Wähle ein Modell für diese Unterhaltung', 'Escolhe um modelo para esta conversa', 'Scegli un modello per questa conversazione'],
  ['Nothing to regenerate', 'Rien à régénérer', 'Nada que regenerar', 'Nichts neu zu erzeugen', 'Nada para regenerar', 'Niente da rigenerare'],
  ['Pick a model for this connector', 'Choisis un modèle pour ce connecteur', 'Elige un modelo para este conector', 'Wähle ein Modell für diesen Connector', 'Escolhe um modelo para este conector', 'Scegli un modello per questo connettore'],
  ['Empty message', 'Message vide', 'Mensaje vacío', 'Leere Nachricht', 'Mensagem vazia', 'Messaggio vuoto'],
  ['No reply in progress', 'Aucune réponse en cours', 'Ninguna respuesta en curso', 'Keine Antwort in Arbeit', 'Nenhuma resposta em curso', 'Nessuna risposta in corso'],
  ['The Telegram bot is not configured: set its token in the MuxAI settings, in the Hub', 'Le bot Telegram n’est pas configuré : pose son jeton dans les réglages de MuxAI, au Hub', 'El bot de Telegram no está configurado: pon su token en los ajustes de MuxAI, en el Hub', 'Der Telegram-Bot ist nicht eingerichtet: trage sein Token in den MuxAI-Einstellungen im Hub ein', 'O bot do Telegram não está configurado: coloca o token dele nas definições do MuxAI, no Hub', 'Il bot Telegram non è configurato: inserisci il suo token nelle impostazioni di MuxAI, nel Hub'],
  ['Invalid or expired Telegram signature: reopen the mini app from the bot', 'Signature Telegram invalide ou expirée : rouvre la mini-application depuis le bot', 'Firma de Telegram no válida o caducada: vuelve a abrir la miniapp desde el bot', 'Ungültige oder abgelaufene Telegram-Signatur: öffne die Mini-App erneut über den Bot', 'Assinatura do Telegram inválida ou expirada: reabre a mini app a partir do bot', 'Firma Telegram non valida o scaduta: riapri la mini app dal bot'],
  ['This Telegram account is already linked to another MuxAI account', 'Ce compte Telegram est déjà relié à un autre compte MuxAI', 'Esta cuenta de Telegram ya está vinculada a otra cuenta de MuxAI', 'Dieses Telegram-Konto ist bereits mit einem anderen MuxAI-Konto verknüpft', 'Esta conta do Telegram já está ligada a outra conta do MuxAI', 'Questo account Telegram è già collegato a un altro account MuxAI'],
  ['Conversation not found', 'Conversation introuvable', 'Conversación no encontrada', 'Unterhaltung nicht gefunden', 'Conversa não encontrada', 'Conversazione non trovata'],
  ['Invalid host', 'Hôte invalide', 'Host no válido', 'Ungültiger Host', 'Anfitrião inválido', 'Host non valido'],
  ['Unrecognised host', 'Hôte non reconnu', 'Host no reconocido', 'Unbekannter Host', 'Anfitrião não reconhecido', 'Host non riconosciuto'],
  ['Invalid Hub token', 'Jeton du Hub invalide', 'Token del Hub no válido', 'Ungültiges Hub-Token', 'Token do Hub inválido', 'Token del Hub non valido'],
  ['Invalid device token', 'Jeton d’appareil invalide', 'Token de dispositivo no válido', 'Ungültiges Gerätetoken', 'Token de dispositivo inválido', 'Token del dispositivo non valido'],
  ['Origin refused', 'Origine refusée', 'Origen rechazado', 'Herkunft abgelehnt', 'Origem recusada', 'Origine rifiutata'],
  ['Sign-in required', 'Connexion requise', 'Inicio de sesión obligatorio', 'Anmeldung erforderlich', 'Início de sessão obrigatório', 'Accesso richiesto'],
  ['Administrators only', 'Réservé aux administrateurs', 'Solo para administradores', 'Nur für Administratoren', 'Apenas para administradores', 'Solo per amministratori'],
  ['Expected content type: application/json', 'Type de contenu attendu : application/json', 'Tipo de contenido esperado: application/json', 'Erwarteter Inhaltstyp: application/json', 'Tipo de conteúdo esperado: application/json', 'Tipo di contenuto previsto: application/json'],
  ['Internal server error', 'Erreur interne du serveur', 'Error interno del servidor', 'Interner Serverfehler', 'Erro interno do servidor', 'Errore interno del server'],
  ['Error {status}', 'Erreur {status}', 'Error {status}', 'Fehler {status}', 'Erro {status}', 'Errore {status}'],

  // ── Telegram bot ──
  ['To drive MuxAI from here: open the MuxAI button at the bottom of this chat, sign in, then pick a conversation. This links this Telegram account to yours.', 'Pour piloter MuxAI d’ici : ouvre le bouton MuxAI en bas de cette discussion, connecte-toi, puis choisis une conversation. Ça relie ce compte Telegram au tien.', 'Para manejar MuxAI desde aquí: abre el botón MuxAI en la parte inferior de este chat, inicia sesión y elige una conversación. Así se vincula esta cuenta de Telegram con la tuya.', 'Um MuxAI von hier aus zu steuern: öffne die Schaltfläche MuxAI unten in diesem Chat, melde dich an und wähle eine Unterhaltung. Das verknüpft dieses Telegram-Konto mit deinem.', 'Para controlar o MuxAI a partir daqui: abre o botão MuxAI no fundo desta conversa, inicia sessão e escolhe uma conversa. Isto liga esta conta do Telegram à tua.', 'Per guidare MuxAI da qui: apri il pulsante MuxAI in fondo a questa chat, accedi e scegli una conversazione. Così questo account Telegram viene collegato al tuo.'],
  ['🆕 New conversation. Type your message here.', '🆕 Nouvelle conversation. Écris ton message ici.', '🆕 Nueva conversación. Escribe tu mensaje aquí.', '🆕 Neue Unterhaltung. Schreib deine Nachricht hier.', '🆕 Nova conversa. Escreve a tua mensagem aqui.', '🆕 Nuova conversazione. Scrivi qui il tuo messaggio.'],
  ['✅ "{title}" — type your message here.', '✅ « {title} » — écris ton message ici.', '✅ «{title}» — escribe tu mensaje aquí.', '✅ „{title}“ — schreib deine Nachricht hier.', '✅ «{title}» — escreve a tua mensagem aqui.', '✅ «{title}» — scrivi qui il tuo messaggio.'],
  ['Untitled', 'Sans titre', 'Sin título', 'Ohne Titel', 'Sem título', 'Senza titolo'],
  ['➕ New conversation', '➕ Nouvelle conversation', '➕ Nueva conversación', '➕ Neue Unterhaltung', '➕ Nova conversa', '➕ Nuova conversazione'],
  ['Pick a conversation:', 'Choisis une conversation :', 'Elige una conversación:', 'Wähle eine Unterhaltung:', 'Escolhe uma conversa:', 'Scegli una conversazione:'],
  ['⏳ A reply is already running in this conversation.', '⏳ Une réponse est déjà en cours dans cette conversation.', '⏳ Ya hay una respuesta en curso en esta conversación.', '⏳ In dieser Unterhaltung läuft bereits eine Antwort.', '⏳ Já há uma resposta em curso nesta conversa.', '⏳ C’è già una risposta in corso in questa conversazione.'],
  ['No AI connector in MuxAI: add one (Claude Code, Codex, Ollama…) from MuxAI.', 'Aucun connecteur IA dans MuxAI : ajoute-en un (Claude Code, Codex, Ollama…) depuis MuxAI.', 'No hay ningún conector de IA en MuxAI: añade uno (Claude Code, Codex, Ollama…) desde MuxAI.', 'Kein KI-Connector in MuxAI: füge einen hinzu (Claude Code, Codex, Ollama…), direkt in MuxAI.', 'Nenhum conector de IA no MuxAI: adiciona um (Claude Code, Codex, Ollama…) a partir do MuxAI.', 'Nessun connettore IA in MuxAI: aggiungine uno (Claude Code, Codex, Ollama…) da MuxAI.'],
  ['MuxAI linked (account {name}). /chat to pick a conversation, /new to open one, /ai to choose which AI answers, or just type.', 'MuxAI relié (compte {name}). /chat pour choisir une conversation, /new pour en ouvrir une, /ai pour choisir l’IA qui répond, ou écris directement.', 'MuxAI vinculado (cuenta {name}). /chat para elegir una conversación, /new para abrir una, /ai para elegir qué IA responde, o escribe directamente.', 'MuxAI verknüpft (Konto {name}). /chat, um eine Unterhaltung zu wählen, /new, um eine zu öffnen, /ai, um die antwortende KI zu wählen, oder schreib einfach los.', 'MuxAI ligado (conta {name}). /chat para escolher uma conversa, /new para abrir uma, /ai para escolher a IA que responde, ou escreve diretamente.', 'MuxAI collegato (account {name}). /chat per scegliere una conversazione, /new per aprirne una, /ai per scegliere quale IA risponde, oppure scrivi direttamente.'],
  ['Choose which AI answers', 'Choisir l’IA qui répond', 'Elegir qué IA responde', 'Antwortende KI wählen', 'Escolher a IA que responde', 'Scegliere quale IA risponde'],
  ['Which AI should answer?', 'Quelle IA doit répondre ?', '¿Qué IA debe responder?', 'Welche KI soll antworten?', 'Que IA deve responder?', 'Quale IA deve rispondere?'],
  ['✅ {name} answers from now on.', '✅ {name} répond désormais.', '✅ {name} responde a partir de ahora.', '✅ {name} antwortet ab jetzt.', '✅ {name} responde a partir de agora.', '✅ {name} risponde da ora in poi.'],
  ['📎 Received: {name}, saved on {device} in {path}.', '📎 Reçu : {name}, enregistré sur {device} dans {path}.', '📎 Recibido: {name}, guardado en {device} en {path}.', '📎 Empfangen: {name}, gespeichert auf {device} unter {path}.', '📎 Recebido: {name}, guardado em {device} em {path}.', '📎 Ricevuto: {name}, salvato su {device} in {path}.'],
  ['📎 Received: {name}.', '📎 Reçu : {name}.', '📎 Recibido: {name}.', '📎 Empfangen: {name}.', '📎 Recebido: {name}.', '📎 Ricevuto: {name}.'],
  ['Tell me what to do with it.', 'Dis-moi quoi en faire.', 'Dime qué hacer con él.', 'Sag mir, was ich damit machen soll.', 'Diz-me o que fazer com ele.', 'Dimmi cosa farne.'],
  ['File too large (10 MB at most).', 'Fichier trop gros (10 Mo au plus).', 'Archivo demasiado grande (10 MB como máximo).', 'Datei zu groß (höchstens 10 MB).', 'Ficheiro demasiado grande (10 MB no máximo).', 'File troppo grande (10 MB al massimo).'],
  ['Could not download this file from Telegram.', 'Impossible de récupérer ce fichier depuis Telegram.', 'No se pudo descargar este archivo de Telegram.', 'Diese Datei konnte nicht von Telegram geladen werden.', 'Não foi possível descarregar este ficheiro do Telegram.', 'Impossibile scaricare questo file da Telegram.'],
  ['Update the MuxAI agent on "{name}" so it can receive files', 'Mets à jour l’agent MuxAI sur « {name} » pour qu’il reçoive les fichiers', 'Actualiza el agente MuxAI en «{name}» para que pueda recibir archivos', 'Aktualisiere den MuxAI-Agenten auf „{name}“, damit er Dateien empfangen kann', 'Atualiza o agente MuxAI em «{name}» para que possa receber ficheiros', 'Aggiorna l’agente MuxAI su «{name}» perché possa ricevere file'],
  ['The device did not save the file', 'L’appareil n’a pas enregistré le fichier', 'El dispositivo no guardó el archivo', 'Das Gerät hat die Datei nicht gespeichert', 'O dispositivo não guardou o ficheiro', 'Il dispositivo non ha salvato il file'],
  ['Device not found', 'Appareil introuvable', 'Dispositivo no encontrado', 'Gerät nicht gefunden', 'Dispositivo não encontrado', 'Dispositivo non trovato'],
  ['Which model of {name}?', 'Quel modèle de {name} ?', '¿Qué modelo de {name}?', 'Welches Modell von {name}?', 'Que modelo de {name}?', 'Quale modello di {name}?'],
  ['Default model', 'Modèle par défaut', 'Modelo predeterminado', 'Standardmodell', 'Modelo predefinido', 'Modello predefinito'],
  ['This choice has expired: /model to pick again.', 'Ce choix a expiré : /model pour choisir à nouveau.', 'Esta opción ha caducado: /model para elegir de nuevo.', 'Diese Auswahl ist abgelaufen: /model, um neu zu wählen.', 'Esta escolha expirou: /model para escolher de novo.', 'Questa scelta è scaduta: /model per scegliere di nuovo.'],
  ['{name} has a single model.', '{name} n’a qu’un modèle.', '{name} tiene un solo modelo.', '{name} hat nur ein Modell.', '{name} tem um único modelo.', '{name} ha un solo modello.'],
  ['Choose the model', 'Choisir le modèle', 'Elegir el modelo', 'Modell wählen', 'Escolher o modelo', 'Scegliere il modello'],
  ['💭 Thinking…', '💭 Réflexion…', '💭 Pensando…', '💭 Denkt nach…', '💭 A pensar…', '💭 Sto pensando…'],
  ['{n} actions', '{n} actions', '{n} acciones', '{n} Aktionen', '{n} ações', '{n} azioni'],
  ['Invalid file', 'Fichier invalide', 'Archivo no válido', 'Ungültige Datei', 'Ficheiro inválido', 'File non valido'],
  ['Request too large', 'Requête trop volumineuse', 'Solicitud demasiado grande', 'Anfrage zu groß', 'Pedido demasiado grande', 'Richiesta troppo grande'],
  ['📎 File ready: {name}', '📎 Fichier prêt : {name}', '📎 Archivo listo: {name}', '📎 Datei bereit: {name}', '📎 Ficheiro pronto: {name}', '📎 File pronto: {name}'],
  ['Open the conversation', 'Ouvrir la conversation', 'Abrir la conversación', 'Unterhaltung öffnen', 'Abrir a conversa', 'Apri la conversazione'],
  ['Pick a conversation', 'Choisir une conversation', 'Elegir una conversación', 'Unterhaltung wählen', 'Escolher uma conversa', 'Scegliere una conversazione'],
  ['Open a new conversation', 'Ouvrir une nouvelle conversation', 'Abrir una nueva conversación', 'Neue Unterhaltung öffnen', 'Abrir uma nova conversa', 'Aprire una nuova conversazione'],

  // ── Mini app ──
  ['Choose a conversation', 'Choisis une conversation', 'Elige una conversación', 'Wähle eine Unterhaltung', 'Escolhe uma conversa', 'Scegli una conversazione'],
  ['Choose a conversation · {bot}', 'Choisis une conversation · {bot}', 'Elige una conversación · {bot}', 'Wähle eine Unterhaltung · {bot}', 'Escolhe uma conversa · {bot}', 'Scegli una conversazione · {bot}'],
  ['Search', 'Rechercher', 'Buscar', 'Suchen', 'Pesquisar', 'Cerca'],
  ['Conversations', 'Conversations', 'Conversaciones', 'Unterhaltungen', 'Conversas', 'Conversazioni'],
  ['Tap a conversation: it opens in this Telegram chat and continues in the thread. You will find it unchanged in MuxAI.', 'Touche une conversation : elle s’ouvre dans ce chat Telegram, et la suite se passe dans le fil. Tu la retrouves identique dans MuxAI.', 'Toca una conversación: se abre en este chat de Telegram y continúa en el hilo. La encontrarás igual en MuxAI.', 'Tippe auf eine Unterhaltung: sie öffnet sich in diesem Telegram-Chat und geht im Verlauf weiter. In MuxAI findest du sie unverändert wieder.', 'Toca numa conversa: abre-se nesta conversa do Telegram e continua no fio. Encontras-la igual no MuxAI.', 'Tocca una conversazione: si apre in questa chat Telegram e prosegue nel thread. La ritrovi identica in MuxAI.'],
  ['No pending questions', 'Aucune question en attente', 'No hay preguntas pendientes', 'Keine offenen Fragen', 'Nenhuma pergunta pendente', 'Nessuna domanda in sospeso'],
  ['When Claude Code asks you several questions at once, they arrive here and you answer them one by one. Once everything is answered, it is sent.', 'Quand Claude Code te pose plusieurs questions d’un coup, elles arrivent ici et tu y réponds pas à pas. Une fois tout répondu, c’est envoyé.', 'Cuando Claude Code te hace varias preguntas a la vez, llegan aquí y las respondes una a una. Cuando todo está respondido, se envía.', 'Wenn Claude Code dir mehrere Fragen auf einmal stellt, landen sie hier und du beantwortest sie nacheinander. Sobald alles beantwortet ist, wird es gesendet.', 'Quando o Claude Code te faz várias perguntas de uma vez, chegam aqui e respondes uma a uma. Quando tudo estiver respondido, é enviado.', 'Quando Claude Code ti fa più domande insieme, arrivano qui e rispondi una alla volta. Quando hai risposto a tutto, viene inviato.'],
  ['Chats', 'Chats', 'Chats', 'Chats', 'Conversas', 'Chat'],
  ['Questions', 'Questions', 'Preguntas', 'Fragen', 'Perguntas', 'Domande'],
  ['Conversation opened', 'Conversation ouverte', 'Conversación abierta', 'Unterhaltung geöffnet', 'Conversa aberta', 'Conversazione aperta'],
  ['New conversation', 'Nouvelle conversation', 'Nueva conversación', 'Neue Unterhaltung', 'Nova conversa', 'Nuova conversazione'],
  ['Type directly in the Telegram chat: the reply arrives in the thread.', 'Écris directement dans le chat Telegram : la réponse arrive dans le fil.', 'Escribe directamente en el chat de Telegram: la respuesta llega al hilo.', 'Schreib direkt im Telegram-Chat: die Antwort kommt im Verlauf an.', 'Escreve diretamente na conversa do Telegram: a resposta chega ao fio.', 'Scrivi direttamente nella chat Telegram: la risposta arriva nel thread.'],
  ['"{title}" — type directly in the Telegram chat: the reply arrives in the thread.', '« {title} » — écris directement dans le chat Telegram : la réponse arrive dans le fil.', '«{title}» — escribe directamente en el chat de Telegram: la respuesta llega al hilo.', '„{title}“ — schreib direkt im Telegram-Chat: die Antwort kommt im Verlauf an.', '«{title}» — escreve diretamente na conversa do Telegram: a resposta chega ao fio.', '«{title}» — scrivi direttamente nella chat Telegram: la risposta arriva nel thread.'],
  ['typing · {model}', 'en train d’écrire · {model}', 'escribiendo · {model}', 'schreibt · {model}', 'a escrever · {model}', 'sta scrivendo · {model}'],
  ['Open this page from the MuxAI button of the Telegram bot: that is what links the conversation to the chat.', 'Ouvre cette page depuis le bouton MuxAI du bot Telegram : c’est lui qui relie la conversation à la discussion.', 'Abre esta página desde el botón MuxAI del bot de Telegram: es lo que vincula la conversación con el chat.', 'Öffne diese Seite über die Schaltfläche MuxAI des Telegram-Bots: sie verknüpft die Unterhaltung mit dem Chat.', 'Abre esta página a partir do botão MuxAI do bot do Telegram: é ele que liga a conversa ao chat.', 'Apri questa pagina dal pulsante MuxAI del bot Telegram: è lui che collega la conversazione alla chat.'],
  ['Sign in to MuxAI', 'Connecte-toi à MuxAI', 'Inicia sesión en MuxAI', 'Bei MuxAI anmelden', 'Inicia sessão no MuxAI', 'Accedi a MuxAI'],
  ['Just once: your session then stays open here.', 'Une seule fois : ta session reste ouverte ici ensuite.', 'Solo una vez: después tu sesión sigue abierta aquí.', 'Nur einmal: danach bleibt deine Sitzung hier offen.', 'Só uma vez: depois a tua sessão fica aberta aqui.', 'Solo una volta: poi la tua sessione resta aperta qui.'],
  ['Sign in', 'Se connecter', 'Iniciar sesión', 'Anmelden', 'Iniciar sessão', 'Accedi'],
  ['The Telegram bot is not connected yet: set its token in the MuxAI settings, in the Hub.', 'Le bot Telegram n’est pas encore branché : pose son jeton dans les réglages de MuxAI, au Hub.', 'El bot de Telegram aún no está conectado: pon su token en los ajustes de MuxAI, en el Hub.', 'Der Telegram-Bot ist noch nicht verbunden: trage sein Token in den MuxAI-Einstellungen im Hub ein.', 'O bot do Telegram ainda não está ligado: coloca o token dele nas definições do MuxAI, no Hub.', 'Il bot Telegram non è ancora collegato: inserisci il suo token nelle impostazioni di MuxAI, nel Hub.'],
  ['Another program is already reading this bot: MuxAI does not see its messages.', 'Un autre programme lit déjà ce bot : MuxAI ne voit pas ses messages.', 'Otro programa ya está leyendo este bot: MuxAI no ve sus mensajes.', 'Ein anderes Programm liest diesen Bot bereits: MuxAI sieht seine Nachrichten nicht.', 'Outro programa já está a ler este bot: o MuxAI não vê as mensagens dele.', 'Un altro programma sta già leggendo questo bot: MuxAI non vede i suoi messaggi.'],
  ['Language', 'Langue', 'Idioma', 'Sprache', 'Idioma', 'Lingua'],
];

const T = {};
for (const l of LANGS.slice(1)) T[l] = {};
for (const e of ENTRIES) LANGS.slice(1).forEach((l, i) => { T[l][e[0]] = e[i + 1]; });

/** The first supported language among candidates like "fr-FR", "pt_BR" or an Accept-Language header. */
function pick(...cands) {
  for (const c of cands) {
    if (!c) continue;
    for (const part of String(c).split(',')) {
      const code = part.split(';')[0].trim().toLowerCase().slice(0, 2);
      if (LANGS.includes(code)) return code;
    }
  }
  return 'en';
}

/** Translate an English sentence, then fill {placeholders}. Unknown text is returned as is. */
function t(lang, s, vars) {
  let r = (lang !== 'en' && T[lang] && T[lang][s]) || s;
  if (vars) r = r.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
  return r;
}

module.exports = { LANGS, NAMES, ENTRIES, T, pick, t };
