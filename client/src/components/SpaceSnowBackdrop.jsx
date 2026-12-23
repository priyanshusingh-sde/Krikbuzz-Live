import gsap from 'gsap';
import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';

const SNOWFLAKES = Array.from({ length: 42 }, (_, i) => ({
  id: i,
  left: `${(i * 2.9 + (i % 7) * 1.8) % 100}%`,
  size: i % 3 === 0 ? 16 + (i % 3) * 5 : 6 + (i % 4) * 2,
  isCrystal: i % 3 === 0,
  opacity: 0.78 + (i % 3) * 0.1,
  duration: 6.5 + (i % 6) * 1.5,
  drift: (i % 2 === 0 ? 1 : -1) * (26 + (i % 5) * 12),
  rot: (i % 2 === 0 ? 1 : -1) * 220,
  delay: -(i * 0.45),
}));

const CLOUDS = [
  { id: 0, top: '4%', width: 220, opacity: 0.82, duration: 38, delay: -4 },
  { id: 1, top: '16%', width: 170, opacity: 0.68, duration: 48, delay: -18 },
  { id: 2, top: '28%', width: 260, opacity: 0.72, duration: 56, delay: -30 },
  { id: 3, top: '52%', width: 190, opacity: 0.56, duration: 44, delay: -11 },
  { id: 4, top: '70%', width: 230, opacity: 0.52, duration: 52, delay: -24 },
];

const STARS = Array.from({ length: 64 }, (_, i) => ({
  id: i,
  top: `${(i * 19 + 3) % 98}%`,
  left: `${(i * 37 + 7) % 98}%`,
  size: i % 5 === 0 ? 3.2 : i % 2 === 0 ? 2.2 : 1.5,
  color: i % 7 === 0 ? '#FFF27A' : i % 5 === 0 ? '#B9A6F2' : '#FFFFFF',
  duration: 1.6 + (i % 5) * 0.65,
  delay: -(i * 0.3),
}));

const ASTEROIDS = [
  { id: 0, top: '6%', left: '-12%', size: 40, duration: 15, delay: -2, rot: 220 },
  { id: 1, top: '24%', left: '-14%', size: 28, duration: 11.5, delay: -7, rot: -190 },
  { id: 2, top: '44%', left: '-10%', size: 52, duration: 19, delay: -12, rot: 160 },
  { id: 3, top: '64%', left: '-16%', size: 24, duration: 10.5, delay: -4, rot: -260 },
  { id: 4, top: '12%', left: '16%', size: 32, duration: 14, delay: -9, rot: 200 },
  { id: 5, top: '-8%', left: '42%', size: 44, duration: 17, delay: -6, rot: -175 },
  { id: 6, top: '-10%', left: '68%', size: 22, duration: 12.5, delay: -10, rot: 280 },
];

const SHOOTING_STARS = [
  { id: 0, top: '8%', left: '10%', width: 170, angle: 28, duration: 1.05, repeatDelay: 2.8, delay: -0.4 },
  { id: 1, top: '22%', left: '45%', width: 190, angle: 32, duration: 1.2, repeatDelay: 3.6, delay: -2.1 },
  { id: 2, top: '38%', left: '-4%', width: 150, angle: 24, duration: 0.95, repeatDelay: 4.1, delay: -1.4 },
  { id: 3, top: '14%', left: '68%', width: 160, angle: 36, duration: 1.1, repeatDelay: 3.2, delay: -2.9 },
  { id: 4, top: '52%', left: '24%', width: 200, angle: 26, duration: 1.15, repeatDelay: 4.5, delay: -0.9 },
  { id: 5, top: '64%', left: '54%', width: 145, angle: 30, duration: 1.0, repeatDelay: 3.9, delay: -3.3 },
];

function SnowflakeCrystal({ size }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1" />
      <path d="M12 5l-2-2M12 5l2-2M12 19l-2 2M12 19l2 2M5 12l-2-2M5 12l-2 2M19 12l2-2M19 12l2 2" />
    </svg>
  );
}

function CloudShape({ width }) {
  const height = Math.round(width * 0.42);
  return (
    <svg width={width} height={height} viewBox="0 0 220 92" fill="none" aria-hidden="true">
      <path
        d="M36 78h146c20 0 34-12 34-28 0-15-12-27-27-28-4-14-18-22-34-22-14 0-26 7-33 18-5-3-11-5-18-5-16 0-29 11-33 25-2 0-4 0-6 0-17 0-29 11-29 24 0 9 7 16 18 16h12z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/**
 * Full-viewport GSAP ambient background behind all cards:
 * - Light mode: crisp winter-sky gradient, drifting parallax clouds, clearly visible snowfall & snowflakes
 * - Dark mode: deep space nebula, twinkling stars, bright shooting stars & tumbling asteroids
 */
export function SpaceSnowBackdrop() {
  const { isDark } = useTheme();
  const rootRef = useRef(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      return undefined;
    }

    const ctx = gsap.context(() => {
      if (isDark) {
        // Twinkling stars
        el.querySelectorAll('[data-gsap="star"]').forEach((star, idx) => {
          const cfg = STARS[idx];
          gsap.fromTo(
            star,
            { opacity: 0.18, scale: 0.75 },
            {
              opacity: 1,
              scale: 1.4,
              duration: cfg.duration,
              delay: cfg.delay,
              repeat: -1,
              yoyo: true,
              ease: 'sine.inOut',
            }
          );
        });

        // Bright diagonal shooting stars with glowing heads & trails
        el.querySelectorAll('[data-gsap="shooting-star"]').forEach((star, idx) => {
          const cfg = SHOOTING_STARS[idx];
          const rad = (cfg.angle * Math.PI) / 180;
          const distX = Math.cos(rad) * 620;
          const distY = Math.sin(rad) * 620;

          const tl = gsap.timeline({
            repeat: -1,
            repeatDelay: cfg.repeatDelay,
            delay: cfg.delay,
          });
          tl.fromTo(
            star,
            { x: -120, y: -60, opacity: 0, scaleX: 0.35 },
            { x: distX * 0.25, y: distY * 0.25, opacity: 1, scaleX: 1, duration: cfg.duration * 0.25, ease: 'power1.in' }
          ).to(star, {
            x: distX,
            y: distY,
            opacity: 0,
            scaleX: 1.15,
            duration: cfg.duration * 0.75,
            ease: 'power2.out',
          });
        });

        // Tumbling asteroids flying diagonally across deep space
        el.querySelectorAll('[data-gsap="asteroid"]').forEach((rock, idx) => {
          const cfg = ASTEROIDS[idx];
          gsap.fromTo(
            rock,
            { x: '-12vw', y: '-14vh', rotation: 0, opacity: 0 },
            {
              x: '118vw',
              y: '96vh',
              rotation: cfg.rot,
              opacity: 0.94,
              duration: cfg.duration,
              delay: cfg.delay,
              repeat: -1,
              ease: 'none',
            }
          );
        });
      } else {
        // Soft drifting winter clouds
        el.querySelectorAll('[data-gsap="cloud"]').forEach((cloud, idx) => {
          const cfg = CLOUDS[idx];
          gsap.fromTo(
            cloud,
            { x: '-28vw' },
            {
              x: '115vw',
              duration: cfg.duration,
              delay: cfg.delay,
              repeat: -1,
              ease: 'none',
            }
          );
        });

        // Clearly visible snowfall & rotating SVG crystal snowflakes
        el.querySelectorAll('[data-gsap="flake"]').forEach((flake, idx) => {
          const cfg = SNOWFLAKES[idx];
          gsap.fromTo(
            flake,
            { y: '-8vh', x: 0, rotation: 0, opacity: 0 },
            {
              y: '112vh',
              x: cfg.drift,
              rotation: cfg.isCrystal ? cfg.rot : 0,
              opacity: cfg.opacity,
              duration: cfg.duration,
              delay: cfg.delay,
              repeat: -1,
              ease: 'none',
            }
          );
        });
      }
    }, el);

    return () => ctx.revert();
  }, [isDark]);

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      data-testid={isDark ? 'space-backdrop' : 'snow-backdrop'}
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden transition-colors duration-500 ${
        isDark
          ? 'bg-[radial-gradient(ellipse_at_18%_12%,rgba(185,166,242,0.22),transparent_48%),radial-gradient(ellipse_at_82%_28%,rgba(255,242,122,0.11),transparent_45%),linear-gradient(180deg,#04060C_0%,#0B1022_55%,#140E28_100%)]'
          : 'bg-[radial-gradient(ellipse_at_15%_5%,rgba(255,255,255,0.65),transparent_50%),radial-gradient(ellipse_at_85%_20%,rgba(185,166,242,0.22),transparent_48%),linear-gradient(180deg,#A9C7E8_0%,#C8DCF0_48%,#E3ECF6_100%)]'
      }`}
    >
      {isDark ? (
        <>
          {STARS.map((star) => (
            <span
              key={star.id}
              data-gsap="star"
              className="absolute rounded-full"
              style={{
                top: star.top,
                left: star.left,
                width: `${star.size}px`,
                height: `${star.size}px`,
                backgroundColor: star.color,
              }}
            />
          ))}

          {/* Bright shooting stars */}
          {SHOOTING_STARS.map((s) => (
            <div
              key={s.id}
              data-gsap="shooting-star"
              className="absolute flex items-center"
              style={{
                top: s.top,
                left: s.left,
                transform: `rotate(${s.angle}deg)`,
                transformOrigin: 'right center',
              }}
            >
              <span
                className="h-[2.5px] rounded-full"
                style={{
                  width: `${s.width}px`,
                  background:
                    'linear-gradient(90deg, rgba(185,166,242,0) 0%, rgba(162,210,255,0.55) 55%, rgba(255,255,255,0.98) 100%)',
                  boxShadow: '0 0 10px rgba(185,166,242,0.65)',
                }}
              />
              <span
                className="-ml-1 h-2 w-2 rounded-full bg-white"
                style={{
                  boxShadow: '0 0 10px 3px rgba(255,242,122,0.95), 0 0 22px 6px rgba(185,166,242,0.6)',
                }}
              />
            </div>
          ))}

          {/* Tumbling cratered asteroids */}
          {ASTEROIDS.map((rock) => (
            <div
              key={rock.id}
              data-gsap="asteroid"
              className="absolute flex items-center"
              style={{ top: rock.top, left: rock.left }}
            >
              <span
                className="mr-[-8px] h-[3px] rotate-[36deg] origin-right rounded-full opacity-55"
                style={{
                  width: `${rock.size * 2.2}px`,
                  background:
                    'linear-gradient(90deg, rgba(185,166,242,0) 0%, rgba(185,166,242,0.5) 60%, rgba(255,242,122,0.85) 100%)',
                }}
              />
              <svg
                width={rock.size}
                height={rock.size}
                viewBox="0 0 44 44"
                className="drop-shadow-[0_0_12px_rgba(185,166,242,0.4)]"
              >
                <path
                  d="M9 12 L20 4 L34 8 L40 20 L34 35 L19 40 L6 30 Z"
                  fill="#4A5062"
                  stroke="#B9A6F2"
                  strokeWidth="1.4"
                />
                <circle cx="18" cy="17" r="4.5" fill="#2E3240" />
                <circle cx="29" cy="26" r="3.5" fill="#2E3240" />
                <circle cx="14" cy="29" r="2.2" fill="#252936" />
              </svg>
            </div>
          ))}
        </>
      ) : (
        <>
          {/* Soft drifting clouds behind snowflakes & cards */}
          {CLOUDS.map((cloud) => (
            <div
              key={cloud.id}
              data-gsap="cloud"
              className="absolute left-0 drop-shadow-[0_10px_22px_rgba(74,107,150,0.18)]"
              style={{ top: cloud.top, opacity: cloud.opacity }}
            >
              <CloudShape width={cloud.width} />
            </div>
          ))}

          {/* Clearly visible snowflakes & falling snow */}
          {SNOWFLAKES.map((flake) => (
            <span
              key={flake.id}
              data-gsap="flake"
              className={`absolute top-0 ${
                flake.isCrystal
                  ? 'text-white drop-shadow-[0_2px_6px_rgba(44,78,125,0.55)]'
                  : 'rounded-full bg-white shadow-[0_1px_6px_rgba(52,88,138,0.55)]'
              }`}
              style={{
                left: flake.left,
                width: `${flake.size}px`,
                height: `${flake.size}px`,
              }}
            >
              {flake.isCrystal && <SnowflakeCrystal size={flake.size} />}
            </span>
          ))}
        </>
      )}
    </div>
  );
}
