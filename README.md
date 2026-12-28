<p align="center"><img src="assets/logo/muxai-logo-couleur.svg" alt="MuxAI" width="96" height="96"></p>

# MuxAI

**A self-hosted web interface for the AI agents you already pay for: Claude Code, Codex, Ollama and any OpenAI-compatible API.**

<p align="center">

[![Stars](https://img.shields.io/github/stars/Nesaris/MuxAI?style=flat&logo=github&label=stars)](https://github.com/Nesaris/MuxAI/stargazers)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![Zero npm dependencies](https://img.shields.io/badge/npm%20dependencies-0-brightgreen)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)

</p>

<p align="center"><a href="README.fr.md">Full documentation</a> · <a href="https://nesaris.github.io">Nesaris Network</a></p>

## Why MuxAI?

Claude Code and Codex are tied to a terminal on one machine. MuxAI puts them behind a browser tab that runs around the clock on your own server: start a task from your phone, close the tab, come back to the answer.

## Features

- **Connectors** — Claude Code and Codex through your subscription (guided sign-in, no API key), Ollama, and any OpenAI-compatible API (Grok, OpenRouter, Mistral, LM Studio…).
- **Exact model choice** — provider, then family, then version, loaded from the provider.
- **Projects and agents** — shared instructions, context and working directory per project; reusable AI profiles.
- **Linked devices** — one short command links a Mac, Linux or Windows machine so MuxAI can run Claude Code or Codex there, with its files and tools. Each machine with a detected CLI appears in the AI menu.
- **Ollama on a machine** — Claude Code on a linked machine driven by an Ollama model (Ollama 0.14 or later), so a local model works with that machine's files and commands.
- **MCP tools** — listed as Connectors in the + menu of every conversation; a ready-made catalogue (Blender, Fusion, Canva, Figma, Notion, GitHub…) with a hosted install command that checks what is already there and only installs what is missing. Tools started by a command (`npx`, `uvx`…) run on a linked device: the Docker image ships without npm or npx.
- **GitHub access** — sign in with GitHub, then tick the organizations and repositories the AIs may publish to. No AI ever holds the token or pushes: `muxai-push` asks, you approve above the message field (with the Telegram code when it is sensitive), and the MuxAI server pushes.
- **Built-in browser** — on a linked machine with Chrome, Edge or Chromium, the AI drives a real (headless) browser with `muxai-nav`: open a page, read it, click, type, scroll, switch to phone size, take screenshots. You watch it live next to the conversation (full screen on a phone) and can take control at any time — to sign in, say — then hand it back.
- **Media workshop** — a built-in skill (tick it in a conversation's skills menu) for video editing, 3D and images done entirely from the command line, never by looking at a screen: ffmpeg for cutting, assembling, subtitles and music, Blender in background mode driven by Python, ImageMagick and Inkscape for pictures. The AI checks what is installed and asks before installing anything, checks its work with probes, contact sheets and small renders, and sends back the result. Video, sound and 3D files go up to 50 MB both ways and play right in the conversation.
- **Tools for Ollama and API models** — models that support tool calling get a calculator, web search and page reading (public addresses only), the files joined to the conversation, file and zip creation, and, when the connector names a linked device (agent started with `--allow bash`), a terminal whose every command you approve first. Turn them off per connector with "No tools".
- **Dictation that repairs itself** — pick a small model in Settings (a local one, Claude Haiku…): while you speak, it works out the misheard words, drops hesitations and keeps your last version. It never changes what you type, learns your own vocabulary from the words you fix, and can listen through the browser or VOX.
- **Voice mode** — with VOX installed from the Hub, the send button turns into a voice button when the field is empty: talk to the conversation's AI out loud and hear it answer sentence by sentence, hands-free or tap to talk, and interrupt it by speaking. Voices (imported from an audio file, or ElevenLabs) come from VOX. On Telegram, send a voice message and get the answer back as text and voice.
- **Telegram** — MuxAI as a bot: its button opens a mini app listing your conversations; pick one and keep talking in the Telegram chat, with the answer written live. Same conversations as the web. A Telegram account is linked only from the mini app, with a MuxAI session open.
- **Token savings** — effort level per conversation and project (+ menu: Auto, Low, Medium, High, Extra, Max, for Claude Code and Codex); short replies by default (Settings); CLI sessions resumed instead of resending the history; only the ticked MCP tools loaded; an AI waiting for your approval hands back after a minute instead of polling, and MuxAI pushes whenever you approve.
- **Two-step sign-in and passkeys** — an authenticator app with backup codes, or a fingerprint, a face or a security key instead of the password (passkeys need HTTPS).
- **Multi-account**, full-text search, archives, Markdown export, responsive interface.
- **Rich answers**: Markdown (nested lists, task lists, tables, code blocks with a copy button) and math formulas drawn natively as MathML, no external library.
- **Zero dependencies** — one `server.js`, one `index.html`, one agent file.

## Quick start

```bash
git clone https://github.com/Nesaris/MuxAI.git && cd MuxAI && node server.js
```

Open http://127.0.0.1:8787, create the administrator account, add a connector.

With Docker:

```bash
cp .env.example .env && docker compose up -d --build
```

From the [Nesaris Hub](https://github.com/Nesaris/Hub): **Extensions → MuxAI → Install**.

Installed by a Hub that has an AI, MuxAI gets an **IA du Hub** connector on deployment: every AI of the Hub (Ollama, API providers) is offered as a model, with nothing to type. Standalone, MuxAI works without it.

When MuxAI listens beyond the local machine, creating the first account requires a setup token: the one set in `MUXAI_SETUP_TOKEN`, otherwise one printed in the server log at startup.

## Security

- Put MuxAI behind HTTPS as soon as it leaves `127.0.0.1`.
- A CLI connector **runs commands** on the linked device. On the MuxAI server itself, Claude Code only does internal tasks (conversation titles) with no tools at all, and never works on a repository. CLI connectors are reserved for administrators by default.
- The AI and machine chosen are kept per conversation and per project. When that machine is offline, MuxAI says so and waits: it never sends the work to another machine.
- Passwords are hashed with scrypt; sessions use an `HttpOnly`, `SameSite=Strict` cookie; strict CSP. Keys and tokens are stored in the data directory and never sent back to the browser.

The interface is in French. Details, limits and what has not been tested yet are in the [full documentation](README.fr.md).

## License

[MIT](LICENSE)
