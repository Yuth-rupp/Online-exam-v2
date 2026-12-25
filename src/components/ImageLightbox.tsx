import { X } from 'lucide-react';

interface ImageLightboxProps {
  src: string | null;
  caption?: string;
  onClose: () => void;
}

export function ImageLightbox({ src, caption, onClose }: ImageLightboxProps) {
  if (!src) return null;

  return (
    <div
      className="fixed inset-0 z-[95] bg-[#0B0D14]/85 backdrop-blur-[2px] flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="relative max-w-4xl w-full bg-[var(--surface)] rounded-2xl overflow-hidden border border-[var(--border)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 w-9 h-9 rounded-xl bg-[#0F172A]/80 text-white flex items-center justify-center hover:bg-[#0F172A] cursor-pointer transition-colors"
          aria-label="Close image preview"
        >
          <X className="w-4 h-4" />
        </button>
        <img
          src={src}
          alt={caption || 'Examination visual attachment'}
          referrerPolicy="no-referrer"
          className="w-full max-h-[75vh] object-contain bg-[var(--bg)]"
        />
        {caption && (
          <div className="px-5 py-3 text-xs text-[var(--muted)] border-t border-[var(--border)]">
            {caption}
          </div>
        )}
      </div>
    </div>
  );
}
