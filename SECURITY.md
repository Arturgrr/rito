# Segurança

Num sistema de advocacia, uma falha de segurança expõe dado sigiloso de cliente.
Por isso:

- **Não abra issue pública** sobre falha de segurança.
- Use a aba **Security → Report a vulnerability** deste repositório.
- Diga o que encontrou, onde está e como reproduzir, só com dados inventados. Se puder, sugira a correção.

A correção é feita em privado e só depois é comentada.

## Como o Rito se protege

- Cada módulo usa um papel próprio no PostgreSQL e só enxerga o seu schema; cada escritório só enxerga as próprias
  linhas (RLS). A migração recusa tabela que não possa ser protegida.
- Nada além da própria conta abre sem verificação em duas etapas.
- Agente de IA só entra por `/mcp`, só lê e acrescenta rascunho, e o banco recusa o resto.
