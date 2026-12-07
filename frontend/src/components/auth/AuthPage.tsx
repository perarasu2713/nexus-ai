import { useState, type FormEvent } from 'react'
import {
  BrainCircuit,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  User,
  ArrowRight,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'

import {
  loginUser,
  registerUser,
  type AuthUser,
} from '../../services/authService'
import { getErrorMessage } from '../../utils/apiError'
import { PASSWORD_HINT, validatePassword } from '../../utils/passwordPolicy'
import ForgotPasswordForm from './ForgotPasswordForm'

interface AuthPageProps {
  onAuthenticated: (
    user: AuthUser,
    token: string,
    workspace: { id: string; name: string }
  ) => void
}

function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [isLogin, setIsLogin] = useState(true)
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')

    if (!isLogin && fullName.trim().length < 2) {
      setError('Please enter your full name.')
      return
    }

    if (isLogin) {
      if (!password) {
        setError('Please enter your password.')
        return
      }
    } else {
      // New accounts must meet the password policy.
      const policyError = validatePassword(password)

      if (policyError) {
        setError(policyError)
        return
      }
    }

    setLoading(true)

    try {
      const response = isLogin
        ? await loginUser({
            email: email.trim(),
            password,
          })
        : await registerUser({
            full_name: fullName.trim(),
            email: email.trim(),
            password,
          })

      // Validate the authentication response
      const { user, access_token, workspace } = response.data

      if (!user || !access_token || !workspace?.id) {
        throw new Error(
          'Invalid authentication response from server.'
        )
      }

      // Send user, token and workspace to App.tsx
      onAuthenticated(
        user,
        access_token,
        workspace
      )
    } catch (err: unknown) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#07070d] px-5 py-12 text-white">

      {/* BACKGROUND EFFECTS */}
      <div className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-violet-700/20 blur-[130px]" />

      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-blue-700/20 blur-[130px]" />

      <div className="relative z-10 grid w-full max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-[#101019]/90 shadow-2xl shadow-violet-950/30 lg:grid-cols-2">

        {/* LEFT BRANDING SECTION */}
        <section className="relative hidden flex-col justify-between overflow-hidden border-r border-white/10 bg-gradient-to-br from-[#171329] via-[#11101d] to-[#0b1020] p-12 lg:flex">

          <div>
            <div className="flex items-center gap-3">
              <div className="rounded-xl border border-violet-400/20 bg-violet-500/10 p-3">
                <BrainCircuit
                  size={30}
                  className="text-violet-400"
                />
              </div>

              <div>
                <h1 className="text-2xl font-bold tracking-wide">
                  NEXUS AI
                </h1>

                <p className="text-xs text-gray-500">
                  KNOWLEDGE INTELLIGENCE
                </p>
              </div>
            </div>

            <div className="mt-28">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-400/10 px-4 py-2 text-xs text-violet-300">
                <Sparkles size={14} />
                INTELLIGENCE REDEFINED
              </div>

              <h2 className="text-5xl font-bold leading-tight">
                Your documents.

                <span className="mt-2 block bg-gradient-to-r from-violet-400 to-blue-400 bg-clip-text text-transparent">
                  Your intelligence.
                </span>
              </h2>

              <p className="mt-7 max-w-md text-base leading-8 text-gray-400">
                Transform enterprise documents into
                intelligent knowledge. Upload, discover,
                and interact with your information using
                AI-powered document intelligence.
              </p>
            </div>
          </div>

          <div className="space-y-5">
            <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <ShieldCheck
                className="text-violet-400"
                size={27}
              />

              <div>
                <p className="font-semibold">
                  Secure Access
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  Protected account authentication
                </p>
              </div>
            </div>

            <p className="text-xs text-gray-600">
              NEXUS AI © 2026. Intelligent systems. Connected knowledge.
            </p>
          </div>
        </section>

        {/* RIGHT AUTHENTICATION SECTION */}
        <section className="flex items-center justify-center px-7 py-12 sm:px-12 lg:px-14">

          <div className="w-full max-w-md">

            <div className="mb-10 lg:hidden">
              <BrainCircuit
                size={38}
                className="mb-4 text-violet-400"
              />

              <h1 className="text-2xl font-bold">
                NEXUS AI
              </h1>

              <p className="mt-1 text-xs text-gray-500">
                Knowledge Intelligence Platform
              </p>
            </div>

            {showForgotPassword ? (
              <ForgotPasswordForm
                initialEmail={email.trim()}
                onBack={() => {
                  setShowForgotPassword(false)
                  setError('')
                }}
              />
            ) : (
            <>
            <div>
              <p className="text-sm font-medium tracking-widest text-violet-400">
                {isLogin ? 'WELCOME BACK' : 'GET STARTED'}
              </p>

              <h2 className="mt-3 text-3xl font-bold">
                {isLogin
                  ? 'Sign in to NEXUS'
                  : 'Create your account'}
              </h2>

              <p className="mt-3 text-sm text-gray-500">
                {isLogin
                  ? 'Enter your credentials to access your workspace.'
                  : 'Create your account to start building your knowledge workspace.'}
              </p>
            </div>

            {/* AUTH MODE SWITCH */}
            <div className="mt-8 grid grid-cols-2 rounded-xl border border-white/10 bg-black/20 p-1">
              <button
                type="button"
                onClick={() => {
                  setIsLogin(true)
                  setError('')
                }}
                className={`rounded-lg py-3 text-sm font-medium transition ${
                  isLogin
                    ? 'bg-violet-600 text-white shadow-lg shadow-violet-900/30'
                    : 'text-gray-500 hover:text-white'
                }`}
              >
                Sign In
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsLogin(false)
                  setError('')
                }}
                className={`rounded-lg py-3 text-sm font-medium transition ${
                  !isLogin
                    ? 'bg-violet-600 text-white shadow-lg shadow-violet-900/30'
                    : 'text-gray-500 hover:text-white'
                }`}
              >
                Register
              </button>
            </div>

            {/* AUTH FORM */}
            <form
              onSubmit={handleSubmit}
              className="mt-8 space-y-5"
            >

              {!isLogin && (
                <div>
                  <label htmlFor="full-name" className="mb-2 block text-sm text-gray-300">
                    Full Name
                  </label>

                  <div className="relative">
                    <User
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500"
                    />

                    <input
                      id="full-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter your full name"
                      autoComplete="name"
                      required={!isLogin}
                      maxLength={120}
                      className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-4 pl-12 pr-4 text-sm outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="email" className="mb-2 block text-sm text-gray-300">
                  Email Address
                </label>

                <div className="relative">
                  <Mail
                    size={18}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500"
                  />

                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                    className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-4 pl-12 pr-4 text-sm outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-sm text-gray-300">
                  Password
                </label>

                <div className="relative">
                  <LockKeyhole
                    size={18}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500"
                  />

                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete={
                      isLogin ? 'current-password' : 'new-password'
                    }
                    required
                    maxLength={isLogin ? 128 : 72}
                    aria-describedby={isLogin ? undefined : 'register-password-hint'}
                    className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-4 pl-12 pr-12 text-sm outline-none transition placeholder:text-gray-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                  />

                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 transition hover:text-white"
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                  >
                    {showPassword
                      ? <EyeOff size={18} />
                      : <Eye size={18} />}
                  </button>
                </div>

                {!isLogin && (
                  <p id="register-password-hint" className="mt-2 text-xs text-gray-500">
                    {PASSWORD_HINT}
                  </p>
                )}

                {isLogin && (
                  <div className="mt-2 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setShowForgotPassword(true)
                        setError('')
                      }}
                      className="text-xs text-violet-400 transition hover:text-violet-300"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}
              </div>

              {/* ERROR MESSAGE */}
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400"
                >
                  {error}
                </div>
              )}

              {/* SUBMIT BUTTON */}
              <button
                type="submit"
                disabled={loading}
                className="group flex w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-4 text-sm font-semibold shadow-lg shadow-violet-900/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2
                      size={18}
                      className="animate-spin"
                    />
                    Please wait...
                  </>
                ) : (
                  <>
                    {isLogin
                      ? 'Sign In to Workspace'
                      : 'Create Account'}

                    <ArrowRight
                      size={18}
                      className="transition group-hover:translate-x-1"
                    />
                  </>
                )}
              </button>

            </form>
            </>
            )}

            <p className="mt-8 text-center text-xs leading-6 text-gray-600">
              Protected by NEXUS AI authentication.
              <br />
              Your knowledge. Your workspace. Your control.
            </p>

          </div>
        </section>
      </div>
    </main>
  )
}

export default AuthPage