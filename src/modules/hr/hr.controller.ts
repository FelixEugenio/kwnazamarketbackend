import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import type { HrAttendanceService } from "./hr.attendance.service";
import {
  atualizarFuncionarioSchema, atualizarParametrosSchema, cessarFuncionarioSchema, criarFolhaSchema, criarFuncionarioSchema, decidirFeriasSchema, feriadosSchema,
  listarAjustesSchema, listarFeriasSchema, listarFolhasSchema, listarFuncionariosSchema, listarPeriodoSchema, listarRecibosSchema, marcarFeriasSchema, registarAjusteSchema,
  registarFaltaSchema, registarFolgaSchema, registarHoraExtraSchema, saldoFeriasSchema,
} from "./hr.dto";
import type { HrService } from "./hr.service";
import type { PayrollService } from "./payroll.service";

const anoAtual = () => new Date().getUTCFullYear();

export class HrController {
  constructor(private readonly rh: HrService, private readonly pres: HrAttendanceService, private readonly folha: PayrollService) {}

  // Parâmetros, painel, catálogos
  parametros = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.obterParametros(ctxDe(req).companyId));
  atualizarParametros = async (req: Request, res: Response): Promise<void> => {
    const d = parse(atualizarParametrosSchema, req.body);
    res.json(await this.rh.atualizarParametros(ctxDe(req), d));
  };
  painel = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.painel(ctxDe(req)));
  feriados = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.feriados(ctxDe(req).companyId, parse(feriadosSchema, req.query).ano));
  motivosFalta = async (_req: Request, res: Response): Promise<void> => void res.json(this.rh.motivosFalta());

  // Funcionários
  listarFuncionarios = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.listar(ctxDe(req), parse(listarFuncionariosSchema, req.query)));
  criarFuncionario = async (req: Request, res: Response): Promise<void> => void res.status(201).json(await this.rh.criar(ctxDe(req), parse(criarFuncionarioSchema, req.body)));
  detalheFuncionario = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.detalhe(ctxDe(req), paramId(req)));
  atualizarFuncionario = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.atualizar(ctxDe(req), paramId(req), parse(atualizarFuncionarioSchema, req.body)));
  cessarFuncionario = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.cessar(ctxDe(req), paramId(req), parse(cessarFuncionarioSchema, req.body)));
  reativarFuncionario = async (req: Request, res: Response): Promise<void> => void res.json(await this.rh.reativar(ctxDe(req), paramId(req)));
  saldoFerias = async (req: Request, res: Response): Promise<void> => {
    const { ano } = parse(saldoFeriasSchema, req.query);
    res.json(await this.rh.saldoFerias(ctxDe(req), paramId(req), ano ?? anoAtual()));
  };

  // Férias
  listarFerias = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.listarFerias(ctxDe(req), parse(listarFeriasSchema, req.query)));
  marcarFerias = async (req: Request, res: Response): Promise<void> => void res.status(201).json(await this.pres.marcarFerias(ctxDe(req), parse(marcarFeriasSchema, req.body)));
  aprovarFerias = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.aprovarFerias(ctxDe(req), paramId(req), parse(decidirFeriasSchema, req.body ?? {}).nota));
  rejeitarFerias = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.rejeitarFerias(ctxDe(req), paramId(req), parse(decidirFeriasSchema, req.body ?? {}).nota));
  cancelarFerias = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.cancelarFerias(ctxDe(req), paramId(req), parse(decidirFeriasSchema, req.body ?? {}).nota));

  // Faltas
  listarFaltas = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.listarFaltas(ctxDe(req), parse(listarPeriodoSchema, req.query)));
  registarFalta = async (req: Request, res: Response): Promise<void> => void res.status(201).json(await this.pres.registarFalta(ctxDe(req), parse(registarFaltaSchema, req.body)));
  apagarFalta = async (req: Request, res: Response): Promise<void> => { await this.pres.apagarFalta(ctxDe(req), paramId(req)); res.status(204).end(); };

  // Folgas
  listarFolgas = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.listarFolgas(ctxDe(req), parse(listarPeriodoSchema, req.query)));
  registarFolga = async (req: Request, res: Response): Promise<void> => void res.status(201).json(await this.pres.registarFolga(ctxDe(req), parse(registarFolgaSchema, req.body)));
  apagarFolga = async (req: Request, res: Response): Promise<void> => { await this.pres.apagarFolga(ctxDe(req), paramId(req)); res.status(204).end(); };

  // Horas extra
  listarHorasExtra = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.listarHorasExtra(ctxDe(req), parse(listarPeriodoSchema, req.query)));
  registarHoraExtra = async (req: Request, res: Response): Promise<void> => void res.status(201).json(await this.pres.registarHoraExtra(ctxDe(req), parse(registarHoraExtraSchema, req.body)));
  apagarHoraExtra = async (req: Request, res: Response): Promise<void> => { await this.pres.apagarHoraExtra(ctxDe(req), paramId(req)); res.status(204).end(); };

  // Ajustes
  listarAjustes = async (req: Request, res: Response): Promise<void> => void res.json(await this.pres.listarAjustes(ctxDe(req), parse(listarAjustesSchema, req.query)));
  registarAjuste = async (req: Request, res: Response): Promise<void> => void res.status(201).json(await this.pres.registarAjuste(ctxDe(req), parse(registarAjusteSchema, req.body)));
  apagarAjuste = async (req: Request, res: Response): Promise<void> => { await this.pres.apagarAjuste(ctxDe(req), paramId(req)); res.status(204).end(); };

  // Folha e recibos
  listarFolhas = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.listar(ctxDe(req), parse(listarFolhasSchema, req.query)));
  criarFolha = async (req: Request, res: Response): Promise<void> => {
    const d = parse(criarFolhaSchema, req.body);
    res.status(201).json(await this.folha.criar(ctxDe(req), d.ano, d.mes));
  };
  detalheFolha = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.detalhe(ctxDe(req), paramId(req)));
  recalcularFolha = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.recalcular(ctxDe(req), paramId(req)));
  fecharFolha = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.fechar(ctxDe(req), paramId(req)));
  pagarFolha = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.pagar(ctxDe(req), paramId(req)));
  apagarFolha = async (req: Request, res: Response): Promise<void> => { await this.folha.apagar(ctxDe(req), paramId(req)); res.status(204).end(); };
  resumoFolha = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.resumo(ctxDe(req), paramId(req)));
  listarRecibos = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.listarRecibos(ctxDe(req), parse(listarRecibosSchema, req.query)));
  recibo = async (req: Request, res: Response): Promise<void> => void res.json(await this.folha.recibo(ctxDe(req), paramId(req)));
}

