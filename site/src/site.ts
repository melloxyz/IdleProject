export const base = import.meta.env.BASE_URL
export const repository = 'https://github.com/melloxyz/IdleProject'
export const latestRelease = `${repository}/releases/latest`
export const isPortuguese = document.documentElement.lang === 'pt-BR'
export const isDocs = document.documentElement.dataset.page === 'docs'

const suffix = isPortuguese ? 'pt-br/' : ''
export const home = base + suffix
export const docs = home + 'docs/'
export const alternate = base + (isPortuguese ? '' : 'pt-br/') + (isDocs ? 'docs/' : '')
export const download = home + '#download'
export const community = home + '#community'
export const contribution = repository + (isPortuguese
  ? '/blob/main/README.pt-BR.md#desenvolvimento-e-contribuição'
  : '/blob/main/README.md#development-and-contribution')

const en = {
  skip: 'Skip to content',
  navigation: 'Main navigation',
  documentation: 'Documentation',
  download: 'Download IdleProject',
  language: 'Language',
  currentLanguage: 'EN',
  theme: 'Theme',
  themes: { system: 'System', light: 'Light', dark: 'Dark' },
  title: 'Your idle sessions, side by side.',
  intro: 'IdleProject is a desktop app for your idle games. Keep each account in its own session and see them together in one window.',
  guide: 'Getting started',
  fictional: 'IdleProject with fictional games and accounts',
  captureVersion: 'Captured in',
  overview: 'View sessions side by side',
  openImage: 'Enlarge screenshot',
  close: 'Close',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  storyTitle: 'Make room for every session.',
  story: [
    ['Give each game a tab', 'Open your games in one workspace and switch between them from the tab bar.'],
    ['Keep accounts separate', 'Give each account its own session so you can stay signed in independently.'],
    ['See sessions side by side', 'Use the grid to follow multiple accounts, then focus on a single session when you need it.'],
  ],
  choose: 'Choose your download',
  chooseDetail: 'Pick the installer for your operating system and processor. The files below come from the latest public release on GitHub.',
  latest: 'Public release',
  releaseLink: 'Open latest release on GitHub',
  unavailable: 'Installers could not be loaded. Open the latest release on GitHub to see available files.',
  loading: 'Checking GitHub for installers…',
  missingPackage: 'No installer published for this system in this release.',
  packages: [
    ['Windows', 'Setup installs the app. Portable keeps its data beside the executable.', ['Setup · x64', 'Portable · x64']],
    ['macOS', 'Pick Apple Silicon for M-series chips or Intel for an Intel Mac.', ['Apple Silicon · ARM64', 'Intel · x64']],
    ['Linux', 'Use the AppImage on x86_64. Your distribution may require FUSE.', ['AppImage · x86_64']],
  ] satisfies [name: string, description: string, optionLabels: string[]][],
  installHelp: 'From installer to first session',
  independent: 'An independent desktop app for idle games.',
  star: 'Star on GitHub',
  starsChecked: 'Count checked on',
  community: 'Community',
  support: 'An open-source project for idle players',
  supportDetail: 'Give IdleProject a star to help more players find it. You can also report a problem or contribute a fix.',
  issues: 'Report an issue',
  contribute: 'How to contribute',
  performance: {
    title: 'Performance across sessions',
    summary: 'See how CPU and memory use changed as we opened more sessions in a recorded Windows benchmark.',
    sessions: 'Sessions',
    memory: 'Memory',
    caption: 'Short benchmark with synthetic sessions',
    note: 'CPU is the sum across app processes. Memory is the summed working set. Real games can use more or less.',
    method: 'Benchmark methodology',
    run: 'View the test run',
  },
  inGuide: 'In this guide',
  copy: 'Copy',
  copied: 'Copied',
  copyError: 'Copy failed. Select the code to copy it manually.',
  sections: [
    ['choose-installer', 'Choose an installer'],
    ['open-the-app', 'Open the app'],
    ['first-session', 'Start your first session'],
    ['verify-a-download', 'Verify a download'],
  ],
}

const pt: typeof en = {
  skip: 'Pular para o conteúdo',
  navigation: 'Navegação principal',
  documentation: 'Documentação',
  download: 'Baixar IdleProject',
  language: 'Idioma',
  currentLanguage: 'PT-BR',
  theme: 'Tema',
  themes: { system: 'Sistema', light: 'Claro', dark: 'Escuro' },
  title: 'Suas sessões de jogos idle, lado a lado.',
  intro: 'O IdleProject é um app desktop para seus jogos idle. Mantenha cada conta na própria sessão e veja todas em uma só janela.',
  guide: 'Começar',
  fictional: 'IdleProject com jogos e contas fictícios',
  captureVersion: 'Captura da versão',
  overview: 'Ver sessões lado a lado',
  openImage: 'Ampliar captura',
  close: 'Fechar',
  zoomIn: 'Aproximar',
  zoomOut: 'Reduzir zoom',
  storyTitle: 'Um espaço para cada sessão.',
  story: [
    ['Uma aba para cada jogo', 'Abra seus jogos no mesmo espaço de trabalho e alterne entre eles pela barra de abas.'],
    ['Cada conta na sua sessão', 'Use uma sessão por conta para manter cada login separado.'],
    ['Sessões lado a lado', 'Acompanhe várias contas na grade e foque em uma sessão quando precisar.'],
  ],
  choose: 'Escolha seu download',
  chooseDetail: 'Escolha o instalador para seu sistema e processador. Os arquivos abaixo vêm da última release pública no GitHub.',
  latest: 'Release pública',
  releaseLink: 'Abrir a última release no GitHub',
  unavailable: 'Os instaladores não puderam ser carregados. Abra a última release no GitHub para ver os arquivos disponíveis.',
  loading: 'Buscando instaladores no GitHub…',
  missingPackage: 'Esta release não tem instalador para este sistema.',
  packages: [
    ['Windows', 'O Setup instala o app. O Portable guarda os dados ao lado do executável.', ['Setup · x64', 'Portable · x64']],
    ['macOS', 'Escolha Apple Silicon para chips da série M ou Intel para um Mac com processador Intel.', ['Apple Silicon · ARM64', 'Intel · x64']],
    ['Linux', 'Use o AppImage em x86_64. Sua distribuição pode exigir FUSE.', ['AppImage · x86_64']],
  ],
  installHelp: 'Do instalador à primeira sessão',
  independent: 'Um app desktop independente para jogos idle.',
  star: 'Dar estrela no GitHub',
  starsChecked: 'Contagem verificada em',
  community: 'Comunidade',
  support: 'Um projeto de código aberto para quem joga idle',
  supportDetail: 'Dê uma estrela para ajudar mais jogadores a descobrir o IdleProject. Você também pode relatar um problema ou contribuir com uma correção.',
  issues: 'Relatar um problema',
  contribute: 'Como contribuir',
  performance: {
    title: 'Desempenho com várias sessões',
    summary: 'Veja como o uso de CPU e memória variou ao abrir mais sessões em um benchmark registrado no Windows.',
    sessions: 'Sessões',
    memory: 'Memória',
    caption: 'Benchmark curto com sessões sintéticas',
    note: 'A CPU soma o uso dos processos do app. A memória soma o conjunto de trabalho. O consumo varia conforme o jogo.',
    method: 'Metodologia do benchmark',
    run: 'Ver a execução do teste',
  },
  inGuide: 'Neste guia',
  copy: 'Copiar',
  copied: 'Copiado',
  copyError: 'Não foi possível copiar. Selecione o código para copiar manualmente.',
  sections: [
    ['choose-installer', 'Escolha um instalador'],
    ['open-the-app', 'Abra o app'],
    ['first-session', 'Inicie sua primeira sessão'],
    ['verify-a-download', 'Verifique um download'],
  ],
}

export const copy = isPortuguese ? pt : en
