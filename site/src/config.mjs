const github = 'https://github.com/melloxyz/IdleProject';

export const project = {
  name: 'IdleProject',
  site: 'https://melloxyz.github.io',
  base: '/IdleProject',
  logo: 'src/assets/idleproject.png',
  favicon: '/favicon.png',
  links: {
    github,
    download: `${github}/releases/latest`,
    changelog: `${github}/releases`,
  },
};

export const locales = {
  root: {
    label: 'English',
    lang: 'en',
    prefix: '',
    docs: ['Get started', 'Build an extension', 'Contribute'],
  },
  'pt-br': {
    label: 'Português (Brasil)',
    lang: 'pt-BR',
    prefix: 'pt-br/',
    docs: ['Começar', 'Criar uma extensão', 'Contribuir'],
  },
};

export const docSlugs = ['docs', 'docs/extensions', 'docs/contributing'];

export function localPath(locale = 'root', slug = '') {
  return `${project.base}/${locales[locale].prefix}${slug ? `${slug}/` : ''}`;
}
