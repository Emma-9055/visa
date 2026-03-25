/**
 * 快速测试脚本 — 验证爬虫模块是否正常工作
 *
 * 用法：npm run test:scraper
 * 默认使用 Mock 模式，可通过设置环境变量切换真实模式
 */

import dotenv from 'dotenv';
dotenv.config();

import { createTLSScraper, TLSContactScraperMock } from '../scrapers/tlscontact';
import { createLogger } from '../utils/logger';

const logger = createLogger('Test');

async function test() {
  logger.info('开始测试 TLScontact 爬虫模块\n');

  // 1. Mock 模式测试
  logger.info('--- Test 1: Mock 模式 ---');
  const mockScraper = new TLSContactScraperMock();
  await mockScraper.init();

  const loginOk = await mockScraper.login({ email: 'test@test.com', password: 'test' }, 'BJS');
  logger.info(`  登录结果: ${loginOk ? '成功' : '失败'}`);

  logger.info('  连续检查 10 次...');
  let found = 0;
  for (let i = 0; i < 10; i++) {
    const result = await mockScraper.checkAvailableSlots({
      centerCode: 'BJS',
      dateStart: '2026-05-01',
      dateEnd: '2026-06-30',
      acceptPremium: false,
    });
    if (result.availableSlots.length > 0) {
      found++;
      logger.info(`    第 ${i + 1} 次: 发现 ${result.availableSlots.length} 个时段!`);
      result.availableSlots.forEach(s =>
        logger.info(`      → ${s.date} ${s.time} (${s.type})`)
      );
    }
  }
  logger.info(`  Mock 结果: 10 次检查中发现 ${found} 次可用时段\n`);

  await mockScraper.close();

  // 2. 工厂函数测试
  logger.info('--- Test 2: 工厂函数 ---');
  process.env.MOCK_MODE = 'true';
  const scraper = createTLSScraper();
  const isMock = scraper instanceof TLSContactScraperMock;
  logger.info(`  MOCK_MODE=true → 创建的是 Mock: ${isMock}`);
  logger.info(`  测试通过: ${isMock ? '是' : '否'}\n`);

  // 3. 真实模式初始化测试（仅检查能否正常启动浏览器）
  if (process.env.TEST_REAL === 'true') {
    logger.info('--- Test 3: 真实模式浏览器启动 ---');
    process.env.MOCK_MODE = 'false';
    const realScraper = createTLSScraper();
    try {
      await realScraper.init();
      logger.info('  浏览器启动成功');
      await realScraper.close();
      logger.info('  浏览器关闭成功');
    } catch (err) {
      logger.error('  浏览器启动失败:', err);
    }
  } else {
    logger.info('--- Test 3: 跳过真实模式测试 ---');
    logger.info('  设置 TEST_REAL=true 环境变量可测试真实浏览器启动\n');
  }

  logger.info('全部测试完成');
}

test().catch(err => {
  logger.error('测试失败:', err);
  process.exit(1);
});
