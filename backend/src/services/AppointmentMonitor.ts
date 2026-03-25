import db from '../database';
import type {
  AppointmentMonitor as AppointmentMonitorType,
  AppointmentSlot,
  AppointmentCheckResult,
  AppointmentStatus,
  TLSCenter,
  TLS_CENTERS_CHINA,
} from '../../../shared/types';

export class AppointmentMonitorService {
  /**
   * 创建预约监控任务
   */
  static create(monitor: Omit<AppointmentMonitorType, 'id' | 'createdAt'>): number {
    const result = db.prepare(`
      INSERT INTO appointment_monitors
        (applicant_id, center_code, preferred_date_start, preferred_date_end,
         preferred_time_start, preferred_time_end, accept_premium,
         check_interval_seconds, status, notify_email, notify_phone)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'searching', ?, ?)
    `).run(
      monitor.applicantId,
      monitor.centerCode,
      monitor.preferredDateStart,
      monitor.preferredDateEnd,
      monitor.preferredTimeStart || null,
      monitor.preferredTimeEnd || null,
      monitor.acceptPremium ? 1 : 0,
      monitor.checkIntervalSeconds,
      monitor.notifyEmail || null,
      monitor.notifyPhone || null,
    );

    return result.lastInsertRowid as number;
  }

  /**
   * 获取所有活跃的监控任务
   */
  static getActive(): AppointmentMonitorType[] {
    const rows = db.prepare(`
      SELECT * FROM appointment_monitors
      WHERE status = 'searching'
      ORDER BY created_at ASC
    `).all() as any[];

    return rows.map(this.mapRow);
  }

  /**
   * 根据 ID 查询监控任务
   */
  static findById(id: number): AppointmentMonitorType | undefined {
    const row = db.prepare(`
      SELECT * FROM appointment_monitors WHERE id = ?
    `).get(id) as any;

    return row ? this.mapRow(row) : undefined;
  }

  /**
   * 获取某申请人的所有监控任务
   */
  static findByApplicant(applicantId: number): AppointmentMonitorType[] {
    const rows = db.prepare(`
      SELECT * FROM appointment_monitors
      WHERE applicant_id = ?
      ORDER BY created_at DESC
    `).all(applicantId) as any[];

    return rows.map(this.mapRow);
  }

  /**
   * 记录一次检查结果
   */
  static logCheck(
    monitorId: number,
    centerCode: string,
    result: AppointmentCheckResult
  ) {
    db.prepare(`
      INSERT INTO appointment_check_logs
        (monitor_id, center_code, available_slots_json, blocked, error)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      monitorId,
      centerCode,
      JSON.stringify(result.availableSlots),
      result.blocked ? 1 : 0,
      result.error || null,
    );

    db.prepare(`
      UPDATE appointment_monitors
      SET last_checked = CURRENT_TIMESTAMP,
          total_checks = total_checks + 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(monitorId);
  }

  /**
   * 更新状态为已发现可用时段
   */
  static markFound(monitorId: number, slots: AppointmentSlot[]) {
    db.prepare(`
      UPDATE appointment_monitors
      SET status = 'found',
          found_slots_json = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(slots), monitorId);
  }

  /**
   * 更新状态为已预约
   */
  static markBooked(monitorId: number, slot: AppointmentSlot) {
    db.prepare(`
      UPDATE appointment_monitors
      SET status = 'booked',
          booked_slot_json = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(slot), monitorId);
  }

  /**
   * 更新监控状态
   */
  static updateStatus(monitorId: number, status: AppointmentStatus) {
    db.prepare(`
      UPDATE appointment_monitors
      SET status = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(status, monitorId);
  }

  /**
   * 取消监控
   */
  static cancel(monitorId: number) {
    this.updateStatus(monitorId, 'cancelled');
  }

  /**
   * 获取监控统计信息
   */
  static getStats(monitorId: number): MonitorStats {
    const monitor = this.findById(monitorId);
    if (!monitor) throw new Error(`Monitor ${monitorId} not found`);

    const logCount = db.prepare(`
      SELECT
        COUNT(*) as total_checks,
        SUM(CASE WHEN json_array_length(available_slots_json) > 0 THEN 1 ELSE 0 END) as found_count,
        SUM(CASE WHEN blocked = 1 THEN 1 ELSE 0 END) as blocked_count,
        MIN(checked_at) as first_check,
        MAX(checked_at) as last_check
      FROM appointment_check_logs
      WHERE monitor_id = ?
    `).get(monitorId) as any;

    const runningMs = logCount.first_check
      ? Date.now() - new Date(logCount.first_check).getTime()
      : 0;

    return {
      monitorId,
      status: monitor.status,
      centerCode: monitor.centerCode,
      totalChecks: logCount.total_checks || 0,
      slotsFoundCount: logCount.found_count || 0,
      blockedCount: logCount.blocked_count || 0,
      runningForMs: runningMs,
      runningForHuman: formatDuration(runningMs),
      lastChecked: logCount.last_check,
    };
  }

  /**
   * 获取最近的检查日志
   */
  static getRecentLogs(monitorId: number, limit = 20) {
    return db.prepare(`
      SELECT center_code, available_slots_json, blocked, error, checked_at
      FROM appointment_check_logs
      WHERE monitor_id = ?
      ORDER BY checked_at DESC
      LIMIT ?
    `).all(monitorId, limit);
  }

  private static mapRow(row: any): AppointmentMonitorType {
    return {
      id: row.id,
      applicantId: row.applicant_id,
      centerCode: row.center_code,
      preferredDateStart: row.preferred_date_start,
      preferredDateEnd: row.preferred_date_end,
      preferredTimeStart: row.preferred_time_start,
      preferredTimeEnd: row.preferred_time_end,
      acceptPremium: !!row.accept_premium,
      checkIntervalSeconds: row.check_interval_seconds,
      status: row.status,
      foundSlots: row.found_slots_json ? JSON.parse(row.found_slots_json) : undefined,
      bookedSlot: row.booked_slot_json ? JSON.parse(row.booked_slot_json) : undefined,
      notifyEmail: row.notify_email,
      notifyPhone: row.notify_phone,
      lastChecked: row.last_checked ? new Date(row.last_checked) : undefined,
      createdAt: row.created_at ? new Date(row.created_at) : undefined,
    };
  }
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}天`);
  if (hours > 0) parts.push(`${hours}小时`);
  if (minutes > 0) parts.push(`${minutes}分钟`);
  return parts.join(' ') || '刚刚开始';
}

export interface MonitorStats {
  monitorId: number;
  status: AppointmentStatus;
  centerCode: string;
  totalChecks: number;
  slotsFoundCount: number;
  blockedCount: number;
  runningForMs: number;
  runningForHuman: string;
  lastChecked: string | null;
}
