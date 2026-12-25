import React, { useEffect, useState } from 'react';
import {
  Bell,
  Eye,
  Lock,
  Moon,
  Save,
  Shield,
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
                        <p className="text-[11px] font-mono text-[var(--muted)]">{exam.accessCode}</p>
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
      )}
    </div>
  );
}
