import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import ResetPasswordPage from './components/auth/ResetPasswordPage.tsx'

// Public pages that must work without signing in.
const isResetPasswordPage = window.location.pathname === '/reset-password'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isResetPasswordPage ? <ResetPasswordPage /> : <App />}
  </StrictMode>,
)