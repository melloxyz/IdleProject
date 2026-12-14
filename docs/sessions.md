# Session data and security checks

Sign in on the game's own page. Each account has a separate local browser profile for cookies, cache and site storage. Closing a panel keeps that profile for the next launch. Keep the app data folder private, including `IdleProject-data` on Windows Portable. A workspace export contains metadata such as names and game addresses. It does not back up sign-in cookies.

## Clear one account

1. Select the game and open the **…** menu beside the intended account. Check the panel first if several accounts have the same name.
2. Choose **Clear session** to clear local cookies, cache and site data while keeping the account entry. Choose **Delete account** to remove the local entry and its session.
3. Confirm the action. If clearing fails, check [local diagnostics](DIAGNOSTICS.md) before assuming the session is gone.

These actions do not delete your account on the game server or sign you out on other devices. Use the game's security settings to manage those sessions.

## What leaves the device

Game pages and sign-in providers receive the information you submit and the cookies their sites use. Pages can also contact third-party services. Catalog refreshes, marketplace requests and update checks contact their respective servers. Review [support reports](SUPPORT.md) before copying, exporting or posting them. Posting a GitHub issue makes its contents public. [Report security issues privately](../SECURITY.md).

## Check a build

Open the pull request's **Checks** tab or the [CI runs](https://github.com/melloxyz/IdleProject/actions/workflows/ci.yml). For a specific commit, look for **App Security / Electron** and its Windows and Linux jobs. They exercise synthetic accounts in Electron. For packaged files, check the matching [distribution build](https://github.com/melloxyz/IdleProject/actions/workflows/build.yml) and [verify your download](distribution.md). A source check alone cannot establish that a particular installer passed an upgrade test.

---

# Dados de sessão e verificações de segurança

Faça login na página do jogo. Cada conta tem um perfil local separado para cookies, cache e dados dos sites. Fechar o painel mantém o perfil para a próxima abertura. Mantenha a pasta de dados do aplicativo em local privado, inclusive `IdleProject-data` no Windows Portable. A exportação do espaço de trabalho inclui metadados como nomes e endereços dos jogos. Ela não salva os cookies de login.

## Limpar uma conta

1. Selecione o jogo e abra o menu **…** ao lado da conta desejada. Confira o painel antes de prosseguir se várias contas tiverem o mesmo nome.
2. Escolha **Limpar sessão** para apagar cookies, cache e dados locais dos sites e manter a conta na lista. Escolha **Excluir conta** para remover a conta da lista e apagar a sessão local.
3. Confirme a ação. Se a limpeza falhar, consulte os [diagnósticos locais](DIAGNOSTICS.md) antes de considerar a sessão apagada.

Essas ações não excluem sua conta no servidor do jogo nem encerram sessões em outros dispositivos. Gerencie essas sessões nas configurações de segurança do jogo.

## O que sai do dispositivo

As páginas do jogo e os provedores de login recebem as informações enviadas e os cookies usados pelos respectivos sites. As páginas também podem contatar serviços de terceiros. A atualização do catálogo, as consultas ao marketplace e a busca por atualizações do aplicativo acessam os respectivos servidores. Revise [relatórios de suporte](SUPPORT.md) antes de copiar, exportar ou publicar. Uma issue pública no GitHub expõe o conteúdo enviado. [Relate falhas de segurança em privado](../SECURITY.md).

## Conferir uma versão

Abra a aba **Checks** da PR ou o [histórico de CI](https://github.com/melloxyz/IdleProject/actions/workflows/ci.yml). No commit desejado, procure **App Security / Electron** e os testes do Windows e Linux. Eles usam contas sintéticas no Electron. Para pacotes, consulte o [build de distribuição](https://github.com/melloxyz/IdleProject/actions/workflows/build.yml) correspondente e [verifique o download](distribution.md). O teste do código-fonte, sozinho, não comprova que um instalador específico passou no teste de atualização.
