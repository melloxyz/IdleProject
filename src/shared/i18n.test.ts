import { describe, expect, it } from 'vitest'
import {
  chromeAriaLocale,
  chromeHtmlLang,
  formatBytes,
  formatCpu,
  MESSAGE_KEYS,
  t,
  type MessageKey
} from './i18n'
import { LOCALES } from './types'

const shared = new Set<MessageKey>([
  'appName',
  'cpu',
  'ram',
  'fps',
  'gpu',
  'version',
  'online',
  'layout',
  'urlPlaceholder',
  'localePt',
  'localeEn',
  'localeEs',
  'localeZhHans'
])

const frozenEn: Record<Exclude<MessageKey, 'localeEs' | 'localeZhHans' | 'updates' | 'updateCheck' | 'updateDownload' | 'updateInstall' | 'updateRetry' | 'updateCancelling' | 'updateOpenRelease' | 'updateManualHint' | 'updateChecking' | 'updateCurrent' | 'updateAvailable' | 'updateDownloaded' | 'updateDeferred' | 'updateInstalling' | 'updateDevelopment' | 'updateManualPackage' | 'updateNotConfigured' | 'updateIdle' | 'updateCheckError' | 'updateDownloadError' | 'updateInstallError' | 'updateInstalledVersion' | 'updateNotes' | 'updateConsent'>, string> = {
  updateOpenSetup: "Download Setup",
  updateSetupHint: "Download the official Setup. Verify the package, back up your profile, exit IdleProject (including the tray), then run Setup over the existing installation. Do not uninstall first.",
  whatsNewTitle: "What's new",
  whatsNewContinue: "Continue",
  whatsNewSaveError: "Could not save acknowledgement. Try again.",
  supportTitle: "Help & Support",
  supportQuestion: "How can we help?",
  supportHelp: "I need help",
  supportHelpDesc: "Find safe steps for common problems.",
  supportBug: "Report a problem",
  supportBugDesc: "Describe something that is not working.",
  supportSuggestion: "Suggest an improvement",
  supportSuggestionDesc: "Share an idea to improve IdleProject.",
  supportOther: "Other feedback",
  supportOtherDesc: "Tell us about your experience.",
  supportSummary: "Title",
  supportActual: "What happened?",
  supportDesired: "What would you improve?",
  supportDescription: "Describe your feedback",
  supportExpected: "What should have happened? (optional)",
  supportSteps: "Steps to reproduce, if known (optional)",
  supportPrivacy: "Do not enter passwords, tokens, account details or other private information. Nothing is sent.",
  supportRequired: "Enter a title and description within the limits.",
  supportReview: "Review draft",
  supportBack: "Back",
  supportEdit: "Edit draft",
  supportLocalOnly: "Local report only. Nothing is submitted. Review the exact content before exporting.",
  supportBundleMetadata: "App version, operating system and architecture",
  supportBundleEvents: "Recent diagnostic events (up to 50 in 24 hours)",
  supportBundleExtensions: "Verified public Mods and versions",
  supportBundleFormat: "Report format",
  supportBundleText: "Plain text (.txt)",
  supportBundleJson: "Structured JSON (.json)",
  supportBundlePreparing: "Preparing report…",
  supportBundleFailed: "Could not prepare the report. Edit the draft and try again.",
  supportBundleRedaction: "Recognizable sensitive text is masked where possible. Review and remove any remaining private information.",
  supportBundleRedactions: "Automatic replacements:",
  supportBundleConfirm: "I reviewed this exact report and want to export it locally.",
  supportBundleCopy: "Copy report",
  supportBundleSave: "Save report",
  supportBundleCopied: "Report copied to clipboard.",
  supportBundleSaved: "Report saved locally.",
  supportBundleCancelled: "Export cancelled. Review again before exporting.",
  supportBundleExportFailed: "Export could not be completed. Choose a new file outside app data and review again.",
  supportBundleAgain: "Review again",
  supportBundlePartial: "Some diagnostic records could not be included.",
  supportBundleEmpty: "No recent diagnostic events are available.",
  supportBundleUnavailable: "Diagnostic events could not be collected.",
  supportBundleExtensionsUnavailable: "Verified Mod information is unavailable.",
  supportBundleSchema: "The exported report uses stable English field labels.",
  supportBundleNoOverwrite: "Choose a new file. Existing files will not be overwritten.",
  supportDestination: "Report destination",
  supportDestinationLocal: "Local report (default)",
  supportDestinationPublic: "Public GitHub issue",
  supportPublicWarning: "Public issues are visible to everyone. Do not post vulnerabilities, secrets or private account information. Automatic masking is not a guarantee of anonymity.",
  supportPublicInstructions: "Review the exact Markdown below. The app only copies it and opens the official form; sign in to GitHub, enter a safe title, paste the report and submit it yourself.",
  supportPublicDestination: "Official destination",
  supportPublicConfirm: "I reviewed this exact report and understand that posting it on GitHub makes it public.",
  supportPublicHandoff: "Copy report and open GitHub",
  supportPublicOpened: "Report copied and browser launch requested. No issue has been submitted.",
  supportPublicCopyFailed: "Could not copy the report. The browser was not opened. Review again or export locally.",
  supportPublicOpenFailed: "Report copied, but the browser could not be opened. Retry opening or use the official address manually.",
  supportPublicCancelled: "Report copied, but opening was cancelled. Review again if needed.",
  supportPublicRetry: "Open GitHub again",
  supportPublicLocalFallback: "Use local report instead",
  supportPublicManual: "If the form is unavailable, open this official address in your browser and choose the matching form. Clipboard contents may be synced by your operating system.",
  supportPublicStale: "Review expired or unavailable. Review again before continuing.",
  supportSecurity: "Report a security vulnerability",
  supportSecurityDesc: "Use a separate confidential reporting channel, not a public issue.",
  supportSecurityInstructions: "Open the official repository Security page. Sign in to GitHub, read the security policy and choose Report a vulnerability under Advisories. Do not post vulnerabilities or secrets publicly. The app does not collect or copy a report for this action. If private reporting is unavailable, follow the policy without sharing sensitive details publicly.",
  supportSecurityOpen: "Open security page",
  supportSecurityOpened: "Browser launch requested. No report has been submitted.",
  supportSecurityFailed: "Could not open the security page. Open the official address below manually or try again.",
  supportSecurityBusy: "Opening the security page...",
  supportExtra: "Optional context",
  supportVersion: "App version",
  supportPlatform: "Operating system and architecture",
  supportCode: "Error code and observation time",
  supportUnavailable: "Unavailable",
  supportDiscardTitle: "Discard this draft?",
  supportDiscardBody: "Closing discards your draft. Files or clipboard content you already exported remain outside the app.",
  supportDiscard: "Discard draft",
  supportKeep: "Keep editing",
  supportClose: "Close",
  supportRecoveryGeneric: "Try the existing recovery controls and review local diagnostics. Do not delete session data to troubleshoot.",
  supportRecoveryGame: "Try reloading the affected game using its existing controls.",
  supportRecoveryRestart: "If the interface remains unresponsive, close the app normally and reopen it when safe.",
  supportRecoveryStorage: "Check available disk space and write permissions. Keep your existing data.",
  supportRecoveryUpdate: "Open Updates in Settings and retry the check when your connection is available.",
  supportRecoveryCatalog: "Refresh the relevant catalog using its existing controls. Do not bypass verification.",
  supportRecoveryClock: "Check your system date and time, then retry the catalog refresh.",
  supportRecoveryExtension: "Review the Mod status and permissions on the Mods page before retrying.",
  supportDiagnosticsFailed: "Could not open local diagnostics.",
  appName: 'IdleProject',
  newTab: 'New tab',
  closeTab: 'Close tab',
  removeGameTab: 'Remove game',
  removeGameTabBody: 'This will stop all accounts in this tab, remove their local sessions (cookies and site data), and delete the tab. To play again, add the game and accounts again. This cannot be undone.',
  removeGameTabAccounts: 'Accounts to remove',
  reopenTab: 'Reopen tab',
  renameTab: 'Rename tab',
  deleteTab: 'Delete tab',
  deleteTabWipe: 'Delete tab and wipe accounts',
  addAccount: 'Add account',
  startAccount: 'Start',
  stopAccount: 'Close panel',
  startAll: 'Start all',
  stopTab: 'Stop this tab',
  stopFarm: 'Stop whole farm',
  restoreLastSet: 'Restore last set',
  renameAccount: 'Rename',
  recolor: 'Color',
  deleteAccount: 'Delete account',
  clearSession: 'Clear session',
  popOut: 'Pop out',
  popIn: 'Return to window',
  mute: 'Mute',
  unmute: 'Unmute',
  reload: 'Reload',
  reloadAll: 'Reload all',
  back: 'Back',
  forward: 'Forward',
  home: 'Home',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomReset: 'Reset zoom',
  layout: 'Layout',
  layoutGrid: 'Auto grid',
  layoutSingle: 'Single',
  layoutColumns: 'Columns',
  layoutRows: 'Rows',
  layoutFree: 'Free',
  settings: 'Settings',
  language: 'Language',
  theme: 'Theme',
  themeDark: 'Dark',
  themeLight: 'Light',
  launchAtStartup: 'Launch at startup',
  blockSleepWhileRunning: 'Block OS sleep while running',
  importWorkspace: 'Import workspace',
  exportWorkspace: 'Export workspace',
  importGameList: 'Import game list',
  exportGameList: 'Export game list',
  createTabTitle: 'New game tab',
  createTabName: 'Tab name',
  createTabUrl: 'Base URL',
  createAccountTitle: 'New account',
  createAccountName: 'Display name',
  cancel: 'Cancel',
  gameAccountLimit: 'Local limit for {game}: {count} / {limit}. Each game has its own limit.',
  gameProfileLimit: '{game} allows one game page per account profile. Open pages in this profile: {count} / {limit}.',
  gameLimitTerms: 'View game terms',
  create: 'Create',
  save: 'Save',
  confirm: 'Confirm',
  online: 'Online',
  closed: 'Closed',
  emptyTitle: 'Add a game',
  emptyBody: 'Create a tab with the game URL, then start isolated accounts inside it.',
  emptyCta: 'Create tab',
  noRunning: 'No running panels',
  noRunningBody: 'Start an account to load its isolated session here.',
  poppedOut: 'In another window',
  statusReady: 'Ready',
  runtimeInterfaceFailed: "Interface failed",
  runtimeReloadHint: "Reload the interface. Saved data and game sessions are preserved.",
  runtimeReload: "Reload interface",
  runtimeDiagnostics: "Diagnostics",
  runtimeWorkspaceSaveFailed: "Workspace could not be saved. The previous saved version was preserved. Check disk space and permissions.",
  runtimeShellStopped: "The interface could not recover. Close and reopen the application. Your saved workspace is preserved.",
  runtimeWorkspaceExportFailed: "Workspace export failed. Select a writable destination outside the internal workspace files.",
  runtimeWorkspaceRefreshFailed: "Workspace imported and saved. Restart the application to refresh the views.",
  runtimeWorkspaceImportFailed: "Workspace import failed. The current workspace was not replaced. Check the file format, version and disk permissions.",
  runtimeGameListImportFailed: "Game list import failed. No invalid entries were imported.",
  runtimeWorkspaceRecovered: "The main workspace could not be read. The last valid backup was recovered. The damaged file will be preserved.",
  runtimeFatal: "An unexpected application error occurred. Restart IdleProject. The last saved workspace was preserved.",
  runtimeStartupFailed: "Could not open the workspace or its backup. Existing data was not overwritten. Check the profile directory, file version and encryption availability.",
  runtimeShutdownFailed: "Unable to complete shutdown. Please retry.",
  runtimeGameLoadFailed: "Game page failed. Try reloading.",
  runtimeGameRetry: "Recovering game session…",
  runtimeGameRecovered: "Game session recovered.",
  runtimeGameStopped: "Game stopped after repeated crashes. Start it again manually.",
  runtimeOperationFailed: "Operation failed. Check diagnostics.",
  runtimeSessionClearFailed: "Could not clear session data.",
  cpu: 'CPU',
  ram: 'RAM',
  fps: 'FPS',
  gpu: 'GPU',
  gpuProcess: 'GPU proc.',
  uptime: 'Uptime',
  version: 'v',
  help: 'Help',
  search: 'Search',
  confirmDeleteAccount:
    "Delete this account and wipe its isolated session? Only this account's login cookies and site data will be removed.",
  confirmClearSession:
    'Clear cookies, cache, and site data for this account? The panel stays, but the site will see a logged-out session.',
  confirmDeleteTab: 'Remove this tab from the bar? Account sessions stay on disk unless you wipe them too.',
  archived: 'Closed tabs',
  urlPlaceholder: 'https://pokeidle.io/',
  duplicateNamesHint: 'Names can repeat. Isolation uses the hidden account ID.',
  collapseSidebar: 'Collapse sidebar',
  expandSidebar: 'Expand sidebar',
  recentlyClosed: 'Recently closed',
  minimize: 'Minimize',
  maximize: 'Maximize',
  closeWindow: 'Close',
  quit: 'Quit',
  trayRestore: 'Restore',
  runningCount: 'running',
  runningStartWarning: '7+ running may stress this PC',
  sleepBlocked: 'Sleep blocked',
  localePt: 'Português',
  localeEn: 'English',
  urlBar: 'Address',
  shortcuts: 'Keyboard shortcuts',
  settingsGeneral: 'General',
  shortcutCreate: 'Create account',
  shortcutPrev: 'Previous account',
  shortcutNext: 'Next account',
  shortcutStart: 'Start targeted account',
  shortcutSidebar: 'Toggle sidebar',
  shortcutTabNext: 'Next tab',
  shortcutAccountSlot: 'Account slots 1–9',
  shortcutScopeLoop: 'Works in a game panel',
  shortcutScopeChrome: 'Chrome only',
  shortcutReset: 'Reset',
  shortcutPressChord: 'Press a modifier shortcut',
  shortcutTaken: 'That shortcut is already assigned',
  updateGetting: 'Getting update',
  updateApply: 'Apply',
  updateLater: 'Later'
}

const frozenPt: Record<Exclude<MessageKey, 'localeEs' | 'localeZhHans' | 'updates' | 'updateCheck' | 'updateDownload' | 'updateInstall' | 'updateRetry' | 'updateCancelling' | 'updateOpenRelease' | 'updateManualHint' | 'updateChecking' | 'updateCurrent' | 'updateAvailable' | 'updateDownloaded' | 'updateDeferred' | 'updateInstalling' | 'updateDevelopment' | 'updateManualPackage' | 'updateNotConfigured' | 'updateIdle' | 'updateCheckError' | 'updateDownloadError' | 'updateInstallError' | 'updateInstalledVersion' | 'updateNotes' | 'updateConsent'>, string> = {
  updateOpenSetup: "Baixar instalador",
  updateSetupHint: "Baixe o Setup oficial. Verifique o pacote, fa\u00e7a backup do perfil, encerre o IdleProject (inclusive na bandeja) e execute o Setup sobre a instala\u00e7\u00e3o existente. N\u00e3o desinstale antes.",
  whatsNewTitle: "Novidades da vers\u00e3o",
  whatsNewContinue: "Continuar",
  whatsNewSaveError: "N\u00e3o foi poss\u00edvel salvar a confirma\u00e7\u00e3o. Tente novamente.",
  supportTitle: "Ajuda e suporte",
  supportQuestion: "Como podemos ajudar?",
  supportHelp: "Preciso de ajuda",
  supportHelpDesc: "Encontre orientações seguras para problemas comuns.",
  supportBug: "Reportar um problema",
  supportBugDesc: "Descreva algo que não está funcionando.",
  supportSuggestion: "Sugerir uma melhoria",
  supportSuggestionDesc: "Compartilhe uma ideia para melhorar o IdleProject.",
  supportOther: "Outros feedbacks",
  supportOtherDesc: "Conte-nos sobre sua experiência.",
  supportSummary: "Título",
  supportActual: "O que aconteceu?",
  supportDesired: "O que você gostaria de melhorar?",
  supportDescription: "Descreva seu feedback",
  supportExpected: "O que deveria ter acontecido? (opcional)",
  supportSteps: "Passos para reproduzir, se souber (opcional)",
  supportPrivacy: "Não informe senhas, tokens, dados de contas ou outras informações privadas. Nada é enviado.",
  supportRequired: "Preencha o título e a descrição dentro dos limites.",
  supportReview: "Revisar rascunho",
  supportBack: "Voltar",
  supportEdit: "Editar rascunho",
  supportLocalOnly: "Relatório apenas local. Nada é enviado. Revise o conteúdo exato antes de exportar.",
  supportBundleMetadata: "Versão do aplicativo, sistema e arquitetura",
  supportBundleEvents: "Diagnósticos recentes (até 50 eventos em 24 horas)",
  supportBundleExtensions: "Mods públicos verificados e versões",
  supportBundleFormat: "Formato do relatório",
  supportBundleText: "Texto simples (.txt)",
  supportBundleJson: "JSON estruturado (.json)",
  supportBundlePreparing: "Preparando relatório…",
  supportBundleFailed: "Não foi possível preparar o relatório. Edite o rascunho e tente novamente.",
  supportBundleRedaction: "Dados sensíveis reconhecíveis são mascarados quando possível. Revise e remova quaisquer informações privadas restantes.",
  supportBundleRedactions: "Substituições automáticas:",
  supportBundleConfirm: "Revisei este relatório e quero exportar exatamente esse conteúdo localmente.",
  supportBundleCopy: "Copiar relatório",
  supportBundleSave: "Salvar relatório",
  supportBundleCopied: "Relatório copiado para a área de transferência.",
  supportBundleSaved: "Relatório salvo localmente.",
  supportBundleCancelled: "Exportação cancelada. Revise novamente antes de exportar.",
  supportBundleExportFailed: "Não foi possível exportar. Escolha um novo arquivo fora dos dados do aplicativo e revise novamente.",
  supportBundleAgain: "Revisar novamente",
  supportBundlePartial: "Alguns registros de diagnóstico não puderam ser incluídos.",
  supportBundleEmpty: "Não há eventos de diagnóstico recentes disponíveis.",
  supportBundleUnavailable: "Não foi possível coletar os diagnósticos.",
  supportBundleExtensionsUnavailable: "As informações verificadas dos Mods estão indisponíveis.",
  supportBundleSchema: "O relatório exportado utiliza campos padronizados em inglês.",
  supportBundleNoOverwrite: "Escolha um novo arquivo. Arquivos existentes não serão sobrescritos.",
  supportDestination: "Destino do relatório",
  supportDestinationLocal: "Relatório local (padrão)",
  supportDestinationPublic: "Issue pública no GitHub",
  supportPublicWarning: "Issues públicas são visíveis para todos. Não publique vulnerabilidades, segredos ou informações privadas de contas. O mascaramento automático não garante anonimato.",
  supportPublicInstructions: "Revise o Markdown exato abaixo. O aplicativo apenas copia o conteúdo e abre o formulário oficial. Entre no GitHub, informe um título seguro, cole o relatório e publique manualmente.",
  supportPublicDestination: "Destino oficial",
  supportPublicConfirm: "Revisei este relatório e compreendo que publicá-lo no GitHub torna seu conteúdo público.",
  supportPublicHandoff: "Copiar relatório e abrir GitHub",
  supportPublicOpened: "Relatório copiado e abertura do navegador solicitada. Nenhuma issue foi publicada.",
  supportPublicCopyFailed: "Não foi possível copiar o relatório. O navegador não foi aberto. Revise novamente ou exporte localmente.",
  supportPublicOpenFailed: "Relatório copiado, mas não foi possível abrir o navegador. Tente abrir novamente ou use o endereço oficial manualmente.",
  supportPublicCancelled: "Relatório copiado, mas a abertura foi cancelada. Revise novamente se necessário.",
  supportPublicRetry: "Abrir GitHub novamente",
  supportPublicLocalFallback: "Usar relatório local",
  supportPublicManual: "Se o formulário estiver indisponível, abra este endereço oficial no navegador e escolha o formulário correspondente. O sistema operacional pode sincronizar a área de transferência.",
  supportPublicStale: "Revisão expirada ou indisponível. Revise novamente antes de continuar.",
  supportSecurity: "Reportar vulnerabilidade de segurança",
  supportSecurityDesc: "Use um canal confidencial separado, não uma issue pública.",
  supportSecurityInstructions: "Abra a página oficial de Segurança do repositório. Entre no GitHub, leia a política de segurança e escolha Report a vulnerability em Advisories. Não publique vulnerabilidades ou segredos. O aplicativo não coleta nem copia relatórios nesta ação. Se o canal privado estiver indisponível, siga a política sem compartilhar informações sensíveis publicamente.",
  supportSecurityOpen: "Abrir página de segurança",
  supportSecurityOpened: "Abertura do navegador solicitada. Nenhum relatório foi enviado.",
  supportSecurityFailed: "Não foi possível abrir a página de segurança. Abra o endereço oficial abaixo manualmente ou tente novamente.",
  supportSecurityBusy: "Abrindo página de segurança...",
  supportExtra: "Informações complementares",
  supportVersion: "Versão do aplicativo",
  supportPlatform: "Sistema operacional e arquitetura",
  supportCode: "Código do erro e horário de observação",
  supportUnavailable: "Indisponível",
  supportDiscardTitle: "Descartar este rascunho?",
  supportDiscardBody: "Ao fechar, o rascunho será descartado. Arquivos ou conteúdo da área de transferência já exportados permanecem fora do aplicativo.",
  supportDiscard: "Descartar rascunho",
  supportKeep: "Continuar editando",
  supportClose: "Fechar",
  supportRecoveryGeneric: "Use os controles de recuperação existentes e consulte os diagnósticos locais. Não exclua dados de sessão para tentar corrigir problemas.",
  supportRecoveryGame: "Tente recarregar o jogo afetado pelos controles existentes.",
  supportRecoveryRestart: "Se a interface continuar sem responder, feche o aplicativo normalmente e reabra quando for seguro.",
  supportRecoveryStorage: "Confira o espaço em disco e as permissões de gravação. Preserve seus dados existentes.",
  supportRecoveryUpdate: "Abra Atualizações nas configurações e repita a verificação quando houver conexão.",
  supportRecoveryCatalog: "Atualize o catálogo correspondente usando os controles existentes. Não ignore a verificação.",
  supportRecoveryClock: "Confira a data e a hora do sistema e tente atualizar o catálogo novamente.",
  supportRecoveryExtension: "Confira o estado e as permissões do Mod na página Mods antes de tentar novamente.",
  supportDiagnosticsFailed: "Não foi possível abrir os diagnósticos locais.",
  appName: 'IdleProject',
  newTab: 'Nova aba',
  closeTab: 'Fechar aba',
  removeGameTab: 'Remover jogo',
  removeGameTabBody: 'Todas as contas desta aba serão encerradas e removidas, incluindo seus cookies e dados locais do jogo. Para jogar novamente, adicione o jogo e as contas de novo. Esta ação não pode ser desfeita.',
  removeGameTabAccounts: 'Contas a remover',
  reopenTab: 'Reabrir aba',
  renameTab: 'Renomear aba',
  deleteTab: 'Excluir aba',
  deleteTabWipe: 'Excluir aba e apagar contas',
  addAccount: 'Adicionar conta',
  startAccount: 'Iniciar',
  stopAccount: 'Fechar painel',
  startAll: 'Iniciar todas',
  stopTab: 'Parar esta aba',
  stopFarm: 'Parar todas em execução',
  restoreLastSet: 'Restaurar as últimas contas',
  renameAccount: 'Renomear',
  recolor: 'Cor',
  deleteAccount: 'Excluir conta',
  clearSession: 'Limpar sessão',
  popOut: 'Abrir em janela',
  popIn: 'Voltar à janela',
  mute: 'Silenciar',
  unmute: 'Ativar som',
  reload: 'Recarregar',
  reloadAll: 'Recarregar todas',
  back: 'Voltar',
  forward: 'Avançar',
  home: 'Início',
  zoomIn: 'Ampliar',
  zoomOut: 'Reduzir',
  zoomReset: 'Redefinir zoom',
  layout: 'Layout',
  layoutGrid: 'Grade automática',
  layoutSingle: 'Painel único',
  layoutColumns: 'Colunas',
  layoutRows: 'Linhas',
  layoutFree: 'Livre',
  settings: 'Configurações',
  language: 'Idioma',
  theme: 'Tema',
  themeDark: 'Escuro',
  themeLight: 'Claro',
  launchAtStartup: 'Iniciar com o sistema',
  blockSleepWhileRunning: 'Bloquear suspensão com contas em execução',
  importWorkspace: 'Importar espaço de trabalho',
  exportWorkspace: 'Exportar espaço de trabalho',
  importGameList: 'Importar lista de jogos',
  exportGameList: 'Exportar lista de jogos',
  createTabTitle: 'Nova aba de jogo',
  createTabName: 'Nome da aba',
  createTabUrl: 'URL base',
  createAccountTitle: 'Nova conta',
  createAccountName: 'Nome de exibição',
  cancel: 'Cancelar',
  gameAccountLimit: 'Limite local de {game}: {count} / {limit}. Cada jogo tem seu próprio limite.',
  gameProfileLimit: '{game} permite uma página do jogo por perfil de conta. Páginas abertas neste perfil: {count} / {limit}.',
  gameLimitTerms: 'Ver termos do jogo',
  create: 'Criar',
  save: 'Salvar',
  confirm: 'Confirmar',
  online: 'Online',
  closed: 'Fechada',
  emptyTitle: 'Adicione um jogo',
  emptyBody: 'Crie uma aba com a URL do jogo e inicie contas isoladas nela.',
  emptyCta: 'Criar aba',
  noRunning: 'Nenhum painel em execução',
  noRunningBody: 'Inicie uma conta para carregar a sessão isolada aqui.',
  poppedOut: 'Em outra janela',
  statusReady: 'Pronto',
  runtimeInterfaceFailed: "Falha na interface",
  runtimeReloadHint: "Recarregue a interface. Os dados salvos e as sessões são preservados.",
  runtimeReload: "Recarregar interface",
  runtimeDiagnostics: "Diagnósticos",
  runtimeWorkspaceSaveFailed: "Não foi possível salvar a área de trabalho. A versão salva anteriormente foi preservada. Confira o espaço em disco e as permissões.",
  runtimeShellStopped: "A interface não conseguiu se recuperar. Feche e reabra o aplicativo. Sua área de trabalho salva foi preservada.",
  runtimeWorkspaceExportFailed: "Falha ao exportar a área de trabalho. Escolha um destino com permissão de gravação, fora dos arquivos internos.",
  runtimeWorkspaceRefreshFailed: "Área de trabalho importada e salva. Reinicie o aplicativo para atualizar a interface.",
  runtimeWorkspaceImportFailed: "Falha ao importar a área de trabalho. A área atual não foi substituída. Confira o formato, a versão do arquivo e as permissões de disco.",
  runtimeGameListImportFailed: "Falha ao importar a lista de jogos. Nenhuma entrada inválida foi importada.",
  runtimeWorkspaceRecovered: "Não foi possível ler a área de trabalho principal. O último backup válido foi recuperado. O arquivo danificado será preservado.",
  runtimeFatal: "Ocorreu um erro inesperado. Reinicie o IdleProject. A última área de trabalho salva foi preservada.",
  runtimeStartupFailed: "Não foi possível abrir a área de trabalho ou seu backup. Os dados existentes não foram sobrescritos. Confira a pasta do perfil, a versão do arquivo e a disponibilidade da criptografia.",
  runtimeShutdownFailed: "Não foi possível concluir o encerramento. Tente novamente.",
  runtimeGameLoadFailed: "Falha ao carregar o jogo. Tente recarregar.",
  runtimeGameRetry: "Recuperando sessão do jogo…",
  runtimeGameRecovered: "Sessão do jogo recuperada.",
  runtimeGameStopped: "Jogo parado após falhas repetidas. Inicie manualmente.",
  runtimeOperationFailed: "Falha na operação. Consulte os diagnósticos.",
  runtimeSessionClearFailed: "Não foi possível limpar os dados da sessão.",
  cpu: 'CPU',
  ram: 'RAM',
  fps: 'FPS',
  gpu: 'GPU',
  gpuProcess: 'Proc. GPU',
  uptime: 'Tempo',
  version: 'v',
  help: 'Ajuda',
  search: 'Buscar',
  confirmDeleteAccount:
    'Excluir esta conta e apagar a sessão isolada? Só os cookies e os dados do site desta conta serão removidos.',
  confirmClearSession:
    'Limpar cookies, cache e dados do site desta conta? O painel permanece, mas o site vai tratar como se você tivesse saído.',
  confirmDeleteTab:
    'Remover esta aba da barra? As sessões das contas permanecem no disco, a menos que você também as apague.',
  archived: 'Abas fechadas',
  urlPlaceholder: 'https://pokeidle.io/',
  duplicateNamesHint: 'Os nomes podem se repetir. O isolamento usa o ID interno da conta.',
  collapseSidebar: 'Recolher barra lateral',
  expandSidebar: 'Expandir barra lateral',
  recentlyClosed: 'Fechadas recentemente',
  minimize: 'Minimizar',
  maximize: 'Maximizar',
  closeWindow: 'Fechar',
  quit: 'Sair',
  trayRestore: 'Restaurar',
  runningCount: 'em execução',
  runningStartWarning: '7+ em execução podem sobrecarregar este PC',
  sleepBlocked: 'Suspensão bloqueada',
  localePt: 'Português',
  localeEn: 'English',
  urlBar: 'Endereço',
  shortcuts: 'Atalhos de teclado',
  settingsGeneral: 'Geral',
  shortcutCreate: 'Criar conta',
  shortcutPrev: 'Conta anterior',
  shortcutNext: 'Próxima conta',
  shortcutStart: 'Iniciar a conta em foco',
  shortcutSidebar: 'Alternar barra lateral',
  shortcutTabNext: 'Próxima aba',
  shortcutAccountSlot: 'Contas 1–9',
  shortcutScopeLoop: 'Funciona no painel do jogo',
  shortcutScopeChrome: 'Só na interface',
  shortcutReset: 'Redefinir',
  shortcutPressChord: 'Pressione um atalho com modificador',
  shortcutTaken: 'Esse atalho já está em uso',
  updateGetting: 'Baixando atualização',
  updateApply: 'Aplicar',
  updateLater: 'Depois'
}

describe('i18n', () => {
  it('uses natural empty-state copy instead of the floor/piso calque', () => {
    expect(t('en', 'emptyTitle')).toBe('Add a game')
    expect(t('pt', 'emptyTitle')).toBe('Adicione um jogo')
    expect(t('en', 'emptyTitle')).not.toMatch(/floor/i)
    expect(t('pt', 'emptyTitle')).not.toMatch(/piso/i)
  })

  it('keeps Portuguese free of leftover English UI words', () => {
    expect(t('pt', 'confirmClearSession')).not.toMatch(/storage/i)
    expect(t('pt', 'unmute')).toBe('Ativar som')
    expect(t('pt', 'settings')).toBe('Configurações')
    expect(t('pt', 'importWorkspace')).toBe('Importar espaço de trabalho')
    expect(t('pt', 'exportWorkspace')).toBe('Exportar espaço de trabalho')
    expect(t('pt', 'collapseSidebar')).toBe('Recolher barra lateral')
    expect(t('pt', 'expandSidebar')).toBe('Expandir barra lateral')
    expect(t('pt', 'shortcuts')).toBe('Atalhos de teclado')
    expect(t('pt', 'shortcutCreate')).toBe('Criar conta')
    expect(t('pt', 'shortcutPrev')).toBe('Conta anterior')
    expect(t('pt', 'shortcutNext')).toBe('Próxima conta')
    expect(t('pt', 'shortcutStart')).toBe('Iniciar a conta em foco')
    expect(t('pt', 'shortcutCreate')).not.toMatch(/create/i)
    expect(t('pt', 'shortcutPrev')).not.toMatch(/previous/i)
    expect(t('pt', 'shortcutNext')).not.toMatch(/next/i)
    expect(t('pt', 'shortcutStart')).not.toMatch(/start/i)
  })

  it('keeps game-list labels distinct from workspace strings in EN and PT', () => {
    for (const locale of ['en', 'pt'] as const) {
      expect(t(locale, 'exportGameList').length).toBeGreaterThan(0)
      expect(t(locale, 'importGameList').length).toBeGreaterThan(0)
      expect(t(locale, 'exportGameList')).not.toBe(t(locale, 'exportWorkspace'))
      expect(t(locale, 'importGameList')).not.toBe(t(locale, 'importWorkspace'))
    }
    expect(t('pt', 'exportGameList')).not.toBe(t('en', 'exportGameList'))
    expect(t('pt', 'importGameList')).not.toBe(t('en', 'importGameList'))
    expect(t('pt', 'exportGameList')).not.toMatch(/export game list/i)
    expect(t('pt', 'importGameList')).not.toMatch(/import game list/i)
  })

  it('uses Sleep blocked in English and distinct copy in the other locales', () => {
    expect(t('en', 'sleepBlocked')).toBe('Sleep blocked')
    for (const locale of ['pt', 'es', 'zh-Hans'] as const) {
      expect(t(locale, 'sleepBlocked').length).toBeGreaterThan(0)
      expect(t(locale, 'sleepBlocked')).not.toBe(t('en', 'sleepBlocked'))
    }
  })

  it('has quit and trayRestore in every locale', () => {
    expect(t('en', 'quit')).toBe('Quit')
    expect(t('en', 'trayRestore')).toBe('Restore')
    for (const locale of ['pt', 'es', 'zh-Hans'] as const) {
      expect(t(locale, 'quit').length).toBeGreaterThan(0)
      expect(t(locale, 'quit')).not.toBe(t('en', 'quit'))
      expect(t(locale, 'trayRestore').length).toBeGreaterThan(0)
      expect(t(locale, 'trayRestore')).not.toBe(t('en', 'trayRestore'))
    }
  })

  it('uses Block OS sleep while running in English and distinct copy in the other locales', () => {
    expect(t('en', 'blockSleepWhileRunning')).toBe('Block OS sleep while running')
    for (const locale of ['pt', 'es', 'zh-Hans'] as const) {
      expect(t(locale, 'blockSleepWhileRunning').length).toBeGreaterThan(0)
      expect(t(locale, 'blockSleepWhileRunning')).not.toBe(t('en', 'blockSleepWhileRunning'))
    }
  })

  it('has getting, apply, and later copy in both locales', () => {
    for (const key of ['updateGetting', 'updateApply', 'updateLater'] as const) {
      expect(t('en', key).length).toBeGreaterThan(0)
      expect(t('pt', key).length).toBeGreaterThan(0)
      expect(t('pt', key)).not.toBe(t('en', key))
    }
  })

  it('has a complete dictionary for every locale; non-shared keys differ from English', () => {
    for (const locale of LOCALES) {
      for (const key of MESSAGE_KEYS) {
        expect(t(locale, key).length).toBeGreaterThan(0)
        if (locale === 'en' || shared.has(key)) {
          continue
        }
        expect(t(locale, key), `${locale}:${key}`).not.toBe(t('en', key))
      }
    }
  })

  it('uses distinct confirm copy in every locale', () => {
    for (const key of ['confirmDeleteAccount', 'confirmClearSession', 'confirmDeleteTab'] as const) {
      const values = LOCALES.map((locale) => t(locale, key))
      expect(new Set(values).size, key).toBe(LOCALES.length)
    }
  })

  it('self-names Español and 简体中文 in every dictionary', () => {
    for (const locale of LOCALES) {
      expect(t(locale, 'localeEs')).toBe('Español')
      expect(t(locale, 'localeZhHans')).toBe('简体中文')
    }
  })

  it('keeps approved Portuguese and English strings (including Mods terminology)', () => {
    for (const key of Object.keys(frozenEn) as Array<keyof typeof frozenEn>) {
      expect(t('en', key), key).toBe(frozenEn[key])
      expect(t('pt', key), key).toBe(frozenPt[key])
    }
  })

  it('translates Shortcuts tab copy in every locale without leftover English', () => {
    const keys = [
      'settingsGeneral',
      'shortcutScopeLoop',
      'shortcutScopeChrome',
      'shortcutReset',
      'shortcutPressChord',
      'shortcutTaken',
      'shortcutSidebar',
      'shortcutTabNext',
      'shortcutAccountSlot'
    ] as const
    for (const locale of LOCALES) {
      for (const key of keys) {
        expect(t(locale, key).length).toBeGreaterThan(0)
        if (locale === 'en') {
          continue
        }
        expect(t(locale, key), `${locale}:${key}`).not.toBe(t('en', key))
      }
    }
    expect(t('pt', 'settingsGeneral')).not.toMatch(/general/i)
    expect(t('pt', 'shortcutReset')).not.toMatch(/reset/i)
    expect(t('es', 'shortcutTaken')).not.toMatch(/already assigned/i)
    expect(t('zh-Hans', 'shortcutPressChord')).not.toMatch(/press a modifier/i)
  })

  it('maps chrome html lang and aria locale for pt, en, es, and zh-Hans', () => {
    expect(chromeHtmlLang('pt')).toBe('pt-BR')
    expect(chromeHtmlLang('en')).toBe('en')
    expect(chromeHtmlLang('es')).toBe('es')
    expect(chromeHtmlLang('zh-Hans')).toBe('zh-Hans')
    expect(chromeAriaLocale('pt')).toBe('pt-BR')
    expect(chromeAriaLocale('en')).toBe('en-US')
    expect(chromeAriaLocale('es')).toBe('es')
    expect(chromeAriaLocale('zh-Hans')).toBe('zh-Hans')
  })

  it('formats run usage with KB and one decimal below 10', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(10 * 1024)).toBe('10 KB')
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB')
    expect(formatBytes(186 * 1024 * 1024)).toBe('186 MB')
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB')
    expect(formatCpu(0)).toBe('0.0%')
    expect(formatCpu(2.4)).toBe('2.4%')
    expect(formatCpu(12.3)).toBe('12%')
  })
})
