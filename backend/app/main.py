import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings

from app.api.routes.chat import router as chat_router
from app.api.routes.documents import router as documents_router
from app.api.routes.auth import router as auth_router
from app.api.routes.audit import router as audit_router
from app.api.routes.account_sessions import router as account_sessions_router
from app.api.routes.workspaces import router as workspaces_router
from app.api.routes.invitations import router as invitations_router
from app.api.routes.members import router as members_router
from app.api.routes.organizations import router as organizations_router
from app.api.routes.conversations import router as conversations_router
from app.api.routes.stats import router as stats_router
from app.api.routes.galaxy import router as galaxy_router
from app.api.routes.agent import router as agent_router
from app.api.routes.extract import router as extract_router

app = FastAPI(
    title=settings.app_name,
    description="Enterprise Knowledge Intelligence Platform",
    version="1.0.0"
)

# API Routes
app.include_router(
    auth_router,
    prefix="/api/v1",
    tags=["Authentication"]
)

app.include_router(
    chat_router,
    prefix="/api/v1",
    tags=["Chat"]
)

app.include_router(
    documents_router,
    prefix="/api/v1",
    tags=["Documents"]
)

app.include_router(
    audit_router,
    prefix="/api/v1",
    tags=["Audit Logs"]
)

app.include_router(
    account_sessions_router,
    prefix="/api/v1",
    tags=["Account Sessions"]
)

app.include_router(
    workspaces_router,
    prefix="/api/v1",
    tags=["Workspaces"]
)

app.include_router(
    invitations_router,
    prefix="/api/v1",
    tags=["Invitations"]
)

app.include_router(
    members_router,
    prefix="/api/v1",
    tags=["Members"]
)

app.include_router(
    organizations_router,
    prefix="/api/v1",
    tags=["Organizations"]
)

app.include_router(
    conversations_router,
    prefix="/api/v1",
    tags=["Conversations"]
)

app.include_router(
    stats_router,
    prefix="/api/v1",
    tags=["Stats"]
)

app.include_router(
    galaxy_router,
    prefix="/api/v1",
    tags=["Knowledge Galaxy"]
)

app.include_router(
    agent_router,
    prefix="/api/v1",
    tags=["Research Agent"]
)

app.include_router(
    extract_router,
    prefix="/api/v1",
    tags=["Extraction Studio"]
)


# Frontend communication
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)



# ---------- Live mode: one address for the website and the API ----------
# With NEXUS_SERVE_FRONTEND=true the backend also serves the built React app
# (frontend/dist), so a single public link (e.g. Tailscale Funnel) works with
# no CORS or cookie issues. Off by default: development is unchanged.
SERVE_FRONTEND = os.getenv("NEXUS_SERVE_FRONTEND", "").strip().lower() in {"1", "true", "yes"}
FRONTEND_DIST = Path(
    os.getenv("NEXUS_FRONTEND_DIST")
    or Path(__file__).resolve().parents[2] / "frontend" / "dist"
).resolve()
FRONTEND_INDEX = FRONTEND_DIST / "index.html"

if SERVE_FRONTEND and not FRONTEND_INDEX.is_file():
    raise RuntimeError(
        f"NEXUS_SERVE_FRONTEND is on but {FRONTEND_INDEX} was not found. "
        "Build the frontend first (npx vite build --mode live)."
    )


def _frontend_file(path: str) -> FileResponse:
    """A file from frontend/dist, or index.html for app routes (/invite, /verify-email...)."""

    candidate = (FRONTEND_DIST / path).resolve()
    if path and candidate.is_file() and candidate.is_relative_to(FRONTEND_DIST):
        # Vite file names contain a content hash: safe to cache for a long time.
        cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        return FileResponse(candidate, headers={"Cache-Control": cache})

    # App pages (/invite, /verify-email...) have no dot. Anything that looks like a
    # file or hidden path (/.env, /backup.sql, /.git/config) and does not exist is a
    # 404, so scanners never get an "OK" for files that are not there.
    last = path.rstrip("/").rsplit("/", 1)[-1]
    if any(part.startswith(".") for part in path.split("/")) or "." in last:
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(FRONTEND_INDEX, headers={"Cache-Control": "no-cache"})


@app.get("/", include_in_schema=False)
def root():
    if SERVE_FRONTEND:
        return _frontend_file("")
    return {
        "application": "NEXUS AI",
        "message": "Enterprise AI Platform is running!",
        "status": "online"
    }


@app.get("/api/v1/health")
def health_check():
    return {
        "status": "healthy",
        "backend": "running",
        "application": "NEXUS AI"
    }


# Must stay the LAST route: everything that is not an API route is the React app.
if SERVE_FRONTEND:
    @app.get("/{full_path:path}", include_in_schema=False)
    def frontend(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        return _frontend_file(full_path)
