# Rito

Sistema aberto para escritório de advocacia, no seu próprio servidor: clientes, casos, processos, publicações do
DJEN, andamentos do DataJud, prazos, agenda, documentos, financeiro e avisos. O agente de IA que a pessoa já usa
(como o ChatGPT) se conecta por MCP para consultar e preparar rascunhos.

> [!WARNING]
> O Rito ajuda a não perder prazo, mas não substitui a conferência no tribunal. Todo prazo calculado nasce como
> **proposta** e só vale depois que uma pessoa confirma.

## O que ele faz

- **Publicações:** consulta o DJEN por OAB e por processo ao longo do dia. Falha de consulta aparece na tela; nunca
  vira "nada novo".
- **Prazos:** lê a publicação, sugere o prazo e mostra a conta: feriados, recesso, suspensões e a regra usada.
  Calendários de TJMG, TRT3, TRF6 e tribunais superiores. As regras e os limites estão em [docs/PRAZOS.md](./docs/PRAZOS.md).
- **Processos:** andamentos pelo DataJud, que costuma atrasar semanas. Servem de histórico, não de controle de prazo.
- **Agenda, documentos e financeiro:** compromissos, minutas com versões e aprovação, anexos, honorários e despesas.
- **Avisos:** na tela, no celular e por e-mail, com um resumo do dia.

- **Site do escritório (opcional):** uma página pública pronta para adaptar, em [apps/landing](./apps/landing/README.md).

## O que o agente de IA nunca faz

Ele lê e acrescenta rascunho, nota ou proposta. Não confirma nem cumpre prazo, não dá ciência, não protocola, não mexe
em dinheiro, não envia mensagem, não apaga nada e não vê caso sigiloso que não foi liberado. O limite está em quatro
lugares, inclusive no próprio banco de dados. Os detalhes estão em [AGENTS.md](./AGENTS.md).

O Rito também não registra ciência nem protocola em tribunal, nem pela tela.

## Instalar

[INSTALAR.md](./INSTALAR.md) mostra o passo a passo no Coolify, os backups e a conexão com o ChatGPT.

## Desenvolver

Precisa de Node 26, pnpm 10 e Docker.

```sh
pnpm install
cp apps/server/.env.example apps/server/.env
pnpm db:up && pnpm db:migrate
pnpm dev            # tela em http://localhost:3001
pnpm verify         # estilo, fronteiras, tipos e testes
```

A documentação da API abre em `/api/docs` para quem entrou com 2FA. O código é um monólito modular: cada módulo tem o próprio
schema no PostgreSQL e só conversa com os outros por contrato ou evento. Comece por [AGENTS.md](./AGENTS.md) e
[CONTRIBUTING.md](./CONTRIBUTING.md).

## Licença

[MIT](./LICENSE). O Rito nasceu de um projeto aberto feito por várias pessoas; veja [CREDITOS.md](./CREDITOS.md).
