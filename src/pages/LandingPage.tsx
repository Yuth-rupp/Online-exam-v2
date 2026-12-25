import { useEffect, useState } from 'react';
import { Moon, ShieldCheck, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DemoRolePanel } from '../components/DemoRolePanel';
import { HeroSection } from '../components/landing/HeroSection';
import { PlatformShowcase } from '../components/landing/PlatformShowcase';
import { RolePreviewCards } from '../components/landing/RolePreviewCards';
import { SetupWizardForm } from '../components/landing/SetupWizardForm';
import {
  LoginForm,
  OtpVerifyForm,
  RegisterForm,
  ResetRequestForm,
} from '../components/landing/AuthForms';
import type { AppDataPayload } from '../types';

export function LandingPage() {
  const { authStatus, refreshAuthStatus, applyAuthPayload, pushToast, darkMode, toggleDarkMode } = useApp();

  const needsSetup = authStatus?.needsSetup ?? false;
  const institutions = authStatus?.institutions || [];
  const departments = authStatus?.departments || [];
  const publicRegistrationEnabled = authStatus?.publicRegistrationEnabled ?? true;
  const demoModeEnabled = Boolean(authStatus?.demoModeEnabled);

  const [tab, setTab] = useState<'login' | 'register' | 'reset'>('login');
  const [error, setError] = useState('');
  const [otpChallenge, setOtpChallenge] = useState<{ challengeId: string; previewCode?: string; email: string } | null>(null);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  useEffect(() => {
    if (!publicRegistrationEnabled && tab === 'register') setTab('login');
  }, [publicRegistrationEnabled, tab]);

  const handleAuthSuccess = (res: AppDataPayload & { token: string }, title: string, message: string) => {
    applyAuthPayload(res);
    pushToast({ title, message, severity: 'success' });
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      {/* Glass Sticky Topbar */}
      <header className="sticky top-0 z-30 h-[60px] px-4 sm:px-6 border-b border-[var(--border)] glass-surface flex items-center">
        <div className="max-w-6xl mx-auto w-full flex items-center justify-between gap-4">
          <a
            href="#/"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none"
          >
            <span className="w-8 h-8 rounded-xl bg-[var(--brand)] text-white flex items-center justify-center shrink-0 shadow-xs">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="text-[15px] font-bold font-display tracking-tight text-[var(--ink)]">
              {authStatus?.platformName || 'ExamShield Pro'}
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-[var(--brand-soft)] text-[var(--brand)] font-mono text-[10px] font-bold">
              v2
            </span>
          </a>

          <nav aria-label="Landing sections" className="hidden md:flex items-center gap-1">
            {[
              { href: '#preview', label: 'Preview' },
              { href: '#roles', label: 'Roles' },
              { href: '#how-it-works', label: 'How it works' },
            ].map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]/70 transition-colors whitespace-nowrap"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {demoModeEnabled && !needsSetup && (
              <a
                href="#demo-accounts"
                onClick={() => setTab('login')}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#C8F560] text-[#0F172A] text-[11px] font-bold whitespace-nowrap hover:brightness-95 transition-all"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#0F172A]" aria-hidden="true" />
                Live Demo
              </a>
            )}
            <button
              type="button"
              onClick={toggleDarkMode}
              className="w-9 h-9 flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {!needsSetup && (
              <a
                href="#auth-panel"
                onClick={() => setTab('login')}
                className="hidden sm:inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-xs font-semibold transition-colors press-lift"
              >
                Sign In
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Hero + Auth Above the Fold with Subtle Ambient Glow & Masked Dot Grid */}
      <main className="relative flex-1 flex items-center overflow-hidden">
        <div className="pointer-events-none absolute inset-0 ambient-glow" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 hero-grid-bg opacity-70" aria-hidden="true" />

        <div className="relative max-w-6xl mx-auto w-full px-4 sm:px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-7">
            <HeroSection needsSetup={needsSetup} />
          </div>

          <div id="auth-panel" className="lg:col-span-5 w-full max-w-[460px] lg:ml-auto">
            <div className="soft-card shadow-[var(--elevated-shadow)] overflow-hidden">
              {needsSetup ? (
                <SetupWizardForm
                  error={error}
                  onError={setError}
                  onComplete={(res) =>
                    handleAuthSuccess(
                      res,
                      'Workspace Ready',
                      `Admin account created (${res.user.institutionalId}).`
                    )
                  }
                />
              ) : (
                <div className="p-6 space-y-4">
                  {/* Segmented Pill Switcher: Sign In / Create Account */}
                  {tab !== 'reset' && !otpChallenge && (
                    <div
                      className="grid grid-cols-2 p-1 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
                      role="tablist"
                      aria-label="Authentication mode"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'login'}
                        onClick={() => {
                          setTab('login');
                          setError('');
                        }}
                        className={`py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer ${
                          tab === 'login'
                            ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'register'}
                        disabled={!publicRegistrationEnabled}
                        onClick={() => {
                          setTab('register');
                          setError('');
                        }}
                        className={`py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          tab === 'register'
                            ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        Create Account
                      </button>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl border border-[#F43F5E]/30 bg-[#F43F5E]/10 text-[#E11D48] dark:text-[#FB7185] text-xs font-medium"
                    >
                      {error}
                    </div>
                  )}

                  {tab === 'login' && !otpChallenge && (
                    <>
                      <LoginForm
                        idPrefix="landing"
                        publicRegistrationEnabled={publicRegistrationEnabled}
                        onError={setError}
                        onSuccess={(res) =>
                          handleAuthSuccess(res, 'Welcome back', `Signed in as ${res.user.fullName}.`)
                        }
                        onOtpChallenge={(ch) => {
                          setOtpChallenge(ch);
                          pushToast({
                            title: 'Verification Code Required',
                            message: ch.previewCode
                              ? `Dev verification code: ${ch.previewCode}`
                              : 'Enter the 6-digit verification code sent to your account.',
                            severity: 'info',
                          });
                        }}
                        onSwitchToReset={() => {
                          setTab('reset');
                          setError('');
                        }}
                      />
                      <DemoRolePanel />
                    </>
                  )}

                  {tab === 'login' && otpChallenge && (
                    <OtpVerifyForm
                      idPrefix="landing"
                      challenge={otpChallenge}
                      onBack={() => setOtpChallenge(null)}
                      onError={setError}
                      onSuccess={(res) =>
                        handleAuthSuccess(res, 'Verified', 'Two-step verification succeeded.')
                      }
                    />
                  )}

                  {tab === 'register' && publicRegistrationEnabled && (
                    <RegisterForm
                      idPrefix="landing"
                      institutions={institutions}
                      departments={departments}
                      onError={setError}
                      onSuccess={(res) =>
                        handleAuthSuccess(
                          res,
                          'Account Created',
                          `Your ID is ${res.user.institutionalId}.`
                        )
                      }
                    />
                  )}

                  {tab === 'reset' && (
                    <ResetRequestForm
                      idPrefix="landing"
                      onBackToLogin={() => {
                        setTab('login');
                        setError('');
                      }}
                      onError={setError}
                      onSuccess={() =>
                        pushToast({
                          title: 'Recovery Updated',
                          message: 'Your password recovery action completed successfully.',
                          severity: 'success',
                        })
                      }
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <PlatformShowcase />
      <RolePreviewCards />
    </div>
  );
}
