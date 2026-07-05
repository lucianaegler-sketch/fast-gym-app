# FAST GYM — app de treino (Strong & Fast 5k - Iniciante)

Aplicativo web que substitui a planilha `FAST_GYM_3x_Semana (1).xlsx` durante o treino de musculação. Funciona no navegador, é instalável na tela inicial do iPhone (PWA) e funciona **offline**, sem servidor, sem login e sem banco de dados.

## Estrutura do projeto

```
index.html          Estrutura das telas (semana → dia → exercício → concluído)
style.css           Visual do app (claro/escuro, botões grandes, sem tabelas)
app.js              Toda a lógica: navegação, cronômetro, histórico, tema
dados.js            As 12 semanas de treino — é isso que o app carrega (ver nota abaixo)
dados.json          Mesmos dados em .json puro, mantido como referência/export
extract.py          Script Python que gera dados.js e dados.json a partir do .xlsx original
manifest.json        Metadados do PWA (nome, ícone, cor, modo standalone)
service-worker.js   Cache offline do app inteiro
icons/               Ícones do PWA (192px, 512px, apple-touch-icon)
assets/              Ícone/favicon do navegador
```

Não há build, framework ou dependência externa no app: é HTML, CSS e JavaScript puro (o único uso de Python é o script `extract.py`, usado apenas para gerar os dados a partir da planilha — não é necessário para rodar o app).

> **Por que `dados.js` e não só `dados.json`?** O app carrega os dados via `<script src="dados.js">`, não via `fetch("dados.json")`. Isso é proposital: quando você abre o `index.html` com duplo clique (`file://`), o navegador bloqueia `fetch()` de arquivos locais por política de CORS, e o app ficava travado sem mostrar nada. Uma tag `<script>` comum não tem essa restrição, então o app funciona tanto abrindo o arquivo direto quanto rodando num servidor. O `dados.json` continua existindo (o `service-worker.js` cacheia os dois) caso você queira consumir os dados de outra forma no futuro.

## Visual

Interface pensada para parecer um app nativo, não uma planilha:

- Tela de carregamento com o logo do app.
- Indicador de progresso em segmentos (um por item do treino), não uma barra genérica.
- Ícone de halter (força) ou corrida em cada dia/exercício, para identificar o tipo de estímulo de relance.
- Cronômetro de descanso em anel circular animado, em tela cheia, com botões "+15s" e "Pular".
- Modal de confirmação próprio (não usa o `confirm()` do navegador) para sair do treino no meio.
- Modo claro e escuro com ícone de sol/lua que reflete o tema atual, além de seguir a preferência do aparelho por padrão.

## De onde vieram os dados

Todo o conteúdo de `dados.json` foi extraído diretamente da planilha `FAST_GYM_3x_Semana (1).xlsx` (abas "Semana 1_Bloco I" até "Semana 12_Bloco III"), célula por célula. Nenhum exercício, série, repetição, descanso ou texto de instrução foi alterado ou inventado — inclusive nomes com pequenas inconsistências da planilha original (ex: "Cadeixa Flexora") foram mantidos exatamente como estavam.

A aba "PSE" (Percepção Subjetiva de Esforço) também foi importada para `dados.json`, como referência.

A planilha `_FAST - Avaliação Física & Dieta.xlsx` **não foi usada** neste app — ela trata de avaliação física e dieta, fora do escopo do treino em si.

### Conferência da importação

As 12 semanas foram conferidas uma a uma contra a planilha original:

| Semana | Bloco | Dias com treino | Itens (força + corrida) |
|---|---|---|---|
| 1–4 | Bloco 1 | Segunda, Quarta, Sexta | 21 |
| 5–8 | Bloco 2 | Segunda, Quarta, Sexta | 21 |
| 9, 10, 12 | Bloco 3 | Segunda, Quarta, Sexta | 23 |
| 11 | Bloco 3 | Segunda, Quarta, Sexta | 21 (a corrida de sexta é 1 tiro contínuo de 45min, sem aquecimento/desaquecimento separados — assim mesmo na planilha) |

Terça, Quinta, Sábado e Domingo são dias de descanso (sem exercícios) e por isso não aparecem como opção — exatamente como pedido.

## Como usar (fluxo do app)

1. **Escolher a semana** (1 a 12) na tela inicial.
2. **Escolher o dia** — só aparecem os dias que têm treino (Segunda, Quarta, Sexta).
3. **Aquecimento** — tela simples com o nome da rotina, botão "Começar treino".
4. **Um exercício por vez**, mostrando nome, séries × repetições, descanso e esforço alvo. Para cada série: campo de carga, campo de reps realizadas e checkbox "Série concluída".
   - Ao concluir uma série, o **cronômetro de descanso** aparece automaticamente (com base no tempo da planilha) e avança sozinho para a próxima série ao zerar — com som e vibração (quando o aparelho suportar).
   - Nos dias de corrida (Esteira), o campo vira "Velocidade (km/h)" e os "intervalos" seguem a mesma lógica de série + descanso.
   - Sempre que você repetir um exercício, o app mostra **"Último treino"** com a carga e reps da vez anterior — direto do que ficou salvo no seu navegador.
5. Ao terminar todos os exercícios do dia: tela **"Treino concluído"** com o tempo total do treino.

Tudo (carga, reps, data, tempo de treino, observações) é salvo automaticamente no `localStorage` do navegador — não existe login nem envio de dados para fora do aparelho.

## Como rodar

Este app é só HTML/CSS/JS estático, então qualquer servidor local serve. Algumas opções (escolha uma):

- **VS Code**: instale a extensão "Live Server" e clique em "Go Live" com `index.html` aberto.
- **Python**: já está instalado nesta máquina (Python 3.12). Na pasta do projeto, rode `python -m http.server 8080` e acesse `http://localhost:8080`.
- **Node** (se tiver instalado): `npx serve .`

Se algum dia precisar reprocessar a planilha (ex: a Bia atualizar os treinos), rode `python extract.py` na pasta do projeto — ele lê o `.xlsx` e regrava `dados.js` e `dados.json` automaticamente.

> **Pasta `.claude/launch.json`**: define o servidor que a prévia integrada do Claude Code usa para abrir este projeto (`python -m http.server` na porta 8090). Não apague essa pasta — sem ela, a prévia não tem como servir o app e fica em branco.

> **Abrir `index.html` direto com duplo clique (`file://`) funciona normalmente** — dá para escolher semana, dia, marcar séries, usar o cronômetro e navegar até o fim do treino, sem precisar de servidor. A única coisa que não funciona em `file://` é o **service worker (cache offline via PWA)**, porque os navegadores só permitem isso em `http://localhost` ou `https://`. Por isso, para testar o modo offline de verdade e para instalar no iPhone, use um servidor local ou publique o app (próxima seção).

## Como instalar no iPhone

O PWA precisa estar acessível por **HTTPS** (ou `localhost`) para o iPhone reconhecer o app corretamente com ícone, splash e modo offline. O jeito mais simples e gratuito é publicar os arquivos estáticos em um serviço como GitHub Pages, Netlify ou Vercel:

1. Suba a pasta do projeto (todos os arquivos, exceto os `.xlsx`) para um desses serviços — todos aceitam arrastar-e-soltar uma pasta de arquivos estáticos.
2. Copie o link `https://...` gerado.
3. No iPhone, abra esse link no **Safari** (precisa ser o Safari, não Chrome).
4. Toque no botão de compartilhar (ícone de quadrado com seta para cima).
5. Toque em **"Adicionar à Tela de Início"**.
6. Pronto — o ícone "FAST GYM" aparece na tela inicial e abre em tela cheia, como um app nativo, funcionando offline depois do primeiro acesso.

## Observações técnicas

- **Histórico por exercício**: cada exercício de força é identificado pelo próprio nome (ex: "Afundo"), então o "Último treino" aparece mesmo trocando de semana. Nos dias de corrida, os 3 trechos de "Esteira" (aquecimento, tiro principal, desaquecimento) são rastreados separadamente, na ordem em que aparecem no dia.
- **Cronômetro**: os tempos de descanso da planilha (`1min`, `1:30min`, `2min`, `3min PSE 2-3`, etc.) são interpretados automaticamente para contagem regressiva em segundos.
- **Tema claro/escuro**: segue a preferência do aparelho por padrão, mas pode ser trocado a qualquer momento pelo botão no topo — a escolha fica salva.
- Nenhum dado sai do aparelho: não há backend, API ou envio de analytics.
- **Rede de segurança contra erros**: se algo inesperado quebrar durante o carregamento (um erro de script, uma Promise rejeitada sem tratamento), o app captura isso globalmente e mostra uma mensagem amigável na tela em vez de ficar travado sem explicação nenhuma.
