# Sugar Control

Aplicação local para registar e acompanhar medições de glicemia. O projeto
mantém três componentes independentes para permitir escolher entre desktop e
uma futura implantação web:

| Componente | Tecnologia | Função |
|---|---|---|
| Aplicação principal | Python + Flet | Aplicação desktop recomendada |
| Alternativa desktop | React + Electron | Interface desktop alternativa |
| Backend da alternativa | Node.js + Express + SQLite | API usada pelo Electron e base para uma futura versão web |

As versões Flet e Electron **não partilham nem sincronizam automaticamente** os
seus bancos de dados. Para transferir dados entre elas, use a importação ou
exportação de banco de dados.

## Aplicação principal: Python + Flet

Requer Python e as dependências listadas em `requirements.txt`:

```powershell
python -m pip install -r requirements.txt
python sugar_control_flet.py
```

O Flet e o `flet-charts` estão fixados na mesma versão para manter a
compatibilidade dos gráficos.

### Funcionalidades

- Registo, consulta, edição e remoção de medições.
- Visão geral limitada às cinco medições mais recentes e tela paginada de todos
  os lançamentos.
- Tendências diárias, semanais e mensais em ordem cronológica, com gráfico de
  linha ou de barras e período personalizado.
- Criação, restauração, importação e exportação de backups SQLite (`.db`).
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
python -m unittest -v test_sugar_control_flet.py test_excel_import.py
```

Para criar o executável e o instalador, instale as dependências Python e o
compilador NSIS e execute:

```powershell
.\build_installer.bat
```

O script gera `Sugar Control.exe` e, quando o NSIS está disponível,
`Sugar Control Setup 1.0.4.exe` na raiz do projeto. O instalador instala em
`C:\Program Files\Sugar Control` e solicita elevação do Windows. Ele oferece
atualização, reinstalação e desinstalação: atualizar/reinstalar preserva o
banco em `%APPDATA%`; ao desinstalar, os dados são mantidos por padrão, com
opção explícita para removê-los.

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
# Raiz do projeto
python -m unittest -v test_sugar_control_flet.py test_excel_import.py

# API
cd server
npm test

# Cliente Electron/React
cd ..\client
npm test
```

`npm test` no cliente executa lint, testes Node do cliente, build do frontend e
build da API. Para empacotar o cliente no Windows:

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

Medições de saúde e bancos SQLite são dados sensíveis. Os bancos, planilhas,
executáveis e diretórios de build estão no `.gitignore`; confirme sempre o que
será versionado antes de publicar alterações. Os backups SQLite não são
criptografados.

## Estrutura principal

```text
sugar_control_flet.py       Aplicação desktop Python/Flet
test_sugar_control_flet.py  Testes da aplicação Flet
test_excel_import.py        Testes do parser Excel
requirements.txt            Dependências Python
build_installer.bat         Build do executável e instalador Flet
sugar_control_installer.nsi Script NSIS do instalador Flet
server/                     API Express, banco e importador de manutenção
client/                     Aplicação React/Electron
```
