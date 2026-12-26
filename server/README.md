# API Sugar Control

API local em Node.js, Express e SQLite, usada pela alternativa Electron/React.
Ela também pode servir como base para uma versão web futura, mas atualmente
não é um backend pronto para ser exposto à rede.

## Requisitos e comandos

Requer Node.js/npm. O importador Excel opcional também requer Python e as
dependências de `requirements.txt` na raiz do projeto.

```powershell
npm ci
npm run db:init
npm run dev
```

Comandos disponíveis:

```powershell
npm run dev         # servidor TypeScript em modo watch
npm run build       # compila para dist/
npm start           # inicia a versão compilada
npm test             # build e testes Node
npm run db:init      # cria o schema e os dados de referência
npm run import:excel # importa a planilha local descrita abaixo
```

Por padrão, o servidor usa a porta `3001`, configurável por `PORT`. A execução
isolada armazena o banco em `server/data/glucemia.db`. Quando iniciada pelo
Electron, usa `ELECTRON_USER_DATA\glucemia.db` para manter os dados no perfil
do aplicativo.

## Autenticação e acesso local

Configure `SUGAR_CONTROL_API_TOKEN` no ambiente do processo da API. Todos os
endpoints, exceto `GET /health`, exigem:

```http
Authorization: Bearer <SUGAR_CONTROL_API_TOKEN>
```

Sem token configurado, os endpoints protegidos respondem `503`; token ausente
ou incorreto responde `401`. A API aceita somente hosts locais (`127.0.0.1` e
`localhost`) e faz bind em loopback. O Electron gera um token aleatório por
execução e o injeta no processo da API; o processo de renderização não deve
recebê-lo.

Para desenvolvimento do frontend web no navegador, configure o mesmo token
nos processos do servidor e do Vite: o proxy de desenvolvimento encaminha o
header de autenticação. Não versione o token, não o embuta no frontend e não
exponha diretamente a API à rede. Uma implantação web precisa de autenticação
e de um proxy/backend apropriado.

## Endpoints

Com exceção de `/health`, todos requerem autenticação. Datas usam
`AAAA-MM-DD`; os filtros `from` e `to` são inclusivos quando aplicáveis.

| Método e rota | Uso |
|---|---|
| `GET /health` | Verifica se o serviço responde; não exige token |
| `GET /api/types` | Lista tipos de medição |
| `GET /api/scales` | Lista escalas clínicas (padrão fixa + personalizáveis) com faixas |
| `GET /api/scales/active` | Escala ativa |
| `POST /api/scales` | Cria escala personalizável (`name`, `bounds` opcionais) |
| `GET /api/scales/:id` | Consulta uma escala |
| `PUT /api/scales/:id` | Edita nome/limites de escala personalizável |
| `DELETE /api/scales/:id` | Exclui escala personalizável (nunca a ativa nem a padrão) |
| `POST /api/scales/:id/duplicate` | Duplica uma escala para uma personalizável |
| `POST /api/scales/:id/activate` | Torna a escala a ativa |
| `POST /api/scales/:id/reset` | Repõe os valores base numa personalizável |
| `GET /api/measurements` | Lista medições; aceita `from`, `to`, `type`, `limit` (1–1000), `offset`, `sort` (`asc`/`desc`) e `sort_by` (`date`/`type`/`glucose`) |
| `GET /api/measurements/:id` | Consulta uma medição |
| `POST /api/measurements` | Cria uma medição |
| `PUT /api/measurements/:id` | Atualiza uma medição |
| `DELETE /api/measurements/:id` | Remove uma medição |
| `GET /api/dashboard/summary` | Resumo do painel; % no alvo, alertas e distribuição pelas 9 faixas da escala ativa (`active_scale`, `in_target_count`); aceita `from` e `to` |
| `GET /api/dashboard/trends` | Tendências; aceita `from`, `to` e `interval` (`hour`, `day`, `week`, `month` ou `year`) |
| `GET /api/dashboard/distribution` | Distribuição pelas 9 faixas da escala ativa; aceita `from` e `to` |
| `GET /api/dashboard/by-type` | Agregações por tipo; aceita `from` e `to` |
| `GET /api/dashboard/weekly` | Agregações por dia da semana e hora, classificadas pela escala ativa; aceita `from` e `to` |
| `POST /api/database/backup` | Cria cópia do banco no caminho `destination` informado |
| `POST /api/database/export` | Exporta o banco para `destination` |
| `POST /api/database/import` | Substitui o banco pelo arquivo em `source` |

O corpo para criar ou atualizar uma medição é JSON com `date`, `time`, `type`,
`glucose` e `notes` opcional. Datas (`AAAA-MM-DD`) e horas (`HH:MM` ou
`HH:MM:SS`) passam por validação real de calendário/horário, `:id` exige inteiro
positivo e a glicemia deve ser um inteiro entre `20` e `600`.

Antes de substituir o banco ativo, `POST /api/database/import` valida o schema
SQLite (`measurements` e `measurement_types`) e grava automaticamente um backup
de segurança em `backups\glucemia_pre_import_*.db`. Ainda assim, como as rotas
de banco recebem caminhos de arquivos locais, devem ser usadas apenas por
processos locais confiáveis.

## Importação Excel de manutenção

`npm run import:excel` lê `00_MEDICAO-GLICEMIA.xlsm` na raiz do projeto. A
planilha precisa ter a aba `Medicoes`; os dados começam na linha 2 e são lidos
das colunas B–F: data, hora, tipo, glicemia e observação. O parser usa
`openpyxl` via Python; instale as dependências Python na raiz antes de executar.
Se o comando `python` não apontar para o interpretador correto, defina
`SUGAR_CONTROL_PYTHON` (por exemplo, `..\.venv\Scripts\python.exe`).

O caminho da planilha pode ser passado como argumento
(`npm run import:excel -- caminho/planilha.xlsm`) ou em
`SUGAR_CONTROL_EXCEL_PATH`. Como no Flet, a glicemia é arredondada (não
truncada) e a hora é normalizada para `HH:MM`, para a deduplicação
(`date`, `time`, `type_id` e `glucose`) funcionar entre as duas versões,
incluindo registos antigos com hora `HH:MM:SS`. Esse script é ferramenta de
manutenção e não é incluído no pacote Electron.

As escalas ficam nas tabelas `clinical_scales`/`clinical_scale_bands`, com o
mesmo schema do Flet. A inicialização é idempotente: bases antigas sem
escalas são migradas sem apagar medições, e bases importadas do Flet mantêm
escalas e escala ativa.

## Testes

```powershell
npm test
```

O comando compila o servidor e executa os testes Node em `test/*.test.js`.
