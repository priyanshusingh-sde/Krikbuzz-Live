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
    label: 'FOUR! +4',
    sub: 'Cracking boundary',
    bg: 'bg-lemon text-charcoal',
    sparks: ['#1E2022', '#B9A6F2', '#E87447', '#FFFFFF'],
    motionProps: {
      initial: { opacity: 0, scale: 0.65, x: -24 },
      animate: { opacity: 1, scale: [0.65, 1.08, 1], x: [ -24, 6, 0 ] },
      exit: { opacity: 0, scale: 1.08, x: 24 },
    },
  },
  six: {
    label: 'SIX! +6',
    sub: 'Launched out of the park!',
    bg: 'bg-yellow-card text-charcoal',
    sparks: ['#E87447', '#B9A6F2', '#1E2022', '#FFFFFF', '#1C4A3A'],
    motionProps: {
      initial: { opacity: 0, scale: 0.5, y: 26, rotate: -6 },
      animate: { opacity: 1, scale: [0.5, 1.15, 1], y: [26, -8, 0], rotate: [-6, 3, 0] },
      exit: { opacity: 0, scale: 1.2, y: -22 },
    },
  },
  wicket: {
    label: 'WICKET!',
    sub: 'Stumps shattered!',
    bg: 'bg-lavender text-charcoal',
    sparks: ['#1E2022', '#E87447', '#FFF27A', '#FFFFFF'],
    motionProps: {
      initial: { opacity: 0, scale: 0.75, x: 0 },
      animate: {
        opacity: 1,
        scale: [0.75, 1.08, 1],
        x: [0, -10, 10, -7, 7, -3, 0],
      },
      exit: { opacity: 0, scale: 0.9, y: 12 },
    },
  },
};

const SPARK_VECTORS = [
  { x: -72, y: -26 },
  { x: 74, y: -24 },
  { x: -56, y: 24 },
  { x: 60, y: 22 },
  { x: 0, y: -34 },
  { x: -84, y: 0 },
  { x: 84, y: 2 },
  { x: 18, y: 30 },
];

export function BallBurstOverlay({ event }) {
  const config = event ? BURST_CONFIG[event.kind] : null;

  return (
    <AnimatePresence>
      {config && (
        <motion.div
          key={event.id}
          initial={config.motionProps.initial}
          animate={config.motionProps.animate}
          exit={config.motionProps.exit}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          role="status"
          aria-live="assertive"
          className={`pointer-events-none relative overflow-hidden rounded-2xl px-4 py-3 text-center shadow-xl ${config.bg}`}
        >
          {/* Burst spark particles (transform + opacity only) */}
          {SPARK_VECTORS.map((vec, idx) => (
            <motion.span
              key={idx}
              aria-hidden="true"
              initial={{ opacity: 1, x: 0, y: 0, scale: 0.5 }}
              animate={{ opacity: 0, x: vec.x, y: vec.y, scale: 1.4 }}
              transition={{ duration: 0.75, ease: 'easeOut' }}
              className="pointer-events-none absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ backgroundColor: config.sparks[idx % config.sparks.length] }}
            />
          ))}

          <p className="relative z-10 text-2xl font-black tracking-wide">{config.label}</p>
          <p className="relative z-10 text-xs font-extrabold">{event.detail || config.sub}</p>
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
