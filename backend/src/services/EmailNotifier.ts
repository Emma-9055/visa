import nodemailer from 'nodemailer';
import { createLogger } from '../utils/logger';

const logger = createLogger('Email');

export interface FoundSlot {
  center: string;
  centerCity: string;
  date: string;
  time: string;
  type: string;
  url: string;
}

interface MailPreset {
  name: string;
  domains: string[];
  host: string;
  port: number;
  secure: boolean;
}

const MAIL_PRESETS: MailPreset[] = [
  { name: '163 邮箱',   domains: ['163.com'],              host: 'smtp.163.com',      port: 465, secure: true  },
  { name: '126 邮箱',   domains: ['126.com'],              host: 'smtp.126.com',      port: 465, secure: true  },
  { name: 'QQ 邮箱',    domains: ['qq.com', 'foxmail.com'],host: 'smtp.qq.com',       port: 465, secure: true  },
  { name: '新浪邮箱',   domains: ['sina.com', 'sina.cn'],  host: 'smtp.sina.com',     port: 465, secure: true  },
  { name: '阿里云邮',   domains: ['aliyun.com'],           host: 'smtp.aliyun.com',   port: 465, secure: true  },
  { name: 'Outlook',    domains: ['outlook.com', 'hotmail.com', 'live.com'], host: 'smtp.office365.com', port: 587, secure: false },
  { name: 'Gmail',      domains: ['gmail.com'],            host: 'smtp.gmail.com',    port: 587, secure: false },
  { name: 'iCloud',     domains: ['icloud.com', 'me.com'], host: 'smtp.mail.me.com',  port: 587, secure: false },
];

function detectPreset(email: string): MailPreset | null {
  const domain = email.split('@')[1]?.toLowerCase();
  if (!domain) return null;
  return MAIL_PRESETS.find(p => p.domains.includes(domain)) ?? null;
}

// ── 验证码内存存储 ──────────────────────────────────
const CODE_TTL_MS = 10 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;

interface PendingVerify {
  code: string;
  expiresAt: number;
  lastSentAt: number;
}

const pendingCodes = new Map<string, PendingVerify>();

function norm(e: string) { return e.trim().toLowerCase(); }

function randomCode(): string {
  return String(100000 + Math.floor(Math.random() * 900000));
}

// ============================================================
//  EmailNotifier — 发件邮箱固定在 .env，用户只绑定收件邮箱
// ============================================================
export class EmailNotifier {
  private transporter: nodemailer.Transporter | null = null;
  private from = '';
  private boundRecipient = '';

  /** 启动时调用，从 .env 读取发件邮箱并初始化 SMTP */
  init(): boolean {
    const email = process.env.SMTP_EMAIL;
    const password = process.env.SMTP_PASSWORD;

    if (!email || !password) {
      logger.warn('SMTP_EMAIL / SMTP_PASSWORD 未在 .env 中配置，邮件功能不可用');
      return false;
    }

    const preset = detectPreset(email);
    if (preset) {
      this.transporter = nodemailer.createTransport({
        host: preset.host,
        port: preset.port,
        secure: preset.secure,
        auth: { user: email.trim(), pass: password },
      });
      logger.info(`邮件服务就绪: ${preset.name} (${email})`);
    } else {
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.163.com',
        port: parseInt(process.env.SMTP_PORT || '465', 10),
        secure: true,
        auth: { user: email.trim(), pass: password },
      });
      logger.info(`邮件服务就绪: 自定义 SMTP (${email})`);
    }

    this.from = email.trim();
    return true;
  }

  isReady(): boolean { return this.transporter !== null; }

  getBoundRecipient(): string { return this.boundRecipient; }

  // ── 验证码流程 ────────────────────────────────────

  /** 给用户的收件邮箱发 6 位验证码 */
  async sendVerificationCode(toEmail: string): Promise<{
    ok: boolean; error?: string; waitSeconds?: number;
  }> {
    if (!this.transporter) return { ok: false, error: '邮件服务未初始化，请检查 .env 配置' };

    const key = norm(toEmail);
    const now = Date.now();
    const prev = pendingCodes.get(key);
    if (prev && now - prev.lastSentAt < SEND_COOLDOWN_MS) {
      const wait = Math.ceil((SEND_COOLDOWN_MS - (now - prev.lastSentAt)) / 1000);
      return { ok: false, error: `发送太频繁，请 ${wait} 秒后再试`, waitSeconds: wait };
    }

    const code = randomCode();

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,sans-serif">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #e2e8f0">
  <div style="font-size:18px;font-weight:700;color:#0f172a;margin-bottom:8px">🇫🇷 法国申根签证助手</div>
  <div style="color:#64748b;font-size:14px;margin-bottom:24px">绑定通知邮箱</div>
  <div style="font-size:14px;color:#334155;margin-bottom:16px">您正在绑定此邮箱用于接收预约监控通知，验证码为：</div>
  <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#2563eb;text-align:center;padding:16px;background:#eff6ff;border-radius:8px">${code}</div>
  <div style="color:#94a3b8;font-size:12px;margin-top:20px">10 分钟内有效。如非本人操作请忽略。</div>
</div></body></html>`;

    try {
      await this.transporter.sendMail({
        from: `"法国申根签证助手" <${this.from}>`,
        to: toEmail.trim(),
        subject: `【签证助手】邮箱绑定验证码：${code}`,
        html,
      });
    } catch (err: any) {
      logger.error('发送验证码失败:', err.message);
      return { ok: false, error: err.message || '发送失败' };
    }

    pendingCodes.set(key, { code, expiresAt: now + CODE_TTL_MS, lastSentAt: now });
    logger.info(`验证码已发送至 ${key}`);
    return { ok: true };
  }

  /** 校验验证码，成功则绑定该邮箱为通知收件人 */
  verifyCode(toEmail: string, codeInput: string): { ok: boolean; error?: string } {
    const key = norm(toEmail);
    const pending = pendingCodes.get(key);

    if (!pending) return { ok: false, error: '请先点击「发送验证码」' };

    if (Date.now() > pending.expiresAt) {
      pendingCodes.delete(key);
      return { ok: false, error: '验证码已过期，请重新发送' };
    }

    if (codeInput.trim().replace(/\s/g, '') !== pending.code) {
      return { ok: false, error: '验证码不正确' };
    }

    this.boundRecipient = toEmail.trim();
    pendingCodes.delete(key);
    logger.info(`收件邮箱已绑定: ${this.boundRecipient}`);
    return { ok: true };
  }

  // ── 发送通知邮件 ──────────────────────────────────

  async sendSlotAlert(toEmail: string, slots: FoundSlot[]): Promise<boolean> {
    if (!this.transporter) return false;

    const slotRows = slots.map(s => `
      <tr>
        <td style="padding:10px 14px;border-bottom:1px solid #1e293b;font-weight:600;color:#4ade80">
          ${s.centerCity}（${s.center}）
        </td>
        <td style="padding:10px 14px;border-bottom:1px solid #1e293b;color:#e2e8f0">${s.date}</td>
        <td style="padding:10px 14px;border-bottom:1px solid #1e293b;color:#e2e8f0">${s.time}</td>
        <td style="padding:10px 14px;border-bottom:1px solid #1e293b">
          <span style="background:${s.type.includes('优选') ? '#92400e' : '#14532d'};
            color:${s.type.includes('优选') ? '#fcd34d' : '#4ade80'};
            padding:2px 8px;border-radius:4px;font-size:12px">${s.type}</span>
        </td>
        <td style="padding:10px 14px;border-bottom:1px solid #1e293b">
          <a href="${s.url}" style="background:#2563eb;color:#fff;padding:6px 14px;
            border-radius:6px;text-decoration:none;font-size:13px;font-weight:600">立即预约 →</a>
        </td>
      </tr>`).join('');

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0f172a;font-family:-apple-system,'Segoe UI',sans-serif">
<div style="max-width:640px;margin:32px auto;background:#1e293b;border-radius:16px;overflow:hidden;border:1px solid #334155">

  <div style="background:linear-gradient(135deg,#1d4ed8,#0f172a);padding:28px 32px">
    <div style="font-size:28px;margin-bottom:6px">🇫🇷 法国申根签证助手</div>
    <div style="color:#93c5fd;font-size:14px">TLScontact 预约监控提醒</div>
  </div>

  <div style="margin:24px 32px 0;background:#14532d;border:1.5px solid #22c55e;
    border-radius:12px;padding:16px 20px">
    <div style="font-size:18px;font-weight:700;color:#4ade80;margin-bottom:6px">
      🚨 发现可用预约时段！
    </div>
    <div style="color:#86efac;font-size:14px">
      共发现 <strong>${slots.length}</strong> 个可用时段，请在
      <strong style="color:#fbbf24">30 分钟内</strong>登录 TLScontact 完成预约，超时将自动释放。
    </div>
  </div>

  <div style="padding:20px 32px">
    <table style="width:100%;border-collapse:collapse;background:#0f172a;border-radius:10px;overflow:hidden">
      <thead>
        <tr style="background:#334155">
          <th style="padding:10px 14px;text-align:left;color:#94a3b8;font-size:12px">中心</th>
          <th style="padding:10px 14px;text-align:left;color:#94a3b8;font-size:12px">日期</th>
          <th style="padding:10px 14px;text-align:left;color:#94a3b8;font-size:12px">时间</th>
          <th style="padding:10px 14px;text-align:left;color:#94a3b8;font-size:12px">类型</th>
          <th style="padding:10px 14px;text-align:left;color:#94a3b8;font-size:12px">操作</th>
        </tr>
      </thead>
      <tbody>${slotRows}</tbody>
    </table>
  </div>

  <div style="margin:0 32px 24px;background:#0f172a;border-radius:10px;padding:18px 20px">
    <div style="color:#94a3b8;font-size:13px;font-weight:600;margin-bottom:12px">📋 预约步骤</div>
    ${['点击上方"立即预约"按钮，登录 TLScontact',
       '选择可用的日期和时间段',
       '确认申请人信息并提交',
       '30分钟内完成支付（标准免费，优选 +380元/人）',
       '收到预约确认邮件，递签当天按时到达'].map((step, i) =>
      `<div style="display:flex;align-items:flex-start;gap:10px;color:#e2e8f0;font-size:13px;margin-bottom:8px">
        <span style="background:#1d4ed8;color:#fff;border-radius:50%;width:20px;height:20px;
          display:inline-flex;align-items:center;justify-content:center;font-size:11px;flex-shrink:0">${i + 1}</span>
        <span>${step}</span>
      </div>`).join('')}
  </div>

  <div style="margin:0 32px 28px;background:#451a03;border:1px solid #92400e;
    border-radius:8px;padding:12px 16px;color:#fcd34d;font-size:13px">
    ⚠️ 预约确认后无法修改，务必确保递签日期与申请材料一致。
  </div>

  <div style="background:#0f172a;padding:16px 32px;text-align:center;
    color:#475569;font-size:12px;border-top:1px solid #1e293b">
    此邮件由法国申根签证助手自动发送<br>
    <a href="https://visas-fr.tlscontact.com" style="color:#3b82f6">TLScontact 官网</a>
    &nbsp;|&nbsp;
    <a href="https://france-visas.gouv.fr" style="color:#3b82f6">France-Visas 官网</a>
  </div>
</div>
</body></html>`;

    try {
      const info = await this.transporter.sendMail({
        from: `"法国申根签证助手" <${this.from}>`,
        to: toEmail,
        subject: `🚨 发现 ${slots.length} 个可预约时段 — ${slots.map(s => s.centerCity).join('/')} ${slots[0]?.date}`,
        html,
      });
      logger.info(`邮件已发送 → ${toEmail}，ID: ${info.messageId}`);
      return true;
    } catch (err: any) {
      logger.error('邮件发送失败:', err.message);
      return false;
    }
  }

  async sendTestEmail(toEmail: string): Promise<boolean> {
    const baseDate = new Date(Date.now() + 7 * 86400000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    return this.sendSlotAlert(toEmail, [
      {
        center: 'BJS', centerCity: '北京',
        date: fmt(baseDate), time: '09:15', type: '标准',
        url: 'https://visas-fr.tlscontact.com/visa/cn/cnBJS/appointment',
      },
      {
        center: 'BJS', centerCity: '北京',
        date: fmt(baseDate), time: '14:30', type: '优选时段（+380元）',
        url: 'https://visas-fr.tlscontact.com/visa/cn/cnBJS/appointment',
      },
      {
        center: 'SHA', centerCity: '上海',
        date: fmt(new Date(baseDate.getTime() + 2 * 86400000)), time: '10:00', type: '标准',
        url: 'https://visas-fr.tlscontact.com/visa/cn/cnSHA/appointment',
      },
    ]);
  }
}

export const emailNotifier = new EmailNotifier();
