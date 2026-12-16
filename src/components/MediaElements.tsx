import React, { useEffect, useState } from 'react';
import { isIdbMediaUrl, resolveMediaUrl } from '../lib/mediaStorage';

export function useResolvedMediaUrl(url?: string): string {
  const [resolved, setResolved] = useState<string>(() => (!url || isIdbMediaUrl(url) ? '' : url));

  useEffect(() => {
    if (!url) {
      setResolved('');
      return;
    }
    if (!isIdbMediaUrl(url)) {
      setResolved(url);
      return;
    }

    let cancelled = false;
    let revokeFn: (() => void) | null = null;

    resolveMediaUrl(url)
      .then(({ resolvedUrl, revoke }) => {
        if (cancelled) {
          revoke();
          return;
        }
        revokeFn = revoke;
        setResolved(resolvedUrl);
      })
      .catch(() => {
        if (!cancelled) setResolved('');
      });

    return () => {
      cancelled = true;
      if (revokeFn) revokeFn();
    };
  }, [url]);

  return resolved;
}

export const ResolvedMediaImage: React.FC<
  Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string }
> = ({ src, alt, ...rest }) => {
  const resolved = useResolvedMediaUrl(src);
  if (!resolved) {
    return (
      <div
        role="img"
        aria-label={alt || 'Loading attachment preview'}
        className="w-full h-28 bg-slate-950/70 flex items-center justify-center text-[11px] font-mono text-slate-400"
      >
        Loading media...
      </div>
    );
  }
  return <img src={resolved} alt={alt ?? ''} {...rest} />;
};

export const ResolvedMediaLink: React.FC<
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string }
> = ({ href, children, ...rest }) => {
  const resolved = useResolvedMediaUrl(href);
  return (
    <a href={resolved || '#'} {...rest}>
      {children}
    </a>
  );
};
