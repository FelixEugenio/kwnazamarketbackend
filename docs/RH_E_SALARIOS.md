# Módulo de Recursos Humanos e Salários

> **Aviso importante.** Este módulo calcula salários, mas **não é software certificado** para processamento salarial e as regras abaixo
> **não foram validadas por um contabilista**. Os valores que não encontrámos confirmados em texto legal oficial estão **configuráveis**
> e marcados **«a validar»** na API (`GET /api/v1/hr/settings`) e no ecrã de Parâmetros de RH, com um aviso visível até alguém os confirmar.
> Antes de pagar salários com base nestes recibos, valide-os com um contabilista, a AGT, o INSS e a Inspeção Geral do Trabalho.
> Nada aqui foi executado contra a legislação em vigor por um profissional: verifique sempre as fontes.

## O que o módulo faz
- Cadastro de funcionários (BI, NIF, nº INSS, contrato, salário, subsídios, IBAN, cessação).
- Férias: saldo anual, pedido/marcação, aprovação, rejeição, cancelamento, subsídio de férias.
- Faltas: catálogo de motivos (justificadas/injustificadas), com dias úteis calculados e indicação se o dia é pago.
- Folgas e horas extra (dia útil vs. descanso/feriado). Prémios e descontos pontuais por mês (adiantamentos, comissões).
- Folha salarial mensal: **rascunho → recalcular → fechar (numera os recibos) → pago**. Recibo de vencimento imprimível com cópia dos parâmetros usados.
- Resumo mensal de INSS e IRT para apoiar as declarações oficiais.
- Permissões: `rh.ver` (consultar, sem salários), `rh.gerir` (lançamentos e aprovações), `rh.salarios` (salários, parâmetros, folha, recibos).
- Auditoria de todas as operações. Depois de fechada a folha, os lançamentos desse mês ficam bloqueados.

## Como se calcula o recibo
1. Salário base (proporcional no mês de admissão/cessação, convenção 30 dias).
2. Subsídios de alimentação e transporte: a parte até ao limite mensal configurável (por omissão 30 000 Kz) é isenta de IRT e INSS; o excesso é tributável.
3. Trabalho suplementar: valor da hora = salário × 12 ÷ (52 × horas semanais); majorações configuráveis.
4. Subsídio de férias (50% do salário base, uma vez por ano com a primeira marcação aprovada, no mês em que começa) e subsídio de Natal (50%, pago no mês configurado, por omissão Dezembro, proporcional aos meses trabalhados).
5. Faltas não pagas: salário ÷ divisor (30) × dias; reduzem a base tributável.
6. **INSS trabalhador 3%** e **empresa 8%** sobre a base tributável.
7. **IRT**: matéria coletável = base tributável − INSS do trabalhador; imposto = parcela fixa + (matéria − «excesso de») × taxa, pela tabela abaixo.
8. Descontos livres (adiantamentos) saem do líquido mas não alteram a base do imposto.

### Tabela do IRT (Grupo A, trabalho dependente) — Lei n.º 14/25, de 30 de Dezembro (OGE 2026)
| Matéria coletável (Kz) | Parcela fixa | Taxa | Excesso de |
|---|---|---|---|
| até 150 000 | 0 | isento | – |
| 150 001 – 200 000 | 12 500 | 16% | 150 000 |
| 200 001 – 300 000 | 31 250 | 18% | 200 000 |
| 300 001 – 500 000 | 49 250 | 19% | 300 000 |
| 500 001 – 1 000 000 | 87 250 | 20% | 500 000 |
| 1 000 001 – 1 500 000 | 187 250 | 21% | 1 000 000 |
| 1 500 001 – 2 000 000 | 292 250 | 22% | 1 500 000 |
| 2 000 001 – 2 500 000 | 402 250 | 23% | 2 000 000 |
| 2 500 001 – 5 000 000 | 517 250 | 24% | 2 500 000 |
| 5 000 001 – 10 000 000 | 1 117 250 | 24,5% | 5 000 000 |
| acima de 10 000 000 | 2 342 250 | 25% | 10 000 000 |

Nota: na tabela publicada, a parcela fixa do 3.º escalão (31 250) não coincide com o imposto no limite do 2.º (150 000→200 000 dá 20 500).
Implementámos a tabela **tal como foi publicada**; confirme-a com a AGT. A tabela é editável em `PUT /hr/settings`.

## Regras da Lei Geral do Trabalho (Lei n.º 12/23, de 27 de Dezembro)
| Tema | Valor usado | Estado |
|---|---|---|
| Subsídio de Natal | ≥ 50% do salário base, até final de Dezembro (art. 238.º) | confirmado (Ministério do Trabalho) |
| Subsídio de férias | ≥ 50% do salário base, antes das férias (art. 238.º) | confirmado (Ministério do Trabalho) |
| INSS trabalhador / empresa | 3% / 8% (Decreto Presidencial 227/18) | confirmado; **há notícias de aumento (5%/10%) não confirmadas** |
| IRT 2026 | tabela acima | confirmado (texto da Lei 14/25) |

## O que está «a validar»
Todos estes valores são configuráveis em Parâmetros de RH e vêm marcados como não confirmados:
- Percentagens de trabalho suplementar (50% / 75% / 100% em descanso e feriado) e limite anual da 1.ª faixa (30 h). A Lei 7/15 revogada usava 50% e 75%.
- Subsídio de noite (não implementado).
- Divisor diário (30) e horas semanais (44).
- Dias de férias (22 úteis; 2 por mês no primeiro ano) e regra de fracionamento (máx. 2 períodos, um ≥ 15 dias úteis, aviso e não bloqueio).
- Quais as faltas justificadas que são pagas, e os limites de dias por motivo (catálogo em `GET /hr/absence-reasons`).
- Isenção de IRT/INSS nos subsídios de alimentação e transporte (30 000 Kz). A Lei 14/25, art. 41.º, n.º 2, suspende a eficácia do art. 9.º, n.º 2 do Código do IRT.
- Composição exata da base do INSS e proporcionalidade do subsídio de Natal para admissões a meio do ano.
- Lista de feriados nacionais (11) e regras de ponte/transferência (não aplicadas).

## Fora do âmbito (por agora)
Acerto de contas na cessação (férias e Natal proporcionais, indemnização), licenças de maternidade/paternidade e baixa por doença com subsídio do INSS,
ficheiros de submissão ao INSS/AGT, mapa de pessoal, avaliações de desempenho, ligação ao pagamento bancário (ficheiro de transferências).
O recibo e o resumo são documentos internos de apoio.

## Fontes consultadas
- Lei n.º 14/25, de 30 de Dezembro (OGE 2026), texto na base angolex.
- Lei n.º 12/23, de 27 de Dezembro (LGT): texto parcial obtido; art. 238.º confirmado pelo Ministério da Administração Pública, Trabalho e Segurança Social.
- Decreto Presidencial n.º 227/18 (INSS), via fontes secundárias.
