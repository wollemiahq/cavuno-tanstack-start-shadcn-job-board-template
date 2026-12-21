/**
 * Owned Avatar primitive — intentional divergence from `shadcn add avatar --overwrite`:
 * renders a native SSR `<img loading="lazy" decoding="async">` layered over
 * `AvatarFallback` instead of Base UI's JS-only `new window.Image()` loader,
 * enabling HTML preload-scanner discovery and native lazy-loading while keeping
 * the exact public Avatar API intact.
 */
import * as React from 'react';

import { cn } from '@/lib/utils';

type AvatarImageStatus = 'idle' | 'loading' | 'loaded' | 'error';

interface AvatarStatusContextValue {
  status: AvatarImageStatus;
  setStatus: React.Dispatch<React.SetStateAction<AvatarImageStatus>>;
}

const AvatarStatusContext =
  React.createContext<AvatarStatusContextValue | null>(null);

function Avatar({
  className,
  size = 'default',
  ...props
}: React.ComponentProps<'span'> & {
  size?: 'default' | 'sm' | 'lg' | 'xl';
}) {
  const [status, setStatus] = React.useState<AvatarImageStatus>('idle');
  const contextValue = React.useMemo(() => ({ status, setStatus }), [status]);

  return (
    <AvatarStatusContext.Provider value={contextValue}>
      <span
        data-slot="avatar"
        data-size={size}
        className={cn(
          'group/avatar after:border-border relative flex size-8 shrink-0 rounded-full select-none after:absolute after:inset-0 after:rounded-full after:border after:mix-blend-darken data-[size=lg]:size-10 data-[size=sm]:size-6 data-[size=xl]:size-12 dark:after:mix-blend-lighten',
          className,
        )}
        {...props}
      />
    </AvatarStatusContext.Provider>
  );
}

function AvatarImage({
  className,
  src,
  alt = '',
  loading = 'lazy',
  decoding = 'async',
  onLoad,
  onError,
  onLoadingStatusChange,
  ref,
  ...props
}: React.ComponentProps<'img'> & {
  onLoadingStatusChange?: (status: AvatarImageStatus) => void;
}) {
  const statusContext = React.useContext(AvatarStatusContext);
  const setStatus = statusContext?.setStatus;
  const [prevSrc, setPrevSrc] = React.useState(src);
  const [failed, setFailed] = React.useState(false);
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const onStatusChangeRef = React.useRef(onLoadingStatusChange);
  onStatusChangeRef.current = onLoadingStatusChange;

  if (prevSrc !== src) {
    setPrevSrc(src);
    setFailed(false);
  }

  const updateStatus = React.useCallback(
    (next: AvatarImageStatus) => {
      setStatus?.(next);
      onStatusChangeRef.current?.(next);
    },
    [setStatus],
  );

  React.useEffect(() => {
    if (!src) {
      updateStatus('error');
      return () => setStatus?.((prev) => (prev === 'idle' ? prev : 'idle'));
    }
    const img = imgRef.current;
    if (!img) return;
    if (img.complete) {
      if (img.naturalWidth > 0) {
        updateStatus('loaded');
      } else {
        setFailed(true);
        updateStatus('error');
      }
    } else {
      // Avoid a post-hydration `'idle' -> 'loading'` state transition on every
      // card when the fallback is already shown; only reset from `'loaded'`
      // when `src` changes so the fallback reappears while the new image loads.
      setStatus?.((prev) => (prev === 'loaded' ? 'loading' : prev));
      onStatusChangeRef.current?.('loading');
    }
    return () => {
      setStatus?.((prev) => (prev === 'idle' ? prev : 'idle'));
    };
  }, [src, setStatus, updateStatus]);

  const setMergedRef = React.useCallback(
    (node: HTMLImageElement | null) => {
      imgRef.current = node;
      if (ref instanceof Function) {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref],
  );

  if (!src || failed) return null;

  return (
    <img
      ref={setMergedRef}
      data-slot="avatar-image"
      src={src}
      alt={alt}
      loading={loading}
      decoding={decoding}
      className={cn(
        'absolute inset-0 aspect-square size-full rounded-full object-cover',
        className,
      )}
      onLoad={(event) => {
        updateStatus('loaded');
        onLoad?.(event);
      }}
      onError={(event) => {
        setFailed(true);
        updateStatus('error');
        onError?.(event);
      }}
      {...props}
    />
  );
}

function AvatarFallback({
  className,
  variant = 'muted',
  delay: _delay,
  ...props
}: React.ComponentProps<'span'> & {
  /** `inverse`: foreground-coloured disc with background-coloured initials. */
  variant?: 'muted' | 'inverse';
  delay?: number;
}) {
  const statusContext = React.useContext(AvatarStatusContext);

  if (statusContext?.status === 'loaded') return null;

  return (
    <span
      data-slot="avatar-fallback"
      data-variant={variant}
      className={cn(
        'bg-muted text-muted-foreground data-[variant=inverse]:bg-foreground data-[variant=inverse]:text-background flex size-full items-center justify-center rounded-full text-sm group-data-[size=sm]/avatar:text-xs data-[variant=inverse]:font-semibold',
        className,
      )}
      {...props}
    />
  );
}

function AvatarBadge({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="avatar-badge"
      className={cn(
        'bg-primary text-primary-foreground ring-background absolute end-0 bottom-0 z-10 inline-flex items-center justify-center rounded-full bg-blend-color ring-2 select-none',
        'group-data-[size=sm]/avatar:size-2 group-data-[size=sm]/avatar:[&>svg]:hidden',
        'group-data-[size=default]/avatar:size-2.5 group-data-[size=default]/avatar:[&>svg]:size-2',
        'group-data-[size=lg]/avatar:size-3 group-data-[size=lg]/avatar:[&>svg]:size-2',
        'group-data-[size=xl]/avatar:size-3.5 group-data-[size=xl]/avatar:[&>svg]:size-2.5',
        className,
      )}
      {...props}
    />
  );
}

function AvatarGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="avatar-group"
      className={cn(
        'group/avatar-group *:data-[slot=avatar]:ring-background flex -space-x-2 *:data-[slot=avatar]:ring-2',
        className,
      )}
      {...props}
    />
  );
}

function AvatarGroupCount({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="avatar-group-count"
      className={cn(
        'bg-muted text-muted-foreground ring-background relative flex size-8 shrink-0 items-center justify-center rounded-full text-sm ring-2 group-has-data-[size=lg]/avatar-group:size-10 group-has-data-[size=sm]/avatar-group:size-6 group-has-data-[size=xl]/avatar-group:size-12 [&>svg]:size-4 group-has-data-[size=lg]/avatar-group:[&>svg]:size-5 group-has-data-[size=sm]/avatar-group:[&>svg]:size-3 group-has-data-[size=xl]/avatar-group:[&>svg]:size-6',
        className,
      )}
      {...props}
    />
  );
}

export {
  Avatar,
  AvatarImage,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarBadge,
};
