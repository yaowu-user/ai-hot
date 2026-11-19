import { useEffect, useRef, useState } from 'react';
import type { EmailSettings, Settings } from '../../shared/types';
import { api } from '../api';
import type { Notify } from '../utils';

interface SettingsDialogProps {
  open: boolean;
  settings: Settings | null;
  onClose: () => void;
  onSaved: (settings: Settings) => void;
  toast: Notify;
}

type Hint = { text: string; kind: '' | 'ok' | 'err' };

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
      <div className="dlg-inner">
        <header className="dlg-head">
          <div>
            <span className="dlg-kicker">CONFIG // SECTOR</span>
            <h2>雷达设置</h2>
          </div>
          <button className="icon-btn" type="button" onClick={onClose}>
            关闭
          </button>
        </header>

        <div className="dlg-body">
          <label className="field">
            <span>监控领域（逗号分隔，最多 5 个）</span>
            <input
              placeholder="AI 编程, 大模型, AI 工具"
              value={domainsText}
              onChange={(e) => setDomainsText(e.target.value)}
            />
          </label>

          <div className="field-row">
            <label className="field">
              <span>抓取间隔（分钟）</span>
              <input
                type="number"
                min="3"
                max="180"
                value={collectMin}
                onChange={(e) => setCollectMin(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span>热点聚合间隔（分钟）</span>
              <input
                type="number"
                min="5"
                max="360"
                value={hotMin}
                onChange={(e) => setHotMin(Number(e.target.value))}
              />
            </label>
          </div>

          <fieldset className="mail-box">
            <legend>邮件通知</legend>
            <label className="switch">
              <input
                type="checkbox"
                checked={email.enabled}
                onChange={(e) => setEmail({ ...email, enabled: e.target.checked })}
              />
              <span>关键词命中 / 热点更新时发送邮件</span>
            </label>
            <label className="field">
              <span>收件邮箱</span>
              <input
                placeholder="you@qq.com"
                value={email.to}
                onChange={(e) => setEmail({ ...email, to: e.target.value })}
              />
            </label>
            <label className="field">
              <span>SMTP 服务器（留空自动识别）</span>
              <input
                placeholder="smtp.qq.com"
                value={email.host}
                onChange={(e) => setEmail({ ...email, host: e.target.value })}
              />
            </label>
            <div className="field-row">
              <label className="field">
                <span>端口</span>
                <input
                  type="number"
                  value={email.port}
                  onChange={(e) => setEmail({ ...email, port: Number(e.target.value) })}
                />
              </label>
              <label className="field">
                <span>发件邮箱（默认同收件）</span>
                <input
                  placeholder="you@qq.com"
                  value={email.user}
                  onChange={(e) => setEmail({ ...email, user: e.target.value })}
                />
              </label>
            </div>
            <label className="field">
              <span>SMTP 授权码</span>
              <input
                type="password"
                placeholder="QQ/163 邮箱的授权码"
                value={email.pass}
                onChange={(e) => setEmail({ ...email, pass: e.target.value })}
              />
            </label>
            <button className="btn small" type="button" onClick={testMail} disabled={testing}>
              {testing ? '发送中…' : '发送测试邮件'}
            </button>
            <p className="tip">
              QQ 邮箱路径：设置 → 账户 → 开启 SMTP 服务 → 获取授权码。授权码只保存在本机 SQLite
              数据库，不会上传。
            </p>
          </fieldset>
        </div>

        <div className="dlg-foot">
          <span className={`hint ${hint.kind}`.trim()}>{hint.text}</span>
          <div className="dlg-foot-actions">
            <button className="btn" type="button" onClick={onClose}>
              取消
            </button>
            <button className="btn primary" type="button" onClick={save}>
              保存设置
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
