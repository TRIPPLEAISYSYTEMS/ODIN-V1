import React from 'react';

export const ODIN_SIGIL_IMAGE_PATH = '/assets/aistudio/96dfd8f2-3885-4392-a394-fca76cb48ee1_35814364.png';

interface OdinSigilProps {
  className?: string;
  imgClassName?: string;
  withGlow?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'custom';
}

export const OdinSigil: React.FC<OdinSigilProps> = ({
  className = '',
  imgClassName = '',
  withGlow = true,
  size = 'md',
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
      className={`relative inline-flex items-center justify-center shrink-0 overflow-hidden ${containerSize} ${
        withGlow ? 'shadow-[0_0_15px_rgba(245,158,11,0.35)]' : ''
      } ${className}`}
    >
      <img
        src={ODIN_SIGIL_IMAGE_PATH}
        alt="ODIN Sigil"
        className={`w-full h-full object-cover object-center select-none ${imgClassName}`}
        loading="eager"
      />
    </div>
  );
};
