import { AnimatePresence, motion } from 'framer-motion';

function RollingDigit({ char }) {
  return (
    <span className="relative inline-block overflow-hidden align-bottom leading-none">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={char}
          initial={{ y: '75%', opacity: 0 }}
          animate={{ y: '0%', opacity: 1 }}
          exit={{ y: '-75%', opacity: 0 }}
          transition={{ duration: 0.24, ease: 'easeOut' }}
          className="inline-block"
        >
          {char}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/**
 * Displays a score string like "42/2" with per-digit rolling transform/opacity animations.
 */
export function RollingScore({ value, className = '' }) {
  const chars = String(value ?? '0/0').split('');
  return (
    <span className={`inline-flex tabular-nums ${className}`} aria-label={String(value)}>
      {chars.map((char, idx) => (
        <RollingDigit key={`${idx}-${char === '/' ? 'sep' : 'd'}`} char={char} />
      ))}
    </span>
  );
}

const BURST_CONFIG = {
  four: {
    label: 'FOUR!',
    sub: 'Cracking boundary',
    bg: 'bg-lemon text-charcoal',
  },
  six: {
    label: 'SIX!',
    sub: 'Massive hit over the ropes',
    bg: 'bg-lemon text-charcoal',
  },
  wicket: {
    label: 'WICKET!',
    sub: 'Big breakthrough',
    bg: 'bg-lavender text-charcoal',
  },
};

export function BallBurstOverlay({ event }) {
  const config = event ? BURST_CONFIG[event.kind] : null;

  return (
    <AnimatePresence>
      {config && (
        <motion.div
          key={event.id}
          initial={{ opacity: 0, scale: 0.85, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 1.05, y: -8 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          role="status"
          aria-live="assertive"
          className={`pointer-events-none rounded-xl px-4 py-2 text-center shadow-lg ${config.bg}`}
        >
          <p className="text-lg font-black tracking-wide">{config.label}</p>
          <p className="text-xs font-bold">{event.detail || config.sub}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function PageTransition({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
}

export function SkeletonBlock({ className = '' }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-lg bg-charcoal/10 ${className}`}
    />
  );
}

export function SkeletonList({ count = 4 }) {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="flex items-center gap-3 rounded-2xl bg-canvas p-3">
          <SkeletonBlock className="h-9 w-9 shrink-0" />
          <div className="flex-1 space-y-2">
            <SkeletonBlock className="h-3 w-1/3" />
            <SkeletonBlock className="h-3 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
