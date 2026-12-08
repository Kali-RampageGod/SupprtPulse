# SupportPulse

Multi-tenant AI customer support desk built with **TypeScript, React, Express, and Gemini** — featuring tenant-isolated authentication, server-side PII redaction, real embedding-based RAG retrieval, deterministic post-model guardrails, Server-Sent Events (SSE) live updates, and multilingual English / Hindi / Marathi support.

## Architecture & Core Safeguards

- **Authentication & True Multi-Tenant Isolation** (`src/server/auth.ts`, `server.ts`)
  - Operator passwords are salted and hashed server-side using `crypto.scrypt` with timing-safe verification (`crypto.timingSafeEqual`).
  - Sessions use HMAC-SHA256 signed `Authorization: Bearer` tokens stored in client memory (never `localStorage` or `sessionStorage`).
  - `GET /api/state` and every `/api/tenants/:tenantId/*` route run through `requireAuth` and `requireTenantAccess`, strictly scoping responses to the signed-in tenant and blocking cross-tenant requests with HTTP `403 Forbidden` plus an audit log entry.
- **Pre-LLM PII Redaction** (`src/server/piiRedactor.ts`)
  - Masks email addresses, US/international/Indian (`+91` / 10-digit) phone numbers, street addresses, payment card numbers, and Indian PAN/Aadhaar identifiers (`[REDACTED_EMAIL]`, `[REDACTED_PHONE]`, `[REDACTED_ADDRESS]`, `[REDACTED_CARD]`, `[REDACTED_ID]`) **before** any text reaches embeddings or Gemini inference.
- **Tenant-Scoped RAG Pipeline** (`src/server/rag.ts`)
  - Splits active Knowledge Base articles into overlapping sentence-aligned chunks (~420 chars with 80-char overlap).
  - Embeds chunks and redacted customer queries via Gemini `gemini-embedding-2` (`ai.models.embedContent`) with SHA-256 content-hash caching.
  - Ranks chunks by exact cosine similarity and passes only the Top-K chunks (with similarity scores) into the model set by `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).
- **Deterministic Post-Model Guardrails** (`src/server/guardrailsEngine.ts`)
  - Enforced in code **after** model output so code is never looser than the AI: keyword triggers (including Hindi/Marathi terms), confidence thresholds, zero-chunk retrieval under `strict_kb_only`, and frustration rules force human handoff regardless of model output.
  - Model-returned citations are filtered strictly against verified article IDs belonging to the active tenant.
- **Real-Time Updates via SSE** (`GET /api/tenants/:tenantId/events`)
  - Authenticated Server-Sent Events stream pushes tenant-scoped conversation, message, and guardrail updates in real time.
- **Multilingual Vendor Support (English, Hindi, Marathi)**
  - Includes a seeded **Sanskruti Handlooms** boutique workspace with Hindi (हिंदी) and Marathi (मराठी) delivery, silk care, COD, and UPI escalation workflows alongside **Acme Cloud** and **NordicPay**.

## Getting Started

```bash
npm install
cp .env.example .env
# Set GEMINI_API_KEY in .env (server-side only)
npm run dev
```

Open `http://localhost:3000`, claim one of the seeded workspaces (or register a new isolated shop), and sign in.

## Testing & Evaluation

Run unit tests for guardrails, PII redaction, RAG chunking/cosine math, and session auth:

```bash
npm test
```

Run the 30-question labeled evaluation harness (offline deterministic guardrail/PII checks, or `--live` with Gemini RAG):

```bash
npm run eval
npm run eval -- --live
```

Type-check and build for production:

```bash
npm run lint
npm run build
```

## Demo shops

Set `ALLOW_DEMO_CLAIM="true"` in `.env` on your own machine to claim the seeded demo shops. Leave it unset on a public server.

## Storage

Data is stored in PostgreSQL as a single JSONB document in the `app_state` table. Create a database and set `DATABASE_URL` in `.env`:

```bash
createdb supportpulse
```

Splitting the document into relational tables is the next planned milestone.
