# Como deixar o SOPO rodando 24/7 no Render (de graça)

Este guia ensina, passo a passo, a colocar o **bot e o painel** do SOPO rodando na nuvem, **24 horas
por dia, 7 dias por semana**, sem depender do seu computador ligado, usando o **Render** e outras
ferramentas **gratuitas**. Não é preciso saber programar — é só seguir na ordem.

> **O truque para não desligar.** O plano grátis do Render **hiberna o app depois de ~15 minutos sem
> visitas** — e um bot hibernado fica **offline**. A solução é um **serviço de ping gratuito** que
> "cutuca" o app de tempos em tempos (uma ferramenta que dá **sinal de que ele está sendo usado**),
> mantendo-o acordado o tempo todo. É o que a **Parte 5** deste guia configura. Sem isso, o bot
> dormiria; com isso, ele fica de pé 24/7.

---

## O que já vem pronto no projeto

Você **não** precisa configurar servidor nem instalar nada no seu computador. O projeto já traz:

- um **Dockerfile** que o Render usa para construir tudo sozinho (o bot, a API e o painel web);
- as **migrações do banco rodam sozinhas** toda vez que o app sobe;
- a rota **`/api/health`**, leve e feita para o serviço de ping bater nela.

---

## Visão geral (o caminho inteiro em 6 partes)

1. Criar um **banco de dados grátis** (Neon).
2. Colocar o projeto no **GitHub**.
3. Criar o app no **Render** (Web Service, plano Free).
4. Preencher as **configurações** (token do bot etc.).
5. Ligar o **serviço de ping** (o que impede o Render de hibernar) — **a parte mais importante**.
6. *(Opcional)* Login pelo Discord para o **painel do organizador** na web.

Reserve cerca de **40 minutos** na primeira vez. Depois de pronto, roda sozinho.

---

## Parte 1 — Banco de dados grátis (Neon)

O Render grátis não guarda banco de dados junto do app, então usamos um Postgres gratuito e
permanente do **Neon**.

1. Acesse <https://neon.tech> e crie uma conta (pode entrar com o Google/GitHub).
2. Clique em **Create project** (aceite o nome e a região padrão — de preferência uma região nos EUA
   ou no Brasil).
3. Quando o projeto abrir, procure por **Connection string** (string de conexão). Copie a URL que
   começa com `postgresql://...` — ela tem usuário, senha e host, e termina com algo como
   `?sslmode=require`. **Guarde essa URL**: é o seu `DATABASE_URL`.

> Não precisa criar tabelas — o SOPO cria tudo sozinho na primeira vez que sobe.

---

## Parte 2 — Colocar o projeto no GitHub

O Render publica a partir de um repositório do GitHub.

1. Crie uma conta no <https://github.com> (se ainda não tiver).
2. Crie um repositório **novo e privado** (botão **New**), por exemplo `sopo`. Deixe vazio (sem
   README).
3. Envie os arquivos do SOPO para esse repositório. O jeito mais fácil sem terminal:
   - no GitHub, no repositório vazio, clique em **uploading an existing file**;
   - **descompacte** o `SOPO_v2.0.0.zip` no seu computador e **arraste todos os arquivos e pastas**
     de dentro dele para a página do GitHub (pode arrastar a pasta inteira);
   - escreva uma mensagem qualquer e clique em **Commit changes**.

   > **Importante:** não envie nenhum arquivo `.env` (ele nem vem no zip). Os segredos vão direto no
   > Render, na Parte 4.

---

## Parte 3 — Criar o app no Render (Web Service)

> **Importante:** crie pelo **Web Service**, e **não** pelo "Blueprint". No plano **grátis**, o
> Blueprint dá o erro **"Failed sync"** (o Render não aceita o plano Free por Blueprint). Pelo Web
> Service, o Free funciona normalmente. (Por isso este projeto **não** traz `render.yaml`.)

1. Crie uma conta no <https://render.com> (entre com o **GitHub** para já ligar os dois).
2. No painel do Render, clique em **New +** → **Web Service**.
3. Em **Source**, escolha **Build and deploy from a Git repository** e selecione o repositório `sopo`
   que você criou na Parte 2 (autorize o Render a ver seus repositórios, se ele pedir).
4. Na tela de configuração do serviço, confira/preencha:
   - **Name:** `sopo` (vira o endereço `sopo-....onrender.com`);
   - **Language / Runtime:** deve aparecer **Docker** já detectado (o projeto tem um `Dockerfile` na
     raiz). Se ele mostrar "Node" em vez de "Docker", **troque para Docker** — isso é essencial: no
     modo Node, o Render tenta instalar tudo dentro do serviço grátis de 512 MB e **estoura a
     memória** ("Out of memory"). No modo Docker isso não acontece.
   - **Dockerfile Path:** deixe o padrão **`./Dockerfile`** (raiz). Não precisa mudar.
   - **Instance Type / Plan:** **Free**.
5. **Não** clique em criar ainda — antes, role até **Environment Variables** e faça a **Parte 4**
   abaixo (dá para adicionar as variáveis aqui mesmo). Depois clique em **Create Web Service**.
6. O Render começa a **construir** (build) pelo Dockerfile — isso acontece na infraestrutura de build
   do Render (com memória de sobra), não no serviço de 512 MB. A primeira vez leva alguns minutos.

---

## Parte 4 — Configurar em duas etapas (provisionar e depois ligar)

Na primeira vez, o bot **cria sozinho** os cargos e canais do seu servidor e te devolve os
identificadores (ids) deles. Por isso a configuração tem **duas etapas rápidas**: primeiro ele
provisiona; depois você cola os ids e liga os módulos.

### Etapa 4A — Provisionar

Na seção **Environment Variables** (na criação do serviço, ou depois na aba **Environment**),
adicione estas variáveis — dá para usar **"Add from .env"** e colar o bloco inteiro de uma vez:

```
DISCORD_ENABLED=true
DATABASE_ENABLED=true
SOPO_WEB_DIST_DIR=/app/apps/web/dist
DISCORD_TOKEN=cole_o_token_do_bot
DISCORD_CLIENT_ID=cole_o_application_id
DISCORD_GUILD_ID=cole_o_id_do_servidor
DATABASE_URL=cole_a_string_do_neon
```

Como obter o token, o Client ID e o Guild ID está no
**[docs/CONFIGURAR_DISCORD.md](CONFIGURAR_DISCORD.md)**. A `DATABASE_URL` é a do Neon (Parte 1).
**Não** defina `SOPO_PORT`: o Render injeta a porta sozinho. (Os módulos — ranque, clubes — começam
desligados de propósito; você os liga na Etapa 4B, depois do provisionamento.)

Clique em **Create Web Service** (ou salve, se já tinha criado). O Render sobe o app, roda as
**migrações sozinho** e o bot **conecta** e **provisiona o servidor** (cria os cargos e canais). Abra
a aba **Logs** e espere aparecer:

> **"Provisionamento automático do Discord concluído"** — seguido de um bloco entre
> `===== COPIE A PARTIR DAQUI =====` e `===== ATÉ AQUI =====`.

**Copie esse bloco inteiro** dos logs (são os ids dos cargos e canais — não são segredos).

### Etapa 4B — Colar os ids e ligar os módulos

Ainda na aba **Environment**, adicione as variáveis do bloco que você copiou. O jeito mais rápido: o
Render tem a opção **"Add from .env"** — cole o bloco inteiro de uma vez e ele cria cada variável
sozinho (ignora as linhas com `#` e as em branco). Se preferir, adicione uma a uma com **Add
Environment Variable**. Depois **ligue os módulos** adicionando também:

- `DISCORD_PLAYER_RANKING_ENABLED=true`
- `DISCORD_CLUBS_ENABLED=true`
- `JOBS_ENABLED=true`

Salve. O Render reinicia e agora **tudo liga**: ranque de jogadores, clubes, ligas, partidas e
campeonato. Nos **Logs**, procure por **"SOPO conectado ao Discord"** sem erros.

> Essa segunda etapa é feita **uma única vez**. O provisionamento não roda de novo (fica registrado
> no banco), então os ids continuam valendo mesmo que o Render reinicie o app.

Seu app tem um endereço tipo **`https://sopo-xxxx.onrender.com`** (no topo da página do serviço).
Abra no navegador: o **painel web** já está lá, com HTTPS pronto.

---

## Parte 5 — Ligar o serviço de ping (impede o Render de hibernar) ⭐

Esta é a parte que mantém o bot ligado 24/7. Sem ela, o Render dorme o app depois de ~15 minutos e o
bot cai. Vamos criar um **monitor gratuito** que acessa o app de 5 em 5 minutos.

**Opção A — UptimeRobot (mais simples):**

1. Crie uma conta grátis no <https://uptimerobot.com>.
2. Clique em **+ New monitor**.
3. Configure:
   - **Monitor Type:** `HTTP(s)`;
   - **Friendly Name:** `SOPO`;
   - **URL (or IP):** o endereço do seu app + `/api/health`, por exemplo
     `https://sopo-xxxx.onrender.com/api/health`;
   - **Monitoring Interval:** `5 minutes` (o menor do plano grátis).
4. **Create Monitor**.

**Opção B — cron-job.org (permite intervalos menores):**

1. Crie uma conta grátis no <https://cron-job.org>.
2. **Create cronjob** → em **URL** cole `https://sopo-xxxx.onrender.com/api/health` → em **Schedule**
   escolha **Every 5 minutes** (ou menos) → **Create**.

Pronto. Esse acesso periódico é o "sinal de uso" que mantém o Render acordado. **O bot agora fica de
pé 24/7.** Pode fechar tudo e desligar seu computador.

> Confirme que está funcionando: depois de alguns minutos, o monitor deve mostrar o app como **Up**
> (verde). Se abrir `https://sopo-xxxx.onrender.com/api/health` no navegador, deve responder um JSON
> com `"discord": "ready"`.

---

## Parte 6 — *(Opcional)* Login pelo Discord e painel do organizador na web

O site já mostra **tudo que é público** (jogadores, clubes com títulos, campeonatos ao vivo) sem
login. Se você quiser que os **organizadores** administrem o campeonato **também pela web** (criar,
aprovar clubes, sortear a chave, marcar horários, abrir check-in, registrar resultados), ligue o
login pelo Discord — ele separa quem é organizador de quem só vê o público.

1. No **[Discord Developer Portal](https://discord.com/developers/applications)** → seu aplicativo →
   **OAuth2** → **Redirects** → **Add Redirect** e cole exatamente (troque pelo seu endereço do
   Render):

   ```
   https://sopo-xxxx.onrender.com/api/auth/discord/callback
   ```

   e **Save Changes**.
2. Na mesma tela **OAuth2**, em **Client Secret**, clique em **Reset Secret** / **Copy** e guarde o
   valor (é diferente do token do bot).
3. Na aba **Environment** do Render, preencha:
   - `SOPO_WEB_ORIGIN` = `https://sopo-xxxx.onrender.com` (o endereço do seu app);
   - `DISCORD_OAUTH_CLIENT_SECRET` = o client secret que você copiou;
   - `SOPO_SESSION_SECRET` = uma frase longa e aleatória sua (protege as sessões de login; pode gerar
     uma com um site de senhas ou inventar 40+ caracteres).
   - (`DISCORD_CLIENT_ID`, `DISCORD_TOKEN`, `DISCORD_GUILD_ID` e o cargo `DISCORD_ROLE_ORGANIZER_ID` —
     criado no provisionamento — você já tem.)
4. Salve (o Render reinicia). Acesse o site, clique em **Entrar com Discord** e autorize. Quem tiver
   o cargo `ORGANIZADOR` verá o **painel do organizador** na aba Campeonatos; todo mundo continua
   vendo só as informações públicas. As ações da web disparam os mesmos avisos `@CAMP`, o canal dos
   fundadores e a sala no Discord, porque as duas interfaces usam o mesmo backend.

> Se você **não** fizer esta parte, nada quebra: o site fica só de leitura pública e o campeonato é
> administrado normalmente pelo painel do organizador **dentro do Discord**.

---

## Manter rodando (o dia a dia)

- **Ver os logs:** aba **Logs** do serviço no Render (acompanhe em tempo real).
- **Reiniciar:** botão **Manual Deploy** → **Restart service** (ou **Clear build cache & deploy** se
  precisar reconstruir).
- **Atualizar para uma versão nova** (quando eu te enviar um novo zip): descompacte e substitua os
  arquivos no repositório do GitHub (arraste por cima e faça commit). Com **Auto-Deploy** ligado, o
  Render reconstrói e sobe sozinho; as migrações novas rodam no start e o banco **não** é perdido.
- **Backup do banco:** no Neon, a aba do projeto tem backups automáticos e permite exportar. Guarde a
  connection string em lugar seguro.
- **Reinício automático:** o Render sobe o app de novo sozinho se ele cair; o serviço de ping (Parte
  5) evita a hibernação.

---

## Solução de problemas

- **O bot fica offline depois de um tempo:** confirme que o **serviço de ping** (Parte 5) está ativo
  e apontando para `.../api/health` a cada 5 minutos, e que o monitor mostra o app como **Up**.
- **"Out of memory (used over 512Mi)" e/ou "No open ports detected":** quase sempre é o Render
  rodando em **modo Node** em vez de **Docker** — aí ele instala tudo dentro do serviço de 512 MB e
  estoura. **Solução:** no serviço, vá em **Settings** e confirme que o **Runtime/Language** é
  **Docker** (o projeto tem um `Dockerfile` na raiz para o Render detectar isso sozinho). Se estiver
  como Node, troque para Docker (ou apague o serviço e crie de novo — desta vez ele já detecta
  Docker) e faça **Clear build cache & deploy**. No modo Docker, o build acontece fora do serviço e o
  app cabe nos 512 MB.
- **O build falhou no Render:** abra os **Logs** do deploy. Confirme que está em modo **Docker**
  (item acima). Se ainda faltar memória no build, use **Clear build cache & deploy** e tente de novo.
- **O bot não aparece online:** confira `DISCORD_ENABLED=true` e o `DISCORD_TOKEN` na aba
  Environment, e veja os Logs. Confirme também que o bot foi convidado ao servidor (veja o
  `CONFIGURAR_DISCORD.md`).
- **Erro de banco / migração:** confirme que a `DATABASE_URL` do Neon está correta e termina com
  `?sslmode=require`.
- **"redirect_uri de OAuth2 inválido" ao clicar em Entrar com Discord:** o endereço de retorno que o
  app manda **não confere** com o que está cadastrado no Discord. O app envia sempre
  `SOPO_WEB_ORIGIN` + `/api/auth/discord/callback` — e se você não definiu `SOPO_WEB_ORIGIN`, ele usa
  `http://localhost:5173` por padrão (por isso o Discord recusa). Para corrigir, os **dois** lados
  precisam bater **exatamente** (mesmo `https://`, mesmo subdomínio, sem barra `/` no final):
  1. No Render → **Environment** → defina `SOPO_WEB_ORIGIN` = `https://sopo-xxxx.onrender.com` (o seu
     endereço real do Render, com `https://`, sem `/` no fim) e salve (o serviço reinicia).
  2. No **Discord Developer Portal** → seu app → **OAuth2** → **Redirects** → **Add Redirect**, cole
     **exatamente** `https://sopo-xxxx.onrender.com/api/auth/discord/callback` e clique em
     **Save Changes**.
  3. Tente entrar de novo. Erros comuns: `http` no lugar de `https`, uma barra `/` sobrando no fim,
     ou o endereço antigo/errado. As duas strings têm que ser idênticas, caractere por caractere.
- **O painel web abre mas o login não funciona (outros casos):** confirme o redirect no Developer
  Portal (`.../api/auth/discord/callback`), o `SOPO_WEB_ORIGIN` igual ao endereço do Render, e o
  `DISCORD_OAUTH_CLIENT_SECRET`.
- **Ver a saúde da API:** abra `https://sopo-xxxx.onrender.com/api/health` — deve responder um JSON
  com o serviço `discord` como `ready`.

---

## Custa mesmo zero?

Sim, seguindo este guia: o **Render** (Web Service Free), o **Neon** (Postgres Free) e o
**UptimeRobot/cron-job.org** (monitor Free) são todos gratuitos. O plano grátis do Render cobre
**um** app ligado o mês inteiro (cerca de 750 horas), que é o que o serviço de ping mantém acordado.

> **Avisos honestos:** a cada novo deploy (quando você atualiza) o app reinicia e o bot cai e volta
> em segundos — partidas e campeonatos não terminados são retomados ou cancelados conforme as regras.
> O Neon grátis pode suspender o banco por inatividade e acordar sozinho na próxima conexão. É o
> comportamento normal do gratuito e não atrapalha o uso.
