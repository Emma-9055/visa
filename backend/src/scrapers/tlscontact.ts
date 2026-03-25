import type { Browser, Page } from 'puppeteer';
import type { AppointmentSlot, AppointmentCheckResult } from '../../../shared/types';
import { createLogger } from '../utils/logger';

const logger = createLogger('TLSScraper');

// TLScontact 法签中国站 URL 格式
const TLS_BASE_URL = 'https://visas-fr.tlscontact.com';
const TLS_LOGIN_URL = `${TLS_BASE_URL}/visa/cn/cnBJS/home`;
const TLS_APPOINTMENT_URL_TEMPLATE = `${TLS_BASE_URL}/visa/cn/{center}/appointment`;

export interface TLSCredentials {
  email: string;
  password: string;
}

export interface TLSCheckOptions {
  centerCode: string;
  dateStart: string;
  dateEnd: string;
  timeStart?: string;
  timeEnd?: string;
  acceptPremium: boolean;
}

/**
 * TLScontact 预约监控爬虫
 *
 * 技术方案分三层，逐层降级：
 *   Level 1: puppeteer-extra + stealth 插件（模拟真人浏览器）
 *   Level 2: 已登录 session 复用（减少登录频率）
 *   Level 3: 纯 Mock 模式（开发测试用）
 *
 * 反检测策略：
 *   - puppeteer-extra-plugin-stealth 隐藏自动化特征
 *   - 随机化 viewport / User-Agent / 语言设置
 *   - 模拟人类操作节奏（随机延迟、鼠标移动）
 *   - Session 复用减少登录频率
 *   - 自适应请求间隔（被限制时自动退避）
 */
export class TLSContactScraper {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private isLoggedIn = false;
  private lastLoginTime = 0;
  private consecutiveErrors = 0;
  private blocked = false;

  // Session 有效期（毫秒），超过后重新登录
  private readonly SESSION_TTL = 45 * 60 * 1000; // 45 分钟
  private readonly MAX_CONSECUTIVE_ERRORS = 5;

  async init(): Promise<void> {
    if (this.browser) return;

    // 动态 import puppeteer-extra（ESM 兼容）
    const puppeteerExtra = require('puppeteer-extra');
    const StealthPlugin = require('puppeteer-extra-plugin-stealth');

    puppeteerExtra.use(StealthPlugin());

    const viewport = this.randomViewport();

    this.browser = await puppeteerExtra.launch({
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        `--window-size=${viewport.width},${viewport.height}`,
        '--disable-extensions',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--lang=zh-CN,zh',
      ],
      defaultViewport: viewport,
    }) as Browser;

    logger.info('Browser launched with stealth mode');
  }

  async close(): Promise<void> {
    if (this.page) {
      await this.page.close().catch(() => {});
      this.page = null;
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
    this.isLoggedIn = false;
    logger.info('Browser closed');
  }

  /**
   * 登录 TLScontact
   * 使用 session 复用，避免频繁登录触发风控
   */
  async login(credentials: TLSCredentials, centerCode: string): Promise<boolean> {
    if (this.isLoggedIn && Date.now() - this.lastLoginTime < this.SESSION_TTL) {
      logger.info('Reusing existing session');
      return true;
    }

    await this.init();

    try {
      if (!this.page || this.page.isClosed()) {
        this.page = await this.browser!.newPage();
        await this.applyPageStealth(this.page);
      }

      const loginUrl = `${TLS_BASE_URL}/visa/cn/cn${centerCode}/home`;
      logger.info(`Navigating to login: ${loginUrl}`);

      await this.page.goto(loginUrl, {
        waitUntil: 'networkidle2',
        timeout: 60000,
      });

      // 等待页面完全加载（Cloudflare 可能有 5 秒盾）
      await this.humanDelay(3000, 6000);

      // 检查是否被 Cloudflare 拦截
      const pageContent = await this.page.content();
      if (this.isCloudflareBlocked(pageContent)) {
        logger.warn('Cloudflare challenge detected, waiting...');
        await this.humanDelay(8000, 15000);

        const afterWait = await this.page.content();
        if (this.isCloudflareBlocked(afterWait)) {
          logger.error('Cloudflare challenge not resolved');
          this.blocked = true;
          return false;
        }
      }

      // 等待登录表单出现
      const emailInput = await this.page.waitForSelector(
        'input[type="email"], input[name="email"], #email',
        { timeout: 15000 }
      ).catch(() => null);

      if (!emailInput) {
        // 可能已经登录了
        const isAlreadyLoggedIn = await this.checkIfLoggedIn();
        if (isAlreadyLoggedIn) {
          this.isLoggedIn = true;
          this.lastLoginTime = Date.now();
          logger.info('Already logged in');
          return true;
        }
        logger.error('Login form not found');
        return false;
      }

      // 模拟人类输入
      await this.humanType(emailInput, credentials.email);
      await this.humanDelay(500, 1500);

      const passwordInput = await this.page.$(
        'input[type="password"], input[name="password"], #password'
      );
      if (!passwordInput) {
        logger.error('Password field not found');
        return false;
      }

      await this.humanType(passwordInput, credentials.password);
      await this.humanDelay(800, 2000);

      // 点击登录按钮
      const submitButton = await this.page.$(
        'button[type="submit"], input[type="submit"], .login-btn, [data-testid="login-button"]'
      );
      if (submitButton) {
        await this.humanClick(submitButton);
      } else {
        await this.page.keyboard.press('Enter');
      }

      // 等待导航完成
      await this.page.waitForNavigation({
        waitUntil: 'networkidle2',
        timeout: 30000,
      }).catch(() => {});

      await this.humanDelay(2000, 4000);

      this.isLoggedIn = await this.checkIfLoggedIn();
      if (this.isLoggedIn) {
        this.lastLoginTime = Date.now();
        this.consecutiveErrors = 0;
        logger.info('Login successful');
      } else {
        logger.warn('Login may have failed');
      }

      return this.isLoggedIn;
    } catch (err) {
      logger.error('Login error:', err);
      return false;
    }
  }

  /**
   * 检查可用预约时段（核心方法）
   */
  async checkAvailableSlots(options: TLSCheckOptions): Promise<AppointmentCheckResult> {
    const result: AppointmentCheckResult = {
      timestamp: new Date(),
      centerCode: options.centerCode,
      availableSlots: [],
      nextCheckIn: 300,
      blocked: false,
    };

    if (this.blocked) {
      result.blocked = true;
      result.error = 'Currently blocked by anti-bot protection';
      result.nextCheckIn = 1800; // 被封后等 30 分钟
      return result;
    }

    if (!this.isLoggedIn || !this.page || this.page.isClosed()) {
      result.error = 'Not logged in';
      return result;
    }

    try {
      // 导航到预约页面
      const appointmentUrl = TLS_APPOINTMENT_URL_TEMPLATE.replace('{center}', `cn${options.centerCode}`);
      logger.info(`Checking appointments at: ${appointmentUrl}`);

      await this.page.goto(appointmentUrl, {
        waitUntil: 'networkidle2',
        timeout: 30000,
      });

      await this.humanDelay(2000, 4000);

      // 检查反爬虫拦截
      const content = await this.page.content();
      if (this.isCloudflareBlocked(content)) {
        logger.warn('Blocked during appointment check');
        result.blocked = true;
        result.nextCheckIn = 1800;
        this.blocked = true;
        // 计划自动恢复
        setTimeout(() => { this.blocked = false; }, 30 * 60 * 1000);
        return result;
      }

      // 提取可用时段
      const slots = await this.extractAppointmentSlots(options);
      result.availableSlots = slots;

      this.consecutiveErrors = 0;

      if (slots.length > 0) {
        logger.info(`Found ${slots.length} available slots!`);
      } else {
        logger.info('No available slots');
      }

      return result;
    } catch (err: any) {
      this.consecutiveErrors++;
      result.error = err.message;

      if (this.consecutiveErrors >= this.MAX_CONSECUTIVE_ERRORS) {
        logger.error(`${this.MAX_CONSECUTIVE_ERRORS} consecutive errors, backing off`);
        result.nextCheckIn = 900; // 连续失败后等 15 分钟
      }

      return result;
    }
  }

  /**
   * 从预约页面提取可用时段
   */
  private async extractAppointmentSlots(options: TLSCheckOptions): Promise<AppointmentSlot[]> {
    if (!this.page) return [];

    const slots: AppointmentSlot[] = [];

    try {
      // TLScontact 通常用日历组件展示可用日期
      // 可用日期通常有特定的 CSS 类名
      const availableDates = await this.page.evaluate(() => {
        const results: Array<{ date: string; times: string[]; type: string }> = [];

        // 策略1: 查找日历中可点击的日期
        const calendarCells = document.querySelectorAll(
          '.tls-calendar .available, ' +
          '.calendar-day:not(.disabled):not(.unavailable), ' +
          '[data-available="true"], ' +
          '.appointment-date.available, ' +
          '.day-cell.available'
        );

        calendarCells.forEach(cell => {
          const dateAttr = cell.getAttribute('data-date')
            || cell.getAttribute('data-value')
            || cell.textContent?.trim();
          if (dateAttr) {
            results.push({
              date: dateAttr,
              times: [],
              type: cell.classList.contains('premium') ? 'premium' : 'standard',
            });
          }
        });

        // 策略2: 查找时段列表
        const timeSlots = document.querySelectorAll(
          '.timeslot:not(.disabled), ' +
          '.time-slot.available, ' +
          '[data-slot-available="true"]'
        );

        timeSlots.forEach(slot => {
          const time = slot.getAttribute('data-time')
            || slot.textContent?.trim();
          const date = slot.closest('[data-date]')?.getAttribute('data-date');
          if (time && date) {
            const existing = results.find(r => r.date === date);
            if (existing) {
              existing.times.push(time);
            } else {
              results.push({ date, times: [time], type: 'standard' });
            }
          }
        });

        // 策略3: 检查页面文本中是否有"无可用时段"的提示
        const noSlotIndicators = [
          '无可用', 'no available', 'aucun créneau',
          'no appointment', 'pas de rendez-vous',
        ];
        const bodyText = document.body.innerText.toLowerCase();
        const hasNoSlots = noSlotIndicators.some(ind => bodyText.includes(ind));

        if (hasNoSlots && results.length === 0) {
          return [];
        }

        return results;
      });

      // 过滤符合条件的时段
      for (const dateInfo of availableDates) {
        const slotDate = dateInfo.date;

        // 日期范围过滤
        if (slotDate < options.dateStart || slotDate > options.dateEnd) continue;

        // 优选时段过滤
        if (dateInfo.type === 'premium' && !options.acceptPremium) continue;

        if (dateInfo.times.length > 0) {
          for (const time of dateInfo.times) {
            // 时间范围过滤
            if (options.timeStart && time < options.timeStart) continue;
            if (options.timeEnd && time > options.timeEnd) continue;

            slots.push({
              date: slotDate,
              time,
              center: options.centerCode,
              type: dateInfo.type as 'standard' | 'premium',
              available: true,
            });
          }
        } else {
          slots.push({
            date: slotDate,
            time: 'TBD',
            center: options.centerCode,
            type: dateInfo.type as 'standard' | 'premium',
            available: true,
          });
        }
      }
    } catch (err) {
      logger.error('Error extracting slots:', err);
    }

    return slots;
  }

  // ---- 反检测辅助方法 ----

  /**
   * 对 Page 应用额外的反检测措施
   */
  private async applyPageStealth(page: Page): Promise<void> {
    const ua = this.randomUserAgent();
    await page.setUserAgent(ua);

    await page.setExtraHTTPHeaders({
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    });

    // 覆写 navigator 属性
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
      Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh', 'en-US', 'en'] });
      Object.defineProperty(navigator, 'platform', { get: () => 'Win32' });

      // 隐藏 HeadlessChrome 特征
      const originalQuery = window.navigator.permissions.query;
      window.navigator.permissions.query = (parameters: any) =>
        parameters.name === 'notifications'
          ? Promise.resolve({ state: Notification.permission } as PermissionStatus)
          : originalQuery(parameters);

      // 隐藏 Chrome DevTools Protocol
      (window as any).chrome = { runtime: {} };
    });
  }

  /**
   * 检查是否被 Cloudflare 拦截
   */
  private isCloudflareBlocked(html: string): boolean {
    const indicators = [
      'cf-browser-verification',
      'cf_chl_opt',
      'challenge-platform',
      'Just a moment',
      'Checking your browser',
      'cf-turnstile',
      'ray ID',
    ];
    const lower = html.toLowerCase();
    return indicators.some(ind => lower.includes(ind.toLowerCase()));
  }

  /**
   * 检查是否已登录
   */
  private async checkIfLoggedIn(): Promise<boolean> {
    if (!this.page) return false;

    try {
      const loggedIn = await this.page.evaluate(() => {
        const logoutBtn = document.querySelector(
          '[data-testid="logout"], .logout, a[href*="logout"], button[class*="logout"]'
        );
        const dashboardEl = document.querySelector(
          '.dashboard, .my-applications, [data-testid="dashboard"]'
        );
        const loginForm = document.querySelector(
          'input[type="email"], form[action*="login"]'
        );
        return !!(logoutBtn || dashboardEl) && !loginForm;
      });
      return loggedIn;
    } catch {
      return false;
    }
  }

  // ---- 模拟人类行为 ----

  /**
   * 模拟人类打字速度（每个字符 50-150ms 随机间隔）
   */
  private async humanType(element: any, text: string): Promise<void> {
    await element.click();
    await this.humanDelay(200, 500);

    for (const char of text) {
      await element.type(char, { delay: 50 + Math.random() * 100 });
    }
  }

  /**
   * 模拟人类点击（先移动鼠标到元素附近）
   */
  private async humanClick(element: any): Promise<void> {
    if (!this.page) return;
    const box = await element.boundingBox();
    if (box) {
      const x = box.x + box.width * (0.3 + Math.random() * 0.4);
      const y = box.y + box.height * (0.3 + Math.random() * 0.4);
      await this.page.mouse.move(x, y, { steps: 5 + Math.floor(Math.random() * 10) });
      await this.humanDelay(100, 300);
    }
    await element.click();
  }

  /**
   * 随机延迟
   */
  private humanDelay(minMs: number, maxMs: number): Promise<void> {
    const delay = minMs + Math.random() * (maxMs - minMs);
    return new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * 随机视口大小（模拟不同设备）
   */
  private randomViewport() {
    const viewports = [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1536, height: 864 },
      { width: 1280, height: 720 },
    ];
    return viewports[Math.floor(Math.random() * viewports.length)];
  }

  /**
   * 随机 User-Agent
   */
  private randomUserAgent(): string {
    const uas = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ];
    return uas[Math.floor(Math.random() * uas.length)];
  }
}

// ========================================
// Mock 模式 — 用于本地开发测试
// ========================================

export class TLSContactScraperMock extends TLSContactScraper {
  private mockSlotProbability = 0.15; // 15% 概率发现时段

  async init(): Promise<void> {
    logger.info('[MOCK] Scraper initialized in mock mode');
  }

  async close(): Promise<void> {
    logger.info('[MOCK] Scraper closed');
  }

  async login(_credentials: TLSCredentials, centerCode: string): Promise<boolean> {
    logger.info(`[MOCK] Login to center ${centerCode}`);
    await new Promise(r => setTimeout(r, 1000 + Math.random() * 2000));
    return true;
  }

  async checkAvailableSlots(options: TLSCheckOptions): Promise<AppointmentCheckResult> {
    await new Promise(r => setTimeout(r, 500 + Math.random() * 1500));

    const found = Math.random() < this.mockSlotProbability;

    const result: AppointmentCheckResult = {
      timestamp: new Date(),
      centerCode: options.centerCode,
      availableSlots: [],
      nextCheckIn: 300,
      blocked: false,
    };

    if (found) {
      const startDate = new Date(options.dateStart);
      const endDate = new Date(options.dateEnd);
      const randomDate = new Date(
        startDate.getTime() + Math.random() * (endDate.getTime() - startDate.getTime())
      );
      const dateStr = randomDate.toISOString().slice(0, 10);

      const hours = 9 + Math.floor(Math.random() * 6);
      const minutes = Math.random() > 0.5 ? '00' : '30';
      const timeStr = `${hours.toString().padStart(2, '0')}:${minutes}`;

      result.availableSlots = [{
        date: dateStr,
        time: timeStr,
        center: options.centerCode,
        type: Math.random() > 0.7 ? 'premium' : 'standard',
        available: true,
      }];

      logger.info(`[MOCK] Found slot: ${dateStr} ${timeStr} at ${options.centerCode}`);
    } else {
      logger.info(`[MOCK] No slots available at ${options.centerCode}`);
    }

    return result;
  }
}

/**
 * 工厂函数：根据环境创建对应的爬虫实例
 */
export function createTLSScraper(): TLSContactScraper {
  if (process.env.MOCK_MODE === 'true' || process.env.NODE_ENV === 'test') {
    logger.info('Using MOCK scraper');
    return new TLSContactScraperMock();
  }
  return new TLSContactScraper();
}
