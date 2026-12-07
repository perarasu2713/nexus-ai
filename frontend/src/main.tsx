import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import ResetPasswordPage from './components/auth/ResetPasswordPage.tsx'
import VerifyEmailPage from './components/auth/VerifyEmailPage.tsx'
import AcceptInvitePage from './components/invitations/AcceptInvitePage.tsx'

// Public pages that must work without signing in.
const path = window.location.pathname

const page =
  path === '/reset-password' ? (
    <ResetPasswordPage />
  ) : path === '/verify-email' ? (
    <VerifyEmailPage />
  ) : path === '/invite' ? (
    <AcceptInvitePage />
  ) : (
    <App />
  )

createRoot(document.getElementById('root')!).render(
  <StrictMode>{page}</StrictMode>,
)