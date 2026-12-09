<div align="center">

# 🧠 NEXUS AI

### Private, verifiable AI for your documents

**Ask your documents anything. Every answer is cited, every claim is checked, and the AI runs entirely on your own machine.**

[![Live demo](https://img.shields.io/badge/▶_Live_demo-nexus.acinonyx--gopher.ts.net-8B5CF6?style=for-the-badge)](https://nexus.acinonyx-gopher.ts.net)
[![Release](https://img.shields.io/github/v/release/perarasu2713/nexus-ai?style=for-the-badge&color=EC4899)](https://github.com/perarasu2713/nexus-ai/releases)

![Python](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_+_pgvector-4169E1?logo=postgresql&logoColor=white)
![Ollama](https://img.shields.io/badge/Ollama-Qwen_2.5-000000)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-3D-black?logo=threedotjs)

![Dashboard](docs/screenshots/dashboard.png)

<sub>The live demo runs on the author's own hardware through Tailscale Funnel, so it is online when the host machine is on. Ask for a demo slot if the link is offline.</sub>

</div>

---

## 📑 Contents

- [Why NEXUS AI](#-why-nexus-ai)
- [Features](#-features)
- [Screenshots](#-screenshots)
- [How it works](#-how-it-works)
- [Tech stack](#-tech-stack)
- [Getting started](#-getting-started)
- [Going live](#-going-live-share-a-public-link)
- [Configuration](#-configuration)
- [API reference](#-api-reference)
- [Security](#-security)
- [Release history](#-release-history)
- [Roadmap](#-roadmap)

---

## 💡 Why NEXUS AI

Most AI document tools ask you to trust them. NEXUS AI is built so you **don't have to**:

| Problem with typical AI tools | How NEXUS AI solves it |
|---|---|
| Your files are sent to an external AI company | A **local LLM** (Ollama + Qwen 2.5) does all the work, so documents never leave your server |
| Answers sound confident but may be invented | **Inline citations** on every line, a **grounding score**, and **Source Lens** to see the exact passage |
| AI answers more than you asked | **Scope-controlled answers**: only what was asked, at the depth asked |
| Extracting data from many files is manual work | **Extraction Studio** turns documents into a **verified spreadsheet** |
| Simple chatbots can't research | A **Research Agent** that plans, investigates, reflects and writes a cited report on its own |

---

## ✨ Features

### 🤖 AI that reasons over your documents

- **Cited answers (RAG):** every answer uses only the workspace's documents and cites the exact file and page as `[1]`, `[2]`
- **Answers scoped to the question:** "list my certifications" returns only certifications; "explain this project in detail" returns a full, structured explanation of that project only
- **Clear formatting:** single facts in one sentence; detailed answers as an opening sentence plus bullet points, with a citation on every line
- **⚡ Deep RAG:** LLM **multi-query expansion**, **Reciprocal Rank Fusion** across hybrid searches, and **cross-encoder re-ranking** (`ms-marco-MiniLM-L-6-v2`)
- **Small-to-big retrieval:** small documents are read in full, so no detail is missed
- **🛡️ Grounding verification:** every answer sentence is compared with the individual source sentences, giving a **confidence score** (on a real answer: 48% → 82% after moving to sentence-level evidence) and flagging weakly supported sentences
- **🩻 RAG X-Ray:** a live view of the pipeline under every answer (expand → retrieve → re-rank → generate → verify) with real timings, scores and tokens per second
- **Streaming:** answers stream token by token over Server-Sent Events, with Stop and Regenerate
- **Conversation memory:** follow-up questions like *"what technologies did it use?"* understand earlier turns

### 🧾 Extraction Studio: documents → verified spreadsheet

Pick a template (**Resume screening, Invoices, Contract review, Policy & compliance**) or define your own fields, select up to 25 documents, and NEXUS fills **one row per document**, live.

- **Every value is checked word for word** against the passage it came from, with no AI in the verification step:
  - ✅ **Verified:** found in the cited passage (wrong citations are corrected automatically)
  - ⚠️ **Needs review:** could not be confirmed. This catches invented values, such as a wrong CGPA or a garbled email address
  - **—** not in the document
- **Unicode-aware checking:** PDF dashes, line breaks and lists (`A; B; C`) are handled, while invented numbers are still flagged
- **Click any cell** to see the proof highlighted in the original PDF
- **Export** to Excel (CSV), CSV with evidence (status and page per value), or JSON, with formula-injection protection
- **Save your own templates**; values are never stored on the server

### 🔬 Research Agent (agentic RAG)

Give it a goal and it works on its own:
1. **Plans** 3–5 focused, self-contained research questions
2. **Researches** each one (hybrid search, re-ranking, full-document reading)
3. **Reflects**, rewriting failed questions or adding a follow-up investigation when it finds a gap
4. **Writes** a structured report, one section per question, using only on-topic findings
5. **Verifies** the report against its sources

Every step streams live on an agent timeline; reports can be copied or downloaded as Markdown.

### 🔍 Verify everything

- **Source Lens:** click any citation to open the original PDF page with the cited passage highlighted (pdf.js, rendered privately in the browser)
- **Grounding badge** on every answer and report
- **✓ / ⚠ status** on every extracted value

### 🎓 Learn and explore

- **Quiz Lab:** turns any document into a multiple-choice quiz (5, 8 or 10 questions; easy to hard) with explanations, a score ring and *View in source* links
- **🌌 Knowledge Galaxy:** a 3D map of your knowledge. Passages become stars placed by meaning (384-D embeddings → 3-D with **PCA**), topics form nebulae found with **k-means** and named with **TF-IDF**, and *probing* a question draws beams to its nearest passages
- **One-click AI summary** for any document

### 📂 Documents

- Drag-and-drop **multi-file upload** (PDF and DOCX, up to 10 MB each)
- **Background processing** with live status (Processing → Ready / Failed)
- Preview, download, delete; only fully processed documents are ever searched

### 👥 Teams, accounts and security

- **Workspaces** with roles (owner, admin, editor, viewer), **email invitations**, member management and ownership transfer
- **Organizations** (backend) for managing many workspaces
- **Auth:** short-lived JWT in memory plus a **rotating HttpOnly refresh cookie**, account lockout after repeated failures
- **Email verification, password reset and invites** over real SMTP (Gmail in production, Mailpit for local testing)
- **Active sessions:** sign out other devices; a password reset ends every session
- **Audit log** that records metadata only: never passwords, tokens, questions or document text

### 🌐 Live mode

- **One command** (`start-live.ps1`) builds the website, starts the local AI and publishes NEXUS at a **fixed public HTTPS link** with Tailscale Funnel
- Website and API served from **one address**: no CORS issues, secure first-party cookies
- **Hardened for the public internet:** scanner requests for `/.env`, `/.git/config`, `/backup.sql` and similar get `404`

---

## 📸 Screenshots

| AI chat with citations | Documents |
|---|---|
| ![Chat](docs/screenshots/chat.png) | ![Documents](docs/screenshots/documents.png) |

| One-click AI summary | Dashboard |
|---|---|
| ![Summary](docs/screenshots/summary.png) | ![Dashboard](docs/screenshots/dashboard.png) |

**Extraction Studio:** choose fields, and every document becomes a verified, cited spreadsheet row.

![Extraction Studio](docs/screenshots/extraction-studio.png)

**Research Agent:** give it a goal and watch it plan, research, reflect, write and verify a cited report.

![Research Agent](docs/screenshots/research-agent.png)

**RAG X-Ray + Deep RAG:** the advanced retrieval pipeline, live, with a hallucination check on every answer.

![RAG X-Ray](docs/screenshots/rag-xray.png)

**Source Lens:** see the cited passage highlighted in the original PDF.

![Source Lens](docs/screenshots/source-lens.png)

**Knowledge Galaxy:** every passage is a star, positioned by meaning.

![Knowledge Galaxy](docs/screenshots/galaxy.png)

**Quiz Lab:** the AI writes a quiz from your document and links every question to its source.

![Quiz Lab](docs/screenshots/quiz-lab.png)

---

## 🏗️ How it works

### System overview

```mermaid
flowchart LR
    U[Browser<br/>React 19 + Tailwind] -->|HTTPS · REST + SSE| API[FastAPI]

    subgraph Backend
        API --> AUTH[Auth & RBAC<br/>JWT + rotating cookie]
        API --> DOCS[Document pipeline<br/>background task]
        API --> RAG[RAG + Deep RAG]
        API --> AGENT[Research Agent]
        API --> EXTRACT[Extraction Studio]
        DOCS --> EXT[Extract<br/>pypdf / python-docx]
        EXT --> CH[Chunk]
        CH --> EMB[Embed<br/>all-MiniLM-L6-v2]
        RAG --> RET[Hybrid search<br/>vector + keyword]
        RAG --> RR[Cross-encoder<br/>re-rank]
        RAG --> LLM[Ollama<br/>Qwen 2.5]
        AGENT --> RAG
        EXTRACT --> RET
        EXTRACT --> LLM
        API --> MAIL[SMTP email]
    end

    EMB --> DB[(PostgreSQL<br/>+ pgvector)]
    RET --> DB
    AUTH --> DB
```

### How a question is answered

1. The question is embedded and matched against the workspace's chunks (vector + keyword **hybrid** score). With Deep RAG, it is first rewritten into extra queries, fused with RRF `score = Σ 1/(60 + rank)` and re-ranked by a cross-encoder.
2. Small documents are expanded to their full text; passages are numbered `[1]…[n]`.
3. The local LLM answers **only from those sources**, following scope and formatting instructions placed right after the question.
4. Tokens stream to the browser over SSE; each sentence is then checked against the source sentences for the **grounding score**.
5. The answer, citations and pipeline trace are saved; the audit log records counts only.

### How Extraction Studio fills a table

```mermaid
flowchart LR
    F[Fields + documents] --> E[Evidence<br/>full read or field-targeted search]
    E --> L[One local LLM call<br/>JSON mode, cited values]
    L --> V{Word-for-word check<br/>in cited passage}
    V -->|found| OK[✅ Verified]
    V -->|found elsewhere| FIX[✅ Citation corrected]
    V -->|not found| W[⚠️ Needs review]
    OK & FIX & W --> T[Live table → CSV / JSON]
```

### Research Agent loop

**Plan** (JSON mode) → **Research** each question with one global source registry → **Reflect** (self-correct or add a follow-up) → **Write** from on-topic findings only → **Verify** with the grounding check.

---

## 🧰 Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, three.js, pdf.js, react-markdown, react-dropzone, lucide-react |
| Backend | FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, Server-Sent Events |
| Database | PostgreSQL (Supabase) + pgvector |
| AI | Ollama (`qwen2.5:3b`, configurable), sentence-transformers (`all-MiniLM-L6-v2`), cross-encoder (`ms-marco-MiniLM-L-6-v2`) |
| Documents | pypdf, python-docx |
| Email | Gmail SMTP (production), Mailpit (local testing) |
| Deployment | Tailscale Funnel (public HTTPS), PowerShell launcher |

---

## 🚀 Getting started

### Prerequisites
- Python 3.11+ and Node.js 20+
- A PostgreSQL database with **pgvector** (a free Supabase project works)
- [Ollama](https://ollama.com)
- Optional: [Mailpit](https://mailpit.axllent.org) to test emails locally

### 1. Clone
```bash
git clone https://github.com/perarasu2713/nexus-ai.git
cd nexus-ai
```

### 2. Local AI model
```bash
ollama pull qwen2.5:3b
```
The model is set in `backend/ai_config.json` (or the `NEXUS_LLM_MODEL` environment variable). `qwen2.5:7b` is more detailed; `3b` is about twice as fast.

### 3. Backend
```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate    macOS/Linux: source venv/bin/activate
pip install -r requirements.txt

cp .env.example .env          # then fill in your own values (see Configuration)
alembic upgrade head          # create the database tables
uvicorn app.main:app --reload
```
API docs: http://localhost:8000/docs

### 4. Frontend
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 and create an account.

---

## 🌐 Going live (share a public link)

NEXUS needs about 4–5 GB of RAM for its local models, more than free cloud hosts provide. **Live mode** publishes it from your own machine at a fixed HTTPS address, for free.

**One-time setup**
1. Install [Tailscale](https://tailscale.com/download) and log in
2. In the admin console, enable **MagicDNS** and **HTTPS certificates** (DNS page), and optionally rename the machine (it becomes part of the link)
3. Run `tailscale funnel 8000` once and approve Funnel, then press Ctrl+C

**Every time**
```powershell
.\start-live.ps1             # builds the website and goes live
.\start-live.ps1 -SkipBuild  # faster, reuses the last build
```
The script checks the tools, starts Ollama, builds the frontend, enables Funnel and starts NEXUS in production mode with the correct public URL. Your `.env` is not modified.

To stop sharing: press Ctrl+C, then run `tailscale funnel reset`.

---

## ⚙️ Configuration

`backend/.env` (copy from `.env.example`):

| Variable | Example | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql://…` | PostgreSQL with pgvector |
| `JWT_SECRET_KEY` | 32+ random characters | Signs access tokens |
| `ENVIRONMENT` | `development` / `production` | Production enables secure cookies and requires SMTP |
| `FRONTEND_BASE_URL` | `http://localhost:5173` | Base for links in emails |
| `CORS_ORIGINS` | `["http://localhost:5173"]` | Allowed browser origins |
| `EMAIL_BACKEND` | `console` / `smtp` | `console` prints emails in the terminal |
| `EMAIL_FROM` | `NEXUS AI <you@gmail.com>` | Sender |
| `SMTP_HOST` / `SMTP_PORT` | `smtp.gmail.com` / `587` | Mail server (`localhost` / `1025` for Mailpit) |
| `SMTP_STARTTLS` | `true` | Required for Gmail |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | Gmail address / 16-character app password | Never commit these |

Live mode adds `NEXUS_SERVE_FRONTEND=true` and sets `ENVIRONMENT`, `FRONTEND_BASE_URL` and `CORS_ORIGINS` for its own window only. `frontend/.env.live` sets `VITE_API_URL=/api/v1` for the single-address build.

---

## 🔌 API reference

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/v1/auth/register` · `/login` · `/refresh` | Accounts and sessions |
| `POST` | `/api/v1/auth/verify-email` · `/forgot-password` | Email verification and password reset |
| `POST` | `/api/v1/documents/upload` | Upload a document (processed in the background) |
| `GET` | `/api/v1/documents?workspace_id=` | List documents with status |
| `POST` | `/api/v1/documents/{id}/summary` | AI summary |
| `POST` | `/api/v1/documents/{id}/quiz` | Generate a quiz |
| `GET` | `/api/v1/documents/{id}/chunks/{chunk_id}` | Cited passage (Source Lens) |
| `POST` | `/api/v1/conversations/{id}/messages/stream` | Ask a question (SSE; `deep` flag for Deep RAG) |
| `POST` | `/api/v1/agent/research` | Research Agent (SSE: plan → research → reflect → write → verify) |
| `POST` | `/api/v1/extract/run` | Extraction Studio (SSE: one verified row per document) |
| `GET` | `/api/v1/galaxy?workspace_id=` · `POST /galaxy/probe` | 3-D knowledge map and semantic probe |
| `GET` | `/api/v1/stats?workspace_id=` | Dashboard numbers |
| `GET` | `/api/v1/audit-logs` | Activity log |
| `GET` | `/api/v1/health` | Health check |

The full interactive reference is at `/docs` while the backend is running.

---

## 🔒 Security

- **Tokens:** access tokens live in memory only; refresh tokens are HttpOnly, `SameSite=strict` cookies that rotate on every use and are `Secure` outside development
- **Accounts:** hashed passwords, lockout after repeated failures, single-use hashed tokens for verification, reset and invitations; a password reset ends all sessions
- **Isolation:** every document, chunk, conversation and extraction is scoped to a workspace the user belongs to (404 for outsiders, 403 for insufficient role)
- **Privacy:** documents are processed by a local model; the audit log stores metadata only; Extraction Studio values are never stored on the server
- **Exports:** CSV cells are neutralised against spreadsheet formula injection
- **Public deployment:** only the built website and the API are served; hidden and file-like paths that don't exist return 404; secrets stay in `.env`, which Git ignores
- **Schema changes** go through reviewed Alembic migrations only

---

## 🗓️ Release history

| Version | Highlights |
|---|---|
| **v2.4.0** | 🌐 Live mode: one-command public deployment with Tailscale Funnel, single-address serving, scanner-path hardening |
| v2.3.1 | Unicode-aware extraction verification, frozen table column |
| **v2.3.0** | 🧾 **Extraction Studio**: documents → verified, cited spreadsheet with CSV/JSON export |
| v2.2.2 | Bullet-point answers with a citation on every line |
| v2.2.1 | Sentence-level grounding (48% → 82% on the same answer) |
| **v2.2.0** | 🔬 **Research Agent**, answers scoped to the question, full-document reading, Gmail SMTP |
| v2.1.0 | 🌌 Knowledge Galaxy |
| v2.0.x | ⚡ Deep RAG + 🩻 RAG X-Ray |
| v1.2.0 | 🎓 Quiz Lab |
| v1.1.0 | 🔍 Source Lens |
| v1.0.0 | Core platform: auth, workspaces, teams, uploads, streaming cited chat, dashboard, audit log |

See all [releases](https://github.com/perarasu2713/nexus-ai/releases).

---

## 🗺️ Roadmap

- [ ] Automated test suite (pytest + Vitest) and CI pipeline
- [ ] Evaluation set to measure answer accuracy across releases
- [ ] Docker Compose setup and GPU-backed cloud deployment
- [ ] OCR for scanned PDFs; TXT, Markdown and PPTX support
- [ ] Organization management UI
- [ ] Saved extraction runs and quiz history
- [ ] Row-level security policies in Supabase

---

## 👤 Author

**Perarasu M** · B.Tech Information Technology

Built end to end, from the database schema and authentication to retrieval, agents, verification and deployment.

If you found this project useful, consider giving it a ⭐
