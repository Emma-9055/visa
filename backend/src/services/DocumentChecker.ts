import db from '../database';
import {
  type DocumentCategory,
  type DocumentItem,
  type DocumentStatus,
  type EmploymentType,
  getDefaultDocumentChecklist,
} from '../../../shared/types';

export class DocumentChecker {
  /**
   * 为申请人初始化材料清单并写入数据库
   */
  static initChecklist(applicantId: number, employmentType: EmploymentType): DocumentCategory[] {
    const checklist = getDefaultDocumentChecklist(employmentType);

    const stmt = db.prepare(`
      INSERT OR IGNORE INTO document_items
        (applicant_id, doc_id, name, category, required, status)
      VALUES (?, ?, ?, ?, ?, 'not_started')
    `);

    const insertAll = db.transaction(() => {
      for (const category of checklist) {
        for (const item of category.items) {
          stmt.run(applicantId, item.id, item.name, category.category, item.required ? 1 : 0);
        }
      }
    });

    insertAll();
    return checklist;
  }

  /**
   * 更新某项材料的状态
   */
  static updateStatus(
    applicantId: number,
    docId: string,
    status: DocumentStatus,
    notes?: string,
    filePath?: string
  ) {
    const fields = ['status = ?', 'prepared_at = CURRENT_TIMESTAMP'];
    const values: any[] = [status];

    if (notes !== undefined) {
      fields.push('notes = ?');
      values.push(notes);
    }
    if (filePath !== undefined) {
      fields.push('file_path = ?');
      values.push(filePath);
    }

    values.push(applicantId, docId);

    db.prepare(`
      UPDATE document_items SET ${fields.join(', ')}
      WHERE applicant_id = ? AND doc_id = ?
    `).run(...values);
  }

  /**
   * 获取某申请人的全部材料状态
   */
  static getChecklist(applicantId: number): DocumentCategory[] {
    const rows = db.prepare(`
      SELECT doc_id, name, category, required, status, notes, file_path,
             prepared_at, expires_at
      FROM document_items
      WHERE applicant_id = ?
      ORDER BY category, required DESC
    `).all(applicantId) as any[];

    const categoryMap = new Map<string, DocumentItem[]>();
    for (const row of rows) {
      const items = categoryMap.get(row.category) || [];
      items.push({
        id: row.doc_id,
        name: row.name,
        nameEn: '',
        description: '',
        required: !!row.required,
        status: row.status,
        tips: [],
        filePath: row.file_path,
        notes: row.notes,
      });
      categoryMap.set(row.category, items);
    }

    const result: DocumentCategory[] = [];
    for (const [category, items] of categoryMap) {
      const allReady = items
        .filter(i => i.required)
        .every(i => i.status === 'ready');
      result.push({ category, items, allReady });
    }

    return result;
  }

  /**
   * 检查有时效要求的材料是否快过期或已过期
   */
  static checkExpiry(applicantId: number, submissionDate: string): ExpiryWarning[] {
    const warnings: ExpiryWarning[] = [];
    const submission = new Date(submissionDate);

    const rows = db.prepare(`
      SELECT doc_id, name, status, prepared_at
      FROM document_items
      WHERE applicant_id = ? AND status = 'ready'
    `).all(applicantId) as any[];

    for (const row of rows) {
      if (!row.prepared_at) continue;
      const prepared = new Date(row.prepared_at);

      let maxDays: number | null = null;
      if (['bank_statement', 'employment_cert'].includes(row.doc_id)) {
        maxDays = 30;
      }

      if (maxDays) {
        const expiryDate = new Date(prepared);
        expiryDate.setDate(expiryDate.getDate() + maxDays);
        const daysUntilExpiry = Math.floor(
          (expiryDate.getTime() - submission.getTime()) / (1000 * 60 * 60 * 24)
        );

        if (daysUntilExpiry < 0) {
          warnings.push({
            docId: row.doc_id,
            name: row.name,
            level: 'expired',
            message: `${row.name}已过期（有效期${maxDays}天），需重新准备`,
            expiryDate: expiryDate.toISOString().slice(0, 10),
          });

          this.updateStatus(applicantId, row.doc_id, 'expired');
        } else if (daysUntilExpiry <= 7) {
          warnings.push({
            docId: row.doc_id,
            name: row.name,
            level: 'warning',
            message: `${row.name}将在 ${daysUntilExpiry} 天后过期，请注意递签时间`,
            expiryDate: expiryDate.toISOString().slice(0, 10),
          });
        }
      }
    }

    return warnings;
  }

  /**
   * 获取整体完成进度
   */
  static getProgress(applicantId: number): DocumentProgress {
    const row = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) as ready,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN required = 1 THEN 1 ELSE 0 END) as total_required,
        SUM(CASE WHEN required = 1 AND status = 'ready' THEN 1 ELSE 0 END) as required_ready
      FROM document_items
      WHERE applicant_id = ?
    `).get(applicantId) as any;

    return {
      total: row.total,
      ready: row.ready,
      inProgress: row.in_progress,
      totalRequired: row.total_required,
      requiredReady: row.required_ready,
      percentage: row.total_required > 0
        ? Math.round((row.required_ready / row.total_required) * 100)
        : 0,
      allRequiredReady: row.required_ready === row.total_required,
    };
  }
}

export interface ExpiryWarning {
  docId: string;
  name: string;
  level: 'warning' | 'expired';
  message: string;
  expiryDate: string;
}

export interface DocumentProgress {
  total: number;
  ready: number;
  inProgress: number;
  totalRequired: number;
  requiredReady: number;
  percentage: number;
  allRequiredReady: boolean;
}
