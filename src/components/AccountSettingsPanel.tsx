import React, { useEffect, useState } from 'react';
import {
  Bell,
  Copy,
  Eye,
  KeyRound,
  Lock,
  Moon,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Sliders,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { resolveAvatar } from '../lib/assets';
import { getInitials, roleLabel } from '../lib/utils';
import { Button, Tabs } from './ui';

const INPUT_CLASS = 'field-input px-3.5 py-2.5 min-h-[42px] text-base sm:text-sm';

type SettingsTab = 'profile' | 'preferences' | 'security';

export function AccountSettingsPanel() {
  const {
    user,
    data,
    token,
    userSettings,
    updateUserSettings,
    setActivePage,
    pushToast,
    refreshState,
  } = useApp();

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [telegramUsername, setTelegramUsername] = useState(userSettings?.telegramUsername ?? user?.telegramUsername ?? '');
  const [theme, setTheme] = useState<'light' | 'dark'>(userSettings?.theme || 'light');
  const [notifyInApp, setNotifyInApp] = useState(userSettings?.notifyInApp ?? true);
  const [notifySound, setNotifySound] = useState(userSettings?.notifySound ?? true);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(userSettings?.avatarUrl ?? user?.avatarUrl ?? null);

  const [examFontSize, setExamFontSize] = useState<'normal' | 'large'>(
    userSettings?.rolePreferences?.examFontSize || 'normal'
  );
  const [highContrastExamMode, setHighContrastExamMode] = useState(
    Boolean(userSettings?.rolePreferences?.highContrastExamMode)
  );
  const [reducedMotion, setReducedMotion] = useState(
    Boolean(userSettings?.rolePreferences?.reducedMotion)
  );
  const [defaultExamDurationMinutes, setDefaultExamDurationMinutes] = useState(
    userSettings?.rolePreferences?.defaultExamDurationMinutes ?? 60
  );
  const [proctorAlertChime, setProctorAlertChime] = useState(
    userSettings?.rolePreferences?.proctorAlertChime ?? true
  );
  const [aiRubricAutoSuggest, setAiRubricAutoSuggest] = useState(
    userSettings?.rolePreferences?.aiRubricAutoSuggest ?? true
  );
  const [compactTables, setCompactTables] = useState(
    Boolean(userSettings?.rolePreferences?.compactTables)
  );

  const [newPassword, setNewPassword] = useState('');
  const [busyProfile, setBusyProfile] = useState(false);
  const [busyPrefs, setBusyPrefs] = useState(false);
  const [busyPass, setBusyPass] = useState(false);

  // Super Admin TOTP 2FA state
  const [totpSetupData, setTotpSetupData] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpRecoveryCodes, setTotpRecoveryCodes] = useState<string[] | null>(null);
  const [busyTotp, setBusyTotp] = useState(false);

  useEffect(() => {
    if (!user) return;
    setFirstName(user.firstName);
    setLastName(user.lastName);
    setTelegramUsername(userSettings?.telegramUsername ?? user.telegramUsername ?? '');
    setAvatarUrl(userSettings?.avatarUrl ?? user.avatarUrl ?? null);
  }, [user, userSettings]);

  useEffect(() => {
    if (!userSettings) return;
    setTheme(userSettings.theme);
    setNotifyInApp(userSettings.notifyInApp);
    setNotifySound(userSettings.notifySound);
    setExamFontSize(userSettings.rolePreferences?.examFontSize || 'normal');
    setHighContrastExamMode(Boolean(userSettings.rolePreferences?.highContrastExamMode));
    setReducedMotion(Boolean(userSettings.rolePreferences?.reducedMotion));
    setDefaultExamDurationMinutes(userSettings.rolePreferences?.defaultExamDurationMinutes ?? 60);
    setProctorAlertChime(userSettings.rolePreferences?.proctorAlertChime ?? true);
    setAiRubricAutoSuggest(userSettings.rolePreferences?.aiRubricAutoSuggest ?? true);
    setCompactTables(Boolean(userSettings.rolePreferences?.compactTables));
  }, [userSettings]);

  if (!user || !data) return null;

  const dept = data.departments.find((d) => d.id === user.departmentId);
  const inst = data.institutions.find((i) => i.id === user.institutionId);
  const previewAvatar = resolveAvatar({ avatarKey: user.avatarKey, avatarUrl });
  const hiddenExams = data.exams.filter((e) => data.hiddenExamIds.includes(e.id));

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      pushToast({ title: 'Unsupported File', message: 'Upload a PNG, JPG, WEBP, or GIF image.', severity: 'warning' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      pushToast({ title: 'Image Too Large', message: 'Avatar images must be under 2 MB.', severity: 'warning' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAvatarUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyProfile(true);
    try {
      await apiRequest(
        '/api/profile',
        { method: 'PATCH', body: JSON.stringify({ firstName, lastName, telegramUsername }) },
        token
      );
      await updateUserSettings({ telegramUsername, avatarUrl });
      await refreshState();
      pushToast({ title: 'Profile Saved', message: 'Your profile details were updated.', severity: 'success' });
    } catch (err) {
      pushToast({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save profile.',
        severity: 'critical',
      });
    } finally {
      setBusyProfile(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyPrefs(true);
    try {
      const rolePreferences =
        user.role === 'student'
          ? { examFontSize, highContrastExamMode, reducedMotion }
          : user.role === 'teacher'
            ? {
                defaultExamDurationMinutes: Math.max(10, Math.min(300, Number(defaultExamDurationMinutes) || 60)),
                proctorAlertChime,
                aiRubricAutoSuggest,
              }
            : { compactTables };

      await updateUserSettings({ theme, notifyInApp, notifySound, rolePreferences });
      pushToast({
        title: 'Preferences Saved',
        message: 'Personal settings are saved to your account.',
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Update Failed',
        message: err instanceof Error ? err.message : 'Unable to save preferences.',
        severity: 'critical',
      });
    } finally {
      setBusyPrefs(false);
    }
  };

  const handleUnhideExam = async (examId: string) => {
    try {
      await apiRequest(`/api/exams/${examId}/unhide`, { method: 'POST' }, token);
      await refreshState();
      pushToast({ title: 'Exam Restored', message: 'The exam is visible in your lobby again.', severity: 'success' });
    } catch (err) {
      pushToast({
        title: 'Restore Failed',
        message: err instanceof Error ? err.message : 'Unable to restore exam.',
        severity: 'critical',
      });
    }
  };

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyPass(true);
    try {
      await apiRequest(
        '/api/auth/change-password',
        { method: 'POST', body: JSON.stringify({ newPassword }) },
        token
      );
      setNewPassword('');
      pushToast({
        title: 'Password Updated',
        message: 'Other active sessions have been signed out.',
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Password Update Failed',
        message: err instanceof Error ? err.message : 'Use at least 8 characters with letters and numbers.',
        severity: 'critical',
      });
    } finally {
      setBusyPass(false);
    }
  };

  const handleTotpSetup = async () => {
    setBusyTotp(true);
    try {
      const res = await apiRequest<{ secret: string; otpauthUri: string }>(
        '/api/auth/totp/setup',
        { method: 'POST' },
        token
      );
      setTotpSetupData(res);
      setTotpRecoveryCodes(null);
      setTotpCode('');
      pushToast({
        title: 'Authenticator Ready',
        message: 'Add the setup key to your authenticator app, then enter the 6-digit code to enable.',
        severity: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Setup Failed',
        message: err instanceof Error ? err.message : 'Unable to initialize authenticator setup.',
        severity: 'critical',
      });
    } finally {
      setBusyTotp(false);
    }
  };

  const handleTotpEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyTotp(true);
    try {
      const res = await apiRequest<{ ok: boolean; recoveryCodes: string[] }>(
        '/api/auth/totp/enable',
        { method: 'POST', body: JSON.stringify({ code: totpCode.trim() }) },
        token
      );
      setTotpSetupData(null);
      setTotpCode('');
      setTotpRecoveryCodes(res.recoveryCodes);
      await refreshState();
      pushToast({
        title: '2FA Enabled',
        message: 'Save your single-use recovery codes somewhere safe.',
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Verification Failed',
        message: err instanceof Error ? err.message : 'Enter a valid 6-digit authenticator code.',
        severity: 'critical',
      });
    } finally {
      setBusyTotp(false);
    }
  };

  const handleTotpDisable = async () => {
    if (!totpCode.trim()) {
      pushToast({
        title: 'Code Required',
        message: 'Enter a current authenticator code or recovery code to disable 2FA.',
        severity: 'warning',
      });
      return;
    }
    setBusyTotp(true);
    try {
      await apiRequest(
        '/api/auth/totp/disable',
        { method: 'POST', body: JSON.stringify({ code: totpCode.trim() }) },
        token
      );
      setTotpCode('');
      setTotpRecoveryCodes(null);
      await refreshState();
      pushToast({ title: '2FA Disabled', message: 'Authenticator app sign-in was turned off.', severity: 'info' });
    } catch (err) {
      pushToast({
        title: 'Disable Failed',
        message: err instanceof Error ? err.message : 'Code did not match.',
        severity: 'critical',
      });
    } finally {
      setBusyTotp(false);
    }
  };

  const handleRotateRecoveryCodes = async () => {
    if (!totpCode.trim()) {
      pushToast({
        title: 'Authenticator Code Required',
        message: 'Enter your current 6-digit authenticator code to rotate recovery codes.',
        severity: 'warning',
      });
      return;
    }
    setBusyTotp(true);
    try {
      const res = await apiRequest<{ ok: boolean; recoveryCodes: string[] }>(
        '/api/auth/totp/recovery-codes',
        { method: 'POST', body: JSON.stringify({ code: totpCode.trim() }) },
        token
      );
      setTotpCode('');
      setTotpRecoveryCodes(res.recoveryCodes);
      pushToast({
        title: 'Recovery Codes Rotated',
        message: 'Previous recovery codes are no longer valid. Save the new set.',
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Rotation Failed',
        message: err instanceof Error ? err.message : 'Invalid authenticator code.',
        severity: 'critical',
      });
    } finally {
      setBusyTotp(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold font-display tracking-tight text-[var(--ink)]">
            Account &amp; Preferences
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Manage your {roleLabel(user.role).toLowerCase()} profile, appearance, and account security.
          </p>
        </div>
        {(user.role === 'admin' || user.role === 'super_admin') && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setActivePage(user.role === 'admin' ? 'admin-exams' : 'superadmin-settings')}
          >
            <Shield className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
            {user.role === 'admin' ? 'Proctoring Rules' : 'Global Settings'}
          </Button>
        )}
      </div>

      {/* Section Tabs */}
      <Tabs
        ariaLabel="Account settings sections"
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'profile', label: 'Profile' },
          { id: 'preferences', label: 'Preferences' },
          { id: 'security', label: 'Security' },
        ]}
      />

      {/* Profile Tab */}
      {activeTab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="soft-card p-6 space-y-5">
          <div className="flex flex-wrap items-center gap-4">
            {previewAvatar ? (
              <img
                src={previewAvatar}
                alt={user.fullName}
                className="w-16 h-16 rounded-full object-cover border border-[var(--border)] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center font-bold font-display text-lg shrink-0">
                {getInitials(user.fullName)}
              </div>
            )}
            <div className="flex-1 min-w-[200px]">
              <p className="text-base font-bold font-display text-[var(--ink)]">{user.fullName}</p>
              <p className="text-xs font-mono font-semibold text-[var(--brand)] tabular-nums">{user.institutionalId}</p>
              <p className="text-xs text-[var(--muted)] mt-0.5">
                {inst?.name || 'No Institution'} {dept ? `· ${dept.name}` : ''} · {user.email}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl border border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload Photo
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleAvatarUpload} className="sr-only" />
              </label>
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl(null)}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[var(--border)] text-[#E11D48] dark:text-[#FB7185] hover:bg-[#F43F5E]/10 cursor-pointer transition-colors"
                  aria-label="Remove avatar"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--border)]">
            <div>
              <label htmlFor="profile-first" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                First name
              </label>
              <input id="profile-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={INPUT_CLASS} />
            </div>
            <div>
              <label htmlFor="profile-last" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                Last name
              </label>
              <input id="profile-last" value={lastName} onChange={(e) => setLastName(e.target.value)} className={INPUT_CLASS} />
            </div>
          </div>

          <div>
            <label htmlFor="profile-tg" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
              Telegram username (optional)
            </label>
            <input
              id="profile-tg"
              value={telegramUsername}
              onChange={(e) => setTelegramUsername(e.target.value)}
              placeholder="@your_handle"
              className={INPUT_CLASS}
            />
          </div>

          <div className="pt-1">
            <Button type="submit" loading={busyProfile}>
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              {busyProfile ? 'Saving...' : 'Save Profile'}
            </Button>
          </div>
        </form>
      )}

      {/* Preferences Tab */}
      {activeTab === 'preferences' && (
        <div className="space-y-5">
          <form onSubmit={handleSavePreferences} className="soft-card p-6 space-y-6">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />
                <h2 className="text-sm font-bold font-display text-[var(--ink)]">Appearance</h2>
              </div>
              <div className="grid grid-cols-2 gap-3 max-w-sm">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    theme === 'light'
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]'
                      : 'border-[var(--border)] bg-[var(--surface-2)]/50 text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Sun className="w-4 h-4" aria-hidden="true" />
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    theme === 'dark'
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]'
                      : 'border-[var(--border)] bg-[var(--surface-2)]/50 text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Moon className="w-4 h-4" aria-hidden="true" />
                  Dark
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />
                <h2 className="text-sm font-bold font-display text-[var(--ink)]">Notifications</h2>
              </div>
              <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[var(--ink)]">In-app notifications</p>
                  <p className="text-xs text-[var(--muted)]">Receive live toast and notification bell updates.</p>
                </div>
                <input type="checkbox" checked={notifyInApp} onChange={(e) => setNotifyInApp(e.target.checked)} className="w-4 h-4 accent-[#6C3BFF]" />
              </label>
              <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[var(--ink)]">Alert sound chimes</p>
                  <p className="text-xs text-[var(--muted)]">Play a gentle chime for urgent exam alerts.</p>
                </div>
                <input type="checkbox" checked={notifySound} onChange={(e) => setNotifySound(e.target.checked)} className="w-4 h-4 accent-[#6C3BFF]" />
              </label>
            </div>

            <div className="space-y-3 pt-4 border-t border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />
                <h2 className="text-sm font-bold font-display text-[var(--ink)]">
                  {user.role === 'student'
                    ? 'Exam Reading Preferences'
                    : user.role === 'teacher'
                      ? 'Teaching & Proctoring Defaults'
                      : 'Workspace Display'}
                </h2>
              </div>

              {user.role === 'student' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-4 py-1">
                    <div>
                      <p className="text-xs font-semibold text-[var(--ink)]">Exam text size</p>
                      <p className="text-xs text-[var(--muted)]">Applies inside the Live Exam Room.</p>
                    </div>
                    <select
                      value={examFontSize}
                      onChange={(e) => setExamFontSize(e.target.value as 'normal' | 'large')}
                      className="field-input w-auto px-3 py-2 min-h-[38px] text-xs font-semibold"
                    >
                      <option value="normal">Normal</option>
                      <option value="large">Large</option>
                    </select>
                  </div>
                  <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold text-[var(--ink)]">High-contrast exam mode</p>
                      <p className="text-xs text-[var(--muted)]">Stronger borders and text clarity during exams.</p>
                    </div>
                    <input type="checkbox" checked={highContrastExamMode} onChange={(e) => setHighContrastExamMode(e.target.checked)} className="w-4 h-4 accent-[#6C3BFF]" />
                  </label>
                  <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold text-[var(--ink)]">Reduced motion</p>
                      <p className="text-xs text-[var(--muted)]">Minimize transitions inside exam screens.</p>
                    </div>
                    <input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} className="w-4 h-4 accent-[#6C3BFF]" />
                  </label>
                </div>
              )}

              {user.role === 'teacher' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-4 py-1">
                    <div>
                      <p className="text-xs font-semibold text-[var(--ink)]">Default exam duration (min)</p>
                      <p className="text-xs text-[var(--muted)]">Pre-fills new exam publisher forms.</p>
                    </div>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      value={defaultExamDurationMinutes}
                      onChange={(e) => setDefaultExamDurationMinutes(Number(e.target.value))}
                      className="field-input w-24 px-3 py-2 min-h-[38px] text-xs font-mono tabular-nums text-right"
                    />
                  </div>
                  <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold text-[var(--ink)]">Proctor alert chime</p>
                      <p className="text-xs text-[var(--muted)]">Notify on handshake requests and critical flags.</p>
                    </div>
                    <input type="checkbox" checked={proctorAlertChime} onChange={(e) => setProctorAlertChime(e.target.checked)} className="w-4 h-4 accent-[#6C3BFF]" />
                  </label>
                  <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold text-[var(--ink)]">AI rubric auto-suggest</p>
                      <p className="text-xs text-[var(--muted)]">Highlight draft rubric scores in Grading Studio.</p>
                    </div>
                    <input type="checkbox" checked={aiRubricAutoSuggest} onChange={(e) => setAiRubricAutoSuggest(e.target.checked)} className="w-4 h-4 accent-[#6C3BFF]" />
                  </label>
                </div>
              )}

              {(user.role === 'admin' || user.role === 'super_admin') && (
                <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                  <div>
                    <p className="text-xs font-semibold text-[var(--ink)]">Compact directory &amp; audit tables</p>
                    <p className="text-xs text-[var(--muted)]">Personal table density preference.</p>
                  </div>
                  <input type="checkbox" checked={compactTables} onChange={(e) => setCompactTables(e.target.checked)} className="w-4 h-4 accent-[#6C3BFF]" />
                </label>
              )}
            </div>

            <div className="pt-1">
              <Button type="submit" loading={busyPrefs}>
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                {busyPrefs ? 'Saving...' : 'Save Preferences'}
              </Button>
            </div>
          </form>

          {user.role === 'student' && (
            <div className="soft-card p-6 space-y-3">
              <h2 className="text-sm font-bold font-display text-[var(--ink)]">Hidden Exams</h2>
              {hiddenExams.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">No exams are hidden from your lobby.</p>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {hiddenExams.map((exam) => (
                    <div key={exam.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--ink)] truncate">{exam.title}</p>
                        <p className="text-[11px] font-mono text-[var(--muted)]">{exam.durationMinutes} min · {exam.status}</p>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => void handleUnhideExam(exam.id)}>
                        Restore
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Security Tab */}
      {activeTab === 'security' && (
        <div className="space-y-5">
          <form onSubmit={handlePassword} className="soft-card p-6 space-y-4">
            <div>
              <h2 className="text-sm font-bold font-display text-[var(--ink)]">Change Password</h2>
              <p className="text-xs text-[var(--muted)] mt-0.5">
                Updating your password signs out other active browser sessions automatically.
              </p>
            </div>
            <div>
              <label htmlFor="settings-new-pwd" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                New password (8+ characters with letters &amp; numbers)
              </label>
              <input
                id="settings-new-pwd"
                type="password"
                minLength={8}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className={INPUT_CLASS}
              />
            </div>
            <Button type="submit" loading={busyPass}>
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              {busyPass ? 'Updating...' : 'Update Password'}
            </Button>
          </form>

          {user.role === 'super_admin' && (
            <div className="soft-card p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold font-display text-[var(--ink)] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />
                    Authenticator App (TOTP) 2FA
                  </h2>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    Protect this Super Admin account with an authenticator app and single-use recovery codes.
                  </p>
                </div>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                    user.totpEnabled
                      ? 'bg-[#10B981]/12 text-[#047857] dark:text-[#34D399]'
                      : 'bg-[#F59E0B]/15 text-[#B45309] dark:text-[#FBBF24]'
                  }`}
                >
                  {user.totpEnabled ? 'Enabled' : 'Not Enrolled'}
                </span>
              </div>

              {totpRecoveryCodes && (
                <div className="p-4 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--ink)]">
                      Save your single-use recovery codes (shown once)
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(totpRecoveryCodes.join('\n'));
                        pushToast({ title: 'Copied', message: 'Recovery codes copied to clipboard.', severity: 'info' });
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      Copy all
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {totpRecoveryCodes.map((code) => (
                      <code
                        key={code}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-mono font-semibold text-[var(--ink)] text-center"
                      >
                        {code}
                      </code>
                    ))}
                  </div>
                </div>
              )}

              {!user.totpEnabled ? (
                totpSetupData ? (
                  <form onSubmit={handleTotpEnable} className="space-y-3 pt-2 border-t border-[var(--border)]">
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-[var(--ink)]">
                        1. Add this setup key to your authenticator app:
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-mono font-bold text-[var(--ink)] break-all">
                          {totpSetupData.secret}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(totpSetupData.secret);
                            pushToast({ title: 'Key Copied', message: 'Paste it into your authenticator app.', severity: 'info' });
                          }}
                          className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[var(--border)] hover:bg-[var(--surface-2)] cursor-pointer shrink-0"
                          aria-label="Copy setup key"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="text-[11px] font-mono text-[var(--muted)] break-all">
                        {totpSetupData.otpauthUri}
                      </p>
                    </div>
                    <div>
                      <label htmlFor="totp-verify-code" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                        2. Enter the 6-digit code to activate
                      </label>
                      <input
                        id="totp-verify-code"
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        className={`${INPUT_CLASS} font-mono tracking-widest max-w-[200px]`}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="submit" loading={busyTotp} disabled={totpCode.length !== 6}>
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Enable 2FA
                      </Button>
                      <Button variant="secondary" type="button" onClick={() => setTotpSetupData(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div>
                    <Button type="button" variant="secondary" loading={busyTotp} onClick={() => void handleTotpSetup()}>
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      Set Up Authenticator App
                    </Button>
                  </div>
                )
              ) : (
                <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                  <div>
                    <label htmlFor="totp-manage-code" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                      Enter a 6-digit authenticator code (or recovery code to disable)
                    </label>
                    <input
                      id="totp-manage-code"
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456 or RC-XXXX-XXXX"
                      className={`${INPUT_CLASS} font-mono max-w-[260px]`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" loading={busyTotp} onClick={() => void handleRotateRecoveryCodes()}>
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      Rotate Recovery Codes
                    </Button>
                    <Button type="button" variant="danger" loading={busyTotp} onClick={() => void handleTotpDisable()}>
                      Disable 2FA
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
