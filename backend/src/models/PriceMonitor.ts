import db from '../database';
import type { PriceMonitor } from '../../../shared/types';

export class PriceMonitorModel {
  static create(monitor: Omit<PriceMonitor, 'id' | 'createdAt' | 'lastChecked'>) {
    const stmt = db.prepare(`
      INSERT INTO price_monitors (origin, destination, depart_date, return_date, target_price, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      monitor.origin,
      monitor.destination,
      monitor.departDate,
      monitor.returnDate || null,
      monitor.targetPrice || null,
      monitor.isActive ? 1 : 0
    );

    return result.lastInsertRowid;
  }

  static findAll(): PriceMonitor[] {
    const stmt = db.prepare(`
      SELECT
        id,
        origin,
        destination,
        depart_date as departDate,
        return_date as returnDate,
        target_price as targetPrice,
        is_active as isActive,
        created_at as createdAt,
        last_checked as lastChecked
      FROM price_monitors
      ORDER BY created_at DESC
    `);

    return stmt.all() as PriceMonitor[];
  }

  static findActive(): PriceMonitor[] {
    const stmt = db.prepare(`
      SELECT
        id,
        origin,
        destination,
        depart_date as departDate,
        return_date as returnDate,
        target_price as targetPrice,
        is_active as isActive,
        created_at as createdAt,
        last_checked as lastChecked
      FROM price_monitors
      WHERE is_active = 1
      ORDER BY created_at DESC
    `);

    return stmt.all() as PriceMonitor[];
  }

  static findById(id: number): PriceMonitor | undefined {
    const stmt = db.prepare(`
      SELECT
        id,
        origin,
        destination,
        depart_date as departDate,
        return_date as returnDate,
        target_price as targetPrice,
        is_active as isActive,
        created_at as createdAt,
        last_checked as lastChecked
      FROM price_monitors
      WHERE id = ?
    `);

    return stmt.get(id) as PriceMonitor | undefined;
  }

  static updateLastChecked(id: number) {
    const stmt = db.prepare(`
      UPDATE price_monitors
      SET last_checked = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    return stmt.run(id);
  }

  static updateActive(id: number, isActive: boolean) {
    const stmt = db.prepare(`
      UPDATE price_monitors
      SET is_active = ?
      WHERE id = ?
    `);

    return stmt.run(isActive ? 1 : 0, id);
  }

  static delete(id: number) {
    const stmt = db.prepare('DELETE FROM price_monitors WHERE id = ?');
    return stmt.run(id);
  }
}
