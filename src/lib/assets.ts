import type { SafeUser } from '../types';

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Lightweight inline SVG diagram for data-analysis questions
const mlPipelineDiagram = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 260" fill="none">
    <rect width="800" height="260" rx="16" fill="#F7F8FB"/>
    <rect x="24" y="24" width="752" height="212" rx="12" fill="#FFFFFF" stroke="#E4E7F0"/>
    <text x="48" y="60" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#0F172A">Supervised ML Evaluation Pipeline</text>
    <text x="48" y="80" font-family="system-ui,sans-serif" font-size="11" fill="#5B6478">Reference architecture diagram for data-analysis questions</text>
    <g transform="translate(48,108)">
      <rect width="150" height="90" rx="10" fill="#F3EEFF" stroke="#D7C7FF"/>
      <text x="75" y="40" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#4C1D95">1. Raw Dataset</text>
      <text x="75" y="60" text-anchor="middle" font-family="monospace" font-size="10" fill="#6C3BFF">CSV / Features</text>
      <path d="M158 45H186" stroke="#6C3BFF" stroke-width="2" stroke-linecap="round"/>
      <polygon points="186,40 196,45 186,50" fill="#6C3BFF"/>
      <rect x="200" width="150" height="90" rx="10" fill="#ECFDF5" stroke="#A7F3D0"/>
      <text x="275" y="40" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#065F46">2. Preprocess</text>
      <text x="275" y="60" text-anchor="middle" font-family="monospace" font-size="10" fill="#059669">Scale / Split</text>
      <path d="M358 45H386" stroke="#10B981" stroke-width="2" stroke-linecap="round"/>
      <polygon points="386,40 396,45 386,50" fill="#10B981"/>
      <rect x="400" width="150" height="90" rx="10" fill="#FFFBEB" stroke="#FDE68A"/>
      <text x="475" y="40" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#92400E">3. Train Model</text>
      <text x="475" y="60" text-anchor="middle" font-family="monospace" font-size="10" fill="#D97706">CV / Regularize</text>
      <path d="M558 45H586" stroke="#F59E0B" stroke-width="2" stroke-linecap="round"/>
      <polygon points="586,40 596,45 586,50" fill="#F59E0B"/>
      <rect x="600" width="104" height="90" rx="10" fill="#FFF1F2" stroke="#FECDD3"/>
      <text x="652" y="40" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#9F1239">4. Audit</text>
      <text x="652" y="60" text-anchor="middle" font-family="monospace" font-size="10" fill="#E11D48">AUC / F1</text>
    </g>
  </svg>`
);

// Bespoke CSP-safe geometric artwork for the 4 Role Bento cards
const roleStudentArtwork = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 116" fill="none">
    <rect width="360" height="116" rx="14" fill="#6C3BFF" fill-opacity="0.06"/>
    <circle cx="316" cy="24" r="46" fill="#6C3BFF" fill-opacity="0.09"/>
    <circle cx="48" cy="100" r="32" fill="#C8F560" fill-opacity="0.22"/>
    <rect x="20" y="18" width="212" height="80" rx="12" fill="#FFFFFF" stroke="#E4E7F0"/>
    <rect x="34" y="30" width="66" height="8" rx="4" fill="#6C3BFF" fill-opacity="0.24"/>
    <rect x="34" y="46" width="152" height="10" rx="5" fill="#0F172A" fill-opacity="0.12"/>
    <rect x="34" y="64" width="184" height="22" rx="8" fill="#6C3BFF" fill-opacity="0.1" stroke="#6C3BFF" stroke-opacity="0.4"/>
    <circle cx="48" cy="75" r="5" fill="#6C3BFF"/>
    <rect x="60" y="72" width="84" height="6" rx="3" fill="#6C3BFF" fill-opacity="0.65"/>
    <rect x="246" y="22" width="94" height="34" rx="10" fill="#0F172A"/>
    <circle cx="262" cy="39" r="4" fill="#C8F560"/>
    <text x="273" y="43" font-family="monospace" font-size="12" font-weight="700" fill="#F8FAFC">41:08</text>
    <rect x="246" y="64" width="94" height="30" rx="10" fill="#C8F560"/>
    <text x="293" y="83" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10" font-weight="700" fill="#0F172A">Auto-Saved</text>
  </svg>`
);

const roleTeacherArtwork = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 116" fill="none">
    <rect width="360" height="116" rx="14" fill="#10B981" fill-opacity="0.06"/>
    <circle cx="290" cy="58" r="44" stroke="#10B981" stroke-opacity="0.2" stroke-width="1.5" stroke-dasharray="4 4"/>
    <circle cx="290" cy="58" r="28" stroke="#6C3BFF" stroke-opacity="0.28" stroke-width="2"/>
    <circle cx="290" cy="58" r="14" fill="#C8F560"/>
    <text x="290" y="62" text-anchor="middle" font-family="monospace" font-size="9" font-weight="700" fill="#0F172A">98%</text>
    <rect x="20" y="18" width="198" height="36" rx="10" fill="#FFFFFF" stroke="#E4E7F0"/>
    <circle cx="36" cy="36" r="6" fill="#10B981"/>
    <rect x="50" y="30" width="96" height="6" rx="3" fill="#0F172A" fill-opacity="0.2"/>
    <rect x="50" y="40" width="60" height="5" rx="2.5" fill="#10B981" fill-opacity="0.45"/>
    <rect x="166" y="28" width="42" height="16" rx="8" fill="#10B981" fill-opacity="0.14"/>
    <text x="187" y="39" text-anchor="middle" font-family="monospace" font-size="8.5" font-weight="700" fill="#059669">LIVE</text>
    <rect x="20" y="62" width="198" height="36" rx="10" fill="#FFFFFF" stroke="#E4E7F0"/>
    <circle cx="36" cy="80" r="6" fill="#6C3BFF"/>
    <rect x="50" y="74" width="112" height="6" rx="3" fill="#0F172A" fill-opacity="0.2"/>
    <rect x="50" y="84" width="76" height="5" rx="2.5" fill="#6C3BFF" fill-opacity="0.45"/>
    <rect x="164" y="72" width="44" height="16" rx="8" fill="#6C3BFF" fill-opacity="0.14"/>
    <text x="186" y="83" text-anchor="middle" font-family="monospace" font-size="8.5" font-weight="700" fill="#6C3BFF">AI RUB</text>
  </svg>`
);

const roleAdminArtwork = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 116" fill="none">
    <rect width="360" height="116" rx="14" fill="#F59E0B" fill-opacity="0.06"/>
    <rect x="20" y="18" width="102" height="80" rx="12" fill="#FFFFFF" stroke="#E4E7F0"/>
    <rect x="34" y="32" width="48" height="6" rx="3" fill="#5B6478" fill-opacity="0.35"/>
    <text x="34" y="60" font-family="monospace" font-size="18" font-weight="700" fill="#0F172A">1,420</text>
    <rect x="34" y="72" width="58" height="14" rx="7" fill="#10B981" fill-opacity="0.14"/>
    <text x="63" y="82" text-anchor="middle" font-family="system-ui,sans-serif" font-size="8.5" font-weight="700" fill="#059669">Verified</text>
    <rect x="134" y="18" width="206" height="80" rx="12" fill="#FFFFFF" stroke="#E4E7F0"/>
    <rect x="148" y="32" width="110" height="7" rx="3.5" fill="#0F172A" fill-opacity="0.18"/>
    <rect x="286" y="28" width="40" height="16" rx="8" fill="#6C3BFF"/>
    <circle cx="318" cy="36" r="5" fill="#FFFFFF"/>
    <rect x="148" y="54" width="96" height="7" rx="3.5" fill="#0F172A" fill-opacity="0.14"/>
    <rect x="286" y="50" width="40" height="16" rx="8" fill="#10B981"/>
    <circle cx="318" cy="58" r="5" fill="#FFFFFF"/>
    <rect x="148" y="76" width="124" height="7" rx="3.5" fill="#0F172A" fill-opacity="0.14"/>
    <rect x="286" y="72" width="40" height="16" rx="8" fill="#F59E0B" fill-opacity="0.25"/>
    <circle cx="294" cy="80" r="5" fill="#F59E0B"/>
  </svg>`
);

const roleSuperAdminArtwork = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 116" fill="none">
    <rect width="360" height="116" rx="14" fill="#0F172A" fill-opacity="0.05"/>
    <rect x="20" y="18" width="320" height="80" rx="12" fill="#0F172A"/>
    <circle cx="38" cy="34" r="4" fill="#F43F5E"/>
    <circle cx="52" cy="34" r="4" fill="#F59E0B"/>
    <circle cx="66" cy="34" r="4" fill="#C8F560"/>
    <text x="84" y="37" font-family="monospace" font-size="9" fill="#94A3B8">audit.sqlite · sha256 verified</text>
    <rect x="34" y="50" width="160" height="12" rx="4" fill="#1E293B"/>
    <text x="42" y="59" font-family="monospace" font-size="8.5" fill="#C8F560">BACKUP_OK  3.4 MB</text>
    <rect x="34" y="68" width="210" height="12" rx="4" fill="#1E293B"/>
    <text x="42" y="77" font-family="monospace" font-size="8.5" fill="#A78BFA">OTP_GUARD  ACTIVE · 0 DRIFT</text>
    <rect x="262" y="48" width="62" height="34" rx="9" fill="#6C3BFF"/>
    <text x="293" y="69" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#FFFFFF">VAULT</text>
  </svg>`
);

// Friendly CSP-safe empty state illustrations
const emptyNoExams = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 96" fill="none">
    <rect x="14" y="14" width="112" height="68" rx="14" fill="#6C3BFF" fill-opacity="0.08" stroke="#6C3BFF" stroke-opacity="0.22"/>
    <rect x="28" y="28" width="54" height="8" rx="4" fill="#6C3BFF" fill-opacity="0.35"/>
    <rect x="28" y="44" width="84" height="7" rx="3.5" fill="#94A3B8" fill-opacity="0.35"/>
    <rect x="28" y="58" width="60" height="7" rx="3.5" fill="#94A3B8" fill-opacity="0.25"/>
    <circle cx="108" cy="24" r="12" fill="#C8F560"/>
    <path d="M104 24L107 27L113 21" stroke="#0F172A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`
);

const emptyAllGraded = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 96" fill="none">
    <circle cx="70" cy="48" r="34" fill="#10B981" fill-opacity="0.12" stroke="#10B981" stroke-opacity="0.3"/>
    <circle cx="70" cy="48" r="22" fill="#C8F560"/>
    <path d="M61 48L67 54L80 41" stroke="#0F172A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="106" cy="24" r="5" fill="#6C3BFF" fill-opacity="0.5"/>
    <circle cx="34" cy="70" r="4" fill="#10B981" fill-opacity="0.5"/>
  </svg>`
);

const emptyCleanAudit = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 96" fill="none">
    <path d="M70 12L104 24V48C104 68 88 80 70 86C52 80 36 68 36 48V24L70 12Z" fill="#6C3BFF" fill-opacity="0.1" stroke="#6C3BFF" stroke-opacity="0.35" stroke-width="1.5"/>
    <path d="M60 49L67 56L82 41" stroke="#6C3BFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="104" cy="24" r="6" fill="#C8F560"/>
  </svg>`
);

export const ASSETS = {
  mlPipelineDiagram,
  roleArtwork: {
    student: roleStudentArtwork,
    teacher: roleTeacherArtwork,
    admin: roleAdminArtwork,
    super_admin: roleSuperAdminArtwork,
  },
  emptyStates: {
    no_exams: emptyNoExams,
    all_graded: emptyAllGraded,
    clean_audit: emptyCleanAudit,
  },
};

/**
 * Resolves a user's uploaded avatar URL only. Returning null falls back to crisp
 * initials avatars with zero bundled stock portrait bytes.
 */
export function resolveAvatar(user?: Pick<SafeUser, 'avatarKey' | 'avatarUrl'> | null): string | null {
  if (user?.avatarUrl && (user.avatarUrl.startsWith('data:image/') || user.avatarUrl.startsWith('https://'))) {
    return user.avatarUrl;
  }
  return null;
}

export function resolveExamImage(imageUrl?: string): string | null {
  if (!imageUrl) return null;
  if (imageUrl === 'ml_pipeline') return mlPipelineDiagram;
  if (imageUrl.startsWith('data:image/') || imageUrl.startsWith('https://') || imageUrl.startsWith('http://')) {
    return imageUrl;
  }
  return null;
}
