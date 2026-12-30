import { z } from "zod";
import { paginacaoSchema } from "../../shared/pagination";

// DTOs do catálogo: o que ENTRA (schemas Zod + tipos) e o que SAI (interfaces de resposta).
// Os controllers validam com estes schemas; os services só recebem tipos já validados.

// ---------------------------------------------------------------- Blocos reutilizáveis
/** Valor monetário em texto com até 2 casas (aceita número no JSON e converte para texto). */
export const dinheiroSchema = z.union([z.string(), z.number()]).transform((v) => String(v)).pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Valor monetário inválido (use até 2 casas decimais)."));
export const quantidadeSchema = z.union([z.string(), z.number()]).transform((v) => String(v)).pipe(z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, "Quantidade inválida."));

// Em multipart/form-data tudo chega como texto: estes helpers convertem "true"/"false", "" e listas.
const booleano = z.preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean());
const uuidNulo = z.preprocess((v) => (v === "" || v === "null" ? null : v), z.string().uuid().nullable());
const codigoBarras = z.string().trim().regex(/^[0-9A-Za-z\-]{4,32}$/, "Código de barras inválido");
/** Aceita array JSON, texto JSON ('["123","456"]') ou texto separado por vírgulas ("123,456"). */
const listaBarras = z.preprocess((v) => {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!t) return [];
  if (t.startsWith("[")) {
    try {
      return JSON.parse(t);
    } catch {
      return v;
    }
  }
  return t.split(",").map((s) => s.trim()).filter(Boolean);
}, z.array(codigoBarras).max(10)); // o primeiro é o principal

// ---------------------------------------------------------------- Produtos
const produtoBase = z.object({
  codigo: z.string().trim().min(1).max(60),
  nome: z.string().trim().min(2).max(160),
  categoriaId: uuidNulo.optional(),
  marca: z.string().trim().max(80).optional(),
  unidade: z.string().trim().min(1).max(20).optional(),
  custo: dinheiroSchema,
  preco: dinheiroSchema,
  stockMinimo: quantidadeSchema.optional(),
  fornecedorId: uuidNulo.optional(),
  taxaId: z.string().uuid(),
  ativo: booleano.optional(),
  codigosBarras: listaBarras.optional(),
});

/** POST /products (JSON ou multipart com o campo de ficheiro "imagem"). */
export const criarProdutoSchema = produtoBase.extend({
  /** Gera um movimento ENTRADA ("stock inicial"). */
  stockInicial: quantidadeSchema.optional(),
});

/** PATCH /products/:id e sincronização offline: parcial, mas a versão conhecida é obrigatória (concorrência otimista). */
export const atualizarProdutoSchema = produtoBase.partial().extend({ versao: z.number().int().positive() });

export const listarProdutosSchema = paginacaoSchema.extend({
  pesquisa: z.string().trim().max(80).optional(),
  categoriaId: z.string().uuid().optional(),
  ativo: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  stockBaixo: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});

export const codigoBarrasParamSchema = z.string().min(4).max(32);

export type CriarProdutoDto = z.infer<typeof criarProdutoSchema>;
export type AtualizarProdutoDto = z.infer<typeof atualizarProdutoSchema>;
export type ListarProdutosDto = z.infer<typeof listarProdutosSchema>;

// ---------------------------------------------------------------- Categorias e taxas
export const categoriaSchema = z.object({ nome: z.string().trim().min(2).max(60), cor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#2f6b4f") });
export type CategoriaDto = z.infer<typeof categoriaSchema>;

export const taxaSchema = z.object({
  nome: z.string().trim().min(1).max(60),
  percentagem: z.union([z.string(), z.number()]).transform((v) => String(v)).pipe(z.string().regex(/^\d{1,3}(\.\d{1,2})?$/)),
  motivoIsencao: z.string().max(200).optional(),
});
export type TaxaDto = z.infer<typeof taxaSchema>;

// ---------------------------------------------------------------- Respostas
export interface ProdutoResposta {
  id: string;
  codigo: string;
  nome: string;
  barras: string;
  codigosBarras: string[];
  categoriaId: string | null;
  marca: string;
  unidade: string;
  /** Só presente para quem tem a permissão `produtos.editar`. */
  custo?: string;
  preco: string;
  stockLoja: string;
  stockReserva: string;
  stockMinimo: string;
  fornecedorId: string | null;
  taxaId: string;
  taxaPct: string;
  ativo: boolean;
  /** URL público da imagem (Cloudinary) ou null se o produto não tem imagem. */
  imagemUrl: string | null;
  versao: number;
  atualizadoEm: string;
}

export interface CategoriaResposta {
  id: string;
  nome: string;
  cor: string;
  atualizadoEm?: string;
}

export interface TaxaResposta {
  id: string;
  nome: string;
  percentagem: string;
  motivoIsencao: string | null;
}
