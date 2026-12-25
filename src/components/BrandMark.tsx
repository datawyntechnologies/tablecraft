import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { optimizedImageUrl } from '../shared/image';

interface BrandMarkProps {
  name: string;
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function BrandMark({
  name,
  logoUrl,
  primaryColor = '#0F172A',
  secondaryColor = '#0D9488',
  size = 'md',
}: BrandMarkProps) {
  const [imgError, setImgError] = useState(false);

  const dims =
    size === 'xl'
      ? 'w-16 h-16 text-xl rounded-2xl'
      : size === 'lg'
        ? 'w-12 h-12 text-base rounded-xl'
        : size === 'sm'
          ? 'w-8 h-8 text-xs rounded-lg'
          : 'w-10 h-10 text-sm rounded-xl';

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  if (logoUrl && !imgError) {
    return (
      <img
        src={logoUrl}
        alt={`${name} logo`}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${dims} object-contain shrink-0 border border-black/10 bg-white`}
      />
    );
  }

  return (
    <div
      className={`${dims} shrink-0 flex items-center justify-center font-display font-bold text-white tracking-tight shadow-sm relative overflow-hidden`}
      style={{
        background: `linear-gradient(135deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
      }}
      aria-label={`${name} mark`}
    >
      <svg
        viewBox="0 0 40 40"
        className="absolute inset-0 w-full h-full opacity-15"
        aria-hidden="true"
      >
        <circle cx="34" cy="6" r="14" fill="white" />
      </svg>
      <span className="relative z-10">{initials || 'TC'}</span>
    </div>
  );
}

interface DishVisualProps {
  name: string;
  imageUrl?: string;
  category?: string;
  accentColor?: string;
  className?: string;
  imageWidth?: number;
}

export function DishVisual({
  name,
  imageUrl,
  category,
  accentColor = '#0F172A',
  className = 'w-full h-full',
  imageWidth = 640,
}: DishVisualProps) {
  const [failed, setFailed] = useState(false);
  const src = optimizedImageUrl(imageUrl, imageWidth);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${className} object-cover`}
      />
    );
  }

  return (
    <div
      className={`${className} flex flex-col items-center justify-center p-4 text-center relative overflow-hidden bg-slate-100 dark:bg-slate-800`}
      style={{
        backgroundImage: `radial-gradient(circle at 85% 15%, ${accentColor}18, transparent 60%)`,
      }}
    >
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center mb-2 text-white"
        style={{ backgroundColor: accentColor }}
      >
        <UtensilsCrossed className="w-4 h-4" />
      </div>
      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 line-clamp-1">
        {category || name}
      </span>
    </div>
  );
}
