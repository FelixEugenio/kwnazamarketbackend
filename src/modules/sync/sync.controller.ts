import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { pullSchema, pushSchema, resolverSchema, statusSchema } from "./sync.dto";
import type { SyncService } from "./sync.service";

export class SyncController {
  constructor(private readonly s: SyncService) {}

  push = async (req: Request, res: Response): Promise<void> => {
    const b = parse(pushSchema, req.body);
    res.json(await this.s.push(ctxDe(req), b.deviceId, b.operacoes));
  };

  pull = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.pull(ctxDe(req), parse(pullSchema, req.query)));
  };

  estado = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.estado(ctxDe(req), parse(statusSchema, req.query).deviceId));
  };

  conflitos = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.conflitos(ctxDe(req)));
  };

  resolver = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.resolver(ctxDe(req), paramId(req), parse(resolverSchema, req.body)));
  };
}
