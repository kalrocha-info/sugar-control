# Sugar Control

Aplicação local para registar e acompanhar medições de glicemia. O projeto
mantém três componentes independentes para permitir escolher entre desktop e
uma futura implantação web:

| Componente | Tecnologia | Função |
|---|---|---|
| Aplicação desktop oficial | Python + Flet | Aplicação desktop principal (`Sugar Control`) |
| Base WebApp / alternativa local | React + Vite (+ Electron opcional) | Interface web em `client/` e base da futura versão web |
| Backend / API | Node.js + Express + SQLite | API em `server/` usada pelo cliente React e base do futuro WebApp |

As versões Flet e Electron **não partilham nem sincronizam automaticamente** os
seus bancos de dados. Para transferir dados entre elas, use a importação ou
exportação de banco de dados.

## Aplicação principal: Python + Flet

Requer Python e as dependências listadas em `requirements.txt`. Recomenda-se usar
o ambiente virtual `.venv` na raiz do projeto:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe sugar_control_flet.py
```

O `flet`, `flet-charts`, `flet-desktop` e `flet-cli` devem permanecer fixados na
mesma versão (`1.1.4`) para manter a compatibilidade dos gráficos e do empacotamento.

### Funcionalidades

- Registo, consulta, edição e remoção de medições (faixa válida de `20–600 mg/dL`).
- Escalas de classificação clínica com rótulos médicos (Hipoglicemia
  extrema/grave/moderada, Alerta de hipoglicemia, Normoglicemia / No alvo,
  Hiperglicemia leve/moderada/grave/extrema): escala **padrão médica** fixa
  (Ideal `70–110 mg/dL`) e escalas **personalizáveis** múltiplas, com nome,
  editáveis, duplicáveis e excluíveis (nunca a ativa nem a padrão). A base
  inicial personalizável tem Ideal `80–130 mg/dL` e é a ativa por omissão.
  A escala ativa classifica o rótulo/cor dos cartões e os comentários do PDF.
  O **% no alvo** é a percentagem de medições na faixa Ideal (Normoglicemia)
  da escala ativa, e os alertas e a distribuição por faixas seguem a mesma
  escala — os rótulos médicos são iguais na padrão e nas personalizáveis,
  só variam os valores dos intervalos.
- Campos de data (`dd/mm/aaaa`) e hora (`HH:mm`) preenchidos automaticamente
  com a data e hora atuais (editáveis), com máscara de entrada e bloqueio
  imediato com mensagem explicativa ao tentar inserir valores fora do padrão.
- Filtro de período por intervalo (`De` / `Até`), atalhos rápidos e consulta de
  um único dia (`Dia (1 dia)` com máscara `dd/mm/aaaa` e atalho `Hoje`).
- Visão geral com cards de resumo (total, média, **dias com medições**,
  **média de medições por dia**, **média de glicemia por dia**, HbA1c estimada,
  % no alvo e alertas), as cinco medições mais recentes e tela paginada de
  todos os lançamentos (com ordenação por data, tipo ou glicemia).
- Tendências diárias, semanais e mensais em ordem cronológica, com gráfico de
  linha ou de barras e legendas horizontais no eixo Y, além de distribuição por
  faixas e médias por tipo.
- Separador **Configurações** com três áreas: Escalas (listar, ativar, criar,
  editar intervalos com pré-visualização, duplicar, repor valores base e
  excluir), Backups e Relatórios PDF.
- Relatórios PDF semanais e mensais multipágina com acentuação em português,
  comentários classificados pela escala ativa e aviso de monitoramento pessoal.
- Criação, restauração, importação e exportação de backups SQLite (`.db`).
  As escalas ficam guardadas na base de dados e viajam com o backup; bases
  antigas são migradas automaticamente ao arrancar ou ao restaurar/importar,
  sem apagar medições.
- Importação de planilhas Excel compatíveis (`.xlsx` e `.xlsm`) com a aba
  `Medicoes`; os dados começam na linha 2, com data, hora, tipo e glicemia nas
  colunas B–E e observações opcionais na F. O formato legado `.xls` não é
  suportado pelo parser `openpyxl`.

### Banco de dados e backups Flet

O banco e as configurações ficam no perfil do usuário:

```text
%APPDATA%\Sugar Control\glucemia.db
%APPDATA%\Sugar Control\settings.json
```

Por padrão, os backups são gravados em `%APPDATA%\Sugar Control\backups`.
É possível escolher outra pasta na aplicação ou definir
`SUGAR_CONTROL_BACKUP_DIR`. Um backup é tentado ao fechar normalmente o app;
ao criar backups, a aplicação conserva os dez mais recentes. Fechamentos
forçados podem impedir o backup automático.

### Testes e instalador Flet

```powershell
.\.venv\Scripts\python.exe -m unittest -v test_clinical_scales.py test_sugar_control_flet.py test_excel_import.py
```

Para criar o executável e o instalador, instale também as dependências de
empacotamento no `.venv` (`flet-desktop==1.1.4`, `flet-cli==1.1.4` e `pyinstaller`)
e o compilador NSIS, e execute:

```powershell
.\build_installer.bat
```

O script prioriza automaticamente o `.venv\Scripts` do projeto e gera
`Sugar Control.exe` e, quando o NSIS está disponível,
`Sugar Control Setup 1.0.5.exe` na raiz do projeto (compilado em modo Unicode com
entrada UTF-8). O instalador instala em `C:\Program Files\Sugar Control` e
solicita elevação do Windows. Ele oferece atualização, reinstalação e
desinstalação: atualizar/reinstalar preserva o banco em
`%APPDATA%\Sugar Control`; ao desinstalar, os dados do usuário são mantidos por
padrão, com opção explícita para removê-los.

## Alternativa desktop: Electron + React

Instale Node.js/npm e as dependências de ambos os pacotes:

```powershell
cd server
npm ci
cd ..\client
npm ci
npm run electron:dev
```

O comando compila a API e inicia o Vite e o Electron. O guia específico está em
[client/README.md](client/README.md).

A versão Electron espelha as escalas do Flet: escala padrão médica fixa
(Ideal `70–110 mg/dL`), escalas personalizáveis múltiplas com nome (base
inicial Ideal `80–130 mg/dL`), uma ativa de cada vez, mesmos rótulos médicos
nas duas e só valores diferentes. O separador **Configurações** reúne Escalas
(listar, ativar, criar, editar intervalos com pré-visualização, duplicar,
repor base e excluir), Backups e Relatórios PDF. O **% no alvo**, os alertas,
a distribuição, os cartões, o heatmap semanal e os comentários do PDF seguem
a escala ativa. O relatório semanal cobre de segunda-feira a hoje, como no
Flet.

O banco Electron é independente do banco Flet e fica em
`%APPDATA%\Sugar Control Electron\glucemia.db` (separado do `%APPDATA%\Sugar Control\glucemia.db` do Flet). Backups automáticos são tentados ao
encerrar normalmente a aplicação (mantendo os 10 mais recentes); a pasta padrão é
`%APPDATA%\Sugar Control Electron\backups` e pode ser alterada na aplicação.
Ao instalar uma versão Electron sobre uma instalação existente do Electron, o instalador
pergunta se deve manter o banco. Se a opção for removê-lo, o instalador cria
antes uma cópia em `backups\glucemia_pre_update.db`.

## API: Node.js + Express

A API fica em `server/` e é usada pela aplicação Electron. O guia de instalação,
configuração, autenticação, rotas e importador está em
[server/README.md](server/README.md).

Por segurança, a API escuta apenas em `127.0.0.1`, rejeita hosts externos e
exige `SUGAR_CONTROL_API_TOKEN` em todos os endpoints, exceto `/health`. O
Electron gera um token aleatório por execução, mantém-no no processo principal
e encaminha as operações permitidas por IPC. Não exponha a API nem coloque o
token no código do frontend ou em arquivos versionados.

## Testes e builds

Os testes Python e Node são independentes:

```powershell
# Raiz do projeto (usando o ambiente .venv)
.\.venv\Scripts\python.exe -m unittest -v test_clinical_scales.py test_sugar_control_flet.py test_excel_import.py

# API
cd server
npm test

# Cliente React/Electron
cd ..\client
npm test
```

`npm test` no cliente executa lint, testes Node do cliente, build do frontend e
build da API. Os testes Python e do servidor executam os mesmos casos de
`tests/parity-cases.json` (classificação, distribuição, alertas e % no alvo),
provando que Flet e Electron dão os mesmos resultados com os mesmos dados. Para empacotar o cliente no Windows:

```powershell
cd client
npm run electron:build
```

O instalador Electron é gerado em `client\dist-electron`; para gerar apenas o
pacote sem instalador, use `npm run electron:pack`.

## Caminho para uma versão web

A interface React pode ser servida em modo web, mas a implantação web ainda
precisa de configuração própria. A API atual foi projetada para uso local:
escuta em loopback, exige token e não habilita CORS. Uma implantação acessível
pela rede precisa de um proxy/backend seguro que proteja o token, autenticação
de usuários, política de acesso e estratégia de backups e concorrência. Não
envie o token da API ao navegador.

## Dados e privacidade

Medições de saúde e bancos SQLite são dados sensíveis. Este software destina-se
apenas a monitoramento pessoal e não substitui aconselhamento médico profissional.
O `.venv`, bancos, planilhas, executáveis e diretórios de build estão no
`.gitignore`; confirme sempre o que será versionado antes de publicar
alterações. Os backups SQLite não são criptografados.

## Estrutura principal

```text
sugar_control_flet.py       Aplicação desktop Python/Flet
clinical.py                 Faixas, rótulos médicos e escalas de classificação
test_clinical_scales.py     Testes das escalas, migração e paridade
tests/parity-cases.json     Casos de paridade partilhados Flet/Electron
test_sugar_control_flet.py  Testes da aplicação Flet
test_excel_import.py        Testes do parser Excel
requirements.txt            Dependências Python
build_installer.bat         Build do executável e instalador Flet
sugar_control_installer.nsi Script NSIS do instalador Flet
server/                     API Express, banco e importador de manutenção
client/                     Aplicação React/Electron
```
