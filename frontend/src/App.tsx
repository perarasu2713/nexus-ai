import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { BrainCircuit, Loader2, Menu } from 'lucide-react'

import { checkBackendHealth } from './services/api'
import { onSessionExpired } from './services/session'
import {
  logoutUser,
  restoreSession,
  type AuthUser,
} from './services/authService'
import type { DocumentItem } from './services/documentService'
import type {
  WorkspaceRole,
  WorkspaceSummary,
} from './services/workspaceService'

import AuthPage from './components/auth/AuthPage'
import ChangePasswordDialog from './components/auth/ChangePasswordDialog'
import EmailVerificationBanner from './components/auth/EmailVerificationBanner'
import SessionsDialog from './components/auth/SessionsDialog'
import InviteDialog from './components/invitations/InviteDialog'
import Sidebar, { type Page } from './components/layout/Sidebar'
import { rememberWorkspace } from './components/workspaces/WorkspaceSwitcher'
import MembersDialog from './components/workspaces/MembersDialog'
import WorkspaceSettingsDialog from './components/workspaces/WorkspaceSettingsDialog'

import ActivityPage from './pages/ActivityPage'
import ChatPage, { type DocumentFilter } from './pages/ChatPage'
import DashboardPage from './pages/DashboardPage'
import DocumentsPage from './pages/DocumentsPage'
import QuizPage from './pages/QuizPage'
import ResearchPage from './pages/ResearchPage'
import ExtractPage from './pages/ExtractPage'

// three.js is large: load the Galaxy only when it is opened.
const GalaxyPage = lazy(() => import('./pages/GalaxyPage'))

// Keys used by the previous sessionStorage-based login. Removed on start.
const LEGACY_STORAGE_KEYS = ['nexus_user', 'nexus_token', 'nexus_workspace_id']

const PAGE_TITLES: Record<Page, string> = {
  dashboard: 'Dashboard',
  chat: 'AI Chat',
  agent: 'Research Agent',
  extract: 'Extraction Studio',
  documents: 'Documents',
  quiz: 'Quiz Lab',
  galaxy: 'Knowledge Galaxy',
  activity: 'Activity',
}

function App() {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole | null>(null)
  const [workspaceName, setWorkspaceName] = useState('')
  const [restoringSession, setRestoringSession] = useState(true)
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null)

  const [page, setPage] = useState<Page>('dashboard')
  const [navOpen, setNavOpen] = useState(false)
  const [documentFilter, setDocumentFilter] = useState<DocumentFilter | null>(null)
  const [quizDocumentId, setQuizDocumentId] = useState<string | null>(null)

  const [inviteOpen, setInviteOpen] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [sessionsOpen, setSessionsOpen] = useState(false)

  const resetSessionState = () => {
    setUser(null)
    setWorkspaceId(null)
    setWorkspaceRole(null)
    setWorkspaceName('')
    setPage('dashboard')
    setDocumentFilter(null)
    setInviteOpen(false)
    setMembersOpen(false)
    setSettingsOpen(false)
    setChangePasswordOpen(false)
    setSessionsOpen(false)
  }

  // Restore the session from the refresh cookie after a page reload.
  useEffect(() => {
    LEGACY_STORAGE_KEYS.forEach((key) => sessionStorage.removeItem(key))

    let cancelled = false

    restoreSession()
      .then((response) => {
        if (cancelled) return
        setUser(response.data.user)
        setWorkspaceId(response.data.workspace.id)
      })
      .catch(() => {
        // No valid session: show the sign-in page.
      })
      .finally(() => {
        if (!cancelled) setRestoringSession(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  // If the session can't be renewed (expired, ended elsewhere), sign out.
  useEffect(() => {
    onSessionExpired(resetSessionState)
    return () => onSessionExpired(null)
  }, [])

  // Backend health, rechecked every 30 seconds.
  useEffect(() => {
    const check = () =>
      checkBackendHealth()
        .then((data) => setBackendOnline(data.status === 'healthy'))
        .catch(() => setBackendOnline(false))

    void check()
    const timer = window.setInterval(check, 30000)
    return () => window.clearInterval(timer)
  }, [])

  const handleAuthenticated = (
    authenticatedUser: AuthUser,
    _token: string,
    workspace: { id: string; name: string }
  ) => {
    // The access token is already held in memory by authService.
    setUser(authenticatedUser)
    setWorkspaceId(workspace.id)
  }

  // Switching workspace: every page follows it.
  const handleSelectWorkspace = useCallback(
    (workspace: WorkspaceSummary) => {
      setWorkspaceId(workspace.id)
      setWorkspaceRole(workspace.role)
      setWorkspaceName(workspace.name)
      setDocumentFilter(null)
      setQuizDocumentId(null)
      setNavOpen(false)

      if (user) rememberWorkspace(user.id, workspace.id)
    },
    [user]
  )

  const handleLogout = async () => {
    try {
      await logoutUser()
    } catch (error) {
      console.error('Sign-out request failed:', error)
    } finally {
      resetSessionState()
    }
  }

  const navigate = (target: Page) => {
    setPage(target)
    setNavOpen(false)
  }

  const askAboutDocument = (document: DocumentItem) => {
    setDocumentFilter({ id: document.document_id, filename: document.filename })
    setPage('chat')
  }

  const quizDocument = (document: DocumentItem) => {
    setQuizDocumentId(document.document_id)
    setPage('quiz')
  }

  const goHome = () => {
    if (user) rememberWorkspace(user.id, '')
    window.location.assign('/')
  }

  if (restoringSession) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#05060b] text-gray-400">
        <div className="nexus-bg" />
        <div className="relative flex flex-col items-center gap-5">
          <div className="animate-pulse-glow flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-blue-600">
            <BrainCircuit size={28} className="text-white" />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Loader2 size={16} className="animate-spin text-violet-400" />
            Restoring your session…
          </div>
        </div>
      </main>
    )
  }

  if (!user || !workspaceId) {
    return <AuthPage onAuthenticated={handleAuthenticated} />
  }

  return (
    <div className="relative flex h-screen overflow-hidden text-white">
      <div className="nexus-bg" />

      <Sidebar
        user={user}
        workspaceId={workspaceId}
        workspaceRole={workspaceRole}
        page={page}
        backendOnline={backendOnline}
        open={navOpen}
        onClose={() => setNavOpen(false)}
        onNavigate={navigate}
        onSelectWorkspace={handleSelectWorkspace}
        onOpenMembers={() => setMembersOpen(true)}
        onOpenInvite={() => setInviteOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSessions={() => setSessionsOpen(true)}
        onOpenChangePassword={() => setChangePasswordOpen(true)}
        onLogout={() => void handleLogout()}
      />

      <main className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <div className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            className="rounded-lg p-2 text-gray-300 hover:bg-white/10"
          >
            <Menu size={20} />
          </button>
          <BrainCircuit size={20} className="text-violet-400" />
          <span className="font-semibold">{PAGE_TITLES[page]}</span>
        </div>

        {!user.email_verified && (
          <div className="px-5 pt-4 sm:px-8 [&>*]:mt-0">
            <EmailVerificationBanner
              email={user.email}
              onVerified={() =>
                setUser((current) =>
                  current ? { ...current, email_verified: true } : current
                )
              }
            />
          </div>
        )}

        {page === 'galaxy' ? (
          <Suspense
            fallback={
              <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-gray-500">
                <Loader2 size={16} className="animate-spin text-violet-400" /> Launching the Knowledge Galaxy…
              </div>
            }
          >
          <GalaxyPage
            key={workspaceId}
            workspaceId={workspaceId}
            onAskDocument={(doc) => {
              setDocumentFilter({ id: doc.id, filename: doc.filename })
              setPage('chat')
            }}
            onGoToDocuments={() => navigate('documents')}
          />
          </Suspense>
        ) : page === 'chat' ? (
          <ChatPage
            key={workspaceId}
            workspaceId={workspaceId}
            documentFilter={documentFilter}
            onClearDocumentFilter={() => setDocumentFilter(null)}
          />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            {page === 'dashboard' && (
              <DashboardPage
                key={workspaceId}
                workspaceId={workspaceId}
                workspaceName={workspaceName}
                userName={user.full_name}
                role={workspaceRole}
                onNavigate={navigate}
                onInvite={() => setInviteOpen(true)}
              />
            )}
            {page === 'documents' && (
              <DocumentsPage
                key={workspaceId}
                workspaceId={workspaceId}
                role={workspaceRole}
                onAskDocument={askAboutDocument}
                onQuizDocument={quizDocument}
              />
            )}
            {page === 'quiz' && (
              <QuizPage
                key={workspaceId}
                workspaceId={workspaceId}
                initialDocumentId={quizDocumentId}
                onGoToDocuments={() => navigate('documents')}
              />
            )}
            {page === 'agent' && (
              <ResearchPage key={workspaceId} workspaceId={workspaceId} workspaceName={workspaceName} />
            )}
            {page === 'extract' && (
              <ExtractPage
                key={workspaceId}
                workspaceId={workspaceId}
                workspaceName={workspaceName}
                onGoToDocuments={() => navigate('documents')}
              />
            )}
            {page === 'activity' && <ActivityPage />}
          </div>
        )}
      </main>

      <ChangePasswordDialog
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />

      <SessionsDialog
        open={sessionsOpen}
        onClose={() => setSessionsOpen(false)}
      />

      <MembersDialog
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        workspaceId={workspaceId}
        workspaceName={workspaceName}
        onLeft={goHome}
      />

      {(workspaceRole === 'owner' || workspaceRole === 'admin') && (
        <WorkspaceSettingsDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          workspaceId={workspaceId}
          myRole={workspaceRole}
          onChanged={() => window.location.reload()}
          onDeleted={goHome}
        />
      )}

      {(workspaceRole === 'owner' || workspaceRole === 'admin') && (
        <InviteDialog
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          myRole={workspaceRole}
        />
      )}
    </div>
  )
}

export default App
