import db from '../database';
import type { Applicant } from '../../../shared/types';

export class ApplicantModel {
  static create(applicant: Omit<Applicant, 'id' | 'createdAt'>): number {
    const result = db.prepare(`
      INSERT INTO applicants
        (name, name_en, gender, birth_date, birth_place, nationality,
         passport_number, passport_issue_date, passport_expiry_date, passport_issue_place,
         id_number, phone, email, address,
         marital_status, employment_type, employer, job_title, monthly_salary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      applicant.name,
      applicant.nameEn,
      applicant.gender,
      applicant.birthDate,
      applicant.birthPlace,
      applicant.nationality,
      applicant.passportNumber,
      applicant.passportIssueDate,
      applicant.passportExpiryDate,
      applicant.passportIssuePlace,
      applicant.idNumber,
      applicant.phone,
      applicant.email,
      applicant.address,
      applicant.maritalStatus,
      applicant.employmentType,
      applicant.employer || null,
      applicant.jobTitle || null,
      applicant.monthlySalary || null,
    );

    return result.lastInsertRowid as number;
  }

  static findById(id: number): Applicant | undefined {
    const row = db.prepare(`
      SELECT
        id, name, name_en as nameEn, gender, birth_date as birthDate,
        birth_place as birthPlace, nationality,
        passport_number as passportNumber,
        passport_issue_date as passportIssueDate,
        passport_expiry_date as passportExpiryDate,
        passport_issue_place as passportIssuePlace,
        id_number as idNumber, phone, email, address,
        marital_status as maritalStatus,
        employment_type as employmentType,
        employer, job_title as jobTitle,
        monthly_salary as monthlySalary,
        created_at as createdAt
      FROM applicants WHERE id = ?
    `).get(id) as any;

    return row || undefined;
  }

  static findAll(): Applicant[] {
    return db.prepare(`
      SELECT
        id, name, name_en as nameEn, gender, birth_date as birthDate,
        birth_place as birthPlace, nationality,
        passport_number as passportNumber,
        passport_issue_date as passportIssueDate,
        passport_expiry_date as passportExpiryDate,
        passport_issue_place as passportIssuePlace,
        id_number as idNumber, phone, email, address,
        marital_status as maritalStatus,
        employment_type as employmentType,
        employer, job_title as jobTitle,
        monthly_salary as monthlySalary,
        created_at as createdAt
      FROM applicants ORDER BY created_at DESC
    `).all() as Applicant[];
  }

  static update(id: number, data: Partial<Applicant>) {
    const fieldMap: Record<string, string> = {
      name: 'name', nameEn: 'name_en', gender: 'gender',
      birthDate: 'birth_date', birthPlace: 'birth_place', nationality: 'nationality',
      passportNumber: 'passport_number', passportIssueDate: 'passport_issue_date',
      passportExpiryDate: 'passport_expiry_date', passportIssuePlace: 'passport_issue_place',
      idNumber: 'id_number', phone: 'phone', email: 'email', address: 'address',
      maritalStatus: 'marital_status', employmentType: 'employment_type',
      employer: 'employer', jobTitle: 'job_title', monthlySalary: 'monthly_salary',
    };

    const sets: string[] = [];
    const values: any[] = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if ((data as any)[key] !== undefined) {
        sets.push(`${col} = ?`);
        values.push((data as any)[key]);
      }
    }

    if (sets.length === 0) return;

    sets.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id);

    db.prepare(`UPDATE applicants SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  }

  static delete(id: number) {
    db.prepare('DELETE FROM applicants WHERE id = ?').run(id);
  }

  /**
   * 检查护照有效期是否满足申根要求
   * 需要在回程日期之后至少还有3个月有效期
   */
  static checkPassportValidity(applicant: Applicant, returnDate: string): PassportCheck {
    const expiry = new Date(applicant.passportExpiryDate);
    const returnDt = new Date(returnDate);
    const threeMonthsAfterReturn = new Date(returnDt);
    threeMonthsAfterReturn.setMonth(threeMonthsAfterReturn.getMonth() + 3);

    const daysRemaining = Math.floor(
      (expiry.getTime() - threeMonthsAfterReturn.getTime()) / (1000 * 60 * 60 * 24)
    );

    return {
      valid: daysRemaining >= 0,
      expiryDate: applicant.passportExpiryDate,
      daysAfterRequirement: daysRemaining,
      message: daysRemaining >= 0
        ? `护照有效期满足要求（回程后还有 ${daysRemaining + 90} 天）`
        : `护照有效期不足！需在回程日期后至少有3个月有效期，当前差 ${Math.abs(daysRemaining)} 天`,
    };
  }
}

export interface PassportCheck {
  valid: boolean;
  expiryDate: string;
  daysAfterRequirement: number;
  message: string;
}
