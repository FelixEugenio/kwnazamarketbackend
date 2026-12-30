import { AppException } from "./app.exception";

// Uma classe por tipo de falha. O nome diz o que correu mal; o código HTTP e o código estável vêm daqui.

/** 400 — pedido mal formado ou dados inválidos. */
export class BadRequestException extends AppException {
  constructor(message: string, details?: unknown) {
    super(400, "PEDIDO_INVALIDO", message, details);
  }
}

/** 400 — falhou a validação Zod; `details` lista campo a campo o que está errado. */
export class ValidationException extends BadRequestException {
  constructor(public readonly campos: { campo: string; mensagem: string }[]) {
    super("Dados inválidos.", campos);
  }
}

/** 401 — sem sessão válida. */
export class UnauthorizedException extends AppException {
  constructor(message = "Autenticação necessária.") {
    super(401, "NAO_AUTENTICADO", message);
  }
}

/** 403 — autenticado, mas sem permissão para a operação. */
export class ForbiddenException extends AppException {
  constructor(message = "Não tem permissão para esta operação.") {
    super(403, "PROIBIDO", message);
  }
}

/** 404 — o recurso não existe (ou não pertence à empresa do utilizador). */
export class NotFoundException extends AppException {
  constructor(message = "Recurso não encontrado.") {
    super(404, "NAO_ENCONTRADO", message);
  }
}

/** 409 — conflito com o estado atual (duplicado, versão desatualizada, já processado). */
export class ConflictException extends AppException {
  constructor(message: string, details?: unknown, code = "CONFLITO") {
    super(409, code, message, details);
  }
}

/** 413 — ficheiro ou corpo demasiado grande. */
export class PayloadTooLargeException extends AppException {
  constructor(message = "Ficheiro demasiado grande.", details?: unknown) {
    super(413, "FICHEIRO_GRANDE", message, details);
  }
}

/** 415 — tipo de ficheiro não suportado. */
export class UnsupportedMediaTypeException extends AppException {
  constructor(message = "Tipo de ficheiro não suportado.", details?: unknown) {
    super(415, "TIPO_NAO_SUPORTADO", message, details);
  }
}

/** 422 — pedido válido mas que viola uma regra de negócio (ex.: stock insuficiente). */
export class BusinessRuleException extends AppException {
  constructor(message: string, details?: unknown) {
    super(422, "REGRA_NEGOCIO", message, details);
  }
}

/** 429 — demasiados pedidos. */
export class TooManyRequestsException extends AppException {
  constructor(message = "Demasiados pedidos. Tente novamente mais tarde.") {
    super(429, "LIMITE_PEDIDOS", message);
  }
}

/** 500 — falha interna que o servidor quer assumir explicitamente (configuração em falta, etc.). */
export class InternalException extends AppException {
  constructor(message = "Erro interno do servidor.", options?: { cause?: unknown }) {
    super(500, "ERRO_INTERNO", message, undefined, options);
  }
}

/** 502 — um serviço externo (Cloudinary, fornecedor de email/SMS…) falhou ou respondeu mal. */
export class ExternalServiceException extends AppException {
  constructor(servico: string, message = "O serviço externo não respondeu corretamente.", options?: { cause?: unknown }) {
    super(502, "SERVICO_EXTERNO", message, { servico }, options);
  }
}

/** 503 — dependência indisponível (base de dados, Redis obrigatório…). */
export class ServiceUnavailableException extends AppException {
  constructor(message = "Serviço temporariamente indisponível.") {
    super(503, "INDISPONIVEL", message);
  }
}
