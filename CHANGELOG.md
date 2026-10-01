# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.6.0] - 2026-10-01
### Changed
- feat(log): implementasi winston logging system

## [2.5.8] - 2026-10-01
### Added
- Initial production release of Sangsakala WhatsApp Gateway Gen-2.
- Direct notification delivery to WhatsApp groups and individual recipients via `whatsapp-web.js`.
- Automated deployment reporting integration for `deploy.ps1` to WAG DEPLOY NOTIFICATION.
- Multi-format webhook support (`/webhook-kirim`, `/cek-nomor`, `/webhook/github`).
- Strict zero-emoji policy compliance for Discord-style plain-text notification formatting.
- HTTP `/health` diagnostic endpoint with dynamic package version.
