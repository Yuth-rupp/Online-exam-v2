import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  UserCheck,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { Button } from '../ui';
import type { AppDataPayload } from '../../types';

const INPUT_CLASS = 'field-input px-3.5 py-2.5 min-h-[42px] text-base sm:text-sm';

function getPasswordStrength(pwd: string): { score: 0 | 1 | 2 | 3; text: string; tone: string } {
  if (!pwd) return { score: 0, text: 'At least 8 characters with letters & numbers', tone: 'text-[var(--muted)]' };
  const hasLen = pwd.length >= 8;
  const hasLetter = /[A-Za-z]/.test(pwd);
  const hasNumber = /\d/.test(pwd);
  const count = [hasLen, hasLetter, hasNumber].filter(Boolean).length;
  if (count === 3) {
    return { score: 3, text: 'Strong password — ready to go', tone: 'text-[#059669] dark:text-[#34D399]' };
  }
  const missing: string[] = [];
  if (!hasLen) missing.push('8+ characters');
  if (!hasLetter) missing.push('a letter');
  if (!hasNumber) missing.push('a number');
  return {
    score: count >= 2 ? 2 : 1,
    text: `Add ${missing.join(', ')}`,
    tone: count >= 2 ? 'text-[#D97706] dark:text-[#FBBF24]' : 'text-[#E11D48] dark:text-[#FB7185]',
  };
}

function PasswordStrengthBar({ password }: { password: string }) {
  const s = getPasswordStrength(password);
  const barColor =
    s.score === 3 ? 'bg-[#10B981]' : s.score === 2 ? 'bg-[#F59E0B]' : s.score === 1 ? 'bg-[#F43F5E]' : 'bg-[var(--border)]';
  return (
    <div className="mt-1.5 space-y-1">
      <div className="grid grid-cols-3 gap-1" aria-hidden="true">
        {[1, 2, 3].map((step) => (
          <div
            key={step}
            className={`h-1 rounded-full transition-colors duration-200 ${
              s.score >= step ? barColor : 'bg-[var(--border)]'
            }`}
          />
        ))}
      </div>
      <p className={`text-[11px] font-medium ${s.tone}`}>{s.text}</p>
    </div>
  );
}

interface LoginFormProps {
  idPrefix?: string;
  publicRegistrationEnabled: boolean;
  onSuccess: (payload: AppDataPayload & { token: string }) => void;
  onOtpChallenge: (challenge: { challengeId: string; previewCode?: string; email: string }) => void;
  onSwitchToRegister?: () => void;
  onSwitchToReset?: () => void;
  onError: (msg: string) => void;
}

export function LoginForm({
  idPrefix = 'landing',
  publicRegistrationEnabled,
  onSuccess,
  onOtpChallenge,
  onSwitchToReset,
  onError,
}: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    try {
      const res = await apiRequest<
        | { requiresOtp: true; challengeId: string; previewCode?: string; email: string }
        | (AppDataPayload & { token: string })
      >('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      if ('requiresOtp' in res && res.requiresOtp) {
        onOtpChallenge({ challengeId: res.challengeId, previewCode: res.previewCode, email: res.email });
      } else {
        onSuccess(res as AppDataPayload & { token: string });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div>
        <label htmlFor={`${idPrefix}-email`} className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
          Email address
        </label>
        <input
          id={`${idPrefix}-email`}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={INPUT_CLASS}
          placeholder="you@university.edu"
        />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-password`} className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
          Password
        </label>
        <div className="relative">
          <input
            id={`${idPrefix}-password`}
            type={showPwd ? 'text' : 'password'}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${INPUT_CLASS} pr-10`}
            placeholder="Enter your password"
          />
          <button
            type="button"
            onClick={() => setShowPwd((v) => !v)}
            aria-label={showPwd ? 'Hide password' : 'Show password'}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer transition-colors"
          >
            {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <Button type="submit" size="lg" loading={busy} className="w-full mt-1">
        {busy ? 'Signing in...' : 'Sign In'}
        {!busy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
      </Button>

      <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
        {onSwitchToReset ? (
          <button
            type="button"
            onClick={onSwitchToReset}
            className="text-[var(--muted)] hover:text-[var(--brand)] font-medium transition-colors cursor-pointer"
          >
            Forgot password / Redeem code
          </button>
        ) : (
          <span />
        )}
        {!publicRegistrationEnabled && (
          <span className="text-[11px] text-[var(--muted)]">Invite-only workspace</span>
        )}
      </div>
    </form>
  );
}

interface OtpVerifyFormProps {
  idPrefix?: string;
  challenge: { challengeId: string; previewCode?: string; email: string };
  onBack: () => void;
  onSuccess: (payload: AppDataPayload & { token: string }) => void;
  onError: (msg: string) => void;
}

export function OtpVerifyForm({
  idPrefix = 'landing',
  challenge,
  onBack,
  onSuccess,
  onError,
}: OtpVerifyFormProps) {
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    try {
      const res = await apiRequest<AppDataPayload & { token: string }>('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ challengeId: challenge.challengeId, code: otpCode.trim() }),
      });
      onSuccess(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="p-4 rounded-xl border border-[var(--brand-border)] bg-[var(--brand-soft)]">
        <p className="text-xs font-semibold text-[var(--ink)]">Two-Step Verification</p>
        <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">
          Enter the 6-digit code for{' '}
          <span className="font-mono font-medium text-[var(--ink)]">{challenge.email}</span>.
          {challenge.previewCode && (
            <>
              {' '}
              Dev code:{' '}
              <button
                type="button"
                onClick={() => setOtpCode(challenge.previewCode || '')}
                className="font-mono font-bold text-[var(--brand)] underline cursor-pointer"
              >
                {challenge.previewCode}
              </button>
            </>
          )}
        </p>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-otp`} className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
          6-digit verification code
        </label>
        <input
          id={`${idPrefix}-otp`}
          type="text"
          inputMode="numeric"
          maxLength={6}
          required
          value={otpCode}
          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
          placeholder="000000"
          className="field-input px-4 py-3 text-center text-2xl tracking-[0.4em] font-mono font-bold tabular-nums"
        />
      </div>

      <div className="flex gap-2.5">
        <Button type="button" variant="secondary" size="lg" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" size="lg" loading={busy} disabled={otpCode.length !== 6} className="flex-1">
          {busy ? 'Verifying...' : 'Verify & Continue'}
        </Button>
      </div>
    </form>
  );
}

interface RegisterFormProps {
  idPrefix?: string;
  institutions: Array<{ id: string; name: string; code: string }>;
  departments: Array<{ id: string; institutionId: string; name: string; code: string }>;
  onSuccess: (payload: AppDataPayload & { token: string }) => void;
  onError: (msg: string) => void;
}

export function RegisterForm({
  idPrefix = 'landing',
  institutions,
  departments,
  onSuccess,
  onError,
}: RegisterFormProps) {
  const [regFirst, setRegFirst] = useState('');
  const [regLast, setRegLast] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [regRole, setRegRole] = useState<'student' | 'teacher'>('student');
  const [regInstId, setRegInstId] = useState(institutions[0]?.id || '');
  const [regDeptId, setRegDeptId] = useState('');
  const [regTelegram, setRegTelegram] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const [busy, setBusy] = useState(false);

  const hasInstitutions = institutions.length > 0;
  const filteredDepartments = useMemo(
    () => (regInstId ? departments.filter((d) => d.institutionId === regInstId) : departments),
    [departments, regInstId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    try {
      const res = await apiRequest<AppDataPayload & { token: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          firstName: regFirst,
          lastName: regLast,
          email: regEmail,
          password: regPassword,
          role: regRole,
          institutionId: hasInstitutions && regInstId ? regInstId : undefined,
          departmentId: hasInstitutions && regDeptId ? regDeptId : undefined,
          telegramUsername: regTelegram.trim() || undefined,
        }),
      });
      onSuccess(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      {/* Visual Student / Teacher Role Cards */}
      <div>
        <span className="block text-xs font-semibold text-[var(--ink)] mb-1.5">I am joining as</span>
        <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Account role">
          {[
            { id: 'student' as const, label: 'Student', hint: 'Take exams & view grades', icon: GraduationCap },
            { id: 'teacher' as const, label: 'Teacher', hint: 'Host & grade exams', icon: UserCheck },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = regRole === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setRegRole(opt.id)}
                className={`text-left p-3 rounded-xl border transition-all duration-150 cursor-pointer ${
                  active
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)] ring-1 ring-[var(--brand-border)]'
                    : 'border-[var(--border)] bg-[var(--surface-2)]/70 hover:border-[var(--brand-border)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--brand)]' : 'text-[var(--muted)]'}`}
                    aria-hidden="true"
                  />
                  <span className={`text-xs font-bold ${active ? 'text-[var(--brand)]' : 'text-[var(--ink)]'}`}>
                    {opt.label}
                  </span>
                </div>
                <p className="text-[10px] text-[var(--muted)] mt-1 leading-snug">{opt.hint}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* First + Last Name */}
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label htmlFor={`${idPrefix}-reg-first`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
            First name
          </label>
          <input
            id={`${idPrefix}-reg-first`}
            required
            autoComplete="given-name"
            placeholder="Alex"
            value={regFirst}
            onChange={(e) => setRegFirst(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-reg-last`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
            Last name
          </label>
          <input
            id={`${idPrefix}-reg-last`}
            required
            autoComplete="family-name"
            placeholder="Rivera"
            value={regLast}
            onChange={(e) => setRegLast(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
      </div>

      {/* Email */}
      <div>
        <label htmlFor={`${idPrefix}-reg-email`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
          Email address
        </label>
        <input
          id={`${idPrefix}-reg-email`}
          type="email"
          autoComplete="email"
          required
          placeholder="alex@university.edu"
          value={regEmail}
          onChange={(e) => setRegEmail(e.target.value)}
          className={INPUT_CLASS}
        />
      </div>

      {/* Password with toggle + strength bar */}
      <div>
        <label htmlFor={`${idPrefix}-reg-pwd`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
          Password
        </label>
        <div className="relative">
          <input
            id={`${idPrefix}-reg-pwd`}
            type={showPwd ? 'text' : 'password'}
            autoComplete="new-password"
            required
            minLength={8}
            value={regPassword}
            onChange={(e) => setRegPassword(e.target.value)}
            placeholder="Create a password"
            className={`${INPUT_CLASS} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowPwd((v) => !v)}
            aria-label={showPwd ? 'Hide password' : 'Show password'}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer transition-colors"
          >
            {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        <PasswordStrengthBar password={regPassword} />
      </div>

      {/* Collapsed Optional Accordion */}
      <div className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--surface-2)]/50">
        <button
          type="button"
          onClick={() => setShowOptional((v) => !v)}
          aria-expanded={showOptional}
          className="w-full px-3.5 py-2.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-between gap-2 cursor-pointer transition-colors"
        >
          <span>{hasInstitutions ? 'Optional: Institution & Telegram' : 'Optional: Telegram alerts'}</span>
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-150 ${showOptional ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {showOptional && (
          <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 border-t border-[var(--border)]">
            {hasInstitutions && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${idPrefix}-reg-inst`} className="block text-[11px] font-semibold text-[var(--muted)] mb-1">
                    Institution
                  </label>
                  <select
                    id={`${idPrefix}-reg-inst`}
                    value={regInstId}
                    onChange={(e) => {
                      setRegInstId(e.target.value);
                      setRegDeptId('');
                    }}
                    className={INPUT_CLASS}
                  >
                    <option value="">Select later</option>
                    {institutions.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.code})
                      </option>
                    ))}
                  </select>
                </div>
                {filteredDepartments.length > 0 && (
                  <div>
                    <label htmlFor={`${idPrefix}-reg-dept`} className="block text-[11px] font-semibold text-[var(--muted)] mb-1">
                      Department
                    </label>
                    <select
                      id={`${idPrefix}-reg-dept`}
                      value={regDeptId}
                      onChange={(e) => setRegDeptId(e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option value="">Select later</option>
                      {filteredDepartments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
            <div>
              <label htmlFor={`${idPrefix}-reg-tg`} className="block text-[11px] font-semibold text-[var(--muted)] mb-1">
                Telegram handle
              </label>
              <input
                id={`${idPrefix}-reg-tg`}
                value={regTelegram}
                onChange={(e) => setRegTelegram(e.target.value)}
                placeholder="@username"
                className={INPUT_CLASS}
              />
            </div>
          </div>
        )}
      </div>

      <Button type="submit" size="lg" loading={busy} className="w-full">
        {busy ? 'Creating Account...' : 'Create Account'}
      </Button>
    </form>
  );
}

interface ResetRequestFormProps {
  idPrefix?: string;
  onBackToLogin?: () => void;
  onSuccess: () => void;
  onError: (msg: string) => void;
}

export function ResetRequestForm({
  idPrefix = 'landing',
  onBackToLogin,
  onSuccess,
  onError,
}: ResetRequestFormProps) {
  const [mode, setMode] = useState<'request' | 'redeem'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [tempCode, setTempCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (doneMessage) {
    return (
      <div className="p-5 rounded-2xl border border-[#10B981]/30 bg-[#10B981]/10 text-center space-y-3">
        <p className="text-sm font-bold font-display text-[#059669] dark:text-[#34D399]">
          {mode === 'redeem' ? 'Password Updated' : 'Recovery Request Sent'}
        </p>
        <p className="text-xs text-[var(--muted)] leading-relaxed">{doneMessage}</p>
        <div className="flex items-center justify-center gap-2 pt-1">
          {mode === 'request' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setDoneMessage(null);
                setMode('redeem');
              }}
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              Have a code?
            </Button>
          )}
          {onBackToLogin && (
            <Button type="button" variant="primary" size="sm" onClick={onBackToLogin}>
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to Sign In
            </Button>
          )}
        </div>
      </div>
    );
  }

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    try {
      await apiRequest('/api/auth/request-admin-reset', {
        method: 'POST',
        body: JSON.stringify({ email: resetEmail, reason: resetReason }),
      });
      setDoneMessage('An administrator will review your request and share a one-time TMP-... recovery code.');
      onSuccess();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to submit request.');
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/auth/redeem-reset-code', {
        method: 'POST',
        body: JSON.stringify({
          email: resetEmail,
          tempCode: tempCode.trim(),
          newPassword,
        }),
      });
      setDoneMessage(res.message || 'Your password has been updated. Sign in with your new password.');
      onSuccess();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to redeem reset code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-bold font-display text-[var(--ink)]">Account Recovery</h3>
        <p className="text-xs text-[var(--muted)]">
          Request a temporary reset code from your administrator or redeem an approved code.
        </p>
      </div>

      {/* Mode Toggle: Request Reset | Redeem Code */}
      <div
        className="grid grid-cols-2 p-1 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
        role="tablist"
        aria-label="Recovery mode"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'request'}
          onClick={() => {
            setMode('request');
            onError('');
          }}
          className={`py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            mode === 'request'
              ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Request Reset
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'redeem'}
          onClick={() => {
            setMode('redeem');
            onError('');
          }}
          className={`py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            mode === 'redeem'
              ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Redeem Code
        </button>
      </div>

      {mode === 'request' ? (
        <form onSubmit={handleRequestSubmit} className="space-y-3.5">
          <div>
            <label htmlFor={`${idPrefix}-reset-email`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
              Account email
            </label>
            <input
              id={`${idPrefix}-reset-email`}
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="you@university.edu"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-reset-reason`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
              Short note
            </label>
            <textarea
              id={`${idPrefix}-reset-reason`}
              required
              rows={3}
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              placeholder="Let the administrator know why you need a reset..."
              className="field-input px-3.5 py-2.5 text-base sm:text-sm"
            />
          </div>
          <div className="flex gap-2.5">
            {onBackToLogin && (
              <Button type="button" variant="secondary" size="lg" onClick={onBackToLogin}>
                Back
              </Button>
            )}
            <Button type="submit" size="lg" loading={busy} className="flex-1">
              {busy ? 'Sending...' : 'Request Reset'}
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleRedeemSubmit} className="space-y-3.5">
          <div>
            <label htmlFor={`${idPrefix}-redeem-email`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
              Account email
            </label>
            <input
              id={`${idPrefix}-redeem-email`}
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="you@university.edu"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-redeem-code`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
              Approved temporary code
            </label>
            <input
              id={`${idPrefix}-redeem-code`}
              required
              value={tempCode}
              onChange={(e) => setTempCode(e.target.value.toUpperCase())}
              placeholder="TMP-A1B2C3"
              className={`${INPUT_CLASS} font-mono uppercase tracking-wider`}
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-redeem-pwd`} className="block text-xs font-semibold text-[var(--ink)] mb-1">
              New password
            </label>
            <div className="relative">
              <input
                id={`${idPrefix}-redeem-pwd`}
                type={showNewPwd ? 'text' : 'password'}
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Choose a strong new password"
                className={`${INPUT_CLASS} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowNewPwd((v) => !v)}
                aria-label={showNewPwd ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer transition-colors"
              >
                {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <PasswordStrengthBar password={newPassword} />
          </div>
          <div className="flex gap-2.5">
            {onBackToLogin && (
              <Button type="button" variant="secondary" size="lg" onClick={onBackToLogin}>
                Back
              </Button>
            )}
            <Button type="submit" size="lg" loading={busy} className="flex-1">
              {busy ? 'Updating...' : 'Reset Password'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
