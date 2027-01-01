# Instalar o Rito

Este guia usa o [Coolify](https://coolify.io). Em outro servidor com Docker, use
`docker compose -f deploy/docker-compose.prod.yml --env-file .env up -d --build`.

São dois recursos: um **PostgreSQL** (com backup próprio) e o **Rito** (tela, servidor e migração).
Separe cerca de 1,5 GB de memória para rodar e mais uns 2 GB livres enquanto as imagens são construídas.

## 1. Domínio

Crie um registro `A`, por exemplo `rito.seudominio.com.br`, apontando para o servidor.
Na Cloudflare, deixe o registro como **DNS only** (nuvem cinza). É o mais simples: o certificado sai sozinho, os dados dos
clientes não passam por mais uma empresa, e nenhum desafio contra robôs barra o ChatGPT.

Se preferir o proxy ligado, faça os dois ajustes. Sem eles, todos os acessos parecem vir do mesmo lugar, e cinco senhas
erradas de um estranho bloqueiam também o seu login:

- preencha `TRUSTED_PROXIES` com as [redes dela](https://www.cloudflare.com/ips/);
- em **Server → Proxy**, acrescente ao Traefik
  `--entrypoints.https.forwardedHeaders.trustedIPs=` com as mesmas redes, separadas por vírgula.

## 2. Banco de dados

1. No projeto do Coolify: **New Resource → PostgreSQL 18**. Nome do banco: `rito`.
2. Não ligue a opção de porta pública.
3. Inicie e copie a **URL interna**. Ela é a `DATABASE_OWNER_URL`.
4. Em **Backups**, agende um backup diário para um S3 **fora deste servidor**.

## 3. Rito

1. **New Resource → Git Repository**, escolha o repositório e o build pack **Docker Compose**. Em **Base Directory**,
   `/deploy`; em **Docker Compose Location**, `/docker-compose.prod.yml`.
2. Ligue **Connect To Predefined Network**, para o Rito enxergar o banco.
3. No serviço `web`, coloque o domínio com a porta: `https://rito.seudominio.com.br:3001`. A porta só diz ao Coolify
   para onde mandar; o endereço no navegador continua sem ela. **Não dê domínio ao `rito-server`.**
4. Preencha as variáveis abaixo e faça o deploy. Com o GitHub App do Coolify, cada push na `main` atualiza sozinho.

| Variável                                                 | O que é                                                                                                    | Obrigatória |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------- |
| `PUBLIC_URL`                                             | `https://rito.seudominio.com.br`                                                                           | sim         |
| `DATABASE_OWNER_URL`                                     | URL interna do banco. Só a migração usa                                                                    | sim         |
| `DATABASE_URL`                                           | A mesma URL com usuário `rito_app` e uma senha nova (`openssl rand -hex 24`). A migração cria esse usuário | sim         |
| `BETTER_AUTH_SECRET`                                     | `openssl rand -hex 32`. Guarde: se mudar, todos entram e cadastram o 2FA de novo                           | sim         |
| `SETUP_TOKEN`                                            | Código pedido no primeiro cadastro. Sem ele, quem abrir o endereço primeiro cria a conta                   | não         |
| `DATAJUD_API_KEY`                                        | Chave pública do DataJud, na [página do CNJ](https://datajud-wiki.cnj.jus.br/api-publica/acesso)           | recomendada |
| `RESEND_API_KEY`, `MAIL_FROM`                            | Conta no [Resend](https://resend.com) com o domínio verificado                                             | recomendada |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Aviso no celular. Gere com `npx web-push generate-vapid-keys`; o último é `mailto:seu-email`               | não         |
| `DOCUMENTS_S3_*`                                         | Guarda os anexos em S3. Sem isso, ficam no volume `documents`                                              | não         |
| `TRUSTED_PROXIES`                                        | Redes da Cloudflare separadas por vírgula, se ela estiver na frente                                        | não         |

O DJEN não precisa de chave, mas só responde a endereços do Brasil: o servidor precisa estar aqui.

## 4. Primeiro acesso

O Rito tem **uma conta só**. A primeira pessoa que abrir o endereço cria essa conta, e daí em diante o cadastro fecha.
Por isso, **crie a conta assim que o deploy terminar**. Se aparecer "já tem uma conta" e não foi você, apague o banco e
comece de novo.

1. Abra o endereço e crie a conta da responsável pelo escritório.
2. Ative a verificação em duas etapas e **guarde os códigos de reserva** fora do computador.
3. Siga a tela **Primeiros passos**: OAB, conferência da primeira busca, avisos, primeiro caso, honorários e ChatGPT.

Cinco senhas erradas bloqueiam novas tentativas daquele endereço de internet por 15 minutos.

Antes de usar, a advogada precisa ler [docs/PRAZOS.md](./docs/PRAZOS.md) e confirmar as regras de contagem.

**Mantenha o controle de prazos atual em paralelo por pelo menos um mês** e compare os dois todo dia.

## 5. Conectar o ChatGPT

O passo a passo está no Rito, em **Configurações → Agentes de IA**. Resumo: em [chatgpt.com/plugins](https://chatgpt.com/plugins),
botão **+**, **Add custom MCP server**, endereço `https://rito.seudominio.com.br/mcp` e autenticação OAuth. Depende do plano.
A mesma URL serve para outros agentes compatíveis com MCP, e a mesma tela desconecta.

O que o agente lê vai para a empresa que o fornece. Casos marcados como sigilosos ficam fora até alguém liberar.

## 6. Site do escritório (opcional)

É um recurso separado: não tem acesso ao banco nem ao Rito, e pode sair do ar sem afetar nada.

1. **New Resource → Git Repository**, o mesmo repositório, build pack **Dockerfile** (`/Dockerfile`) e
   **Docker Build Stage Target** `landing`.
2. Porta `3002` e o domínio do site, por exemplo `https://seudominio.com.br`.
3. Cadastre as variáveis `OFFICE_*` como **Build Variable**: elas entram na página durante o build. A lista e o que
   revisar antes de publicar estão em [apps/landing/README.md](./apps/landing/README.md).

## Backup

Há duas coisas para guardar: o **banco** e os **anexos** (o volume `documents`, ou o bucket S3).
O backup do volume não é feito pelo backup do banco; se usar volume, inclua-o no backup do servidor.
Guarde também uma cópia das variáveis, principalmente `BETTER_AUTH_SECRET`.

Backup só conta depois de restaurado uma vez. Para testar, num banco vazio e separado:

```sh
createdb rito_teste
# Os papéis rito_* são do servidor PostgreSQL, não do banco. Num servidor novo, rode antes o serviço `migrate`
# apontando para outro banco vazio: ele cria os papéis.
pg_restore --exit-on-error --no-owner -d rito_teste backup.dmp
```

Depois confira se a contagem de `docket.deadlines` e `docket.notices` bate com a do banco original.

## Atualizar

Faça um backup, depois o deploy. O serviço `migrate` atualiza o banco antes de o servidor novo subir; se ele falhar,
o servidor não sobe e o motivo fica no log.

## Perdeu a senha ou o celular

Com e-mail configurado, "Esqueci a senha" resolve a senha. Sem o celular, use um código de reserva. Se não tiver nenhum
dos dois, abra o terminal do `rito-server` no Coolify:

```sh
node dist/recover-access.mjs email@exemplo.com
```

O comando mostra uma senha provisória, tira o 2FA e desliga sessões e agentes. A conta só volta a abrir os dados
depois de ativar o 2FA de novo.

## Problemas comuns

- **`migrate` falhou:** confira `DATABASE_OWNER_URL` e se a rede predefinida está ligada.
- **"Variáveis de ambiente inválidas":** o log diz o nome e o motivo de cada uma.
- **Tela abre, mas nada carrega:** o `PUBLIC_URL` precisa ser igual ao endereço do navegador.
- **"Falha na consulta" por muito tempo:** pode ser o próprio tribunal. Enquanto isso, confira pelo site dele.
