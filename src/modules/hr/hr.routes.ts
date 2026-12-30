import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import type { HrAttendanceService } from "./hr.attendance.service";
import { HrController } from "./hr.controller";
import type { HrService } from "./hr.service";
import type { PayrollService } from "./payroll.service";

/**
 * Permissões: `rh.ver` (consultar; sem salários), `rh.gerir` (lançamentos e aprovações), `rh.salarios` (dados salariais, parâmetros, folha e recibos).
 * O administrador tem todas.
 */
export function hrRoutes(db: PrismaClient, rh: HrService, pres: HrAttendanceService, folha: PayrollService): Router {
  const r = Router();
  const c = new HrController(rh, pres, folha);
  const ver = exigirPermissao("rh.ver");
  const gerir = exigirPermissao("rh.gerir");
  const sal = exigirPermissao("rh.salarios");
  r.use(autenticar(db));

  r.get("/dashboard", ver, asyncHandler(c.painel));
  r.get("/holidays", ver, asyncHandler(c.feriados));
  r.get("/absence-reasons", ver, asyncHandler(c.motivosFalta));
  r.get("/settings", ver, asyncHandler(c.parametros));
  r.put("/settings", sal, asyncHandler(c.atualizarParametros));

  r.get("/employees", ver, asyncHandler(c.listarFuncionarios));
  r.post("/employees", gerir, asyncHandler(c.criarFuncionario));
  r.get("/employees/:id", ver, asyncHandler(c.detalheFuncionario));
  r.patch("/employees/:id", gerir, asyncHandler(c.atualizarFuncionario));
  r.post("/employees/:id/terminate", gerir, asyncHandler(c.cessarFuncionario));
  r.post("/employees/:id/reactivate", gerir, asyncHandler(c.reativarFuncionario));
  r.get("/employees/:id/leave-balance", ver, asyncHandler(c.saldoFerias));

  r.get("/leaves", ver, asyncHandler(c.listarFerias));
  r.post("/leaves", gerir, asyncHandler(c.marcarFerias));
  r.post("/leaves/:id/approve", gerir, asyncHandler(c.aprovarFerias));
  r.post("/leaves/:id/reject", gerir, asyncHandler(c.rejeitarFerias));
  r.post("/leaves/:id/cancel", gerir, asyncHandler(c.cancelarFerias));

  r.get("/absences", ver, asyncHandler(c.listarFaltas));
  r.post("/absences", gerir, asyncHandler(c.registarFalta));
  r.delete("/absences/:id", gerir, asyncHandler(c.apagarFalta));

  r.get("/days-off", ver, asyncHandler(c.listarFolgas));
  r.post("/days-off", gerir, asyncHandler(c.registarFolga));
  r.delete("/days-off/:id", gerir, asyncHandler(c.apagarFolga));

  r.get("/overtime", ver, asyncHandler(c.listarHorasExtra));
  r.post("/overtime", gerir, asyncHandler(c.registarHoraExtra));
  r.delete("/overtime/:id", gerir, asyncHandler(c.apagarHoraExtra));

  // Ajustes e folha envolvem dinheiro de cada trabalhador: exigem rh.salarios.
  r.get("/adjustments", sal, asyncHandler(c.listarAjustes));
  r.post("/adjustments", sal, asyncHandler(c.registarAjuste));
  r.delete("/adjustments/:id", sal, asyncHandler(c.apagarAjuste));

  r.get("/payroll", sal, asyncHandler(c.listarFolhas));
  r.post("/payroll", sal, asyncHandler(c.criarFolha));
  r.get("/payroll/:id", sal, asyncHandler(c.detalheFolha));
  r.get("/payroll/:id/summary", sal, asyncHandler(c.resumoFolha));
  r.post("/payroll/:id/recalculate", sal, asyncHandler(c.recalcularFolha));
  r.post("/payroll/:id/close", sal, asyncHandler(c.fecharFolha));
  r.post("/payroll/:id/pay", sal, asyncHandler(c.pagarFolha));
  r.delete("/payroll/:id", sal, asyncHandler(c.apagarFolha));

  r.get("/payslips", sal, asyncHandler(c.listarRecibos));
  r.get("/payslips/:id", sal, asyncHandler(c.recibo));
  return r;
}
