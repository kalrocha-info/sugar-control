# Sugar Control - Electron/React

Esta versão é uma implementação separada da aplicação Python/Flet.
Ela pode ser usada como alternativa desktop ou como base de interface para
uma futura versão web.

## Desenvolvimento

```powershell
npm run electron:dev
```

O comando compila o servidor, inicia o Vite em `http://localhost:5173`
e abre a aplicação Electron.

## Comandos

```powershell
npm run build          # compila frontend
npm run build:server   # compila API
npm run lint           # executa Oxlint
npm run test           # lint, build e compilação da API
npm run electron:build # gera instalador Windows
npm run electron:pack  # gera pacote não instalado
```
