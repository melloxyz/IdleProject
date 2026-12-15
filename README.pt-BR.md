<p align="center">
  <img src="assets/icon.png" width="96" height="96" alt="Logo do IdleProject">
</p>
<h1 align="center">IdleProject</h1>
<p align="center">Um app desktop para organizar jogos idle de navegador e usar cada conta em sua própria sessão.</p>
<p align="center"><a href="README.md">English</a> · <a href="README.pt-BR.md">Português (Brasil)</a></p>
<p align="center"><strong><a href="https://github.com/melloxyz/IdleProject/releases/latest">Baixar o IdleProject</a></strong></p>
<p align="center">
  <a href="https://github.com/melloxyz/IdleProject/releases/latest"><img src="https://img.shields.io/github/v/release/melloxyz/IdleProject" alt="Release mais recente"></a>
  <a href="https://github.com/melloxyz/IdleProject/actions/workflows/ci.yml"><img src="https://github.com/melloxyz/IdleProject/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI na main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/melloxyz/IdleProject" alt="Licença MIT"></a>
</p>

## Visão geral

O IdleProject reúne jogos e contas em um só lugar para quem joga vários títulos idle ou usa mais de uma conta. Adicione um jogo pelo endereço e mantenha o login ao reabrir a sessão.

- Organize os jogos em abas e mantenha os cookies e dados de cada conta em uma sessão persistente própria.
- Distribua as sessões lado a lado ou em grade. Silencie, ajuste o zoom, recarregue ou abra cada sessão em uma janela separada.
- Acompanhe o uso de CPU e memória, configure atalhos e importe ou exporte seu espaço de trabalho.

## Benchmarks de desempenho

Consulte as medições de CPU, memória e continuidade das sessões, com hardware documentado, comandos reproduzíveis e evidências no [relatório de desempenho](docs/performance.pt-BR.md). Os resultados são sintéticos e não garantem o consumo em jogos reais.

## Download e plataformas suportadas

Escolha o pacote para seu sistema em **Assets**, na [release pública mais recente](https://github.com/melloxyz/IdleProject/releases/latest).

- **Windows (x64)** — Instalador Setup (`-setup-x64.exe`) ou executável Portable (`-portable-x64.exe`).
- **macOS** — Imagem de disco para Apple silicon (`-mac-arm64.dmg`) ou Intel (`-mac-x64.dmg`).
- **Linux (x64)** — AppImage (`-linux-x86_64.AppImage`).

Os pacotes não são assinados. Consulte o [guia de download e atualização](docs/distribution.md) para verificar o arquivo, atualizar ou voltar a uma versão anterior.

### Primeiros passos

1. Abra o IdleProject, selecione **Nova aba** e informe o endereço do jogo.
2. Selecione **Adicionar conta**, dê um nome à conta e escolha **Iniciar**.
3. Entre na sua conta do jogo nessa sessão. Repita para cada conta que quiser usar.

Veja [dados de sessão e verificações de segurança](docs/sessions.md#dados-de-sess%C3%A3o-e-verifica%C3%A7%C3%B5es-de-seguran%C3%A7a) para saber o que fica no dispositivo e como limpar uma conta.

### Em desenvolvimento

O IdleProject está em desenvolvimento na série 0.x. A próxima navegação de Catálogo e Mods terá páginas dedicadas para descobrir jogos e gerenciar Mods de jogos fora das Configurações. Consulte o [guia da central de Mods](docs/extensions/CENTER.md). Extensões de navegador são uma funcionalidade distinta planejada. Essas mudanças de navegação ainda não foram publicadas. Veja no [changelog](CHANGELOG.md) as mudanças na `main`. As versões marcadas como **Pre-release** no [histórico de releases](https://github.com/melloxyz/IdleProject/releases) são prévias.

## Desenvolvimento e contribuição

Instale o Node.js 24 e verifique se o Corepack está disponível. Execute os comandos a partir da raiz do repositório.

```sh
corepack pnpm@10.34.0 install --frozen-lockfile
corepack pnpm@10.34.0 dev
```

Execute os testes com `corepack pnpm@10.34.0 test`.

Abra pull requests para a `main` e use a [lista de verificação do PR](.github/PULL_REQUEST_TEMPLATE.md). Consulte o [guia de design da interface](DESIGN.md), a [arquitetura e os limites das extensões](docs/extensions/CONTRACT.md) e o [guia do SDK de extensões](docs/extensions/SDK.md).

## Suporte, licença e créditos

Pesquise ou relate problemas no [GitHub Issues](https://github.com/melloxyz/IdleProject/issues). Inclua a versão do app, o sistema operacional, o tipo de pacote e os passos para reproduzir. Remova dados pessoais de logs e capturas de tela.

O IdleProject é mantido de forma independente por melloxyz sob a [licença MIT](LICENSE). O projeto começou como um fork do [Idle Manager de MatheusBBarni](https://github.com/MatheusBBarni/idle-manager) no [commit de origem `c5e09fb` (v0.5.2)](https://github.com/MatheusBBarni/idle-manager/commit/c5e09fba22c64f79b5672d22dbb617cb4ea03e04). A licença preserva o aviso de direitos autorais e o termo de permissão originais.
