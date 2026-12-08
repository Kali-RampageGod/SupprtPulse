![SupportPulse](docs/images/banner.svg)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-8E75B2?logo=googlegemini&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?logo=vitest&logoColor=white)

SupportPulse is a customer support desk for small businesses. An AI agent answers from each shop's own knowledge base, and rules written in code decide when a person must take over.

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [How a message is handled](#how-a-message-is-handled)
- [Safety design](#safety-design)
- [Roles and permissions](#roles-and-permissions)
- [Evaluation](#evaluation)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)

## Features

| Area | What it does |
|---|---|
| Grounded answers | Retrieves the most relevant knowledge base chunks and cites the articles used |
| Human handoff | Escalates on trigger keywords, low confidence, missing sources, customer mood or prohibited topics |
| Multi-tenant | Each shop sees only its own conversations, articles, settings and audit log |
| Roles | Owner, Admin and Agent permissions checked on the server |
| Privacy | Basic redaction of personal data in customer text before it is embedded or sent to the model |
| Languages | English, Hindi and Marathi |
| Agent tools | Inbox, AI copilot drafts, canned replies, internal notes |
| Operations | Live updates, analytics, audit log and an evaluation suite |

## Screenshots

All screenshots use the seeded demo data.

### Support inbox
![Inbox with a Marathi conversation answered with a cited source](docs/images/inbox.png)

| Knowledge base | AI guardrails |
|---|---|
| ![Knowledge base](docs/images/knowledge-base.png) | ![Guardrail settings](docs/images/guardrails.png) |
| **Widget studio** | **Analytics** |
| ![Widget studio](docs/images/widget-studio.png) | ![Analytics](docs/images/analytics.png) |
| **Team and access** | **Sign in (demo mode)** |
| ![Team and access](docs/images/team.png) | ![Sign in](docs/images/sign-in.png) |

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["React app"]
    end
    subgraph Server["Express server"]
        AUTH["Auth, tenant and role checks"]
        API["REST API"]
        SSE["Live event stream"]
        RED["PII redactor"]
        RAG["Retrieval"]
        AGENT["Support agent"]
        GUARD["Guardrail engine"]
    end
    DB[("PostgreSQL")]
    GEM["Gemini API"]

    UI -->|Bearer token| AUTH --> API
    SSE -->|updates| UI
    API --> AGENT
    AGENT --> RED --> RAG
    RAG <-->|embeddings| GEM
    AGENT <-->|JSON reply| GEM
    AGENT --> GUARD --> API
    API <--> DB
    API --> SSE
```

## How a message is handled

```mermaid
sequenceDiagram
    participant C as Customer message
    participant S as Server
    participant R as Redactor
    participant K as Retrieval
    participant M as Gemini
    participant G as Guardrails
    participant H as Human agent

    C->>S: Question
    S->>R: Raw text
    R-->>S: Masked text
    S->>K: Masked question
    K-->>S: Up to 4 relevant chunks
    S->>M: Question, chunks and shop rules
    M-->>S: Reply, confidence, sentiment, citations
    S->>G: Check the model's decision
    alt Safe to answer
        G-->>C: AI reply with sources
    else Needs a person
        G-->>C: Fixed handoff message
        G->>H: Assigned conversation with reason
    end
```

### Retrieval

```mermaid
flowchart LR
    A["Active articles of one shop"] --> B["Sentence-aware chunks<br/>about 420 characters, 80 overlap"]
    B --> C["One embedding per chunk<br/>cached by content hash"]
    Q["Redacted question"] --> E["Question embedding"]
    C --> S["Cosine similarity"]
    E --> S
    S --> T["Top 4 above 0.28"]
```

## Safety design

The model can ask for a handoff, but it cannot cancel one that the code requires.

```mermaid
flowchart TD
    A["Model decision"] --> B{"Model asks to escalate?"}
    B -->|Yes| X["Hand off to a human"]
    B -->|No| C{"Trigger keyword?"}
    C -->|Yes| X
    C -->|No| D{"No sources in strict mode?"}
    D -->|Yes| X
    D -->|No| E{"Confidence below threshold?"}
    E -->|Yes| X
    E -->|No| F{"Frustrated or urgent,<br/>and confidence below 92?"}
    F -->|Yes| X
    F -->|No| Y["Send the AI reply"]
```

The confidence and mood rules can be switched on or off for each shop.

- **Escalated chats** send only the shop's fixed handoff message, never the model's own answer.
- **Citations** are filtered against the shop's real article IDs.
- **Internal notes** are never included in copilot drafts.
- **Passwords** are salted and hashed with scrypt.
- **Sessions** are HMAC-signed tokens kept in memory, valid for up to 12 hours.
- **Demo shops** cannot be claimed unless the server explicitly allows it.

### Redaction example

```
Input:  Call 09876543210 or mail asha@example.com
Sent:   Call [REDACTED_PHONE] or mail [REDACTED_EMAIL]
```

## Roles and permissions

| Action | Owner | Admin | Agent |
|---|:---:|:---:|:---:|
| Handle conversations and use the copilot | ✅ | ✅ | ✅ |
| Create canned replies, set own availability | ✅ | ✅ | ✅ |
| Edit knowledge base, guardrails and widget | ✅ | ✅ | ❌ |
| Delete canned replies, run evaluations | ✅ | ✅ | ❌ |
| Manage team members | ✅ | ✅ | ❌ |
| Manage Owners | ✅ | ❌ | ❌ |

A shop always keeps at least one Owner.

## Evaluation

![Evaluation results](docs/images/eval-results.svg)

The suite in `src/data/evalDataset.ts` has 40 labeled questions, including casual mixed-language ones. It runs the same agent code as the app.

```bash
npm run eval
npm run eval -- --live
```

The first command is an offline word-matching check and scores lower. The second calls Gemini and needs an API key.

**How to read these numbers**

- The first 30 questions were used while improving the agent, so they are not an unseen test.
- Of the 10 added last, 9 passed on the first run.
- Each demo shop has only a few articles, which makes retrieval easy.
- Model output can differ between runs.

**What the evaluation caught:** all knowledge base chunks were being sent to the embedding model as one input, which returned one combined vector instead of one per chunk. Fixing this, and making the evaluation use the app's own prompt, raised escalation accuracy on the original 30 cases from 50% to 97%.

## Getting started

**You need:** Node.js 22.12 or newer, PostgreSQL, and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
git clone https://github.com/Kali-RampageGod/SupprtPulse.git
cd SupprtPulse
npm install
createdb supportpulse
cp .env.example .env
npm run dev
```

On Windows PowerShell, use `copy .env.example .env`. If `createdb` is not found, run `CREATE DATABASE supportpulse;` in pgAdmin.

Set `GEMINI_API_KEY` and `DATABASE_URL` in `.env` before `npm run dev`, then open `http://localhost:3000` and create a shop.

To try the demo shops on your own machine, set `ALLOW_DEMO_CLAIM="true"`. Never set it on a public server.

### Checks

```bash
npm test
npm run lint
npm run build
```

## Configuration

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | For AI features | Used only on the server |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `GEMINI_MODEL` | No | Reply model, default `gemini-3.5-flash-lite` |
| `SESSION_SECRET` | No | At least 16 characters; keeps sessions valid across restarts |
| `ALLOW_DEMO_CLAIM` | No | `true` enables the demo shops |
| `PORT` | No | Default `3000` |

## API reference

Routes under `/api/tenants/:tenantId` require a Bearer token for that shop.

| Group | Routes |
|---|---|
| Public auth | `GET /api/auth/workspaces`, `POST /api/auth/claim`, `POST /api/auth/register`, `POST /api/auth/login` |
| Session | `GET /api/auth/me`, `GET /api/state` |
| Live events | `GET …/events` |
| Knowledge base | `POST …/kb`, `PUT …/kb/:articleId`, `DELETE …/kb/:articleId` |
| Settings | `PUT …/guardrails`, `PUT …/widget` |
| Team | `POST …/team`, `PATCH …/team/:memberId`, `DELETE …/team/:memberId` |
| Canned replies | `POST …/macros`, `DELETE …/macros/:macroId` |
| Conversations | `POST …/conversations`, `POST …/conversations/:conversationId/messages`, `PATCH …/conversations/:conversationId` |
| AI and evaluation | `POST …/ai/sandbox`, `POST …/ai/copilot-draft`, `POST …/eval/run` |

## Project structure

```
├── server.ts                  Express app and API routes
├── scripts/eval.ts            Command-line evaluation
├── src
│   ├── server
│   │   ├── agent.ts           Prompt and model call
│   │   ├── rag.ts             Chunking, embeddings, ranking
│   │   ├── guardrailsEngine.ts
│   │   ├── piiRedactor.ts
│   │   ├── auth.ts
│   │   ├── permissions.ts
│   │   └── store.ts           PostgreSQL persistence
│   ├── components             React screens
│   ├── data                   Demo data and evaluation cases
│   └── lib                    API client and helpers
└── tests                      Vitest unit tests
```

## Known limitations

- All data is stored as one `JSONB` document, so only one server instance is safe and a failed save is only logged.
- Redaction uses patterns. It does not catch names and can miss or wrongly mask some text. The copilot sends the customer's name and company to the model.
- There is no public customer widget yet. The widget screen is a simulator for signed-in staff, and its embed snippet is a placeholder.
- Embeddings are cached in memory and rebuilt after a restart.
- There is no rate limiting, password reset or forced change of temporary passwords.
- It has been run for local development only.

## Roadmap

- [ ] Relational tables for shops, users, conversations and messages
- [ ] Public embeddable widget with its own limited access
- [ ] Rate limiting and password reset
- [ ] Larger evaluation set written by people outside the project
- [ ] Deployment guide
