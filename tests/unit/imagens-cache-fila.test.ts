import { describe, expect, it } from "vitest";
import { MemoryCache, SemCache } from "../../src/infrastructure/cache";
import { FilaEmailMemoria } from "../../src/infrastructure/emailQueue";
import { ImagensDesativadas } from "../../src/infrastructure/imageStorage";
import { detetarTipoImagem } from "../../src/middlewares/upload";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP")]);

describe("validação de imagens pelos primeiros bytes", () => {
  it("reconhece JPEG, PNG e WebP", () => {
    expect(detetarTipoImagem(JPG)).toBe("image/jpeg");
    expect(detetarTipoImagem(PNG)).toBe("image/png");
    expect(detetarTipoImagem(WEBP)).toBe("image/webp");
  });
  it("rejeita ficheiros que não são imagens (mesmo com extensão .jpg)", () => {
    expect(detetarTipoImagem(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(detetarTipoImagem(Buffer.from("GIF89a"))).toBeNull();
    expect(detetarTipoImagem(Buffer.alloc(0))).toBeNull();
    expect(detetarTipoImagem(Buffer.from("MZ\x90\x00"))).toBeNull();
  });
});

describe("armazenamento de imagens desativado", () => {
  it("recusa o envio com 503 em vez de devolver um URL inexistente", async () => {
    const s = new ImagensDesativadas();
    await expect(s.guardar(PNG, { empresaId: "emp1", produtoId: "prod1" })).rejects.toMatchObject({ status: 503 });
    await expect(s.remover("qualquer")).resolves.toBeUndefined();
  });
});

describe("cache com versões por empresa", () => {
  it("só calcula uma vez até ser invalidada", async () => {
    const c = new MemoryCache();
    let n = 0;
    const calc = async () => ++n;
    expect(await c.obterOuCalcular("e1", "catalogo", "k", 60, calc)).toBe(1);
    expect(await c.obterOuCalcular("e1", "catalogo", "k", 60, calc)).toBe(1);
    expect(c.hits).toBe(1);
    await c.invalidar("e1", "catalogo");
    expect(await c.obterOuCalcular("e1", "catalogo", "k", 60, calc)).toBe(2);
  });
  it("empresas diferentes nunca partilham valores", async () => {
    const c = new MemoryCache();
    expect(await c.obterOuCalcular("e1", "catalogo", "k", 60, async () => "A")).toBe("A");
    expect(await c.obterOuCalcular("e2", "catalogo", "k", 60, async () => "B")).toBe("B");
  });
  it("invalidar uma empresa não afeta outra", async () => {
    const c = new MemoryCache();
    await c.obterOuCalcular("e1", "catalogo", "k", 60, async () => 1);
    await c.obterOuCalcular("e2", "catalogo", "k", 60, async () => 1);
    await c.invalidar("e1", "catalogo");
    let recalculou = false;
    await c.obterOuCalcular("e2", "catalogo", "k", 60, async () => { recalculou = true; return 2; });
    expect(recalculou).toBe(false);
  });
  it("SemCache calcula sempre", async () => {
    const c = new SemCache();
    let n = 0;
    await c.obterOuCalcular("e", "n", "k", 1, async () => ++n);
    await c.obterOuCalcular("e", "n", "k", 1, async () => ++n);
    expect(n).toBe(2);
  });
});

describe("fila de emails em memória (dupla de teste)", () => {
  it("enfileira e consome por ordem", async () => {
    const f = new FilaEmailMemoria();
    const vistos: string[] = [];
    f.iniciarWorker(async (id) => { vistos.push(id); });
    await f.enfileirar([{ entregaId: "a", tentativa: 1 }, { entregaId: "b", tentativa: 1 }]);
    expect(await f.pendentes()).toBe(2);
    await f.consumirTudo();
    expect(vistos).toEqual(["a", "b"]);
  });
});
