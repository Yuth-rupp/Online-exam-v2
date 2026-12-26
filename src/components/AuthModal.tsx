import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import type { AppDataPayload, SafeUser } from '../types';
import { DemoRolePanel } from './DemoRolePanel';
import { Button } from './ui';
import {
  LoginForm,
  OtpVerifyForm,
  RegisterForm,
  ResetRequestForm,
} from './landing/AuthForms';

const INPUT_CLASS = 'field-input px-3.5 py-2.5 min-h-[42px] text-base sm:text-sm';

export function AuthModal() {
  const {
    authModalOpen,
    closeAuthModal,
    authModalTab,
    openAuthModal,
    authStatus,
    applyAuthPayload,
    pushToast,
    token,
    user,
    data,
    refreshState,
  } = useApp();

  const publicRegistrationEnabled =
    data?.globalSettings.publicRegistrationEnabled ?? authStatus?.publicRegistrationEnabled ?? true;

  const [tab, setTab] = useState<'login' | 'register' | 'reset' | 'password'>(authModalTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [otpChallenge, setOtpChallenge] = useState<{ challengeId: string; previewCode?: string; email: string } | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const availableInstitutions = data?.institutions || authStatus?.institutions || [];
  const availableDepartments = data?.departments || authStatus?.departments || [];

  useEffect(() => {
    const nextTab = !publicRegistrationEnabled && authModalTab === 'register' ? 'login' : authModalTab;
    setTab(nextTab);
    setError('');
    setOtpChallenge(null);
  }, [authModalTab, authModalOpen, publicRegistrationEnabled]);

  useEffect(() => {
    if (!authModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !user?.mustChangePassword) closeAuthModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authModalOpen, closeAuthModal, user?.mustChangePassword]);

  if (!authModalOpen) return null;

  const handleAuthSuccess = (res: AppDataPayload & { token: string }, title: string, message: string) => {
    applyAuthPayload(res);
    closeAuthModal();
    pushToast({ title, message, severity: 'success' });
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters and include letters and numbers.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await apiRequest<{ ok: boolean; user: SafeUser }>(
        '/api/auth/change-password',
        { method: 'POST', body: JSON.stringify({ newPassword }) },
        token
      );
      await refreshState();
      setNewPassword('');
      setConfirmPassword('');
      closeAuthModal();
      pushToast({
        title: 'Password Updated',
        message: 'Your account password has been saved.',
        severity: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  const switchTab = (next: 'login' | 'register' | 'reset' | 'password') => {
    setTab(next);
    openAuthModal(next);
    setError('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#100D1F]/72 p-4"
      onClick={() => {
        if (!user?.mustChangePassword) closeAuthModal();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account Access"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[var(--surface)] border border-[var(--border-strong)] rounded-2xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[var(--brand)] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold font-display text-[var(--ink)] truncate">
                {tab === 'password' ? 'Update password' : tab === 'reset' ? 'Account recovery' : 'Sign in'}
              </h2>
              <p className="text-xs text-[var(--muted)] truncate">
                {tab === 'password' ? 'Choose a new password for your account' : 'Access your courses and exams'}
              </p>
            </div>
          </div>
          {!user?.mustChangePassword && (
            <button
              type="button"
              onClick={closeAuthModal}
              className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-xl text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer transition-colors"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {tab !== 'password' && tab !== 'reset' && !otpChallenge && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'login'}
                onClick={() => switchTab('login')}
                className={`py-2 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'login' ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border-strong)]' : 'text-[var(--muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'register'}
                disabled={!publicRegistrationEnabled}
                onClick={() => switchTab('register')}
                className={`py-2 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 ${
                  tab === 'register' ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border-strong)]' : 'text-[var(--muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 rounded-xl border border-[var(--coral-border)] bg-[var(--coral-soft)] text-[var(--coral-ink)] text-xs font-medium">
              {error}
            </div>
          )}

          {tab === 'login' && !otpChallenge && (
            <>
              <LoginForm
                idPrefix="auth"
                publicRegistrationEnabled={publicRegistrationEnabled}
                onError={setError}
                onSuccess={(res) => handleAuthSuccess(res, 'Welcome back', `Signed in as ${res.user.fullName}.`)}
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
                onSwitchToReset={() => switchTab('reset')}
              />
              <DemoRolePanel onSignedIn={closeAuthModal} />
            </>
          )}

          {tab === 'login' && otpChallenge && (
            <OtpVerifyForm
              idPrefix="auth"
              challenge={otpChallenge}
              onBack={() => setOtpChallenge(null)}
              onError={setError}
              onSuccess={(res) => handleAuthSuccess(res, 'Verified', 'Two-step verification succeeded.')}
            />
          )}

          {tab === 'register' && publicRegistrationEnabled && (
            <RegisterForm
              idPrefix="auth"
              institutions={availableInstitutions}
              departments={availableDepartments}
              onError={setError}
              onSuccess={(res) =>
                handleAuthSuccess(res, 'Account Created', `Your ID is ${res.user.institutionalId}.`)
              }
            />
          )}

          {tab === 'reset' && (
            <ResetRequestForm
              idPrefix="auth"
              onBackToLogin={() => switchTab('login')}
              onError={setError}
              onSuccess={() => {
                void refreshState();
                pushToast({
                  title: 'Reset Request Sent',
                  message: 'An administrator can review your request and issue a recovery code.',
                  severity: 'info',
                });
              }}
            />
          )}

          {tab === 'password' && (
            <form onSubmit={handlePasswordChange} className="space-y-4">
              {user?.mustChangePassword && (
                <div className="p-3 rounded-xl border border-[var(--amber-border)] bg-[var(--amber-soft)] text-xs text-[var(--amber-ink)] font-medium">
                  Please set a personal password before continuing.
                </div>
              )}
              <div>
                <label htmlFor="new-pwd" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                  New password
                </label>
                <div className="relative">
                  <input
                    id="new-pwd"
                    type={showPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="8+ chars, letters & numbers"
                    className={`${INPUT_CLASS} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="confirm-pwd" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                  Confirm new password
                </label>
                <input
                  id="confirm-pwd"
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className={INPUT_CLASS}
                />
              </div>
              <Button type="submit" size="lg" loading={busy} className="w-full">
                {busy ? 'Updating...' : 'Save New Password'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
