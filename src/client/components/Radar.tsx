import { useEffect, useRef } from 'react';
import { Radar as RadarIcon } from 'lucide-react';
import type { Signal } from '../../shared/types';

interface Blip {
  angle: number;
  radius: number;
  life: number;
  phase: number;
}

interface RadarProps {
  pulse: Signal[];
  scanning: boolean;
  meta: string;
}

const TAU = Math.PI * 2;
const ACCENT = '74,222,128';

function hashAngle(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) % 100000;
  return (h / 100000) * TAU;
}

// 信号雷达：Canvas 绘制扫描线与命中目标
export function Radar({ pulse, scanning, meta }: RadarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const blipsRef = useRef<Blip[]>([]);
  const targetSpeedRef = useRef(0.7);

  useEffect(() => {
    targetSpeedRef.current = scanning ? 1.9 : 0.7;
  }, [scanning]);

  useEffect(() => {
    for (const s of pulse) {
      blipsRef.current.push({
        angle: hashAngle(String(s.id || Date.now())),
        radius: 0.3 + Math.min(1, (Number(s.score) || 60) / 100) * 0.62,
        life: 1,
        phase: Math.random() * TAU
      });
    }
    if (blipsRef.current.length > 16) blipsRef.current = blipsRef.current.slice(-16);
  }, [pulse]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ambient = Array.from({ length: 7 }, (_, i) => ({
      angle: (i / 7) * TAU + 0.6,
      radius: 0.25 + ((i * 37) % 60) / 100,
      phase: i * 1.7
    }));

    let width = 0;
    let height = 0;
    let dpr = 1;
    let sweep = -Math.PI / 2;
    let speed = 0.7;
    let lastTs = 0;
    let raf = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      // 尺寸没变就不重设像素，避免 ResizeObserver 与画布属性互相触发导致无限放大
      if (rect.width === width && rect.height === height && width > 0) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawGrid = (cx: number, cy: number, R: number, t: number) => {
      ctx.strokeStyle = `rgba(${ACCENT},0.12)`;
      ctx.lineWidth = 1;
      for (let i = 1; i <= 4; i += 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, (R * i) / 4, 0, TAU);
        ctx.stroke();
      }

      ctx.strokeStyle = `rgba(${ACCENT},0.07)`;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${ACCENT},0.2)`;
      for (let i = 0; i < 60; i += 1) {
        const a = (i / 60) * TAU;
        const len = i % 5 === 0 ? 6 : 3;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (R + 3), cy + Math.sin(a) * (R + 3));
        ctx.lineTo(cx + Math.cos(a) * (R + 3 + len), cy + Math.sin(a) * (R + 3 + len));
        ctx.stroke();
      }

      ctx.strokeStyle = `rgba(${ACCENT},0.35)`;
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy);
      ctx.lineTo(cx + 5, cy);
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx, cy + 5);
      ctx.stroke();

      ctx.fillStyle = `rgba(${ACCENT},0.17)`;
      for (const p of ambient) {
        const a = p.angle + t * 0.05;
        const x = cx + Math.cos(a) * R * p.radius;
        const y = cy + Math.sin(a) * R * p.radius;
        ctx.beginPath();
        ctx.arc(x, y, 1.1, 0, TAU);
        ctx.fill();
      }
    };

    const drawSweep = (cx: number, cy: number, R: number) => {
      const trail = Math.PI * 0.85;
      const segs = 26;
      for (let i = 0; i < segs; i += 1) {
        const a0 = sweep - (i + 1) * (trail / segs);
        const a1 = sweep - i * (trail / segs);
        const alpha = (1 - i / segs) * 0.18;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, a0, a1);
        ctx.closePath();
        ctx.fillStyle = `rgba(${ACCENT},${alpha})`;
        ctx.fill();
      }

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweep) * R, cy + Math.sin(sweep) * R);
      ctx.strokeStyle = 'rgba(167,255,196,0.8)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    };

    const drawBlips = (cx: number, cy: number, R: number, t: number, dt: number) => {
      for (const b of blipsRef.current) {
        b.life = Math.max(0.28, b.life - dt * 0.05);
        const x = cx + Math.cos(b.angle) * R * b.radius;
        const y = cy + Math.sin(b.angle) * R * b.radius;

        const delta = Math.abs(((b.angle - sweep + Math.PI * 3) % TAU) - Math.PI);
        const beam = Math.max(0, 1 - delta / 0.55);
        const alpha = 0.25 + 0.75 * beam;

        const glowR = 5 + (1 - b.life) * 14;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, glowR);
        grad.addColorStop(0, `rgba(${ACCENT},${0.35 * alpha})`);
        grad.addColorStop(1, `rgba(${ACCENT},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, glowR, 0, TAU);
        ctx.fill();

        ctx.fillStyle = `rgba(190,255,214,${0.55 + 0.45 * alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, 2.3 + Math.sin(t * 2.2 + b.phase) * 0.4, 0, TAU);
        ctx.fill();

        if (b.life > 0.82) {
          const k = 1 - (b.life - 0.82) / 0.18;
          ctx.strokeStyle = `rgba(251,191,36,${0.5 * (1 - k)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(x, y, 4 + k * 22, 0, TAU);
          ctx.stroke();
        }
      }
      if (blipsRef.current.length > 16) blipsRef.current = blipsRef.current.slice(-16);
    };

    const frame = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;

      speed += (targetSpeedRef.current - speed) * 0.06;
      sweep += speed * dt;
      if (sweep > TAU) sweep -= TAU;

      if (!width || !height) resize();
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const R = Math.min(width, height) / 2 - 12;
      const t = ts / 1000;

      if (R > 10) {
        drawGrid(cx, cy, R, t);
        drawSweep(cx, cy, R);
        drawBlips(cx, cy, R, t, dt);
      }

      raf = requestAnimationFrame(frame);
    };

    resize();
    // 先同步画一帧：即使标签页在后台、rAF 被浏览器节流，雷达也不会是一片空白
    frame(performance.now());

    window.addEventListener('resize', resize);
    const observer = window.ResizeObserver ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      observer?.disconnect();
    };
  }, []);

  return (
    <section className="relative shrink-0 overflow-hidden rounded-2xl border border-line/80 bg-panel/50 p-4">
      <div className="mb-3.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <RadarIcon size={13} className="text-accent" strokeWidth={1.8} />
          <h2 className="font-mono text-[10px] font-semibold tracking-[0.22em] text-ink">SIGNAL RADAR</h2>
        </div>
        <span className="rounded-full border border-line/80 bg-abyss/70 px-2 py-0.5 font-mono text-[9px] tracking-[0.16em] text-dim">
          {meta}
        </span>
      </div>

      <div className="relative aspect-square overflow-hidden rounded-xl border border-line/60 bg-[radial-gradient(circle_at_center,rgba(74,222,128,0.08),rgba(3,7,5,0.96)_68%)]">
        <canvas ref={canvasRef} className="block h-full w-full" />
        <span className="pointer-events-none absolute left-2.5 top-2 font-mono text-[9px] tracking-[0.16em] text-dim">
          RNG · 50
        </span>
        <span className="pointer-events-none absolute bottom-2 right-2.5 font-mono text-[9px] tracking-[0.16em] text-dim">
          MODE AUTO
        </span>
        <span className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-accent/30 to-transparent" />
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-dim">
        <span className="inline-flex items-center gap-1.5">
          <i className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_8px_rgba(74,222,128,0.9)]" />
          实时命中
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-1.5 w-1.5 rounded-full bg-warn" />
          候选中
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="h-1.5 w-1.5 rounded-full bg-dim" />
          无目标
        </span>
      </div>
    </section>
  );
}

