import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { initDatabase } from './database';
import { createTLSScraper, type TLSCheckOptions } from './scrapers/tlscontact';
import { getDefaultDocumentChecklist, TLS_CENTERS_CHINA } from '../../shared/types';
import { emailNotifier, type FoundSlot } from './services/EmailNotifier';
import { createLogger } from './utils/logger';

dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);
const logger = createLogger('App');

app.use(cors());
app.use(express.json());
initDatabase();
emailNotifier.init();

// ============================================================
//  全局监控状态
// ============================================================
let monitorRunning = false;
let monitorLogs: Array<{ time: string; msg: string; type: 'info' | 'found' | 'warn' }> = [];
let monitorStats = { totalChecks: 0, found: 0, startTime: 0, blocked: 0 };
// 最近一次发现的时段，前端用来弹跳转
let lastFoundSlots: Array<{ center: string; date: string; time: string; type: string; url: string }> = [];

// ============================================================
//  首页
// ============================================================
const APP_BUILD = '2.5.0-' + new Date().toISOString().slice(0, 10);

app.get('/', (_req, res) => {
  res.setHeader('X-App-Version', APP_BUILD);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.send(getDashboardHTML());
});

// ============================================================
//  API: TLS 中心列表
// ============================================================
app.get('/api/centers', (_req, res) => res.json(TLS_CENTERS_CHINA));

// ============================================================
//  API: 材料清单
// ============================================================
app.get('/api/documents/checklist', (req, res) => {
  const employmentType = (req.query.type as string) || 'employed';
  res.json(getDefaultDocumentChecklist(employmentType as any));
});

// ============================================================
//  API: 预约监控
// ============================================================
app.post('/api/monitor/start', async (req, res) => {
  if (monitorRunning) return res.json({ status: 'already_running' });

  const {
    centers = ['BJS'],
    dateStart = '2026-05-01',
    dateEnd = '2026-06-30',
    intervalSeconds = 10,
    mockMode = true,
    tlsEmail = '',
    tlsPassword = '',
    acceptPremium = false,
    notifyEmail = '',
  } = req.body;

  monitorRunning = true;
  monitorLogs = [];
  monitorStats = { totalChecks: 0, found: 0, startTime: Date.now(), blocked: 0 };
  lastFoundSlots = [];

  addLog(`🚀 预约监控已启动（${mockMode ? 'Mock 模拟' : '真实'} 模式）`, 'info');
  addLog(`📍 监控中心: ${centers.join(', ')}`, 'info');
  addLog(`📅 目标日期: ${dateStart} → ${dateEnd}`, 'info');
  addLog(`⏰ 检查间隔: ${intervalSeconds} 秒`, 'info');
  addLog(`💰 优选时段: ${acceptPremium ? '接受（+380元）' : '仅标准'}`, 'info');
  addLog('─'.repeat(44), 'info');

  const notifyTo = notifyEmail || emailNotifier.getBoundRecipient();
  if (notifyTo) addLog(`📧 发现时段将通知: ${notifyTo}`, 'info');
  runMonitor({ centers, dateStart, dateEnd, intervalSeconds, mockMode, tlsEmail, tlsPassword, acceptPremium, notifyEmail: notifyTo });

  res.json({ status: 'started' });
});

// 邮件服务状态
app.get('/api/email/status', (_req, res) => {
  res.json({
    ready: emailNotifier.isReady(),
    bound: !!emailNotifier.getBoundRecipient(),
    recipient: emailNotifier.getBoundRecipient() || null,
  });
});

// 发送验证码到用户的收件邮箱
app.post('/api/email/send-code', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.json({ ok: false, error: '请填写您的邮箱地址' });
  const result = await emailNotifier.sendVerificationCode(email);
  if (!result.ok) {
    return res.json({ ok: false, error: result.error, waitSeconds: result.waitSeconds });
  }
  res.json({ ok: true, message: '验证码已发送至您的邮箱，请查收（10分钟内有效）' });
});

// 校验验证码，绑定收件邮箱
app.post('/api/email/verify-code', (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) return res.json({ ok: false, error: '请填写邮箱和验证码' });
  const result = emailNotifier.verifyCode(email, code);
  if (!result.ok) return res.json({ ok: false, error: result.error });
  res.json({ ok: true, message: `${email} 绑定成功，后续预约通知将发送至此邮箱` });
});

// 发送测试邮件
app.post('/api/email/test', async (req, res) => {
  const { toEmail } = req.body;
  const dest = toEmail || emailNotifier.getBoundRecipient();
  if (!dest) return res.status(400).json({ ok: false, error: '请先绑定收件邮箱' });
  if (!emailNotifier.isReady()) return res.json({ ok: false, error: '邮件服务未初始化' });

  const ok = await emailNotifier.sendTestEmail(dest);
  res.json({ ok, message: ok ? `测试邮件已发送至 ${dest}，请查收` : '发送失败' });
});

app.post('/api/monitor/stop', (_req, res) => {
  monitorRunning = false;
  addLog('⏹ 监控已停止', 'warn');
  res.json({ status: 'stopped' });
});

app.get('/api/monitor/status', (_req, res) => {
  const elapsed = monitorStats.startTime
    ? Math.floor((Date.now() - monitorStats.startTime) / 1000)
    : 0;
  res.json({
    running: monitorRunning,
    totalChecks: monitorStats.totalChecks,
    found: monitorStats.found,
    blocked: monitorStats.blocked,
    elapsedSeconds: elapsed,
    logs: monitorLogs.slice(-60),
    // 前端用来驱动"跳转按钮"弹出
    lastFoundSlots: lastFoundSlots.splice(0),
  });
});

// ============================================================
//  监控核心循环
// ============================================================
async function runMonitor(opts: {
  centers: string[];
  dateStart: string;
  dateEnd: string;
  intervalSeconds: number;
  mockMode: boolean;
  tlsEmail: string;
  tlsPassword: string;
  acceptPremium: boolean;
  notifyEmail: string;
}) {
  // 根据 mockMode 选择真实或模拟爬虫
  const originalEnv = process.env.MOCK_MODE;
  process.env.MOCK_MODE = opts.mockMode ? 'true' : 'false';
  const scraper = createTLSScraper();
  process.env.MOCK_MODE = originalEnv;

  const credentials = { email: opts.tlsEmail || 'mock@test.com', password: opts.tlsPassword || 'mock' };

  // 逐中心登录
  for (const center of opts.centers) {
    const ok = await scraper.login(credentials, center);
    if (!ok && !opts.mockMode) {
      addLog(`❌ 登录失败 (${center})，请检查账号密码`, 'warn');
    }
  }

  while (monitorRunning) {
    for (const center of opts.centers) {
      if (!monitorRunning) break;

      const options: TLSCheckOptions = {
        centerCode: center,
        dateStart: opts.dateStart,
        dateEnd: opts.dateEnd,
        acceptPremium: opts.acceptPremium,
      };

      const result = await scraper.checkAvailableSlots(options);
      monitorStats.totalChecks++;

      if (result.blocked) {
        monitorStats.blocked++;
        addLog(`⛔ ${center}: 被反爬虫限制，等待 ${result.nextCheckIn}s 后恢复`, 'warn');
        await sleep(result.nextCheckIn * 1000);
        continue;
      }

      if (result.error && !opts.mockMode) {
        addLog(`⚠️  ${center}: ${result.error}`, 'warn');
      }

      if (result.availableSlots.length > 0) {
        monitorStats.found++;
        const newSlots: FoundSlot[] = [];
        for (const slot of result.availableSlots) {
          const tlsUrl = `https://visas-fr.tlscontact.com/visa/cn/cn${slot.center}/appointment`;
          const typeLabel = slot.type === 'premium' ? '优选(+380元)' : '标准';
          const centerCity = TLS_CENTERS_CHINA.find(c => c.code === slot.center)?.city || slot.center;
          addLog(`🚨 发现！${centerCity}(${slot.center}) | ${slot.date} ${slot.time} | ${typeLabel}`, 'found');
          addLog(`   → 立即预约: ${tlsUrl}`, 'found');
          const foundSlot = { center: slot.center, centerCity, date: slot.date, time: slot.time, type: typeLabel, url: tlsUrl };
          lastFoundSlots.push(foundSlot);
          newSlots.push(foundSlot);
        }
        // 发送邮件通知
        if (opts.notifyEmail && emailNotifier.isReady()) {
          const ok = await emailNotifier.sendSlotAlert(opts.notifyEmail, newSlots);
          addLog(ok ? `📧 通知邮件已发送 → ${opts.notifyEmail}` : '📧 邮件发送失败，请检查 SMTP 配置', ok ? 'info' : 'warn');
        } else if (opts.notifyEmail && !emailNotifier.isReady()) {
          addLog('📧 SMTP 未配置，无法发送邮件通知', 'warn');
        }
      } else {
        addLog(`[${ts()}] ${center}: 无可用时段 (第 ${monitorStats.totalChecks} 次)`, 'info');
      }
    }

    const jitter = Math.floor(opts.intervalSeconds * 0.1 * (Math.random() - 0.5));
    await sleep((opts.intervalSeconds + jitter) * 1000);
  }

  await scraper.close();
}

function addLog(msg: string, type: 'info' | 'found' | 'warn' = 'info') {
  monitorLogs.push({ time: new Date().toISOString(), msg, type });
  if (monitorLogs.length > 300) monitorLogs.shift();
}

function ts() { return new Date().toLocaleTimeString('zh-CN'); }
function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

// ============================================================
//  仪表盘 HTML（完整版）
// ============================================================
function getDashboardHTML(): string {
  return /* html */`<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>法国申根签证助手</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,'Segoe UI',sans-serif;background:#0f172a;color:#e2e8f0;min-height:100vh}
.container{max-width:1280px;margin:0 auto;padding:24px}
header{margin-bottom:28px}
h1{font-size:26px;font-weight:700}
.subtitle{color:#64748b;margin-top:4px;font-size:14px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px}
.card-full{grid-column:1/-1}
@media(max-width:860px){.grid{grid-template-columns:1fr}}
.card{background:#1e293b;border-radius:14px;padding:22px;border:1px solid #334155}
.card h2{font-size:16px;font-weight:600;margin-bottom:18px;display:flex;align-items:center;gap:8px;color:#f1f5f9}
/* form */
.fr{display:flex;gap:10px;align-items:center;margin-bottom:12px;flex-wrap:wrap}
.fr label{min-width:72px;font-size:12px;color:#94a3b8;flex-shrink:0}
input,select{background:#0f172a;border:1px solid #334155;color:#e2e8f0;padding:7px 11px;border-radius:7px;font-size:13px;min-width:0}
input[type=password]{letter-spacing:2px}
/* toggle */
.toggle-row{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.toggle{position:relative;width:44px;height:24px;cursor:pointer}
.toggle input{opacity:0;width:0;height:0}
.slider{position:absolute;inset:0;background:#334155;border-radius:12px;transition:.3s}
.slider:before{content:'';position:absolute;width:18px;height:18px;left:3px;top:3px;background:#94a3b8;border-radius:50%;transition:.3s}
.toggle input:checked + .slider{background:#3b82f6}
.toggle input:checked + .slider:before{transform:translateX(20px);background:#fff}
/* buttons */
.btn{padding:9px 18px;border:none;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;transition:all .2s}
.btn-primary{background:#3b82f6;color:#fff}.btn-primary:hover{background:#2563eb}
.btn-danger{background:#ef4444;color:#fff}.btn-danger:hover{background:#dc2626}
.btn-sm{padding:5px 12px;font-size:12px}
.btn:disabled{opacity:.4;cursor:not-allowed}
.btn-group{display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap}
/* stats */
.stats{display:flex;gap:20px;margin-bottom:14px;flex-wrap:wrap}
.stat-value{font-size:30px;font-weight:700;color:#3b82f6}
.stat-value.green{color:#22c55e}.stat-value.red{color:#ef4444}.stat-value.yellow{color:#f59e0b}
.stat-label{font-size:11px;color:#64748b;margin-top:2px}
/* status */
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}
.dot.run{background:#22c55e;animation:pulse 1.5s infinite}
.dot.stop{background:#ef4444}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
/* log */
.log-box{background:#0a0f1e;border:1px solid #1e293b;border-radius:8px;padding:14px;
  font-family:'Cascadia Code','Fira Code',monospace;font-size:12px;line-height:1.7;
  max-height:380px;overflow-y:auto;white-space:pre-wrap;word-break:break-all}
.log-found{color:#4ade80;font-weight:600}
.log-warn{color:#fbbf24}
.log-info{color:#94a3b8}
/* center chips */
.chip-grid{display:flex;flex-wrap:wrap;gap:6px}
.chip{background:#1e3a5f;padding:5px 11px;border-radius:20px;font-size:12px;cursor:pointer;
  border:1.5px solid transparent;transition:all .15s;user-select:none}
.chip:hover{border-color:#3b82f6}
.chip.on{background:#1d4ed8;border-color:#60a5fa;color:#fff}
/* checklist */
.cl{list-style:none}
.cl li{display:flex;justify-content:space-between;align-items:center;padding:7px 0;
  border-bottom:1px solid #1e293b;gap:8px;cursor:pointer}
.cl li:last-child{border-bottom:none}
.cl li:hover{background:#1a2744;margin:0 -8px;padding:7px 8px;border-radius:6px}
.cl li.done .item-name{text-decoration:line-through;color:#475569}
.badge{padding:2px 7px;border-radius:4px;font-size:11px;font-weight:600;flex-shrink:0}
.b-req{background:#ef444422;color:#fca5a5}
.b-opt{background:#3b82f622;color:#93c5fd}
.b-done{background:#22c55e22;color:#86efac}
/* progress */
.prog-bar{background:#1e293b;border-radius:4px;height:6px;overflow:hidden;margin:8px 0 14px}
.prog-fill{background:linear-gradient(90deg,#3b82f6,#22c55e);height:100%;border-radius:4px;transition:width .4s}
/* alert banner */
.alert-banner{position:fixed;bottom:24px;right:24px;background:#14532d;border:1.5px solid #22c55e;
  border-radius:14px;padding:18px 22px;max-width:380px;z-index:999;box-shadow:0 8px 32px #0008;
  animation:slideIn .3s ease}
@keyframes slideIn{from{transform:translateY(30px);opacity:0}to{transform:translateY(0);opacity:1}}
.alert-banner h3{color:#4ade80;font-size:15px;margin-bottom:8px}
.alert-banner p{font-size:13px;color:#86efac;margin-bottom:10px}
.alert-banner .meta{font-size:12px;color:#6ee7b7;margin-bottom:12px;font-family:monospace;white-space:pre}
.alert-close{float:right;background:none;border:none;color:#6ee7b7;cursor:pointer;font-size:18px;margin-top:-2px}
a{color:#60a5fa;text-decoration:none}a:hover{text-decoration:underline}
.section-hint{font-size:12px;color:#475569;margin-bottom:10px}
.center-link{font-size:11px;color:#60a5fa}
/* 材料攻略展开 */
.tip-btn{background:none;border:none;color:#60a5fa;cursor:pointer;font-size:12px;padding:0 4px;flex-shrink:0}
.tip-panel{display:none;background:#0f172a;border-left:2px solid #3b82f6;padding:10px 12px;
  margin:4px 0 6px;border-radius:0 6px 6px 0;font-size:12px;color:#94a3b8;line-height:1.7}
.tip-panel.open{display:block}
.tip-panel ul{margin-left:14px}
.tip-panel li{margin:3px 0}
.quick-links{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.qlink{padding:4px 10px;background:#1e3a5f;border-radius:14px;font-size:11px;color:#60a5fa;
  text-decoration:none;border:1px solid #1d4ed8;transition:all .15s}
.qlink:hover{background:#1d4ed8;color:#fff}
</style>
</head>
<body>
<div class="container">
  <header>
    <h1>🇫🇷 法国申根签证申请助手</h1>
    <p class="subtitle">本地测试仪表盘 · 版本 2.5 · <span id="modeTag" style="color:#fbbf24">Mock 模式</span>
      <span style="display:block;font-size:11px;color:#475569;margin-top:4px">构建 ${APP_BUILD} · 若仍见旧界面请杀进程后重启（见 README）</span></p>
  </header>

  <div class="grid">
    <!-- ===== 预约监控 ===== -->
    <div class="card card-full">
      <h2>🎯 TLScontact 预约监控</h2>

      <!-- 模式切换 -->
      <div class="toggle-row">
        <label class="toggle">
          <input type="checkbox" id="toggleReal" onchange="onModeChange()">
          <span class="slider"></span>
        </label>
        <span id="modeLabel" style="font-size:13px;color:#94a3b8">Mock 模式（无真实请求）</span>
      </div>

      <!-- 真实账号区（默认隐藏） -->
      <div id="credBox" style="display:none;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:14px;margin-bottom:14px">
        <p class="section-hint">⚠️ 真实模式将使用你的 TLScontact 账号登录并检查可用时段，不会代替你预约。</p>
        <div class="fr">
          <label>邮 箱</label>
          <input type="email" id="tlsEmail" placeholder="TLScontact 注册邮箱" style="flex:1">
        </div>
        <div class="fr">
          <label>密 码</label>
          <input type="password" id="tlsPass" placeholder="TLScontact 登录密码" style="flex:1">
        </div>
      </div>

      <!-- 监控中心 -->
      <div class="fr" style="align-items:flex-start">
        <label style="padding-top:4px">监控中心</label>
        <div class="chip-grid" id="chipGrid"></div>
      </div>

      <!-- 日期 -->
      <div class="fr">
        <label>日期范围</label>
        <input type="date" id="dateStart" value="2026-05-01">
        <span style="color:#64748b">→</span>
        <input type="date" id="dateEnd" value="2026-06-30">
      </div>

      <!-- 间隔 + 优选时段 -->
      <div class="fr">
        <label>检查间隔</label>
        <select id="interval">
          <option value="5">5 秒（测试）</option>
          <option value="10" selected>10 秒（测试）</option>
          <option value="60">1 分钟</option>
          <option value="300">5 分钟（推荐）</option>
          <option value="600">10 分钟（保守）</option>
        </select>
        <label style="min-width:auto;margin-left:12px">
          <input type="checkbox" id="acceptPremium" style="width:auto;margin-right:4px">
          接受优选时段（+380元）
        </label>
      </div>

      <!-- 邮件通知 -->
      <div id="emailBox" style="background:#0f172a;border:1px solid #334155;border-radius:10px;padding:16px;margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <span style="font-size:13px;font-weight:600;color:#f1f5f9">📧 邮件通知</span>
          <span id="emailReady" style="font-size:12px;color:#64748b">未绑定</span>
        </div>

        <!-- Step 1: 输入收件邮箱 + 验证码 -->
        <div id="emailStep1">
          <div class="fr" style="margin-bottom:8px">
            <label>您的邮箱</label>
            <input type="email" id="recipientEmail" placeholder="输入您的邮箱，用于接收预约通知" style="flex:1">
            <button class="btn btn-sm btn-primary" id="btnSendCode" onclick="sendVerificationCode()">发送验证码</button>
          </div>
          <div id="emailCodeRow" style="display:none;margin-top:10px">
            <div class="fr">
              <label>验证码</label>
              <input type="text" id="verifyCodeInput" placeholder="6位数字" maxlength="8" inputmode="numeric" style="flex:1;letter-spacing:4px;font-size:16px">
              <button class="btn btn-sm" style="background:#16a34a;color:#fff" onclick="submitVerificationCode()">确认绑定</button>
            </div>
            <p style="font-size:11px;color:#64748b;margin-top:6px;margin-left:82px">验证码已发至您的邮箱，10 分钟内有效</p>
          </div>
        </div>

        <!-- 绑定成功后展示 -->
        <div id="emailStep2" style="display:none">
          <div style="background:#14532d;border-radius:6px;padding:10px 12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center">
            <span style="color:#4ade80;font-size:13px">✅ 已绑定：<span id="boundEmail"></span></span>
            <div style="display:flex;gap:6px">
              <button class="btn btn-sm" style="background:#334155;color:#e2e8f0" onclick="sendTestEmail()">发测试邮件</button>
              <button class="btn btn-sm" style="background:#334155;color:#94a3b8" onclick="resetEmail()">更换邮箱</button>
            </div>
          </div>
        </div>

        <div id="emailStatus" style="font-size:12px;margin-top:6px"></div>
      </div>

      <div class="btn-group">
        <button class="btn btn-primary" id="btnStart" onclick="startMonitor()">▶ 启动监控</button>
        <button class="btn btn-danger" id="btnStop" onclick="stopMonitor()" disabled>⏹ 停止</button>
        <button class="btn btn-sm" style="background:#334155;color:#e2e8f0" onclick="clearLogs()">🗑 清空日志</button>
      </div>

      <!-- 统计 -->
      <div class="stats">
        <div>
          <div class="stat-value" id="sChecks">0</div>
          <div class="stat-label">检查次数</div>
        </div>
        <div>
          <div class="stat-value green" id="sFound">0</div>
          <div class="stat-label">发现时段</div>
        </div>
        <div>
          <div class="stat-value yellow" id="sBlocked">0</div>
          <div class="stat-label">被限制次数</div>
        </div>
        <div>
          <div class="stat-value" id="sElapsed">—</div>
          <div class="stat-label">运行时长</div>
        </div>
        <div style="padding-top:6px">
          <span class="dot stop" id="dotEl"></span>
          <span id="statusTxt" style="font-size:13px">未启动</span>
        </div>
      </div>

      <div class="log-box" id="logBox">等待启动…</div>
    </div>

    <!-- ===== 材料清单 ===== -->
    <div class="card">
      <h2>📋 签证材料清单</h2>
      <div class="fr">
        <label>身份类型</label>
        <select id="empType" onchange="loadChecklist()">
          <option value="employed">在职人员</option>
          <option value="student">学生</option>
          <option value="self_employed">自由职业</option>
          <option value="retired">退休人员</option>
        </select>
      </div>
      <div class="prog-bar"><div class="prog-fill" id="progFill" style="width:0%"></div></div>
      <p style="font-size:12px;color:#64748b;margin-bottom:10px">点击材料行可标记完成 &nbsp;·&nbsp; 点击 💡 查看攻略 &nbsp;<span id="progLabel"></span></p>
      <div id="checklistBox" style="max-height:480px;overflow-y:auto"></div>
    </div>

    <!-- ===== TLS 中心 ===== -->
    <div class="card">
      <h2>📍 TLScontact 受理中心</h2>
      <p class="section-hint">点击城市名可快速打开对应中心的预约页面</p>
      <ul class="cl" id="centersBox"></ul>
    </div>
  </div>

  <p style="text-align:center;color:#334155;font-size:12px;padding-bottom:24px">
    Schengen Visa Assistant v2.5.0 &nbsp;|&nbsp;
    <a href="https://france-visas.gouv.fr" target="_blank">France-Visas 官网</a> &nbsp;|&nbsp;
    <a href="https://visas-fr.tlscontact.com" target="_blank">TLScontact 预约</a>
  </p>
</div>

<!-- 发现时段弹窗（动态插入） -->
<div id="alertContainer"></div>

<script>
// ── 状态 ──────────────────────────────────────────────
const selectedCenters = new Set(['BJS']);
const checkedItems = new Set();
let pollTimer = null;
let prevFound = 0;
let allItems = [];

// ── 初始化 ────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  requestNotifPerm();
  loadCenters();
  loadChecklist();
  checkEmailStatus();
});

function requestNotifPerm() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

// ── 模式切换 ─────────────────────────────────────────
function onModeChange() {
  const real = document.getElementById('toggleReal').checked;
  document.getElementById('credBox').style.display = real ? 'block' : 'none';
  document.getElementById('modeLabel').textContent = real ? '真实模式（连接 TLScontact）' : 'Mock 模式（无真实请求）';
  document.getElementById('modeTag').textContent = real ? '真实模式' : 'Mock 模式';
  document.getElementById('modeTag').style.color = real ? '#f87171' : '#fbbf24';
}

// ── 加载中心 ─────────────────────────────────────────
async function loadCenters() {
  const centers = await fetch('/api/centers').then(r => r.json());
  // 选中器（chip）
  document.getElementById('chipGrid').innerHTML = centers.map(c =>
    '<span class="chip' + (selectedCenters.has(c.code) ? ' on' : '') +
    '" onclick="toggleCenter(this,&#39;' + c.code + '&#39;)">' + c.city + ' ' + c.code + '</span>'
  ).join('');
  // 中心列表（带链接）
  document.getElementById('centersBox').innerHTML = centers.map(c => {
    const url = 'https://visas-fr.tlscontact.com/visa/cn/cn' + c.code + '/home';
    return '<li onclick="window.open(&#39;' + url + '&#39;,&#39;_blank&#39;)" title="点击打开预约页">' +
      '<span>' + c.city + ' <span style="color:#475569">(' + c.code + ')</span></span>' +
      '<a class="center-link" href="' + url + '" target="_blank" onclick="event.stopPropagation()">预约 →</a>' +
      '</li>';
  }).join('');
}

function toggleCenter(el, code) {
  selectedCenters.has(code) ? selectedCenters.delete(code) : selectedCenters.add(code);
  el.classList.toggle('on');
}

// ── 材料清单 ─────────────────────────────────────────
// 每种材料的攻略信息和快捷链接
const ITEM_TIPS = {
  passport: {
    tips: ['护照有效期必须在回程日期后还剩 3 个月以上', '至少保留 2 页完全空白的签证页', '若快过期建议先换护照再申签'],
    links: []
  },
  photos: {
    tips: ['尺寸：35mm × 45mm，白色背景，免冠，露耳', '近 6 个月内拍摄，不可戴眼镜', '头部高度占照片 70-80%'],
    links: [{ label: '照片规格官方说明', url: 'https://france-visas.gouv.fr' }]
  },
  application_form: {
    tips: ['在 France-Visas 官网注册后在线填写，打印后手写签名', '用英文或法文填写，快递地址可用中文', '确认提交后无法在线修改'],
    links: [
      { label: '🌐 France-Visas 官网填表', url: 'https://france-visas.gouv.fr' },
    ]
  },
  bank_statement: {
    tips: ['需银行柜台打印并加盖银行公章（网银打印无效）', '余额建议 3 万元以上，避免突击大额转入', '⚠️ 打印后 30 天内有效，注意和递签日的时间差'],
    links: []
  },
  employment_cert: {
    tips: ['必须打印在公司抬头纸（Letterhead）上', '需注明：职位、月薪、入职日期、批准休假日期', '加盖公章，负责人签名，建议中英双语', '⚠️ 开具后 30 天内有效'],
    links: []
  },
  flight_booking: {
    tips: ['不需要先出票，用"机票预订单"即可', '携程/飞猪搜索"签证专用预订单"免费或低价出具', '需显示申请人英文姓名、航班号、日期'],
    links: [
      { label: '✈️ 携程机票预订单', url: 'https://www.ctrip.com/flights/' },
      { label: '✈️ 飞猪机票预订单', url: 'https://www.fliggy.com/flight/' },
      { label: '✈️ Google Flights 比价', url: 'https://flights.google.com' },
    ]
  },
  hotel_booking: {
    tips: ['预订时选"可免费取消"的房型，获签后再决定是否出票', '预订单需显示入住人英文姓名', '每一天在申根区都需要有对应住宿记录'],
    links: [
      { label: '🏨 Booking.com（推荐，支持免费取消）', url: 'https://www.booking.com' },
      { label: '🏨 Agoda', url: 'https://www.agoda.com' },
    ]
  },
  travel_insurance: {
    tips: ['保额必须 ≥ 30,000 欧元（约25万人民币）', '覆盖范围需包含全部申根成员国（26国）', '保险日期需覆盖从出发到回国整段行程'],
    links: [
      { label: '🛡️ 安联旅行险（推荐）', url: 'https://www.allianz-assistance.com.cn' },
      { label: '🛡️ 支付宝搜"申根旅行险"', url: 'https://www.alipay.com' },
      { label: '🛡️ 美亚保险', url: 'https://www.aig.com.cn' },
    ]
  },
  itinerary: {
    tips: ['逐日列出：日期 / 城市 / 住宿 / 当天主要活动', '城市间交通方式也要写清楚（飞机/火车/大巴）', '内容需与机票、酒店预订单完全对应'],
    links: [
      { label: '📝 行程参考：巴黎 5 日', url: 'https://www.tripadvisor.cn/Attractions-g187147-Activities-Paris_Ile_de_France.html' },
    ]
  },
  cover_letter: {
    tips: ['用英文写，1页以内，简洁明了', '重点说明：出行目的、停留时长、归国约束力（工作、家庭、房产）', '有良好历史出行记录的可顺带提及'],
    links: []
  },
};

async function loadChecklist() {
  checkedItems.clear();
  const type = document.getElementById('empType').value;
  const data = await fetch('/api/documents/checklist?type=' + type).then(r => r.json());
  allItems = data.flatMap(cat => cat.items.map(i => ({ ...i, category: cat.category })));
  renderChecklist(data);
  updateProgress();
}

function renderChecklist(data) {
  let html = '';
  for (const cat of data) {
    html += '<div style="font-size:12px;color:#64748b;margin:12px 0 6px;font-weight:600;text-transform:uppercase;letter-spacing:.5px">' + cat.category + '</div>';
    html += '<ul class="cl">';
    for (const item of cat.items) {
      const done = checkedItems.has(item.id);
      const tipData = ITEM_TIPS[item.id];
      const hasTip = tipData && (tipData.tips.length > 0 || tipData.links.length > 0);
      html += '<li id="li-' + item.id + '" class="' + (done ? 'done' : '') + '">' +
        // 主行：勾选区 + 名称 + 攻略按钮 + 徽章
        '<div style="display:flex;align-items:center;gap:8px;width:100%" onclick="toggleItem(&#39;' + item.id + '&#39;)">' +
        '<span style="font-size:16px;flex-shrink:0">' + (done ? '✅' : '◻️') + '</span>' +
        '<span class="item-name" style="font-size:13px;flex:1">' + item.name + '</span>' +
        '</div>' +
        (hasTip ? '<button class="tip-btn" onclick="toggleTip(&#39;' + item.id + '&#39;,event)" title="查看攻略">💡</button>' : '') +
        '<span class="badge ' + (done ? 'b-done' : item.required ? 'b-req' : 'b-opt') + '" onclick="toggleItem(&#39;' + item.id + '&#39;)" style="cursor:pointer">' +
        (done ? '✓完成' : item.required ? '必需' : '可选') + '</span>' +
        '</li>';
      // 攻略折叠面板
      if (hasTip) {
        html += '<div class="tip-panel" id="tip-' + item.id + '">';
        if (tipData.tips.length > 0) {
          html += '<ul>' + tipData.tips.map(t => '<li>' + t + '</li>').join('') + '</ul>';
        }
        if (tipData.links.length > 0) {
          html += '<div class="quick-links">' +
            tipData.links.map(l => '<a class="qlink" href="' + l.url + '" target="_blank">' + l.label + '</a>').join('') +
            '</div>';
        }
        html += '</div>';
      }
    }
    html += '</ul>';
  }
  document.getElementById('checklistBox').innerHTML = html;
}

function toggleTip(id, event) {
  event.stopPropagation();
  const panel = document.getElementById('tip-' + id);
  if (panel) panel.classList.toggle('open');
}

function toggleItem(id) {
  checkedItems.has(id) ? checkedItems.delete(id) : checkedItems.add(id);
  updateProgress();
  const li = document.getElementById('li-' + id);
  if (!li) return;
  const done = checkedItems.has(id);
  li.className = done ? 'done' : '';
  const icon = li.querySelector('span[style*="font-size:16px"]');
  const badge = li.querySelector('.badge');
  const item = allItems.find(i => i.id === id);
  if (icon) icon.textContent = done ? '✅' : '◻️';
  if (badge) {
    badge.textContent = done ? '✓完成' : (item?.required ? '必需' : '可选');
    badge.className = 'badge ' + (done ? 'b-done' : item?.required ? 'b-req' : 'b-opt');
  }
}

function updateProgress() {
  const required = allItems.filter(i => i.required);
  const done = required.filter(i => checkedItems.has(i.id)).length;
  const pct = required.length ? Math.round(done / required.length * 100) : 0;
  document.getElementById('progFill').style.width = pct + '%';
  document.getElementById('progLabel').textContent =
    '必需材料 ' + done + '/' + required.length + ' (' + pct + '%)';
}

// ── 邮件向导 ─────────────────────────────────────────
let emailConfigured = false;

function setEmailStatus(msg, color) {
  const el = document.getElementById('emailStatus');
  el.textContent = msg;
  el.style.color = color || '#94a3b8';
}

let sendCodeCooldownTimer = null;

// 页面加载时检查邮件服务状态
async function checkEmailStatus() {
  try {
    const data = await fetch('/api/email/status').then(r => r.json());
    if (data.bound) {
      showBoundState(data.recipient);
    }
  } catch(e) {}
}

// 发送验证码到用户输入的收件邮箱
async function sendVerificationCode() {
  const email = document.getElementById('recipientEmail').value.trim();
  if (!email) { setEmailStatus('请输入您的邮箱地址', '#f87171'); return; }
  if (!email.includes('@')) { setEmailStatus('邮箱格式不正确', '#f87171'); return; }
  setEmailStatus('正在发送验证码…', '#94a3b8');
  const btn = document.getElementById('btnSendCode');
  btn.disabled = true;
  try {
    const res = await fetch('/api/email/send-code', {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({email})
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('emailCodeRow').style.display = 'block';
      document.getElementById('verifyCodeInput').value = '';
      document.getElementById('verifyCodeInput').focus();
      setEmailStatus('✅ ' + data.message, '#4ade80');
      startSendCodeCooldown(60);
    } else {
      btn.disabled = false;
      if (data.waitSeconds) {
        setEmailStatus('⏳ ' + data.error, '#f59e0b');
        startSendCodeCooldown(data.waitSeconds);
      } else {
        setEmailStatus('❌ ' + (data.error || '发送失败'), '#f87171');
      }
    }
  } catch(e) {
    btn.disabled = false;
    setEmailStatus('❌ 网络错误', '#f87171');
  }
}

function startSendCodeCooldown(sec) {
  if (sendCodeCooldownTimer) clearInterval(sendCodeCooldownTimer);
  const btn = document.getElementById('btnSendCode');
  let left = sec;
  btn.disabled = true;
  const tick = () => {
    if (left <= 0) {
      btn.textContent = '发送验证码';
      btn.disabled = false;
      clearInterval(sendCodeCooldownTimer);
      sendCodeCooldownTimer = null;
      return;
    }
    btn.textContent = '重发 ' + left + 's';
    left--;
  };
  tick();
  sendCodeCooldownTimer = setInterval(tick, 1000);
}

// 校验验证码，绑定邮箱
async function submitVerificationCode() {
  const email = document.getElementById('recipientEmail').value.trim();
  const code = document.getElementById('verifyCodeInput').value.trim();
  if (!code) { setEmailStatus('请输入验证码', '#f87171'); return; }
  setEmailStatus('验证中…', '#94a3b8');
  try {
    const res = await fetch('/api/email/verify-code', {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({email, code})
    });
    const data = await res.json();
    if (data.ok) {
      showBoundState(email);
      setEmailStatus('✅ ' + data.message, '#4ade80');
      setTimeout(() => setEmailStatus('', ''), 5000);
    } else {
      setEmailStatus('❌ ' + data.error, '#f87171');
    }
  } catch(e) {
    setEmailStatus('❌ 网络错误', '#f87171');
  }
}

function showBoundState(email) {
  emailConfigured = true;
  document.getElementById('emailStep1').style.display = 'none';
  document.getElementById('emailStep2').style.display = 'block';
  document.getElementById('boundEmail').textContent = email;
  document.getElementById('emailReady').textContent = '✅ 已绑定';
  document.getElementById('emailReady').style.color = '#4ade80';
  if (sendCodeCooldownTimer) { clearInterval(sendCodeCooldownTimer); sendCodeCooldownTimer = null; }
  const btn = document.getElementById('btnSendCode');
  btn.disabled = false;
  btn.textContent = '发送验证码';
}

function resetEmail() {
  emailConfigured = false;
  document.getElementById('emailStep1').style.display = 'block';
  document.getElementById('emailStep2').style.display = 'none';
  document.getElementById('emailReady').textContent = '未绑定';
  document.getElementById('emailReady').style.color = '#64748b';
  document.getElementById('recipientEmail').value = '';
  document.getElementById('verifyCodeInput').value = '';
  document.getElementById('emailCodeRow').style.display = 'none';
  if (sendCodeCooldownTimer) { clearInterval(sendCodeCooldownTimer); sendCodeCooldownTimer = null; }
  const btn = document.getElementById('btnSendCode');
  btn.disabled = false;
  btn.textContent = '发送验证码';
  setEmailStatus('', '');
}

// 发送测试邮件（到已绑定的邮箱）
async function sendTestEmail() {
  setEmailStatus('发送中…', '#94a3b8');
  try {
    const res = await fetch('/api/email/test', {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({})
    });
    const data = await res.json();
    setEmailStatus((data.ok ? '✅ ' : '❌ ') + (data.message || data.error), data.ok ? '#4ade80' : '#f87171');
  } catch(e) {
    setEmailStatus('❌ 请求失败', '#f87171');
  }
}

// ── 监控控制 ─────────────────────────────────────────
async function startMonitor() {
  const centers = Array.from(selectedCenters);
  if (!centers.length) { alert('请至少选择一个监控中心'); return; }

  const real = document.getElementById('toggleReal').checked;
  await fetch('/api/monitor/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      centers,
      dateStart: document.getElementById('dateStart').value,
      dateEnd: document.getElementById('dateEnd').value,
      intervalSeconds: +document.getElementById('interval').value,
      mockMode: !real,
      tlsEmail: document.getElementById('tlsEmail').value,
      tlsPassword: document.getElementById('tlsPass').value,
      acceptPremium: document.getElementById('acceptPremium').checked,
      notifyEmail: '',
    }),
  });

  document.getElementById('btnStart').disabled = true;
  document.getElementById('btnStop').disabled = false;
  document.getElementById('dotEl').className = 'dot run';
  document.getElementById('statusTxt').textContent = '运行中';
  prevFound = 0;
  pollTimer = setInterval(pollStatus, 1000);
}

async function stopMonitor() {
  await fetch('/api/monitor/stop', { method: 'POST' });
  clearInterval(pollTimer);
  setStoppedUI();
}

function clearLogs() {
  document.getElementById('logBox').textContent = '';
}

function setStoppedUI() {
  document.getElementById('btnStart').disabled = false;
  document.getElementById('btnStop').disabled = true;
  document.getElementById('dotEl').className = 'dot stop';
  document.getElementById('statusTxt').textContent = '已停止';
}

// ── 轮询状态 ─────────────────────────────────────────
async function pollStatus() {
  try {
    const data = await fetch('/api/monitor/status').then(r => r.json());

    document.getElementById('sChecks').textContent = data.totalChecks;
    document.getElementById('sFound').textContent = data.found;
    document.getElementById('sBlocked').textContent = data.blocked;
    document.getElementById('sElapsed').textContent = fmtTime(data.elapsedSeconds);

    // 渲染日志（带颜色）
    const box = document.getElementById('logBox');
    box.innerHTML = data.logs.map(l =>
      '<span class="log-' + l.type + '">' + escHtml(l.msg) + '</span>'
    ).join('\\n');
    box.scrollTop = box.scrollHeight;

    // 发现新时段 → 弹卡片 + 声音 + 系统通知
    if (data.lastFoundSlots && data.lastFoundSlots.length > 0) {
      for (const slot of data.lastFoundSlots) {
        showFoundAlert(slot);
      }
    }

    if (!data.running) { clearInterval(pollTimer); setStoppedUI(); }
  } catch(e) {}
}

// ── 发现时段通知 ─────────────────────────────────────
function showFoundAlert(slot) {
  // 系统通知（浏览器后台也能收到）
  if (Notification.permission === 'granted') {
    const n = new Notification('🚨 发现可用预约时段！', {
      body: slot.center + ' | ' + slot.date + ' ' + slot.time + ' | ' + slot.type,
      icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🇫🇷</text></svg>',
    });
    n.onclick = () => window.open(slot.url, '_blank');
    setTimeout(() => n.close(), 15000);
  }

  // 页面内弹窗卡片（带直接预约按钮）
  const id = 'alert-' + Date.now();
  const el = document.createElement('div');
  el.className = 'alert-banner';
  el.id = id;
  el.innerHTML =
    '<button class="alert-close" onclick="document.getElementById(&#39;' + id + '&#39;).remove()">×</button>' +
    '<h3>🚨 发现可用预约时段！</h3>' +
    '<p>请在 <strong style="color:#4ade80">30 分钟</strong>内完成预约（超时释放）</p>' +
    '<div class="meta">' +
    '📍 中心: ' + slot.center + '\\n' +
    '📅 日期: ' + slot.date + '\\n' +
    '⏰ 时间: ' + slot.time + '\\n' +
    '💰 类型: ' + slot.type +
    '</div>' +
    '<a href="' + slot.url + '" target="_blank" style="display:block;background:#16a34a;color:#fff;padding:10px 16px;border-radius:8px;text-align:center;font-weight:600;margin-bottom:8px">🔗 立即打开预约页面</a>' +
    '<button onclick="document.getElementById(&#39;' + id + '&#39;).remove()" style="width:100%;background:#334155;border:none;color:#94a3b8;padding:8px;border-radius:6px;cursor:pointer;font-size:13px">稍后处理</button>';
  document.getElementById('alertContainer').appendChild(el);

  // 30 分钟后自动消失
  setTimeout(() => { el.remove(); }, 30 * 60 * 1000);
}


function fmtTime(s) {
  if (!s) return '—';
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s/60) + 'm ' + (s%60) + 's';
  return Math.floor(s/3600) + 'h ' + Math.floor((s%3600)/60) + 'm';
}

function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
</script>
</body>
</html>`;
}

// ============================================================
//  启动
// ============================================================
app.listen(PORT, () => {
  logger.info(`服务器已启动: http://localhost:${PORT}`);
  logger.info('打开浏览器访问上面的链接');
});
