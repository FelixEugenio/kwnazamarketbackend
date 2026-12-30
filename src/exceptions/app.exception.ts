// Exceção base da aplicação. Todas as falhas ESPERADAS (validação, permissões, regras de negócio…)
// são lançadas como subclasses desta; o error handler central converte-as em respostas JSON consistentes.
// Qualquer outro erro (bug, base de dados em baixo) é tratado como 500 genérico, sem expor detalhes.
export class AppException extends Error {
  constructor(
    /** Código HTTP da resposta. */
    public readonly status: number,
    /** Código estável para o cliente tratar (não muda com a mensagem). */
    public readonly code: string,
    message: string,
    /** Informação adicional segura de mostrar ao cliente (ex.: campos inválidos). */
    public readonly details?: unknown,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}
