import db from '../database';
import type {
  ApplicationProcess,
  ApplicationPhase,
  PhaseStatus,
  TimelineEvent,
} from '../../../shared/types';
import { getDefaultPhases } from '../../../shared/types';

export class ApplicationModel {
  static create(applicantId: number): number {
    const phases = getDefaultPhases();
    phases[0].status = 'in_progress';
    phases[0].startedAt = new Date();

    const initialTimeline: TimelineEvent[] = [{
      date: new Date().toISOString().slice(0, 10),
      phase: 'planning',
      event: '申请流程已创建',
      type: 'info',
    }];

    const result = db.prepare(`
      INSERT INTO application_processes
        (applicant_id, current_phase, phases_json, timeline_json)
      VALUES (?, 'planning', ?, ?)
    `).run(
      applicantId,
      JSON.stringify(phases),
      JSON.stringify(initialTimeline),
    );

    return result.lastInsertRowid as number;
  }

  static findByApplicant(applicantId: number): ApplicationProcess | undefined {
    const row = db.prepare(`
      SELECT * FROM application_processes
      WHERE applicant_id = ?
      ORDER BY created_at DESC LIMIT 1
    `).get(applicantId) as any;

    return row ? this.mapRow(row) : undefined;
  }

  static findById(id: number): ApplicationProcess | undefined {
    const row = db.prepare(`
      SELECT * FROM application_processes WHERE id = ?
    `).get(id) as any;

    return row ? this.mapRow(row) : undefined;
  }

  /**
   * 推进到下一阶段
   */
  static advancePhase(processId: number, nextPhase: ApplicationPhase, eventDetails?: string) {
    const process = this.findById(processId);
    if (!process) throw new Error(`Process ${processId} not found`);

    const phases = process.phases;
    const timeline = process.timeline;

    const currentIdx = phases.findIndex(p => p.phase === process.currentPhase);
    if (currentIdx >= 0) {
      phases[currentIdx].status = 'completed';
      phases[currentIdx].completedAt = new Date();
    }

    const nextIdx = phases.findIndex(p => p.phase === nextPhase);
    if (nextIdx >= 0) {
      phases[nextIdx].status = 'in_progress';
      phases[nextIdx].startedAt = new Date();
    }

    timeline.push({
      date: new Date().toISOString().slice(0, 10),
      phase: nextPhase,
      event: eventDetails || `进入阶段：${phases[nextIdx]?.label || nextPhase}`,
      type: 'success',
    });

    db.prepare(`
      UPDATE application_processes
      SET current_phase = ?,
          phases_json = ?,
          timeline_json = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextPhase, JSON.stringify(phases), JSON.stringify(timeline), processId);
  }

  /**
   * 添加时间线事件
   */
  static addEvent(processId: number, event: TimelineEvent) {
    const process = this.findById(processId);
    if (!process) throw new Error(`Process ${processId} not found`);

    const timeline = process.timeline;
    timeline.push(event);

    db.prepare(`
      UPDATE application_processes
      SET timeline_json = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(timeline), processId);
  }

  /**
   * 添加阻塞项
   */
  static addBlocker(processId: number, phase: ApplicationPhase, blocker: string) {
    const process = this.findById(processId);
    if (!process) throw new Error(`Process ${processId} not found`);

    const phases = process.phases;
    const idx = phases.findIndex(p => p.phase === phase);
    if (idx >= 0) {
      if (!phases[idx].blockers) phases[idx].blockers = [];
      phases[idx].blockers!.push(blocker);
    }

    db.prepare(`
      UPDATE application_processes
      SET phases_json = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(JSON.stringify(phases), processId);
  }

  /**
   * 获取流程概览（用于展示）
   */
  static getSummary(processId: number): ProcessSummary {
    const process = this.findById(processId);
    if (!process) throw new Error(`Process ${processId} not found`);

    const completed = process.phases.filter(p => p.status === 'completed').length;
    const total = process.phases.length;

    return {
      currentPhase: process.currentPhase,
      currentLabel: process.phases.find(p => p.phase === process.currentPhase)?.label || '',
      completedPhases: completed,
      totalPhases: total,
      percentage: Math.round((completed / total) * 100),
      phases: process.phases,
      recentEvents: process.timeline.slice(-5).reverse(),
      blockers: process.phases
        .flatMap(p => (p.blockers || []).map(b => ({ phase: p.label, blocker: b }))),
    };
  }

  private static mapRow(row: any): ApplicationProcess {
    return {
      id: row.id,
      applicantId: row.applicant_id,
      currentPhase: row.current_phase,
      phases: JSON.parse(row.phases_json),
      timeline: JSON.parse(row.timeline_json),
      documents: [],
      notes: row.notes,
      createdAt: row.created_at ? new Date(row.created_at) : undefined,
      updatedAt: row.updated_at ? new Date(row.updated_at) : undefined,
    };
  }
}

export interface ProcessSummary {
  currentPhase: ApplicationPhase;
  currentLabel: string;
  completedPhases: number;
  totalPhases: number;
  percentage: number;
  phases: PhaseStatus[];
  recentEvents: TimelineEvent[];
  blockers: Array<{ phase: string; blocker: string }>;
}
