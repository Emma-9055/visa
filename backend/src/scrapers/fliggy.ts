import puppeteer, { Browser, Page } from 'puppeteer';
import type { FlightPrice, FlightSearchParams } from '../../../shared/types';

export class FliggyScraperService {
  private browser: Browser | null = null;

  async init() {
    if (!this.browser) {
      this.browser = await puppeteer.launch({
        headless: 'new',
        args: ['--no-sandbox', '--disable-setuid-sandbox']
      });
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  async searchFlights(params: FlightSearchParams): Promise<FlightPrice[]> {
    await this.init();

    const page = await this.browser!.newPage();

    try {
      // Set user agent to avoid detection
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      );

      // Build Fliggy URL
      const url = this.buildFliggyUrl(params);
      console.log(`Scraping: ${url}`);

      await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });

      // Wait for flight results to load
      await page.waitForSelector('.flight-list', { timeout: 30000 }).catch(() => {
        console.log('Flight list not found, page might have different structure');
      });

      // Extract flight data
      const flights = await this.extractFlightData(page, params);

      return flights;
    } catch (error) {
      console.error('Error scraping Fliggy:', error);
      throw error;
    } finally {
      await page.close();
    }
  }

  private buildFliggyUrl(params: FlightSearchParams): string {
    const { origin, destination, departDate, returnDate } = params;

    // Fliggy flight search URL format
    // Example: https://s.taobao.com/search?q=机票+北京+上海&type=item
    // Note: This is a simplified version. Actual Fliggy URL structure may vary

    const baseUrl = 'https://www.fliggy.com/flight';
    const searchParams = new URLSearchParams({
      depCity: origin,
      arrCity: destination,
      depDate: departDate,
      ...(returnDate && { retDate: returnDate })
    });

    return `${baseUrl}?${searchParams.toString()}`;
  }

  private async extractFlightData(page: Page, params: FlightSearchParams): Promise<FlightPrice[]> {
    // This is a template - actual selectors need to be updated based on Fliggy's current HTML structure
    const flights = await page.evaluate((searchParams) => {
      const results: any[] = [];

      // Example selectors (need to be updated based on actual Fliggy structure)
      const flightElements = document.querySelectorAll('.flight-item');

      flightElements.forEach((element) => {
        try {
          const priceText = element.querySelector('.price')?.textContent?.trim() || '';
          const price = parseFloat(priceText.replace(/[^0-9.]/g, ''));

          const airline = element.querySelector('.airline-name')?.textContent?.trim() || '';
          const duration = element.querySelector('.duration')?.textContent?.trim() || '';
          const stopsText = element.querySelector('.stops')?.textContent?.trim() || '直飞';
          const stops = stopsText.includes('直飞') ? 0 : parseInt(stopsText) || 0;

          if (price && airline) {
            results.push({
              airline,
              price,
              duration,
              stops
            });
          }
        } catch (err) {
          console.error('Error parsing flight element:', err);
        }
      });

      return results;
    }, params);

    // Map to FlightPrice format
    return flights.map(flight => ({
      origin: params.origin,
      destination: params.destination,
      departDate: params.departDate,
      airline: flight.airline,
      price: flight.price,
      currency: 'CNY',
      duration: flight.duration,
      stops: flight.stops,
      scrapedAt: new Date()
    }));
  }

  // Alternative: Mock data for testing without actual scraping
  async searchFlightsMock(params: FlightSearchParams): Promise<FlightPrice[]> {
    console.log('Using mock data for:', params);

    // Simulate network delay
    await new Promise(resolve => setTimeout(resolve, 1000));

    const airlines = ['中国国际航空', '东方航空', '南方航空', '海南航空', '春秋航空'];
    const basePrice = 800 + Math.random() * 1000;

    return airlines.map((airline, index) => ({
      origin: params.origin,
      destination: params.destination,
      departDate: params.departDate,
      airline,
      price: Math.round(basePrice + (index * 100) + (Math.random() * 200)),
      currency: 'CNY',
      duration: `${Math.floor(2 + Math.random() * 3)}h ${Math.floor(Math.random() * 60)}m`,
      stops: Math.random() > 0.7 ? 1 : 0,
      scrapedAt: new Date()
    }));
  }
}

export const fliggyScraperService = new FliggyScraperService();
