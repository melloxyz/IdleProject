[English](README.md) | [Português (Brasil)](README.pt-BR.md)

<img src="assets/icon.png" alt="Logo do IdleProject (Painel)" width="96" height="96">

# IdleProject

IdleProject é um aplicativo desktop para organizar jogos idle de navegador e manter várias contas em sessões separadas e persistentes.

**[Baixe a versão mais recente](https://github.com/melloxyz/IdleProject/releases/latest)**

## O que você pode fazer

- Organize os jogos em abas usando os endereços de cada site. Cada conta mantém seus próprios cookies e dados no armazenamento local do Chromium.
- Organize as sessões em grade, visualização única, colunas, linhas ou disposição livre. Ajuste o zoom, silencie, recarregue ou abra cada sessão em uma janela separada.
- Monitore o uso de CPU e memória, configure atalhos de teclado e o ícone da bandeja e mantenha o computador acordado enquanto as sessões estiverem ativas.
- Importe e exporte seu espaço de trabalho ou sua lista de jogos. Escolha o tema claro ou escuro e use o app em inglês, português do Brasil, espanhol ou chinês simplificado.

O IdleProject guarda seu espaço de trabalho e os dados das sessões no próprio dispositivo. Os sites dos jogos continuam acessando seus próprios serviços.

## Download e plataformas suportadas

Na [página da versão mais recente](https://github.com/melloxyz/IdleProject/releases/latest), escolha o pacote para seu sistema na seção **Assets**.

| Plataforma | Pacote publicado |
| --- | --- |
| Windows x64 | Instalador (`-setup-x64.exe`) ou executável portátil (`-portable-x64.exe`) |
| macOS Intel ou Apple silicon | Imagem de disco (`-mac-x64.dmg` para Intel, `-mac-arm64.dmg` para Apple silicon) |
| Linux x64 | AppImage (`-linux-x86_64.AppImage`) |

O IdleProject está em desenvolvimento na série 0.x. No [histórico de versões](https://github.com/melloxyz/IdleProject/releases), as versões marcadas como **Pre-release** são prévias para testes. Para uso diário, escolha a versão regular mais recente.

Os pacotes não têm assinatura digital. Consulte o [guia de download e atualização (em inglês)](docs/distribution.md) para verificar a procedência e o SHA-256 dos arquivos, conhecer as limitações de cada plataforma e fazer backup da versão portátil. Mantenha as proteções do sistema operacional ativas.

## Primeiros passos

1. Abra o app e escolha **Nova aba** para adicionar um jogo pelo endereço do site.
2. Escolha **Adicionar conta**, dê um nome à sessão e selecione **Iniciar**.
3. Entre na sua conta pelo site do jogo dentro da sessão. Adicione outra conta para usar um login separado no mesmo jogo.

As versões distribuídas consultam o GitHub e mostram o link do pacote correspondente em **Configurações → Atualizações**. Baixe e instale as atualizações manualmente. O guia explica como [atualizar e voltar à versão anterior (em inglês)](docs/distribution.md#update-manually).

## Desenvolvimento local

Instale o Node.js 24 e confira se o Corepack está disponível. Os comandos usam o pnpm 10.34.0, versão fixada em [`package.json`](package.json).

```sh
git clone https://github.com/melloxyz/IdleProject.git
cd IdleProject
corepack pnpm@10.34.0 install --frozen-lockfile
corepack pnpm@10.34.0 dev
```

Rode as verificações relevantes antes de abrir um pull request.

```sh
corepack pnpm@10.34.0 lint
corepack pnpm@10.34.0 test
corepack pnpm@10.34.0 typecheck:node
corepack pnpm@10.34.0 typecheck:web
corepack pnpm@10.34.0 build
```

A interface desktop usa Electron e React. O estado do espaço de trabalho é gerenciado por reducers em TypeScript compartilhado. Para mudanças nas sessões, rode `corepack pnpm@10.34.0 verify:isolation` após o build para verificar o isolamento dos cookies e do armazenamento local em um perfil temporário.

## Como contribuir

Crie um fork do repositório e envie um pull request para a `main`. Mantenha a mudança focada e explique o que mudou, como testar e quais verificações você rodou. Para mudanças perceptíveis a quem usa o app, adicione uma entrada em **Unreleased** no [changelog](CHANGELOG.md). O [guia de releases (em inglês)](docs/distribution.md#release-maintenance) cobre versionamento e publicação.

## Onde reportar problemas

Pesquise nas [issues do GitHub](https://github.com/melloxyz/IdleProject/issues) antes de abrir um relato. Inclua a versão do IdleProject, o sistema operacional e a arquitetura, o tipo de pacote, os passos para reproduzir e os comportamentos esperado e observado. Remova informações pessoais de logs e capturas de tela. Mantenha os dados das sessões e as pastas do perfil em privado.

## Licença

O IdleProject é mantido de forma independente por melloxyz e distribuído sob a [licença MIT](LICENSE). O projeto começou como um fork do [Idle Manager de MatheusBBarni](https://github.com/MatheusBBarni/idle-manager) no commit de origem `c5e09fba22c64f79b5672d22dbb617cb4ea03e04` (v0.5.2). A licença preserva o aviso de direitos autorais e o termo de permissão originais.
