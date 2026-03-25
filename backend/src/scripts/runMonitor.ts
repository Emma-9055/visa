/**
 * 预约监控运行脚本
 *
 * 用法：
 *   npm run monitor          — 真实模式（连接 TLScontact）
 *   npm run monitor:mock     — Mock 模式（本地测试）
 *
 * 环境变量：
 *   TLS_EMAIL       — TLScontact 登录邮箱
 *   TLS_PASSWORD    — TLScontact 登录密码
 *   MOCK_MODE=true  — 开启 Mock 模式
 *   MONITOR_CENTERS — 监控中心代码，逗号分隔，如 "BJS,JNA"
 *   DATE_START      — 目标日期起始
 *   DATE_END        — 目标日期结束
 *   CHECK_INTERVAL  — 检查间隔（秒），默认 300
 *   NOTIFY_EMAIL    — 通知邮箱
 */

import dotenv from 'dotenv';
dotenv.config();

import { createTLSScraper, type TLSCheckOptions, type TLSCredentials } from '../scrapers/tlscontact';
import { createLogger } from '../utils/logger';

const logger = createLogger('Monitor');

const credentials: TLSCredentials = {
  email: process.env.TLS_EMAIL || '',
  password: process.env.TLS_PASSWORD || '',
};

const centers = (process.env.MONITOR_CENTERS || 'BJS').split(',').map(s => s.trim());
const dateStart = process.env.DATE_START || '2026-05-01';
const dateEnd = process.env.DATE_END || '2026-06-30';
const checkInterval = parseInt(process.env.CHECK_INTERVAL || '300', 10);
const isMock = process.env.MOCK_MODE === 'true';

async function main() {
  logger.info('='.repeat(60));
  logger.info('TLScontact 预约监控启动');
  logger.info(`模式: ${isMock ? 'MOCK（模拟）' : 'LIVE（真实）'}`);
  logger.info(`监控中心: ${centers.join(', ')}`);
  logger.info(`目标日期: ${dateStart} 至 ${dateEnd}`);
  logger.info(`检查间隔: ${checkInterval} 秒`);
  logger.info('='.repeat(60));

  if (!isMock && (!credentials.email || !credentials.password)) {
    logger.error('真实模式需要设置 TLS_EMAIL 和 TLS_PASSWORD 环境变量');
    logger.info('提示：可以先用 npm run monitor:mock 进行测试');
    process.exit(1);
  }

  const scraper = createTLSScraper();
  let totalChecks = 0;
  let totalFound = 0;
  const startTime = Date.now();

  // 登录
  for (const center of centers) {
    const ok = await scraper.login(credentials, center);
    if (!ok) {
      logger.error(`登录失败 (center: ${center})`);
      if (!isMock) {
        await scraper.close();
        process.exit(1);
      }
    }
  }

  logger.info('登录成功，开始监控...\n');

  // 优雅退出
  let running = true;
  process.on('SIGINT', async () => {
    logger.info('\n收到停止信号，正在关闭...');
    running = false;
    await scraper.close();
    printStats();
    process.exit(0);
  });

  // 主循环
  while (running) {
    for (const center of centers) {
      if (!running) break;

      const options: TLSCheckOptions = {
        centerCode: center,
        dateStart,
        dateEnd,
        acceptPremium: false,
      };

      const result = await scraper.checkAvailableSlots(options);
      totalChecks++;

      if (result.blocked) {
        logger.warn(`⛔ 被反爬虫限制，将等待 ${result.nextCheckIn} 秒后重试`);
        await sleep(result.nextCheckIn * 1000);
        continue;
      }

      if (result.error) {
        logger.warn(`检查出错 (${center}): ${result.error}`);
      }

      if (result.availableSlots.length > 0) {
        totalFound++;
        logger.info('');
        logger.info('🚨🚨🚨 发现可用预约时段！🚨🚨🚨');
        for (const slot of result.availableSlots) {
          logger.info(`  📍 中心: ${slot.center}`);
          logger.info(`  📅 日期: ${slot.date}`);
          logger.info(`  ⏰ 时间: ${slot.time}`);
          logger.info(`  💰 类型: ${slot.type === 'premium' ? '优选（+380元）' : '标准'}`);
          logger.info('');
        }
        logger.info('⚡ 请立即登录 TLScontact 确认预约！');
        logger.info(`   → ${getTLSUrl(center)}`);
        logger.info('');

        // TODO: 发送邮件/短信通知
        // await sendNotification(result.availableSlots);
      } else {
        const elapsed = formatDuration(Date.now() - startTime);
        process.stdout.write(
          `\r[${new Date().toLocaleTimeString()}] ` +
          `${center}: 无可用时段 | ` +
          `已检查 ${totalChecks} 次 | ` +
          `发现 ${totalFound} 次 | ` +
          `运行 ${elapsed}   `
        );
      }
    }

    // 加入随机抖动，避免固定间隔被识别
    const jitter = Math.floor(checkInterval * 0.1 * (Math.random() - 0.5));
    const actualInterval = (checkInterval + jitter) * 1000;
    await sleep(actualInterval);
  }

  function printStats() {
    const elapsed = formatDuration(Date.now() - startTime);
    logger.info('');
    logger.info('='.repeat(40));
    logger.info('📊 监控统计');
    logger.info(`  总检查次数: ${totalChecks}`);
    logger.info(`  发现时段次数: ${totalFound}`);
    logger.info(`  运行时长: ${elapsed}`);
    logger.info('='.repeat(40));
  }
}

function getTLSUrl(centerCode: string): string {
  return `https://visas-fr.tlscontact.com/visa/cn/cn${centerCode}/home`;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d}天`);
  if (h) parts.push(`${h}时`);
  if (m) parts.push(`${m}分`);
  return parts.join('') || '< 1分';
}

main().catch(err => {
  logger.error('Monitor crashed:', err);
  process.exit(1);
});
