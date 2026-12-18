# MailPal (`inventorypal-email`)

Platformă dedicată de igienă, validare, consimțământ GDPR (append-only ledger) și pregătire a campaniilor comerciale pentru magazinele conectate în SuppliKit (`https://mailpal.inventorypal.ro`).

## Arhitectură de Producție (Hetzner `supplikit-prod`)

- **Host:** `supplikit-prod` (`100.77.227.95` Tailscale, Ubuntu 24.04, Nginx + Cloudflare SSL)
- **Runtime & Director:** user `mailpal`, `/srv/mailpal/current`, `.env.production -> /srv/mailpal/shared/.env.production`
- **Procese PM2:**
  - `inventorypal-email-api` (`:3001`) — HTTP API & webhooks (`SuppliKit`, `Elastic Email`, `SES SNS`)
  - `inventorypal-email-worker` (`:3002`) — BullMQ `email-verification`, `typo-scan`, `gmail-scan`
  - `inventorypal-email-import-worker` (`:3003`) — BullMQ `inventorypal-import` (comenzi + consimțământ SuppliKit)
- **Bază de date & Cozi:** MariaDB 10.11 (`mailpal`), Redis 7 (`127.0.0.1:6379`, `REDIS_DB=2`)
- **Model operațional:** *One-Time Catch-Up + Event-Driven Hooks* (fără cron-uri zilnice recurente pe Gmail; sincronizarea comenzilor, consimțământului și a evenimentelor de livrare se face prin webhook-uri dedicate).
- **Siguranță trimitere:** `MARKETING_SES_SEND_ENABLED=false` (blocat în cod și validare env până la etapa explicită de go-live SES).

## Comenzi Principale

```bash
# Dezvoltare locală
npm install
cp .env.example .env
npm run migration:run
npm run start:dev

# Teste și build complet (Angular 20 + NestJS 10)
npm test -- --runInBand
npm run build

# Operare producție (Hetzner supplikit-prod prin cheia SSH ~/.ssh/hetzner-supplikit)
npm run preflight:prod
./scripts/check-production-queues.sh
npm run deploy:prod
npm run deploy:frontend
```

## Eligibilitate Campanii & Consimțământ

1. **Eligibilitate implicită (fără blocaj pe clienți noi):** `emails.sendEligibility = 'safe_to_send'` (validare internă 4 straturi / ZeroBounce, fără hard bounce / unsubscribe / abuse din Elastic Email sau Gmail). `MARKETING_CAMPAIGN_REQUIRE_CONSENT=false` implicit.
2. **Colectare consimțământ din magazine (`INVENTORYPAL_CONSENT_IMPORT_ENABLED=true`):** bifele reale de la checkout sunt salvate în ledger-ul append-only (`consented` cu dovada GDPR completă), fără a bloca clienții care comandă fără bifă.

## Licență

UNLICENSED - Proprietary
