import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { Button } from '../ui';
import type { AppDataPayload } from '../../types';

interface SetupWizardFormProps {
  onComplete: (payload: AppDataPayload & { token: string }) => void;
  onError: (msg: string) => void;
  error: string;
}

const INPUT_CLASS = 'field-input px-3.5 py-2.5 min-h-[42px] text-base sm:text-sm';

export function SetupWizardForm({ onComplete, onError, error }: SetupWizardFormProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [setupFirst, setSetupFirst] = useState('');
  const [setupLast, setSetupLast] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [instName, setInstName] = useState('');
  const [instCode, setInstCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    if (setupPassword.length < 8) {
      onError('Password must be at least 8 characters with letters and numbers.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      onError('Passwords do not match.');
      return;
    }
    setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    setBusy(true);
    try {
      const res = await apiRequest<AppDataPayload & { token: string }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          firstName: setupFirst,
          lastName: setupLast,
          email: setupEmail,
          password: setupPassword,
          institutionName: instName.trim() || undefined,
          institutionCode: instCode.trim() || undefined,
          departmentName: deptName.trim() || undefined,
          departmentCode: deptCode.trim() || undefined,
        }),
      });
      onComplete(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to initialize workspace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6 space-y-5">
      {/* Step Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--brand)]">
            <span className="font-mono tabular-nums">Step {step} of 2</span>
            <span aria-hidden="true">·</span>
            <span>{step === 1 ? 'Admin Account' : 'Campus Details'}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`h-1.5 w-8 rounded-full transition-colors ${step >= 1 ? 'bg-[var(--brand)]' : 'bg-[var(--surface-2)]'}`} />
            <span className={`h-1.5 w-8 rounded-full transition-colors ${step >= 2 ? 'bg-[var(--brand)]' : 'bg-[var(--surface-2)]'}`} />
          </div>
        </div>
        <div>
          <h2 className="text-lg font-bold font-display text-[var(--ink)]">
            {step === 1 ? 'Create your admin account' : 'Add your campus (optional)'}
          </h2>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            {step === 1
              ? 'You will be assigned ID SUP-2026-0001 with full campus controls.'
              : 'You can skip this step and add institutions or departments anytime later.'}
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl border border-[#F43F5E]/30 bg-[#F43F5E]/10 text-[#E11D48] dark:text-[#FB7185] text-xs font-medium">
          {error}
        </div>
      )}

      {step === 1 ? (
        <form onSubmit={handleNextStep} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="setup-first" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                First name
              </label>
              <input
                id="setup-first"
                required
                value={setupFirst}
                onChange={(e) => setSetupFirst(e.target.value)}
                className={INPUT_CLASS}
                placeholder="Alex"
              />
            </div>
            <div>
              <label htmlFor="setup-last" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                Last name
              </label>
              <input
                id="setup-last"
                required
                value={setupLast}
                onChange={(e) => setSetupLast(e.target.value)}
                className={INPUT_CLASS}
                placeholder="Morgan"
              />
            </div>
          </div>

          <div>
            <label htmlFor="setup-email" className="block text-xs font-semibold text-[var(--ink)] mb-1">
              Email address
            </label>
            <input
              id="setup-email"
              type="email"
              required
              value={setupEmail}
              onChange={(e) => setSetupEmail(e.target.value)}
              className={INPUT_CLASS}
              placeholder="admin@university.edu"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="setup-pwd" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="setup-pwd"
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  className={`${INPUT_CLASS} pr-9`}
                  placeholder="8+ chars, letters & numbers"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="setup-confirm" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                Confirm password
              </label>
              <input
                id="setup-confirm"
                type={showPwd ? 'text' : 'password'}
                required
                minLength={8}
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                className={INPUT_CLASS}
                placeholder="Repeat password"
              />
            </div>
          </div>

          <Button type="submit" size="lg" className="w-full mt-1">
            Continue to Campus Details
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Button>
        </form>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label htmlFor="setup-inst" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                Institution name
              </label>
              <input
                id="setup-inst"
                value={instName}
                onChange={(e) => setInstName(e.target.value)}
                className={INPUT_CLASS}
                placeholder="State University"
              />
            </div>
            <div>
              <label htmlFor="setup-inst-code" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                Code
              </label>
              <input
                id="setup-inst-code"
                value={instCode}
                onChange={(e) => setInstCode(e.target.value.toUpperCase())}
                className={`${INPUT_CLASS} font-mono uppercase`}
                placeholder="SU"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label htmlFor="setup-dept" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                First department
              </label>
              <input
                id="setup-dept"
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                className={INPUT_CLASS}
                placeholder="Computer Science"
              />
            </div>
            <div>
              <label htmlFor="setup-dept-code" className="block text-xs font-semibold text-[var(--ink)] mb-1">
                Code
              </label>
              <input
                id="setup-dept-code"
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
                className={`${INPUT_CLASS} font-mono uppercase`}
                placeholder="CS"
              />
            </div>
          </div>

          <div className="flex gap-2.5 pt-1">
            <Button type="button" variant="secondary" size="lg" onClick={() => setStep(1)} disabled={busy}>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Back
            </Button>
            <Button type="submit" size="lg" loading={busy} className="flex-1">
              {busy ? 'Creating Workspace...' : 'Finish & Launch Workspace'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
