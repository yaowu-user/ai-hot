import { useEffect, useRef, useState } from 'react';
import { Mail, X } from 'lucide-react';
import type { EmailSettings, Settings } from '../../shared/types';
import { api } from '../api';
import { cn } from '../utils';
import type { Notify } from '../utils';

interface SettingsDialogProps {
  open: boolean;
  settings: Settings | null;
  onClose: () => void;
  onSaved: (settings: Settings) => void;
  toast: Notify;
}

type Hint = { text: string; kind: '' | 'ok' | 'err' };

const inputCls =
  'h-9 w-full rounded-lg border border-line/80 bg-abyss/80 px-3 text-[13px] text-ink outline-none transition placeholder:text-dim/70 hover:border-line focus:border-accent/50 focus:shadow-[0_0_0_3px_rgba(74,222,128,0.08)]';

const fieldCls = 'flex min-w-0 flex-1 flex-col gap-1.5';
const labelCls = 'text-[11px] text-muted';

export function SettingsDialog({ open, settings, onClose, onSaved, toast }: SettingsDialogProps) {
  const dlgRef = useRef<HTMLDialogElement | null>(null);
  const [domainsText, setDomainsText] = useState('');
  const [collectMin, setCollectMin] = useState(15);
  const [hotMin, setHotMin] = useState(30);
  const [email, setEmail] = useState<EmailSettings>({
    enabled: false,
    to: '',
    host: '',
    port: 465,
    secure: true,
    user: '',
    pass: ''
  });
  const [hint, setHint] = useState<Hint>({ text: '', kind: '' });
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  // 每次打开时用最新设置填充表单
  useEffect(() => {
    if (!open || !settings) return;
    setDomainsText((settings.domains || []).join(', '));
    setCollectMin(settings.collectIntervalMin);
    setHotMin(settings.hotspotIntervalMin);
    setEmail({ ...settings.email, pass: settings.email.pass === '******' ? '******' : '' });
    setHint({ text: '', kind: '' });
  }, [open, settings]);

  const save = async () => {
    const domains = domainsText
      .split(/[,，]/)
      .map((d) => d.trim())
      .filter(Boolean);
    const payload: Settings = {
      domains,
      collectIntervalMin: collectMin,
      hotspotIntervalMin: hotMin,
      email: { ...email, secure: true }
    };
    try {
      const data = await api.saveSettings(payload);
      onSaved(data.settings);
      setHint({ text: '已保存，定时任务已重排', kind: 'ok' });
      toast('设置已保存', '扫描频率与通知配置已生效');
      setTimeout(() => onClose(), 600);
    } catch (err) {
      setHint({ text: err instanceof Error ? err.message : '保存失败', kind: 'err' });
    }
  };

  const testMail = async () => {
    setTesting(true);
    try {
      await api.testEmail(email);
      setHint({ text: '测试邮件已发送，请查收', kind: 'ok' });
      toast('测试邮件已发出', '去邮箱确认一下');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '发送失败';
      setHint({ text: msg, kind: 'err' });
      toast('邮件发送失败', msg, 'err');
    } finally {
      setTesting(false);
    }
  };

  return (
    <dialog
      className="dlg"
      ref={dlgRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dlgRef.current) onClose();
      }}
    >
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line/70 px-5 pb-3.5 pt-4">
          <div>
            <span className="font-mono text-[9px] tracking-[0.24em] text-dim">CONFIG // SECTOR</span>
            <h2 className="mt-1 text-[17px] font-semibold tracking-wide text-ink">雷达设置</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="grid h-7 w-7 place-items-center rounded-lg border border-line/70 text-muted transition-colors duration-200 hover:border-accent/40 hover:text-accent"
          >
            <X size={14} />
          </button>
        </header>

        <div className="flex flex-col gap-4 overflow-y-auto scroll-thin px-5 py-4">
          <label className={fieldCls}>
            <span className={labelCls}>监控领域（逗号分隔，最多 5 个）</span>
            <input
              className={inputCls}
              placeholder="AI 编程, 大模型, AI 工具"
              value={domainsText}
              onChange={(e) => setDomainsText(e.target.value)}
            />
          </label>

          <div className="flex flex-col gap-3 sm:flex-row">
            <label className={fieldCls}>
              <span className={labelCls}>抓取间隔（分钟）</span>
              <input
                className={inputCls}
                type="number"
                min="3"
                max="180"
                value={collectMin}
                onChange={(e) => setCollectMin(Number(e.target.value))}
              />
            </label>
            <label className={fieldCls}>
              <span className={labelCls}>热点聚合间隔（分钟）</span>
              <input
                className={inputCls}
                type="number"
                min="5"
                max="360"
                value={hotMin}
                onChange={(e) => setHotMin(Number(e.target.value))}
              />
            </label>
          </div>

          <fieldset className="rounded-xl border border-line/70 bg-abyss/40 p-3.5">
            <legend className="flex items-center gap-1.5 px-1 font-mono text-[9px] tracking-[0.18em] text-dim">
              <Mail size={10} />
              邮件通知
            </legend>

            <label className="flex cursor-pointer select-none items-center gap-2 text-[11px] text-muted">
              <input
                type="checkbox"
                checked={email.enabled}
                onChange={(e) => setEmail({ ...email, enabled: e.target.checked })}
                className="peer sr-only"
              />
              <span className="relative h-4 w-7 rounded-full border border-line bg-abyss transition-colors duration-200 peer-checked:border-accent/50 peer-checked:bg-accent/25 peer-checked:[&>span]:translate-x-3 peer-checked:[&>span]:bg-accent">
                <span className="absolute left-0.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-dim transition-all duration-200" />
              </span>
              关键词命中 / 热点更新时发送邮件
            </label>

            <div className="mt-3 flex flex-col gap-3">
              <label className={fieldCls}>
                <span className={labelCls}>收件邮箱</span>
                <input
                  className={inputCls}
                  placeholder="you@qq.com"
                  value={email.to}
                  onChange={(e) => setEmail({ ...email, to: e.target.value })}
                />
              </label>
              <label className={fieldCls}>
                <span className={labelCls}>SMTP 服务器（留空自动识别）</span>
                <input
                  className={inputCls}
                  placeholder="smtp.qq.com"
                  value={email.host}
                  onChange={(e) => setEmail({ ...email, host: e.target.value })}
                />
              </label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <label className={fieldCls}>
                  <span className={labelCls}>端口</span>
                  <input
                    className={inputCls}
                    type="number"
                    value={email.port}
                    onChange={(e) => setEmail({ ...email, port: Number(e.target.value) })}
                  />
                </label>
                <label className={fieldCls}>
                  <span className={labelCls}>发件邮箱（默认同收件）</span>
                  <input
                    className={inputCls}
                    placeholder="you@qq.com"
                    value={email.user}
                    onChange={(e) => setEmail({ ...email, user: e.target.value })}
                  />
                </label>
              </div>
              <label className={fieldCls}>
                <span className={labelCls}>SMTP 授权码</span>
                <input
                  className={inputCls}
                  type="password"
                  placeholder="QQ/163 邮箱的授权码"
                  value={email.pass}
                  onChange={(e) => setEmail({ ...email, pass: e.target.value })}
                />
              </label>
              <button
                className="h-8 w-fit rounded-lg border border-line/80 px-3 text-[11px] text-muted transition-colors duration-200 hover:border-accent/40 hover:text-accent disabled:opacity-50"
                type="button"
                onClick={testMail}
                disabled={testing}
              >
                {testing ? '发送中…' : '发送测试邮件'}
              </button>
              <p className="text-[10.5px] leading-relaxed text-dim">
                QQ 邮箱路径：设置 → 账户 → 开启 SMTP 服务 → 获取授权码。授权码只保存在本机 SQLite
                数据库，不会上传。
              </p>
            </div>
          </fieldset>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 px-5 py-3.5">
          <span
            className={cn(
              'text-[11px]',
              hint.kind === 'ok' && 'text-accent',
              hint.kind === 'err' && 'text-danger',
              !hint.kind && 'text-dim'
            )}
          >
            {hint.text}
          </span>
          <div className="flex items-center gap-2">
            <button
              className="h-8 rounded-lg border border-line/80 px-3.5 text-[12px] text-muted transition-colors duration-200 hover:border-line hover:text-ink"
              type="button"
              onClick={onClose}
            >
              取消
            </button>
            <button
              className="h-8 rounded-lg border border-accent/40 bg-accent/15 px-3.5 text-[12px] text-accent transition-colors duration-200 hover:bg-accent/20"
              type="button"
              onClick={save}
            >
              保存设置
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
