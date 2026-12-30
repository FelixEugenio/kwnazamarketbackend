import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { listarClientesSchema, parteSchema } from "./parties.dto";
import type { PartiesService } from "./parties.service";

export class CustomersController {
  constructor(private readonly s: PartiesService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listarClientes(ctxDe(req), parse(listarClientesSchema, req.query)));
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.guardarCliente(ctxDe(req), null, parse(parteSchema, req.body)));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.guardarCliente(ctxDe(req), paramId(req), parse(parteSchema, req.body)));
  };
}

export class SuppliersController {
  constructor(private readonly s: PartiesService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listarFornecedores(ctxDe(req)));
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.guardarFornecedor(ctxDe(req), null, parse(parteSchema, req.body)));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.guardarFornecedor(ctxDe(req), paramId(req), parse(parteSchema, req.body)));
  };
}
