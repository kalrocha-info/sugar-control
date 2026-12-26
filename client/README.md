# Sugar Control — Electron/React

Alternativa desktop independente da aplicação principal Python/Flet. A
interface é React/Vite; o processo principal do Electron inicia a API local em
`server/`. Esta versão usa seu próprio banco SQLite e não sincroniza dados com
o Flet, mas o schema é o mesmo: importar/exportar o banco transfere medições e
escalas entre as duas versões.

Escalas clínicas como no Flet: padrão médica fixa (Ideal `70–110 mg/dL`) e
personalizáveis múltiplas com nome (base inicial Ideal `80–130 mg/dL`), uma
ativa de cada vez, mesmos rótulos médicos e só valores diferentes. O separador
**Configurações** reúne Escalas (listar com pré-visualização, ativar, criar,
editar intervalos com pré-visualização, duplicar, repor base e excluir),
Backups e Relatórios PDF. % no alvo, alertas, distribuição, cartões, heatmap
semanal e comentários do PDF seguem a escala ativa; o relatório semanal cobre
de segunda-feira a hoje, com nome de ficheiro em português, como no Flet.

## Requisitos

- Node.js e npm.
- Dependências instaladas nos diretórios `server` e `client`.

Na raiz do projeto:

```powershell
cd server
npm ci
cd ..\client
npm ci
npm run electron:dev
```

`electron:dev` compila a API, inicia o servidor de desenvolvimento Vite e abre
a janela Electron.

## Comandos

Execute na pasta `client`:

```powershell
npm run dev            # inicia somente o servidor Vite
npm run build          # verifica/compila TypeScript e gera o frontend
npm run build:server   # compila a API
npm run lint           # Oxlint
npm test               # lint, testes Node, build do frontend e build da API
npm run electron:pack  # gera pacote Windows sem instalador
npm run electron:build # gera o instalador Windows
```

Os artefatos do Electron são gravados em `client/dist-electron/`.

## Arquitetura e segurança

- `src/`: interface React (com máscaras `dd/mm/aaaa` e `HH:mm`, filtro de 1 dia e cards de métricas diárias).
- `electron/main.cjs`: processo principal, janelas, IPC e ciclo de vida.
- `electron/preload.js`: ponte controlada entre a interface e recursos nativos.
- `../server/src/`: API Express e acesso SQLite.

O Electron cria um token aleatório a cada execução e o entrega somente ao
processo da API. A interface não recebe o token: as chamadas permitidas são
encaminhadas pelo IPC, que valida a origem, os endpoints e os métodos. A janela
usa isolamento de contexto e sandbox; navegação externa é aberta no navegador
do sistema.

A API escuta em `127.0.0.1:3001` por padrão. Consulte
[../server/README.md](../server/README.md) para detalhes da autenticação e das
rotas.

## Dados e instalador

O banco do cliente Electron é isolado em `%APPDATA%\Sugar Control Electron\glucemia.db`. O diretório de backup
padrão é `%APPDATA%\Sugar Control Electron\backups`; a pasta escolhida na
aplicação é persistida nas configurações do Electron. O encerramento normal
tenta criar um backup automático (conservando os 10 mais recentes).

O instalador NSIS pergunta se deve manter o banco encontrado na instalação
anterior do cliente Electron. Se a escolha for removê-lo, uma cópia é feita em
`%APPDATA%\Sugar Control Electron\backups\glucemia_pre_update.db` antes da remoção do
banco ativo. O banco Flet em `%APPDATA%\Sugar Control\glucemia.db` é separado e nunca é tocado pelo cliente Electron.

## Uso web em desenvolvimento

`npm run dev` inicia apenas o frontend. Para testar o frontend no navegador
contra a API local, inicie também o servidor e configure o mesmo
`SUGAR_CONTROL_API_TOKEN` nos processos da API e do Vite. O proxy Vite injeta
esse token somente quando ele está configurado no ambiente. Não inclua o token
no código React nem publique esse proxy como mecanismo de autenticação para
uma implantação de rede. A API atual aceita apenas conexões locais; consulte
[../server/README.md](../server/README.md) antes de expô-la.

## Testes

Na pasta `client`, `npm test` executa:

1. Oxlint.
2. Testes Node em `test/*.test.cjs`.
3. Build TypeScript/Vite do frontend.
4. Build TypeScript da API.
