import type { Prisma, Employee, HrAbsence, HrAdjustment, HrDayOff, HrLeave, HrOvertime, HrSettings, PayrollRun, Payslip } from "@prisma/client";

export type FuncionarioModelo = Employee;
export type FeriasModelo = HrLeave;
export type FaltaModelo = HrAbsence;
export type FolgaModelo = HrDayOff;
export type HoraExtraModelo = HrOvertime;
export type AjusteModelo = HrAdjustment;
export type FolhaModelo = PayrollRun;
export type ReciboModelo = Payslip;
export type ParametrosRhModelo = HrSettings;

export type NovoFuncionarioModelo = Prisma.EmployeeUncheckedCreateInput;
export type AlteracaoFuncionarioModelo = Prisma.EmployeeUncheckedUpdateInput;

export interface NovaFeriasModelo {
  companyId: string;
  employeeId: string;
  year: number;
  startDate: Date;
  endDate: Date;
  workingDays: number;
  notes: string;
  requestedBy: string;
}

export interface NovaFaltaModelo {
  companyId: string;
  employeeId: string;
  startDate: Date;
  endDate: Date;
  days: number;
  reasonCode: string;
  justified: boolean;
  paid: boolean;
  notes: string;
  documentRef: string;
  createdBy: string;
}

export interface NovaFolgaModelo {
  companyId: string;
  employeeId: string;
  date: Date;
  kind: string;
  notes: string;
  createdBy: string;
}

export interface NovaHoraExtraModelo {
  companyId: string;
  employeeId: string;
  date: Date;
  hours: string;
  kind: string;
  notes: string;
  createdBy: string;
}

export interface NovoAjusteModelo {
  companyId: string;
  employeeId: string;
  year: number;
  month: number;
  type: "PROVENTO" | "DESCONTO";
  description: string;
  amount: string;
  taxable: boolean;
  createdBy: string;
}

export interface NovoReciboModelo {
  companyId: string;
  runId: string;
  employeeId: string;
  year: number;
  month: number;
  gross: string;
  inssWorker: string;
  inssEmployer: string;
  irt: string;
  deductions: string;
  net: string;
  employerCost: string;
  snapshot: unknown;
}

export interface TotaisFolhaModelo {
  employees: number;
  totalGross: string;
  totalInssWorker: string;
  totalInssEmployer: string;
  totalIrt: string;
  totalNet: string;
  totalEmployerCost: string;
}
