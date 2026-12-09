from fastapi import FastAPI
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



@app.get("/")
def root():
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

