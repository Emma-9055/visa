import db from '../database';
import type { FlightPrice } from '../../../shared/types';

export class FlightPriceModel {
  static create(price: Omit<FlightPrice, 'id' | 'scrapedAt'>) {
    const stmt = db.prepare(`
      INSERT INTO flight_prices (origin, destination, depart_date, airline, price, currency, duration, stops)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      price.origin,
      price.destination,
      price.departDate,
      price.airline,
      price.price,
      price.currency,
      price.duration,
      price.stops
    );

    return result.lastInsertRowid;
  }

  static findByRoute(origin: string, destination: string, departDate: string): FlightPrice[] {
    const stmt = db.prepare(`
      SELECT
        id,
        origin,
        destination,
        depart_date as departDate,
        airline,
        price,
        currency,
        duration,
        stops,
        scraped_at as scrapedAt
      FROM flight_prices
      WHERE origin = ? AND destination = ? AND depart_date = ?
      ORDER BY price ASC
    `);

    return stmt.all(origin, destination, departDate) as FlightPrice[];
  }

  static findLatestByRoute(origin: string, destination: string, departDate: string): FlightPrice | undefined {
    const stmt = db.prepare(`
      SELECT
        id,
        origin,
        destination,
        depart_date as departDate,
        airline,
        price,
        currency,
        duration,
        stops,
        scraped_at as scrapedAt
      FROM flight_prices
      WHERE origin = ? AND destination = ? AND depart_date = ?
      ORDER BY scraped_at DESC
      LIMIT 1
    `);

    return stmt.get(origin, destination, departDate) as FlightPrice | undefined;
  }

  static findPriceHistory(origin: string, destination: string, departDate: string, days: number = 7): FlightPrice[] {
    const stmt = db.prepare(`
      SELECT
        id,
        origin,
        destination,
        depart_date as departDate,
        airline,
        price,
        currency,
        duration,
        stops,
        scraped_at as scrapedAt
      FROM flight_prices
      WHERE origin = ? AND destination = ? AND depart_date = ?
        AND scraped_at >= datetime('now', '-' || ? || ' days')
      ORDER BY scraped_at DESC
    `);

    return stmt.all(origin, destination, departDate, days) as FlightPrice[];
  }

  static deleteOldRecords(daysToKeep: number = 30) {
    const stmt = db.prepare(`
      DELETE FROM flight_prices
      WHERE scraped_at < datetime('now', '-' || ? || ' days')
    `);

    return stmt.run(daysToKeep);
  }
}
