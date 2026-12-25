import { useEffect } from 'react';
import { Moon, ShieldCheck, Sun } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { HeroSection } from '../components/landing/HeroSection';
import { PlatformShowcase } from '../components/landing/PlatformShowcase';

const STEPS = [
  {
    num: '01',
    title: 'Join with a code',
    detail: 'Enter your course code and pass a quick check-in.',
  },
  {
    num: '02',
    title: 'Write without stress',
    detail: 'Answers auto-save offline while server timers stay in sync.',
  },
  {
    num: '03',
    title: 'Grade & verify',
    detail: 'Instant MCQ scoring, AI rubric drafts for essays, and printable receipts.',
  },
];

export function LandingPage() {
  const { authStatus, refreshAuthStatus, openAuthModal, darkMode, toggleDarkMode } = useApp();

  const needsSetup = authStatus?.needsSetup ?? false;
  const publicRegistrationEnabled = authStatus?.publicRegistrationEnabled ?? true;
  const demoModeEnabled = Boolean(authStatus?.demoModeEnabled);
  const platformName = authStatus?.platformName || 'ExamShield Pro';

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const handleGetStarted = () => {
    openAuthModal(publicRegistrationEnabled ? 'register' : 'login');
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      {/* Minimal Sticky Header */}
      <header className="sticky top-0 z-50 h-16 px-4 sm:px-6 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] flex items-center">
        <div className="max-w-6xl mx-auto w-full flex items-center justify-between gap-4">
          <a href="#/" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="w-8 h-8 rounded-lg bg-[var(--brand)] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="text-[15px] font-bold font-display tracking-tight text-[var(--ink)]">
              {platformName}
            </span>
          </a>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
            <a
              href="#portals"
              className="text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
            >
              Portals
            </a>
            <a
              href="#how-it-works"
              className="text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
            >
              How it works
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {!needsSetup && (
              <>
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="hidden sm:inline-flex text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer whitespace-nowrap px-2 py-1.5"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={handleGetStarted}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Get Started
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Section 2: Calm, Organized Hero */}
        <section className="relative py-16 lg:py-24 overflow-hidden">
          <div className="pointer-events-none absolute inset-0 ambient-glow" aria-hidden="true" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
            <HeroSection
              needsSetup={needsSetup}
              demoModeEnabled={demoModeEnabled}
              onGetStarted={handleGetStarted}
              onSignIn={() => openAuthModal('login')}
              onTryDemo={() => openAuthModal('login')}
            />
          </div>
        </section>

        {/* Section 3: One Unified "Explore by Role" Section */}
        <PlatformShowcase onOpenAuth={(mode) => openAuthModal(mode)} />

        {/* Section 4: Simple 3-Step Strip */}
        <section id="how-it-works" className="border-t border-[var(--border)] py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
              How exam day works
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
              {STEPS.map((step) => (
                <div key={step.num} className="space-y-2.5">
                  <span className="font-mono text-sm font-bold text-[var(--brand)]">{step.num}</span>
                  <h3 className="text-base font-bold font-display text-[var(--ink)]">{step.title}</h3>
                  <p className="text-sm text-[var(--muted)] leading-relaxed">{step.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Single-Row Footer */}
      <footer className="border-t border-[var(--border)] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-[var(--muted)]">
          <span className="font-display font-bold text-[var(--ink)]">{platformName}</span>
          <div className="flex items-center gap-6">
            <a href="#portals" className="hover:text-[var(--ink)] transition-colors">
              Portals
            </a>
            <a href="#how-it-works" className="hover:text-[var(--ink)] transition-colors">
              How it works
            </a>
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="hover:text-[var(--ink)] transition-colors cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
