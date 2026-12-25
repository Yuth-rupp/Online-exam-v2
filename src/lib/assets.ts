import type { SafeUser } from '../types';

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Lightweight inline SVG diagram replacing the 402 KB bundled raster asset
const mlPipelineDiagram = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 260" fill="none">
    <rect width="800" height="260" rx="16" fill="#F8FAFC"/>
    <rect x="24" y="24" width="752" height="212" rx="12" fill="#FFFFFF" stroke="#E2E8F0"/>
    <text x="48" y="60" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#0F172A">Supervised ML Evaluation Pipeline</text>
    <text x="48" y="80" font-family="system-ui,sans-serif" font-size="11" fill="#64748B">Reference architecture diagram for data-analysis questions</text>
    <g transform="translate(48,108)">
      <rect width="150" height="90" rx="10" fill="#EEF2FF" stroke="#C7D2FE"/>
      <text x="75" y="40" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#3730A3">1. Raw Dataset</text>
      <text x="75" y="60" text-anchor="middle" font-family="monospace" font-size="10" fill="#4F46E5">CSV / Features</text>
      <path d="M158 45H186" stroke="#6366F1" stroke-width="2" stroke-linecap="round"/>
      <polygon points="186,40 196,45 186,50" fill="#6366F1"/>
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

export const ASSETS = {
  mlPipelineDiagram,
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
