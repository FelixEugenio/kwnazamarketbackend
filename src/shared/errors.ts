// Compatibilidade: o código existente usa `erros.xxx(...)` e `AppError`. Ambos passam a apoiar-se nas
// exceções tipadas de `src/exceptions`. Em código novo prefira lançar a classe diretamente
// (ex.: `throw new NotFoundException("Produto não encontrado.")`).
import {
  AppException,
  BadRequestException,
  BusinessRuleException,
  ConflictException,
  ForbiddenException,
  InternalException,
  NotFoundException,
  TooManyRequestsException,
  UnauthorizedException,
} from "../exceptions";

export { AppException as AppError };

export const erros = {
  pedidoInvalido: (msg: string, details?: unknown) => new BadRequestException(msg, details),
  naoAutenticado: (msg?: string) => new UnauthorizedException(msg),
  proibido: (msg?: string) => new ForbiddenException(msg),
  naoEncontrado: (msg?: string) => new NotFoundException(msg),
  conflito: (msg: string, details?: unknown) => new ConflictException(msg, details),
  regraNegocio: (msg: string, details?: unknown) => new BusinessRuleException(msg, details),
  demasiadosPedidos: (msg?: string) => new TooManyRequestsException(msg),
  interno: (msg?: string) => new InternalException(msg),
};
