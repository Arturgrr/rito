# Site do escritório

Página pública de apresentação, com política de privacidade. É estática: não fala com a API do Rito, não usa cookie e não
guarda nada. O formulário abre o WhatsApp da pessoa com a mensagem pronta.

```sh
pnpm --filter landing dev      # http://localhost:3002
pnpm --filter landing build    # apps/landing/dist
```

## Dados do escritório

Vêm de variáveis lidas no build. O que faltar sai com um exemplo. Para testar no seu computador, use
`apps/landing/.env`, que o Git ignora: este repositório é público.

| Variável           | Exemplo                            |
| ------------------ | ---------------------------------- |
| `OFFICE_NAME`      | `Seu Escritório`                   |
| `OFFICE_LAWYER`    | `Nome Sobrenome`                   |
| `OFFICE_OAB`       | `OAB/UF 000.000`                   |
| `OFFICE_CITY`      | `Sua Cidade - UF`                  |
| `OFFICE_ADDRESS`   | `Rua Exemplo, 100, Centro`         |
| `OFFICE_HOURS`     | `Segunda a sexta, das 9h às 18h`   |
| `OFFICE_SINCE`     | `2010`                             |
| `OFFICE_SERVICE`   | `presencial e online`              |
| `OFFICE_EDUCATION` | `Direito, Universidade Exemplo`    |
| `OFFICE_SPECIALTY` | `Direito Civil e de Família`       |
| `OFFICE_EMAIL`     | `contato@seuescritorio.adv.br`     |
| `OFFICE_PHONE`     | `(00) 00000-0000`                  |
| `OFFICE_WHATSAPP`  | `5500000000000` (55, DDD e número) |

## Textos, fotos e cores

- **Textos e áreas:** `index.html`. Cada trecho para trocar tem um comentário `✏️ ADAPTE`.
- **Fotos:** `src/photos`. `portrait.webp` é o retrato e é de banco de imagens: troque antes de publicar. Em `hero.webp`,
  deixe os objetos à direita, porque o texto fica à esquerda. Anote a origem em [CREDITOS.md](../../CREDITOS.md).
- **Cores e fontes:** as primeiras linhas de `src/style.css`.

## Antes de publicar

- Todas as variáveis acima preenchidas, e o retrato trocado.
- `privacidade.html` lida por quem responde pelo escritório.
- As regras da OAB (Provimento 205/2021) continuam valendo para o que você mudar: sem promessa de resultado, preço como
  chamariz, "consulta grátis" ou depoimento de cliente.

O passo a passo no Coolify está em [INSTALAR.md](../../INSTALAR.md).
