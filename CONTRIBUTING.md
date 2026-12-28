# Como contribuir

1. Rode o projeto como no [README](./README.md) e leia [AGENTS.md](./AGENTS.md): as regras de módulos, banco e agentes
   de IA valem para pessoas também.
2. Para algo grande, abra uma issue antes.
3. Trabalhe numa branch, com um assunto por PR. Mudou comportamento, escreva o teste; mudou tela, mostre o antes e o depois.
4. `pnpm verify` precisa passar. Mudou rota, rode `pnpm openapi:generate`; mudou tabela, `pnpm db:generate` no módulo.
5. Nunca coloque dado real de cliente, processo ou OAB, nem senha ou chave.
6. Mudança em cálculo de prazo ou calendário precisa citar a fonte oficial.
7. Incorporou projeto ou API de fora, anote em [CREDITOS.md](./CREDITOS.md). Nada sem licença.

Falha de segurança não vai em issue pública: veja [SECURITY.md](./SECURITY.md).
