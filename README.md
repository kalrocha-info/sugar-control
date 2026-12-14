# Sugar Control

Sugar Control é um aplicativo para registro e análise de glicemia.
O projeto mantém produtos separados para avaliar qual implantação usar:

1. **Flet/Python** - aplicação desktop principal e recomendada.
2. **Electron/React** - base desktop alternativa e candidata para evolução web.
3. **API Node.js/Express** - backend reutilizável da base Electron.

## Versão principal: Python + Flet

Arquivo principal: [sugar_control_flet.py](./sugar_control_flet.py)

```powershell
python sugar_control_flet.py
```

Requisitos sugeridos:

```powershell
python -m pip install flet
```

O banco do Flet fica em:

```text
%APPDATA%\Sugar Control\glucemia.db
```

Esta versão usa SQLite diretamente, sem depender do servidor Node.js.

### Testes do Flet

```powershell
python -m unittest -v test_sugar_control_flet.py
```

### Gerar executável e instalador Flet

```powershell
build_installer.bat
```

O instalador Flet instala em `C:\Program Files\Sugar Control` e solicita confirmação
de administrador do Windows (UAC). Ele detecta a instalação atual e oferece:

- **Atualizar:** substitui os arquivos do programa e preserva o banco em
  `%APPDATA%\Sugar Control\glucemia.db`.
- **Reinstalar do zero:** reinstala os arquivos do programa, mantendo o banco.
- **Desinstalar:** remove o programa; os dados são mantidos por padrão, com opção
  explícita para removê-los também.

## Versão Electron/React

Esta versão é separada da aplicação Flet e não é necessária para executá-la.

```powershell
cd client
npm install
npm run electron:dev
```

O código React fica em `client/src`, o empacotamento em `client/electron`
e o backend em `server/src`.

```powershell
cd server
npm install
npm test

cd ../client
npm install
npm test
npm run electron:build
```

## Caminho para web app

A API Express existente pode servir como base para uma versão web:

- manter autenticação separada do desktop;
- publicar o frontend React em modo web;
- configurar o mesmo banco ou um banco remoto;
- declarar `/api` no Vite em vez de um endereço local exclusivo do Electron;
- tratar backup, concorrência e sincronização antes de permitir vários usuários.

O Flet também pode ser executado como aplicação web em experimentos futuros,
mas o caminho recomendado começa pela API já separada do Electron.

## Banco e importação

Planilha-fonte local (não versionada por conter dados potencialmente sensíveis):

- `00_MEDICAO-GLICEMIA.xlsm`

Importação pela versão Node.js:

```powershell
cd server
npm run db:init
npm run db:seed
npm run import:excel
```

## Estrutura

```text
sugar_control_flet.py       Aplicação desktop Python/Flet
build_installer.bat         Empacotamento Flet
server/                     API Express/SQLite
client/                     Aplicação React/Electron
00_MEDICAO-GLICEMIA.xlsm    Fonte/importação local, excluída do Git
```

Os diretórios `build/`, `dist/`, `dist-electron/` e os executáveis são artefatos
gerados. Os arquivos-fonte são os descritos acima.
