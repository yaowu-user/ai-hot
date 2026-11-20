import { useEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { animate, motion, useMotionTemplate, useMotionValue, useTransform } from 'motion/react';
import { cn } from '../../utils';

interface MovingBorderButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  containerClassName?: string;
  duration?: number;
  borderRadius?: number;
}

/** Aceternity UI Moving Border：主操作按钮的流动光边 */
export function MovingBorderButton({
  children,
  className,
  containerClassName,
  duration = 3600,
  borderRadius = 12,
  ...props
}: MovingBorderButtonProps) {
  const pathRef = useRef<SVGRectElement | null>(null);
  const progress = useMotionValue(0);

  useEffect(() => {
    const el = pathRef.current;
    if (!el) return;
    const length = el.getTotalLength();
    const controls = animate(progress, [0, length], {
      duration: duration / 1000,
      ease: 'linear',
      repeat: Infinity,
      repeatType: 'reverse'
    });
    return () => controls.stop();
  }, [duration, progress]);

  const x = useTransform(progress, (v) => pathRef.current?.getPointAtLength(v).x ?? 0);
  const y = useTransform(progress, (v) => pathRef.current?.getPointAtLength(v).y ?? 0);
  const transform = useMotionTemplate`translateX(${x}px) translateY(${y}px) translateX(-50%) translateY(-50%)`;

  return (
    <button
      {...props}
      className={cn('relative overflow-hidden bg-transparent p-px text-sm', containerClassName)}
      style={{ borderRadius }}
    >
      <span className="absolute inset-0" aria-hidden="true">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="none"
          className="h-full w-full"
          width="100%"
          height="100%"
        >
          <rect ref={pathRef} fill="none" width="100%" height="100%" rx={borderRadius} ry={borderRadius} />
        </svg>
      </span>
      <motion.span
        aria-hidden="true"
        style={{ position: 'absolute', top: 0, left: 0, transform }}
        className="h-24 w-24 rounded-full bg-accent/70 opacity-60 blur-2xl"
      />
      <span
        className={cn(
          'relative z-10 flex h-full w-full items-center justify-center gap-2 whitespace-nowrap rounded-[11px] border border-accent/25 bg-[#06110b]/95 px-4 py-2.5 text-ink transition-colors duration-200 hover:bg-[#08170f] hover:text-accent',
          className
        )}
      >
        {children}
      </span>
    </button>
  );
}
