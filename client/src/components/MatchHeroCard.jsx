import { memo } from 'react';
import { RollingScore } from './ScoreEffects.jsx';

export const MatchHeroCard = memo(function MatchHeroCard({
  title,
  teamLabel,
  battingTeam,
  scoreValue,
  overs,
  runRate,
  target,
  statusLabel,
  compact = false,
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-[26px] bg-yellow-card text-charcoal wallet-hero-shadow ${
        compact ? 'p-5' : 'p-5 sm:p-6'
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 260 150"
        className="pointer-events-none absolute -bottom-2 -right-2 h-24 w-44 opacity-90 sm:h-36 sm:w-64 sm:opacity-95"
      >
        <path
          d="M36 92 L41 104 L54 100 L48 112 L59 120 L46 122 L47 135 L36 126 L25 135 L26 122 L13 120 L24 112 L18 100 L31 104 Z"
          fill="#B9A6F2"
        />
        <circle cx="118" cy="146" r="46" fill="#2F3437" />
        <ellipse cx="107" cy="128" rx="3.5" ry="6" fill="#FFF27A" />
        <ellipse cx="122" cy="128" rx="3.5" ry="6" fill="#FFF27A" />
        <circle cx="212" cy="112" r="56" fill="#E87447" />
        <circle cx="195" cy="96" r="4" fill="#1E2022" />
        <circle cx="219" cy="92" r="4" fill="#1E2022" />
        <path
          d="M192 114 Q210 128 228 109"
          fill="none"
          stroke="#1E2022"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </svg>

      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="min-w-0 max-w-[66%]">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/70">
            {statusLabel || 'LIVE MATCH'}
          </p>
          <h2
            className={`mt-1 break-words font-black leading-[1.08] tracking-tight text-charcoal ${
              compact ? 'text-lg sm:text-2xl' : 'text-xl sm:text-3xl'
            }`}
          >
            {title}
          </h2>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-xs font-extrabold text-charcoal">{teamLabel}</p>
          <p className="text-[11px] font-semibold text-charcoal/75">{overs} ov</p>
          <p className="text-[11px] font-semibold text-charcoal/75">
            RR {runRate}
            {target ? ` · T${target}` : ''}
          </p>
        </div>
      </div>

      <div className="relative z-10 mt-5 flex items-end justify-between gap-3">
        <div className="space-y-1.5">
          {battingTeam && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-charcoal px-2.5 py-0.5 text-[11px] font-extrabold text-lemon">
              <span className="h-1.5 w-1.5 rounded-full bg-lemon" aria-hidden="true" />
              Batting: {battingTeam}
            </span>
          )}
          <p className="text-3xl font-black tracking-tight text-charcoal sm:text-5xl">
            <RollingScore value={scoreValue} />
          </p>
        </div>
      </div>
    </div>
  );
});

export const FeatureCardArtwork = memo(function FeatureCardArtwork({ variant }) {
  switch (variant) {
    case 'live':
      return (
        <svg aria-hidden="true" viewBox="0 0 120 90" className="h-20 w-24 opacity-90">
          <circle cx="72" cy="48" r="34" fill="#FFF27A" />
          <path d="M52 24c14 18 14 34 0 48" fill="none" stroke="#1E2022" strokeWidth="4" strokeDasharray="5 5" strokeLinecap="round" />
        </svg>
      );
    case 'predict':
      return (
        <svg aria-hidden="true" viewBox="0 0 120 90" className="h-20 w-24 opacity-90">
          <rect x="24" y="18" width="24" height="58" rx="12" fill="#1E2022" />
          <rect x="54" y="34" width="24" height="42" rx="12" fill="#FFF27A" />
          <rect x="84" y="10" width="24" height="66" rx="12" fill="#FFFFFF" />
        </svg>
      );
    case 'scorecard':
      return (
        <svg aria-hidden="true" viewBox="0 0 120 90" className="h-20 w-24 opacity-90">
          <path d="M18 76 A48 48 0 0 1 102 76" fill="none" stroke="#1E2022" strokeWidth="3.5" />
          <path d="M32 76 A34 34 0 0 1 88 76" fill="none" stroke="#1E2022" strokeWidth="3.5" />
          <path d="M46 76 A20 20 0 0 1 74 76" fill="none" stroke="#1E2022" strokeWidth="3.5" />
        </svg>
      );
    case 'leaderboard':
      return (
        <svg aria-hidden="true" viewBox="0 0 120 90" className="h-20 w-28 opacity-90">
          <path
            d="M8 28 Q20 14 32 28 T56 28 T80 28 T104 28"
            fill="none"
            stroke="#FFF27A"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M8 50 Q20 36 32 50 T56 50 T80 50 T104 50"
            fill="none"
            stroke="#B9A6F2"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M8 72 Q20 58 32 72 T56 72 T80 72 T104 72"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'chat':
      return (
        <svg aria-hidden="true" viewBox="0 0 120 90" className="h-20 w-24 opacity-95">
          <circle cx="70" cy="48" r="28" fill="#FFF27A" />
          <circle cx="70" cy="48" r="11" fill="#1E2022" />
          <rect x="18" y="18" width="16" height="16" rx="3" fill="#FFFFFF" opacity="0.85" />
          <rect x="38" y="18" width="16" height="16" rx="3" fill="#FFF27A" opacity="0.7" />
        </svg>
      );
    case 'ask':
    default:
      return (
        <svg aria-hidden="true" viewBox="0 0 120 90" className="h-20 w-24 opacity-95">
          <circle cx="64" cy="46" r="28" fill="#B9A6F2" />
          <circle cx="92" cy="24" r="12" fill="#FFF27A" />
          <path d="M54 58 L74 36" stroke="#1E2022" strokeWidth="5" strokeLinecap="round" />
        </svg>
      );
  }
});
