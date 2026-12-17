# SupportMind AI – The Customer Support Agent That Never Forgets

SupportMind AI is a full-stack customer support platform built around **Hindsight by Vectorize** persistent memory, **Meta Llama (`meta-llama/llama-3.3-70b-instruct`) via OpenRouter**, **SQLite** structured ticketing, and a **React + TypeScript** SaaS interface.

## Core Architecture

```
Customer Message
  → Express Bearer Auth & Customer ID Verification
  → Hindsight RECALL (Isolated Bank: supportmind-customer-<ID>)
  → Hindsight REFLECT (Synthesize recurring patterns when memories exist)
  → SQLite Prior Attempts Check (Failed vs Succeeded solutions)
  → OpenRouter API (https://openrouter.ai/api/v1 · meta-llama/llama-3.3-70b-instruct)
  → Save Message, Ticket & Suggested Step in SQLite
  → Hindsight RETAIN (Persist interaction & outcome)
  → Auto-Escalate if >= 2 failed solutions or hardware safety hazard
```

## Technology Stack

- **Persistent Memory**: Hindsight by Vectorize (`@vectorize-io/hindsight-client`) — `retain`, `recall`, `reflect`, `listMemories`, `createBank`
- **LLM Inference**: Meta Llama via OpenRouter (`https://openrouter.ai/api/v1`, model `meta-llama/llama-3.3-70b-instruct`)
- **Backend**: Node.js + Express.js + TypeScript (`tsx` / `node`)
- **Database**: SQLite (`better-sqlite3`) for customers, orders, sessions, tickets, troubleshooting attempts, escalations, and memory operation logs
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 + Lucide Icons

## Environment Variables

Configure these server-side environment variables in `.env` or AI Studio Secrets:

```bash
OPENROUTER_API_KEY=your_openrouter_api_key
HINDSIGHT_API_URL=https://api.hindsight.vectorize.io
HINDSIGHT_API_KEY=your_hindsight_api_key
ADMIN_PASSCODE=your_admin_passcode
```

- **OpenRouter**: https://openrouter.ai/ (API Base URL: `https://openrouter.ai/api/v1`, Model ID: `meta-llama/llama-3.3-70b-instruct`)
- **Hindsight Cloud**: https://ui.hindsight.vectorize.io/ (check promotional code `MEMHACK1218` eligibility in Hindsight Cloud)
- **Band AI Desktop**: Download separately from https://www.band.ai per hackathon rules.

## Running Locally

```bash
npm install
npm run dev
```

The application serves both the API and React frontend on `http://localhost:3000`.

## Running Automated Verification Tests

```bash
npx tsx tests/verify-core.ts
```

## Demonstration Accounts

- **Customer C101**: Maya Lin (password: `demo-c101` or one-click Demo Sign In) — AeroBook Pro 16 Laptop
- **Customer C102**: David Park (password: `demo-c102` or one-click Demo Sign In) — SmartHome Hub X2
- **Admin Console**: Uses `ADMIN_PASSCODE` from environment variables (or first-run inline Admin Claim if unset).
