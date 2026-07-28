# Comece aqui — SOPO 1.9.0

O nome da pasta não altera o funcionamento. Para evitar misturar versões, a opção mais segura é
extrair este pacote em uma pasta nova, por exemplo:

```text
C:\Users\henri\Projetos\SOPO
```

Se você já configurou o Discord na versão anterior, copie **somente o arquivo `.env`** da raiz da
pasta antiga para a raiz desta pasta nova. Não copie `node_modules`.

Depois de copiar, altere apenas `SOPO_VERSION=1.9.0` no `.env`. Isso permite confirmar no endereço
`http://localhost:3000/api/health` que a execução nova, e não uma pasta anterior, está ativa.

Abra a pasta nova no VS Code, use **Terminal > Novo Terminal** e execute:

```powershell
pnpm.cmd setup
pnpm.cmd dev
```

Depois, abra <http://localhost:5173>. Para ativar os botões no Discord, siga
[docs/CONFIGURAR_DISCORD.md](docs/CONFIGURAR_DISCORD.md).

Esta versão reorganiza a estrutura inicial do servidor: as comunidades de idioma agora são duas
categorias (`EN` e `ES - BR`, com português e espanhol juntos), cada uma com um fórum de ajuda
(onde o bot publica sozinho um post explicativo por tópico do projeto), um fórum de contratação e
um canal para procurar time. Isso se soma à Liga de Clubes e à Contratação/Transferência de
jogadores (RF-CLB e RF-CON) das versões anteriores. Se você copiou o `.env` da versão anterior,
esses recursos continuam desligados até que você adicione os novos IDs e altere
`DISCORD_CLUBS_ENABLED=true` (a mesma chave já usada para clubes ativa a liga e a contratação
juntas). Como a estrutura de canais mudou, o ideal é rodar o provisionamento automático em um
servidor limpo — o manual mostra exatamente quais canais, fóruns e cargos são criados.

Se o Discord já estiver configurado, confirme que o cargo do bot também possui a permissão
**Attach Files / Anexar arquivos**. Para testar clubes, liga e contratação, também serão
necessárias **Manage Channels**, **Manage Threads**, **Send Messages in Threads** e **Create
Private Threads** (esta última é nova nesta versão: o painel de diretores de cada contratação
roda dentro de uma thread privada no canal CONTRATAÇÃO).

Se aparecer um erro, copie desde a primeira linha vermelha até o final e envie na conversa. Não
inclua o conteúdo do `.env` nem o token do bot.
