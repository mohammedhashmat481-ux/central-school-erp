# Qelvora School CRM Platform & AI Assistant Portal

A unified, self-contained educational portal featuring secure Face Recognition Authentication for school management and the **Qelvora AI Assistant** (NCERT dynamic selectors, Question Paper Generator, and Topic Summary Generator).

---

## Architecture Overview

Unified npm workspaces monorepo (`apps/web`, `services/gateway`, and embedded PostgreSQL via Prisma):
1. **Frontend (`apps/web`)**: React (Vite) running on port `3600` (proxies `/api` and `/uploads` to Gateway).
2. **Gateway API (`services/gateway`)**: Node.js + Express + Socket.io + Prisma ORM running on port `8010`.
3. **Database**: PostgreSQL (built-in embedded Postgres on port `5435` via `npm run dev:db`, or external PostgreSQL URL in `services/gateway/.env`).

---

## Deploying to Another School from Git

Follow these steps whenever you clone this repository for a new school — all ERP, Teacher, Parent/Student, Attendance, Fees, Timetable, Notice, and Online Exam features work identically out of the box:

### Prerequisites
- **Node.js** (v18+ or v20+)
- **npm** (workspaces enabled)

### Step 1: Clone & Install Dependencies
```bash
git clone https://github.com/mohammedhashmat481-ux/qelvora-school-erp.git
cd qelvora-school-erp
npm install
```

### Step 2: Configure Environment Files
1. Copy `services/gateway/.env.example` to `services/gateway/.env` and customize `JWT_SECRET` (and optional `GEMINI_API_KEY` / `GROQ_API_KEY` for AI features).
2. Copy `apps/web/.env.example` to `apps/web/.env`.

### Step 3: Initialize Database & Clean Fresh-School Admin
Start PostgreSQL (`npm run dev:db`), sync the schema, and seed **only** a clean Admin account + School Settings (no demo students or fake exams):
```bash
npm run dev:db
npx prisma db push --workspace=services/gateway
npm run db:fresh-school
```
*(Optional: You can pass environment variables `SCHOOL_NAME="Sunrise Public School"`, `SCHOOL_BOARD="CBSE"`, `ADMIN_EMAIL="admin@sunriseschool.edu"`, `ADMIN_PASSWORD="YourPassword"` before running `npm run db:fresh-school`. If you want sample demo data instead, run `npm run db:seed`.)*

### Step 4: Start & Configure the New School
```bash
npm run dev
```
- **Web Portal**: `http://localhost:3600`
- **Gateway API**: `http://localhost:8010/api/health`

After signing in as Admin:
1. Go to **Admin Panel -> School Settings** to set the new school's Name, Logo, Board, Timings, and Period structure.
2. Go to **Academic Management -> Bulk Upload Students (Excel/CSV)** to upload the school's roster — classes (including `11th`/`12th` Science/Commerce/Arts streams & sections like `PCMB`, `PCMC`, `CEBA`, `CSBA`) and parent/student logins are created automatically.

---

## AI Assistant (Voice & Text School-Wide Copilot)

The **AI Assistant** is an intelligent assistant accessible across the entire Qelvora School CRM for Principals, Admins, Teachers, Parents, and Students. It supports simultaneous voice and text interactions, multi-lingual operation (English, Hindi, Kannada), and live read-only querying of the school database.

### Free Tier vs. Premium Tier (Gemini 3.5 Flash)
The assistant supports dynamic tier switching via configuration or the Admin Panel without restarting or redeploying the server:

| Feature | Free Tier | Premium Tier |
|---|---|---|
| **LLM Model** | Configured via `LLM_MODEL_FREE` (e.g., `gemini-1.5-flash`) | Configured via `LLM_MODEL_PREMIUM` (default: **Gemini 3.5 Flash** `gemini-3.5-flash`) |
| **TTS Audio** | Native Browser `speechSynthesis` (Zero API / bandwidth cost) | Gemini / Google Cloud / ElevenLabs TTS with natural prosody and SSML pauses |
| **Voice Streaming** | Full paragraph utterance | First-sentence queue streaming (speaks sentence 1 immediately with zero delay) |
| **Quota / 429 Handling** | Automatic exponential backoff + friendly busy response | Dedicated priority tier capacity |
| **Audio Fallback** | Native browser | Automatic fallback to browser synthesis if cloud TTS fails |
| **Daily Quotas** | Configurable (Default: 50 / user, 500 school total) | Configurable (Default: 200 / user, 5000 school total) |

### How to Switch Tiers in the Admin Panel
1. Log in as an Administrator or Principal.
2. Navigate to **Admin Panel** -> click **AI Assistant & Usage** tab (or direct URL `http://localhost:3600/admin?tab=ai_settings`).
3. Click either the **Free Tier** card or **Premium Tier** card.
4. The active tier changes immediately for all CRM users across the school with zero downtime.

### Cost Control & Rate Limiting
- **60-Second Query Cache**: Identical database queries (such as "teachers absent today") are cached in-memory for 60 seconds to eliminate redundant DB queries and LLM token usage.
- **Truncated History**: Limits prompt history to the last 6 turns (3 exchanges).
- **Text-Only Mode Savings**: Skips TTS audio generation completely when the user selects `Text only` reply mode.
- **Usage & Cost Dashboard**: Displays real-time KPIs for tokens processed, TTS characters, and estimated cost (USD / INR) with an audit log of recent inquiries.

### Configuration (`services/gateway/.env`)
```bash
# Active AI Tier ('free' | 'premium')
AI_TIER="free"

# Google Gemini API Key
GEMINI_API_KEY="your-gemini-api-key"

# Per-Tier Model IDs (Never hardcoded in code)
LLM_MODEL_FREE="gemini-1.5-flash"
LLM_MODEL_PREMIUM="gemini-3.5-flash"

# TTS Providers ('browser' | 'gemini' | 'elevenlabs')
TTS_PROVIDER_FREE="browser"
TTS_PROVIDER_PREMIUM="gemini"

# Optional ElevenLabs integration
ELEVENLABS_API_KEY=""
ELEVENLABS_VOICE_ID="21m00Tcm4TlvDq8ikWAM"

# Language Voices
AI_VOICE_EN="en-US-Journey-F"
AI_VOICE_HI="hi-IN-Neural2-D"
AI_VOICE_KN="kn-IN-Standard-A"

# Daily Limits & Caching
AI_USER_LIMIT_FREE="50"
AI_USER_LIMIT_PREMIUM="200"
AI_SCHOOL_LIMIT_FREE="500"
AI_SCHOOL_LIMIT_PREMIUM="5000"
AI_CACHE_TTL_SEC="60"
```

### Benchmark Test Questions
Test all three reply modes (`Voice only`, `Text only`, `Voice + Text`) with:
1. *"How many teachers are absent today?"*
2. *"Which students of class 10A are absent?"*
3. *"Who has pending fees?"*
4. *"What is the timetable of class 8B on Monday?"*

---

## License

MIT


