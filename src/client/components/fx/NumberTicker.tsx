import { useEffect, useRef } from 'react';
import { useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { cn } from '../../utils';

interface NumberTickerProps {
  value: number;
  delay?: number;
  className?: string;
}

/** Aceternity UI Number Ticker：数字滚动，用于首屏统计 */
export function NumberTicker({ value, delay = 0, className }: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  const motionValue = useMotionValue(reduced ? value : 0);
  const spring = useSpring(motionValue, { damping: 60, stiffness: 120 });
  const inView = useInView(ref, { once: true, margin: '0px' });

  useEffect(() => {
    if (!inView) return;
    const timer = setTimeout(() => motionValue.set(value), reduced ? 0 : delay * 1000);
    return () => clearTimeout(timer);
  }, [inView, value, delay, motionValue, reduced]);

  useEffect(() => {
    const unsubscribe = spring.on('change', (latest) => {
      if (ref.current) ref.current.textContent = Math.round(latest).toLocaleString('en-US');
    });
    return unsubscribe;
  }, [spring]);

  return <span ref={ref} className={cn('inline-block tabular-nums', className)} />;
}
