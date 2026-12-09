<div align="center">

# 🧠 NEXUS AI

### Private, AI-powered document intelligence

Upload PDFs and Word documents, then ask questions in plain language.
NEXUS AI answers using **only your documents**, cites the **exact file and page**, and runs on a **local AI model**, so your data never leaves your server.

![Python](https://img.shields.io/badge/Python-3.12+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_+_pgvector-4169E1?logo=postgresql&logoColor=white)
![Ollama](https://img.shields.io/badge/Ollama-local_LLM-000000)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)

![Dashboard](docs/screenshots/dashboard.png)

</div>

---

## ✨ Features

### AI core
- **Retrieval-Augmented Generation (RAG):** answers grounded only in the workspace's documents
- **🤖 Research Agent (agentic RAG):** give it a goal and it works **autonomously**: it **plans** 3–5 research questions, **researches** each one (hybrid search + cross-encoder re-ranking), **reflects** on its findings and launches its own follow-up investigation when it finds a gap, then **streams a structured, fully cited report** and **verifies** it with a grounding check. Every step is shown live on an agent timeline, and the report can be downloaded as Markdown
- **🌌 Knowledge Galaxy:** an interactive **3D map of your knowledge**. Every passage becomes a star placed by its meaning (384-D embeddings → 3-D with **PCA**). Topics form glowing nebulae found with **k-means** and named with **TF-IDF**. *Probe* the galaxy with a question to watch semantic search happen: your query appears as a star and light beams connect it to its nearest passages
- **⚡ Deep RAG mode:** advanced retrieval pipeline with LLM **multi-query expansion**, **Reciprocal Rank Fusion** across hybrid searches, and **cross-encoder re-ranking** (`ms-marco-MiniLM-L-6-v2`)
- **🛡️ Grounding verification:** every answer sentence is checked against its sources with embeddings, giving a **confidence score**, and weakly supported sentences are flagged as possible hallucinations
- **🩻 RAG X-Ray:** a live, animated view of the pipeline under each answer (expand → retrieve → re-rank → generate → verify) with real timings, rewritten queries, per-passage semantic/keyword/re-rank scores, tokens per second and per-sentence grounding. It is saved with every answer
- **Hybrid search:** semantic vector search (pgvector, 384-dim MiniLM embeddings) combined with PostgreSQL full-text keyword ranking
- **Real citations:** every answer cites its sources as `[1]`, `[2]`, with file name, page number and the matching passage
- **🔍 Source Lens:** click any citation to open the original PDF page beside the chat, with the exact cited passage highlighted. It renders privately in the browser with pdf.js, includes zoom and page navigation, and works as a Preview for every document
- **Streaming answers:** tokens stream live over Server-Sent Events, with a Stop button
- **Conversation memory:** saved chat history, and follow-up questions understand the previous turns
- **Regenerate, copy, rename and delete** conversations
- **🎓 Quiz Lab:** turn any document into an interactive multiple-choice quiz (5, 8 or 10 questions; easy, medium or hard). You get instant feedback with explanations, a score ring with a result rating, a review of your mistakes, and a *View in source* link on every question that opens Source Lens
- **One-click AI summary:** overview, key points and important details for any document
- **Ask a single document:** restrict a chat to one file
- **Local and private:** uses Ollama (`qwen2.5:3b`), with no paid AI APIs

### Documents
- Drag-and-drop **multi-file upload** (PDF and DOCX, up to 10 MB each)
- **Background processing:** uploads return instantly, and the status updates live (Processing → Ready / Failed)
- Text extraction, chunking, embedding and indexing
- Download and delete; only fully processed documents are ever searched

### Teams and security
- **Workspaces** with roles: owner, admin, editor and viewer
- **Invitations** by email, member management and ownership transfer
- **Organizations** (backend): org admins can manage every workspace in the organization
- **Auth:** short-lived JWT in memory, plus a rotating HttpOnly refresh cookie
- Email verification, password reset, and active-session management (sign out other devices)
- **Audit log:** an activity feed that never stores passwords, tokens, questions or document text
- Soft-deleted workspaces can be restored for 30 days

---

## 📸 Screenshots

| AI chat with citations | Documents |
|---|---|
| ![Chat](docs/screenshots/chat.png) | ![Documents](docs/screenshots/documents.png) |

| One-click AI summary | Dashboard |
|---|---|
| ![Summary](docs/screenshots/summary.png) | ![Dashboard](docs/screenshots/dashboard.png) |

**Research Agent:** give it a goal and watch it plan, research, reflect, write and verify a cited report on its own.

![Research Agent](docs/screenshots/research-agent.png)

**Knowledge Galaxy:** every passage is a star, positioned by meaning. Ask a question and watch it find its nearest passages.

![Knowledge Galaxy](docs/screenshots/galaxy.png)

**RAG X-Ray + Deep RAG:** watch the advanced retrieval pipeline run live, with a hallucination check on every answer.

![RAG X-Ray](docs/screenshots/rag-xray.png)

**Quiz Lab:** the AI writes a quiz from your document, checks your answers, and links every question to its source.

![Quiz Lab](docs/screenshots/quiz-lab.png)

**Source Lens:** verify any answer by seeing the cited passage highlighted in the original PDF.

![Source Lens](docs/screenshots/source-lens.png)

---

## 🏗️ Architecture

```mermaid
flowchart LR
    U[User<br/>React 19 + Tailwind] -->|REST + SSE| API[FastAPI]

    subgraph Backend
        API --> AUTH[Auth & RBAC<br/>JWT + refresh cookie]
        API --> DOCS[Document pipeline<br/>background task]
        API --> RAG[RAG service]
        DOCS --> EXT[Extract text<br/>pypdf / python-docx]
        EXT --> CH[Chunk<br/>1000 chars, 200 overlap]
        CH --> EMB[Embed<br/>all-MiniLM-L6-v2]
        RAG --> RET[Hybrid retrieval<br/>vector + keyword]
        RAG --> LLM[Ollama<br/>qwen2.5:3b]
    end

    EMB --> DB[(PostgreSQL<br/>+ pgvector)]
    RET --> DB
    AUTH --> DB
```

**Research Agent loop**
1. **Plan:** the LLM splits the goal into focused research questions (JSON mode).
2. **Research:** each question is searched (hybrid + RRF) and re-ranked; the LLM writes short findings citing one global source registry.
3. **Reflect:** the LLM reviews all findings; if an important gap remains, it adds **one follow-up question by itself** and researches it.
4. **Write:** a structured report (summary, key findings, conclusion, gaps) streams with consistent [n] citations.
5. **Verify:** every report sentence is checked against the sources (grounding confidence).

**Deep RAG pipeline** (when ⚡ Deep RAG is on)
1. **Expand:** the local LLM rewrites the question into 2 extra search queries (JSON mode).
2. **Retrieve:** hybrid vector + keyword search runs for every query; results are merged with Reciprocal Rank Fusion, `score = Σ 1/(60 + rank)`.
3. **Re-rank:** a cross-encoder reads question + passage together and keeps the best passages.
4. **Generate:** the answer streams from the local LLM with numbered citations.
5. **Verify:** each answer sentence is embedded and compared with the sources to compute a grounding confidence.

**How a question is answered**
1. The question is embedded and matched against the workspace's chunks (vector + keyword hybrid score).
2. The top passages are numbered and sent to the local LLM with a strict "answer only from these sources" prompt.
3. Tokens stream back to the browser over SSE, with the source cards sent first.
4. The question, answer and citations are saved to the conversation; the audit log records only counts.

---

## 🧰 Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, three.js, pdf.js, react-markdown, react-dropzone, lucide-react |
| Backend | FastAPI, SQLAlchemy 2, Alembic, Pydantic |
| Database | PostgreSQL (Supabase) + pgvector |
| AI | Ollama (`qwen2.5:3b`), sentence-transformers (`all-MiniLM-L6-v2`) |
| Documents | pypdf, python-docx |
| Email (dev) | Mailpit |

---

## 🚀 Getting started

### Prerequisites
- Python 3.12+ and Node.js 20+
- A PostgreSQL database with the **pgvector** extension (a free Supabase project works)
- [Ollama](https://ollama.com) installed
- Optional: [Mailpit](https://mailpit.axllent.org) for testing emails locally

### 1. Clone
```bash
git clone https://github.com/YOUR_USERNAME/nexus-ai.git
cd nexus-ai
```

### 2. Local AI model
```bash
ollama pull qwen2.5:3b
```

### 3. Backend
```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate    macOS/Linux: source venv/bin/activate
pip install -r requirements.txt

cp .env.example .env          # then edit .env with your own values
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

## 🔌 Main API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/v1/auth/login` | Sign in |
| `POST` | `/api/v1/documents/upload` | Upload a document (processed in the background) |
| `GET` | `/api/v1/documents?workspace_id=` | List documents with status |
| `POST` | `/api/v1/documents/{id}/summary` | AI summary of a document |
| `POST` | `/api/v1/documents/{id}/quiz` | Generate a multiple-choice quiz (Quiz Lab) |
| `GET` | `/api/v1/documents/{id}/download` | Download the original file |
| `GET` | `/api/v1/documents/{id}/chunks/{chunk_id}` | Full text of a cited passage (Source Lens) |
| `POST` | `/api/v1/conversations` | Start a conversation |
| `POST` | `/api/v1/conversations/{id}/messages/stream` | Ask a question (SSE streaming answer) |
| `GET` | `/api/v1/stats?workspace_id=` | Dashboard numbers |
| `POST` | `/api/v1/agent/research` | Run the Research Agent (SSE: plan → research → reflect → write → verify) |
| `GET` | `/api/v1/galaxy?workspace_id=` | 3-D knowledge map: PCA coordinates, topic clusters |
| `POST` | `/api/v1/galaxy/probe` | Place a question in the galaxy with its nearest passages |
| `GET` | `/api/v1/audit-logs` | Your activity log |

The full interactive reference is available at `/docs` while the backend is running.

---

## 🔒 Security notes
- Access tokens are kept in memory only; refresh tokens are HttpOnly cookies that rotate on every use.
- Every document, chunk and conversation query is scoped to a workspace the user is a member of (404 for outsiders, 403 for insufficient role).
- Password-reset, verification and invitation tokens are single-use and stored hashed.
- Audit logs store metadata only: never passwords, tokens, questions, answers or document text.
- Database changes go through reviewed Alembic migrations only.

---

## 🗺️ Roadmap
- [ ] Organization management UI and org-level invitations
- [ ] OCR for scanned PDFs
- [ ] More file types (TXT, Markdown, PPTX)
- [ ] Row-level security policies in Supabase
- [ ] Docker Compose setup and CI pipeline
- [ ] Save quiz history and track progress over time
- [ ] Usage analytics for workspace admins

---

## 👤 Author

**Perarasu M** · B.Tech Information Technology

If you found this project useful, consider giving it a ⭐
