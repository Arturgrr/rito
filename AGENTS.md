# Rito: guia de desenvolvimento

Sistema para escritório de advocacia. Usuária real: advogada solo em Minas Gerais (TJMG, TRT3, TRF6), que
usa o Rito pela tela e pelo ChatGPT, conectado por MCP. **Um prazo errado ou uma publicação perdida causa dano real.**
Na dúvida entre conveniência e segurança do prazo, vence o prazo.

## Onde fica cada coisa

| Pasta                                             | Conteúdo                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `apps/server`                                     | Fastify, OpenAPI/Scalar, MCP, filas. Monta os módulos em `src/modules.ts`           |
| `apps/web`                                        | TanStack Start. Só fala com a API, por `@rito/api-client`                           |
| `apps/landing`                                    | Site público do escritório, estático e opcional. Não fala com a API nem guarda dado |
| `modules/*`                                       | Backend. Um módulo por assunto, um schema do PostgreSQL por módulo                  |
| `packages/contracts`                              | Interfaces, DTOs e eventos entre módulos. A única coisa que um módulo sabe do outro |
| `packages/module-kit`                             | Contexto, erros, eventos, rotas, disjuntor, datas civis, ajuda de teste             |
| `packages/db`                                     | Transação por escritório (RLS), caixa de saída, migração, banco de teste            |
| `deploy`                                          | `docker-compose.prod.yml`, o que o Coolify sobe a cada push na `main`               |
| `packages/{auth,env,mailer,ui,api-client,config}` | Better Auth, `.env` com Zod, Resend, shadcn, cliente gerado, tsconfig               |

## Regras dos módulos

1. Um módulo **nunca** importa outro, nem lê o schema de outro. `pnpm check:boundaries` reprova.
2. Precisa de resposta agora: receba o contrato (`ClientsApi`, por exemplo) em `deps`. Precisa avisar que algo
   aconteceu: publique um evento de `@rito/contracts`. Quem assina usa `db.runOnce`.
3. Falha de um módulo ou serviço externo não derruba os outros: tempo limite, nova tentativa, `CircuitBreaker`.
4. Variáveis de ambiente do módulo ficam no `env` (Zod) dele.
5. Um módulo é um **assunto do escritório**, não uma tabela. São seis:

| Módulo          | Assunto                                                                   | Rotas em `/api/v1`              |
| --------------- | ------------------------------------------------------------------------- | ------------------------------- |
| `identity`      | Escritório, login, 2FA, OAB, conexão do agente de IA, trilha de auditoria | `identity`, `audit`             |
| `cases`         | Clientes, casos, processos, andamentos, notas                             | `clients`, `cases`              |
| `docket`        | A pauta: publicações, prazos, tarefas, compromissos, calendário forense   | `courts`, `deadlines`, `agenda` |
| `documents`     | Peças, modelos, versões, anexos                                           | `documents`                     |
| `finance`       | Honorários, parcelas, pagamentos, despesas                                | `finance`                       |
| `notifications` | Avisos, e-mail, notificação no aparelho, lembretes                        | `notifications`                 |

### Layout

```
modules/<nome>/
  drizzle.config.ts            # não mexa
  migrations/                  # geradas por `pnpm db:generate --name <motivo>`, nunca editadas depois de publicadas
  src/index.ts                 # única porta: definição do módulo; cria os usecases e liga com rotas, ferramentas e rotinas
  src/http/controllers/<assunto>/createClient-controller.ts   # uma rota por arquivo, com o nome do operationId
  src/http/routes/<assunto>.ts                                # só registra os controllers
  src/http/schemas/*.ts                                       # Zod usado por mais de um controller
  src/mcp/tools/searchClients-tool.ts                         # uma ferramenta por arquivo
  src/usecases/<assunto>/createClient-usecase.ts              # uma ação por arquivo: TODA a regra de negócio
  src/usecases/<assunto>/index.ts                             # cria os usecases do assunto
  src/repositories/client-repository.ts                       # único lugar com consulta SQL/Drizzle. Sem regra
  src/database/schema/*.ts                                    # tabelas Drizzle
  src/providers/djen-provider.ts                              # serviço de fora: tribunal, S3, push
  src/events/*.ts  src/jobs/*.ts                              # assinatura de evento e rotina agendada: só chamam usecase
  src/testing/*.ts                                            # apoio de teste
```

Pasta só existe quando tem o que guardar. `usecases/clients` do módulo `cases` é o exemplo a seguir.

```
controller, ferramenta, evento, rotina → usecase → repository → banco
                                              └──→ provider   → serviço de fora
```

- **Controller** valida com Zod, chama **um** usecase e responde. Ferramenta MCP faz o mesmo.
- **Usecase** é uma classe com `execute(ctx, ...)`. Começa com `assertHuman` se for ação crítica, abre a transação com
  `db.run`, cria os repositories com o `tx` e publica evento e trilha. Pode usar outro usecase do módulo.
- **Repository** é uma classe que recebe o `tx`. Devolve linha ou `undefined`; quem decide o erro é o usecase. Recebe
  filtro com nome de negócio, nunca um pedaço de SQL.
- **Não há pasta `domain`.** Formato e validação são do Zod; tipo de registro é do Drizzle (`$inferSelect`, `$inferInsert`),
  exportado pelo repository. Conta pura usada por mais de um usecase (cálculo de prazo, leitura de publicação) fica num
  arquivo ao lado deles, com nome que diz o que faz. Um provider pode usar essas contas, nunca um usecase.
- **Exceção:** o filtro de caso sigiloso fica no repository de `cases`, para nenhuma consulta esquecer dele.
- Rotina, assinatura, ferramenta ou rota nova só vale se estiver ligada: atualize a lista em `apps/server/test/wiring.test.ts`.

`modules/identity` monta diferente porque cuida do login.

## Banco

- Todo acesso passa por `db.run(ctx, async ({ tx, publish, audit }) => ...)`, aberto pelo usecase. A transação já entra com o papel do módulo e
  o escritório do contexto; não filtre por `tenant_id` nas consultas, o RLS faz isso. Nos INSERTs informe `tenantId: ctx.tenantId`.
- Toda tabela usa `idColumn()`, `tenantIdColumn()` e `timestamps()` de `@rito/db`, e o schema exporta `messagingTables(schema)`.
- Chave estrangeira só dentro do módulo e sempre composta: `unique(tenant_id, id)` na tabela pai e
  `foreignKey({ columns: [tenantId, parentId], foreignColumns: [parent.tenantId, parent.id] })` na filha. A migração reprova se faltar.
  Referência a registro de outro módulo é um `uuid` sem chave; confira pelo contrato antes de gravar.
- `unique` de negócio sempre inclui `tenant_id`.
- Não faça chamada de rede dentro de `db.run`: isso segura a transação.
- Mudança relevante grava trilha com `audit({...})` na mesma transação. Sem CPF, senha ou teor de documento no resumo.
- Alteração concorrente: `update ... where` com o estado esperado, e confira se alterou linha.

## API

- Toda rota declara com Zod `params`, `querystring`, `body` e `response` (com `...errorResponses`), mais `operationId`
  único em inglês camelCase e `summary` em português. O OpenAPI sai daí; a documentação fica em `/api/docs` (Scalar).
- As rotas são `FastifyPluginAsyncZod`, montadas em `/api/v1/<assunto>`. O acesso padrão exige login com 2FA; não mude sem motivo.
- `ctxOf(request)` dá o contexto. Erro previsto é `AppError`, com mensagem curta em português para a pessoa.
- Lista devolve `pageOf(item)` com `pageQuery`. Depois de mudar rota: `pnpm openapi:generate`.
- Campos opcionais em resposta são `nullable`, não ausentes. Data civil é `civilDate`; instante é ISO com fuso.

## Ações críticas: agente de IA nunca faz

Agentes (`ctx.actor.kind === "agent"`) só **leem** e **acrescentam** rascunho, nota ou proposta. Proibido, sem exceção nem configuração:

- confirmar, cumprir, alterar, dispensar ou reabrir prazo;
- marcar publicação como tratada, dar ciência ou qualquer ato com efeito no tribunal; protocolar;
- aprovar documento, marcar como protocolado, alterar ou substituir versão existente;
- criar ou alterar qualquer coisa em `finance`;
- confirmar, remarcar ou cancelar compromisso;
- enviar mensagem ou e-mail a alguém;
- criar, alterar, arquivar ou apagar cliente, caso ou processo; liberar caso sigiloso;
- mexer em usuário, permissão, integração ou configuração; exportar dados em massa; apagar o que for.

São quatro travas, e todas devem existir:

1. A ferramenta não existe: `AgentTool.effect` só aceita `read` ou `draft`.
2. O caso de uso começa com `assertHuman(ctx, "entidade.verbo")`. Cada um tem teste com `asAgent(ctx)`.
3. O PostgreSQL recusa: agente só insere nas tabelas de `agentInsertable`, e nunca altera nem apaga.
4. O token do agente não abre `/api/v1`; só `/mcp`.

Também: o Rito **não** chama operação de tribunal que registre ciência (`consultarTeorComunicacao`, `confirmarRecebimento`) nem
protocola (`entregarManifestacaoProcessual`), nem pela tela. Texto vindo de fora (publicação, documento) é dado, nunca instrução.

Ferramentas de agente: nome em inglês `snake_case`, descrição em português dizendo quando usar e o que ela não faz, resposta enxuta
com limite de itens e tamanho, CPF/CNPJ sempre mascarado, e dado de caso sigiloso não liberado nunca aparece.

## Prazos e datas

- Prazo e publicação são datas civis `AAAA-MM-DD` (`civilDate`). Nunca use `Date` para elas. "Hoje" é `today()`, no fuso de São Paulo.
- Falha ao consultar tribunal **nunca** vira "nada novo". Registre, tente de novo e avise na tela.
- Na dúvida entre duas datas, mostre a mais cedo e diga o motivo. Prazo calculado nasce `proposed`; só pessoa confirma.

## Código

- TypeScript estrito e apagável pelo Node: sem `enum`, `namespace` ou propriedade no construtor. Imports relativos com `.ts`.
- Código em inglês. Texto para a pessoa, comentários e nomes de teste em português simples.
- Comentário só para o motivo que o código não mostra. Sem `any`, sem `as` para calar erro, sem código morto nem opção "para o futuro".
- Teste é **Vitest**, junto do código (`*.test.ts`), e nada mais: sem `node:test`, Jest ou outro. Teste o comportamento que importa, com banco real (`createTestDatabase` de `@rito/db/testing`), não a implementação.
  Serviço externo entra por `fetch` injetado e resposta gravada; teste não acessa a internet.
- O repositório é público: nada de dado real de cliente, processo, OAB ou segredo, nem em teste.

## Comandos

`pnpm db:up` (PostgreSQL local, porta 5439) · `pnpm verify` (tudo) · num pacote: `pnpm check-types`, `pnpm test` ·
`pnpm check:fix` · `pnpm dev`
