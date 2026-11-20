import { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../utils';

interface MeteorsProps {
  number?: number;
  className?: string;
}

/** Aceternity UI Meteors：少量流星点缀首屏，参数固定避免每次渲染抖动 */
export function Meteors({ number = 10, className }: MeteorsProps) {
  const reduced = useReducedMotion();
  const meteors = useMemo(
    () =>
      Array.from({ length: number }, (_, i) => ({
        left: `${(i * 37 + 9) % 100}%`,
        top: `${(i * 19) % 36}%`,
        delay: (i % 7) * 0.8,
        duration: 4.5 + ((i * 7) % 5),
        width: i % 4 === 0 ? 56 : 36
      })),
    [number]
  );

  if (reduced) return null;

  return (
    <div className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)} aria-hidden="true">
      {meteors.map((m, i) => (
        <motion.span
          key={i}
          initial={{ opacity: 0, x: 0, y: 0 }}
          animate={{ opacity: [0, 0.9, 0], x: -120, y: 240 }}
          transition={{ duration: m.duration, delay: m.delay, repeat: Infinity, ease: 'linear' }}
          style={{ left: m.left, top: m.top, width: m.width }}
          className="absolute h-px rotate-[215deg] rounded-full bg-gradient-to-l from-accent/80 via-accent/30 to-transparent"
        />
      ))}
    </div>
  );
}
