import db from '../database';
import type { Visa } from '../../../shared/types';

export class VisaModel {
  static create(visa: Omit<Visa, 'id' | 'createdAt'>) {
    const stmt = db.prepare(`
      INSERT INTO visas (country, type, issue_date, expiry_date, entries_used, max_entries, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      visa.country,
      visa.type,
      visa.issueDate,
      visa.expiryDate,
      visa.entriesUsed,
      visa.maxEntries.toString(),
      visa.notes || null
    );

    return result.lastInsertRowid;
  }

  static findAll(): Visa[] {
    const stmt = db.prepare(`
      SELECT
        id,
        country,
        type,
        issue_date as issueDate,
        expiry_date as expiryDate,
        entries_used as entriesUsed,
        max_entries as maxEntries,
        notes,
        created_at as createdAt
      FROM visas
      ORDER BY expiry_date ASC
    `);

    const rows = stmt.all() as any[];
    return rows.map(row => ({
      ...row,
      maxEntries: row.maxEntries === 'unlimited' ? 'unlimited' : parseInt(row.maxEntries)
    }));
  }

  static findById(id: number): Visa | undefined {
    const stmt = db.prepare(`
      SELECT
        id,
        country,
        type,
        issue_date as issueDate,
        expiry_date as expiryDate,
        entries_used as entriesUsed,
        max_entries as maxEntries,
        notes,
        created_at as createdAt
      FROM visas
      WHERE id = ?
    `);

    const row = stmt.get(id) as any;
    if (!row) return undefined;

    return {
      ...row,
      maxEntries: row.maxEntries === 'unlimited' ? 'unlimited' : parseInt(row.maxEntries)
    };
  }

  static update(id: number, visa: Partial<Visa>) {
    const fields: string[] = [];
    const values: any[] = [];

    if (visa.country !== undefined) {
      fields.push('country = ?');
      values.push(visa.country);
    }
    if (visa.type !== undefined) {
      fields.push('type = ?');
      values.push(visa.type);
    }
    if (visa.issueDate !== undefined) {
      fields.push('issue_date = ?');
      values.push(visa.issueDate);
    }
    if (visa.expiryDate !== undefined) {
      fields.push('expiry_date = ?');
      values.push(visa.expiryDate);
    }
    if (visa.entriesUsed !== undefined) {
      fields.push('entries_used = ?');
      values.push(visa.entriesUsed);
    }
    if (visa.maxEntries !== undefined) {
      fields.push('max_entries = ?');
      values.push(visa.maxEntries.toString());
    }
    if (visa.notes !== undefined) {
      fields.push('notes = ?');
      values.push(visa.notes);
    }

    fields.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id);

    const stmt = db.prepare(`
      UPDATE visas
      SET ${fields.join(', ')}
      WHERE id = ?
    `);

    return stmt.run(...values);
  }

  static delete(id: number) {
    const stmt = db.prepare('DELETE FROM visas WHERE id = ?');
    return stmt.run(id);
  }
}
