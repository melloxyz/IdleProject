import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import tailwind from '@tailwindcss/vite';
import { docSlugs, locales, project } from './src/config.mjs';

export default defineConfig({
  site: project.site,
  base: project.base,
  trailingSlash: 'always',
  integrations: [starlight({
    title: project.name,
    logo: { src: `./${project.logo}`, alt: '' },
    favicon: project.favicon,
    disable404Route: true,
    defaultLocale: 'root',
    locales: Object.fromEntries(Object.entries(locales).map(([key, { label, lang }]) => [key, { label, lang }])),
    social: [{ icon: 'github', label: 'GitHub', href: project.links.github }],
    sidebar: docSlugs.map((slug, index) => ({
      slug,
      label: locales.root.docs[index],
      translations: { 'pt-BR': locales['pt-br'].docs[index] },
    })),
    customCss: ['./src/styles/docs.css'],
  })],
  vite: { plugins: [tailwind()] },
});
