# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.9.25] - 2026-11-20
### Changed
- fix(wabot): auto-recover detached puppeteer frame and handle disconnected events

## [2.9.24] - 2026-11-06
### Changed
- fix(security): restrict exec to monitoring whitelist and sanitize file exfiltration paths

## [2.9.23] - 2026-11-02
### Changed
- feat(wabot): whitelist kakang fadil with dedicated academic antigravity persona

## [2.9.22] - 2026-10-30
### Changed
- fix(wabot): ignore whatsapp story and broadcast messages

## [2.9.21] - 2026-10-21
### Changed
- fix: bungkus client.sendMessage dengan try catch cegah uncaught exception

## [2.9.20] - 2026-10-21
### Changed
- feat(sec): fail-fast startup guard on WABOT_API_KEY

## [2.9.19] - 2026-10-17
### Changed
- fix(wabot): disable link preview on text messages to avoid puppeteer crashes

## [2.9.18] - 2026-10-15
### Changed
- docs: establish unified master AGENTS.md across ecosystem

## [2.9.17] - 2026-10-15
### Changed
- docs: align SOP with local laptop deploy guidelines

## [2.9.10] - 2026-10-08
### Changed
- fix: prevent sending to @lid

## [2.9.9] - 2026-10-07
### Changed
- fix(ai): resolve message author contact to standard @c.us phone number instead of @lid

## [2.9.8] - 2026-10-07
### Changed
- feat(ai): inject authorId into AI prompt for precise sender identification in WAGs

## [2.9.7] - 2026-10-07
### Changed
- fix(ai): implement per-chat concurrency lock to prevent SQLite database lock crash in Antigravity agent

## [2.9.6] - 2026-10-07
### Changed
- fix(ai): prevent infinity loop by ignoring msg.fromMe

## [2.9.5] - 2026-10-07
### Changed
- fix: remove duplicate fs and path imports that caused PM2 crash on v2.9.4

## [2.9.4] - 2026-10-07
### Changed
- fix(ai): implement proper UUID conversation mapping for persistent memory state

## [2.9.3] - 2026-10-07
### Changed
- fix(ai): update prompt engineering to prevent bot from repeatedly acknowledging system prompts

## [2.9.2] - 2026-10-07
### Changed
- feat(ai): map conversation state dynamically to WhatsApp chat ID

## [2.9.1] - 2026-10-07
### Changed
- fix(ai): restore modelName variable and implement strict RBAC for Antigravity tools

## [2.9.0] - 2026-10-07
### Changed
- feat(ai): completely replace google REST API with native Antigravity CLI (agy) integration

## [2.8.5] - 2026-10-07
### Changed
- fix(ai): resolve reference error caused by removing genAI variable

## [2.8.4] - 2026-10-07
### Changed
- fix(ai): bypass flawed google sdk using pure http fetch with x-goog-api-key

## [2.8.3] - 2026-10-07
### Changed
- fix(ai): migrate to unified genai sdk to support AQ API keys

## [2.8.2] - 2026-10-07
### Changed
- fix(ai): update hardcoded models to latest 2026 gemini models

## [2.8.1] - 2026-10-07
### Changed
- chore: add debug logger for incoming messages to verify wa id format

## [2.8.0] - 2026-10-07
### Changed
- feat(core): implement rbac, chatops exec, and gemini ai integration

## [2.7.0] - 2026-10-02
### Changed
- feat(ui): implement kta club dropdown and admin club management

## [2.6.1] - 2026-10-01
### Fixed
- fix(chore): remove Byte Order Mark (BOM) from `package.json` to guarantee clean JSON parsing across runtime tools.

## [2.6.0] - 2026-10-01
### Added
- feat(log): implement Winston logging system for WhatsApp bot gateway with stream capture and daily rotation.

## [2.5.8] - 2026-10-01
### Added
- Initial production release of Sangsakala WhatsApp Gateway Gen-2.
- Direct notification delivery to WhatsApp groups and individual recipients via `whatsapp-web.js`.
- Automated deployment reporting integration for `deploy.ps1` to WAG DEPLOY NOTIFICATION.
- Multi-format webhook support (`/webhook-kirim`, `/cek-nomor`, `/webhook/github`).
- GitHub webhook handler with rich formatted notifications for push, PR, and release events.
- Strict zero-emoji policy compliance for Discord-style plain-text notification formatting.
- Dynamic command listeners (`!wagid`, `!ping`) and automated group ID resolution.
- HTTP `/health` diagnostic endpoint with dynamic package version.

### Fixed & Refactored
- Modularized GitHub webhook handler into `github-webhook.js` with strict WhatsApp templates.
- Safe phone number resolution and post type logging.
