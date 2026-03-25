import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dbPath = process.env.DATABASE_PATH || './database/travel.db';
const dbDir = path.dirname(dbPath);

if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(dbPath);

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS applicants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_en TEXT NOT NULL,
      gender TEXT NOT NULL CHECK(gender IN ('male', 'female')),
      birth_date TEXT NOT NULL,
      birth_place TEXT,
      nationality TEXT DEFAULT 'CHINESE',
      passport_number TEXT NOT NULL,
      passport_issue_date TEXT NOT NULL,
      passport_expiry_date TEXT NOT NULL,
      passport_issue_place TEXT,
      id_number TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      marital_status TEXT DEFAULT 'single',
      employment_type TEXT NOT NULL,
      employer TEXT,
      job_title TEXT,
      monthly_salary REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS trip_itineraries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      applicant_id INTEGER NOT NULL,
      depart_date TEXT NOT NULL,
      return_date TEXT NOT NULL,
      total_days INTEGER NOT NULL,
      entry_country TEXT DEFAULT 'France',
      itinerary_json TEXT,
      accommodation_json TEXT,
      flights_json TEXT,
      budget_json TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (applicant_id) REFERENCES applicants(id) ON DELETE CASCADE
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS document_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      applicant_id INTEGER NOT NULL,
      doc_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      required INTEGER DEFAULT 1,
      status TEXT DEFAULT 'not_started'
        CHECK(status IN ('not_started', 'in_progress', 'ready', 'expired', 'rejected')),
      file_path TEXT,
      notes TEXT,
      prepared_at DATETIME,
      expires_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (applicant_id) REFERENCES applicants(id) ON DELETE CASCADE,
      UNIQUE(applicant_id, doc_id)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS application_forms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      applicant_id INTEGER NOT NULL,
      form_data_json TEXT NOT NULL,
      status TEXT DEFAULT 'draft' CHECK(status IN ('draft', 'completed', 'submitted')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (applicant_id) REFERENCES applicants(id) ON DELETE CASCADE
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS appointment_monitors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      applicant_id INTEGER NOT NULL,
      center_code TEXT NOT NULL,
      preferred_date_start TEXT NOT NULL,
      preferred_date_end TEXT NOT NULL,
      preferred_time_start TEXT,
      preferred_time_end TEXT,
      accept_premium INTEGER DEFAULT 0,
      check_interval_seconds INTEGER DEFAULT 300,
      status TEXT DEFAULT 'searching'
        CHECK(status IN ('searching', 'found', 'booked', 'confirmed', 'completed', 'missed', 'cancelled')),
      found_slots_json TEXT,
      booked_slot_json TEXT,
      notify_email TEXT,
      notify_phone TEXT,
      total_checks INTEGER DEFAULT 0,
      last_checked DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (applicant_id) REFERENCES applicants(id) ON DELETE CASCADE
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS application_processes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      applicant_id INTEGER NOT NULL,
      current_phase TEXT DEFAULT 'planning',
      phases_json TEXT NOT NULL,
      timeline_json TEXT DEFAULT '[]',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (applicant_id) REFERENCES applicants(id) ON DELETE CASCADE
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS appointment_check_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monitor_id INTEGER NOT NULL,
      center_code TEXT NOT NULL,
      available_slots_json TEXT DEFAULT '[]',
      blocked INTEGER DEFAULT 0,
      error TEXT,
      checked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (monitor_id) REFERENCES appointment_monitors(id) ON DELETE CASCADE
    )
  `);

  db.exec(`CREATE INDEX IF NOT EXISTS idx_applicants_passport ON applicants(passport_number)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_documents_applicant ON document_items(applicant_id, status)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointment_monitors(status)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_appointments_center ON appointment_monitors(center_code, status)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_check_logs_monitor ON appointment_check_logs(monitor_id, checked_at)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_processes_applicant ON application_processes(applicant_id)`);

  console.log('Database initialized successfully');
}

export default db;
