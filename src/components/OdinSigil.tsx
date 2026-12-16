import React from 'react';

const BASE_URL =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) || '/';
export const ODIN_SIGIL_IMAGE_PATH = `${BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`}odin-sigil.png`;

interface OdinSigilProps {
  className?: string;
  imgClassName?: string;
  withGlow?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'custom';
  decorative?: boolean;
}

export const OdinSigil: React.FC<OdinSigilProps> = ({
  className = '',
  imgClassName = '',
  withGlow = true,
  size = 'md',
  decorative = false,
}) => {
  const sizeMap = {
    xs: 'w-5 h-5 rounded-lg',
    sm: 'w-6 h-6 rounded-lg',
    md: 'w-8 h-8 rounded-xl',
    lg: 'w-10 h-10 rounded-2xl',
    xl: 'w-16 h-16 rounded-3xl',
    custom: '',
  };

  const containerSize = sizeMap[size];

  return (
    <div
      aria-hidden={decorative ? 'true' : undefined}
      className={`relative inline-flex items-center justify-center shrink-0 overflow-hidden ${containerSize} ${
        withGlow ? 'shadow-[0_0_15px_rgba(245,158,11,0.35)]' : ''
      } ${className}`}
    >
      <img
        src={ODIN_SIGIL_IMAGE_PATH}
        alt={decorative ? '' : 'ODIN Trading System emblem'}
        className={`w-full h-full object-cover object-center select-none ${imgClassName}`}
        loading="eager"
      />
    </div>
  );
};
