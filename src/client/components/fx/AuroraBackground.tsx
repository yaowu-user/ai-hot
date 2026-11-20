import { cn } from '../../utils';

/** Aceternity UI Aurora Background：低透明度极光层，只做氛围，不阻塞交互 */
export function AuroraBackground({ className }: { className?: string }) {
  return (
    <div className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)} aria-hidden="true">
      <div
        className={cn(
          'absolute -inset-[10px] opacity-[0.13] blur-[2px] will-change-transform',
          '[--aurora:repeating-linear-gradient(100deg,#34d399_10%,#22d3ee_15%,#4ade80_20%,#0ea5e9_25%,#2dd4bf_30%)]',
          '[--dark-gradient:repeating-linear-gradient(100deg,#04070b_0%,#04070b_7%,transparent_10%,transparent_12%,#04070b_16%)]',
          '[background-image:var(--dark-gradient),var(--aurora)]',
          '[background-size:300%,_200%] [background-position:50%_50%,50%_50%]',
          'after:absolute after:inset-0 after:content-[""]',
          'after:[background-image:var(--dark-gradient),var(--aurora)] after:[background-size:200%,_100%]',
          'after:[background-attachment:fixed] after:mix-blend-difference after:animate-aurora',
          '[mask-image:radial-gradient(ellipse_at_70%_0%,black_10%,transparent_70%)]'
        )}
      />
    </div>
  );
}
