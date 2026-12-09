import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

const originPath = '/IdleProject/'
const latestApi = 'https://api.github.com/repos/melloxyz/IdleProject/releases/latest'
const repositoryApi = 'https://api.github.com/repos/melloxyz/IdleProject'
const releaseBase = 'https://github.com/melloxyz/IdleProject/releases/download/'
const version = 'v9.8.7'
const packageNames = ['setup-x64.exe', 'portable-x64.exe', 'mac-arm64.dmg', 'mac-x64.dmg', 'linux-x86_64.AppImage']
const assetUrl = (suffix: string, tag = version) => releaseBase + tag + '/IdleProject-' + tag.slice(1) + '-' + suffix
const publicRelease = {
  tag_name: version,
  draft: false,
  prerelease: false,
  assets: packageNames.map(suffix => ({
    name: 'IdleProject-' + version.slice(1) + '-' + suffix,
    browser_download_url: assetUrl(suffix),
    size: 110_400_000,
    state: 'uploaded',
  })),
}

async function mockRelease(page: Page) {
  await page.route(latestApi, route => route.fulfill({ json: publicRelease }))
}

async function assertAccessible(page: Page) {
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(scan.violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target)])).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  const visibleHeaderFits = await page.locator('.header-inner').evaluate(header => {
    const elements = [...header.querySelectorAll<HTMLElement>('a, button')].filter(element => element.offsetWidth > 0)
    const boxes = elements.map(element => element.getBoundingClientRect())
    return boxes.every((box, index) =>
      box.left >= 0 && box.right <= document.documentElement.clientWidth &&
      boxes.slice(index + 1).every(other => box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top),
    )
  })
  expect(visibleHeaderFits).toBe(true)
}

for (const width of [320, 390, 768, 1440]) {
  for (const theme of ['light', 'dark'] as const) {
    for (const language of ['en', 'pt-BR'] as const) {
      test(`${width}px ${theme} ${language} home and guide`, async ({ page }) => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 960 })
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
        await page.addInitScript(() => localStorage.setItem('idleproject-site-theme', 'system'))
        await mockRelease(page)

        const root = originPath + (language === 'pt-BR' ? 'pt-br/' : '')
        await page.goto(root)
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        await expect(page.locator('html')).toHaveClass(theme === 'dark' ? 'dark' : '')
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await page.locator('#download').scrollIntoViewIfNeeded()
        await expect(page.locator('.installer-links a')).toHaveCount(5)
        const screenshot = width < 600 ? 'session-detail.webp' : 'workspace-dual.webp'
        await expect.poll(() => page.locator('.hero-capture img').evaluate((img: HTMLImageElement, filename) =>
          img.complete && img.naturalWidth > 0 && img.currentSrc.endsWith(filename), screenshot,
        )).toBe(true)
        await assertAccessible(page)

        await page.goto(root + 'docs/#first-session')
        await page.reload()
        await expect(page.locator('#first-session')).toBeInViewport()
        await expect(page.locator('.code-block .hljs-string').first()).toBeVisible()
        await assertAccessible(page)
      })
    }
  }
}

test('keyboard, language, persistent theme, viewer zoom and copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 390, height: 844 })
  await mockRelease(page)
  await page.goto(originPath)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()

  const view = page.getByRole('button', { name: 'View sessions side by side' })
  await view.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Zoom in' }).click()
  await expect(dialog.locator('.capture-scroll > div')).toHaveAttribute('style', /150%/)
  await assertAccessible(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(view).toBeFocused()

  await page.getByRole('button', { name: 'Theme: Dark' }).click()
  await page.getByRole('menuitemradio', { name: 'Light' }).click()
  await page.getByRole('button', { name: 'Language: EN' }).click()
  await page.getByRole('menuitem', { name: 'Português (Brasil)' }).click()
  await expect(page).toHaveURL(/\/pt-br\/$/)
  await expect(page.locator('html')).not.toHaveClass('dark')
  await page.getByRole('link', { name: 'Documentação', exact: true }).click()
  await expect(page).toHaveURL(/\/pt-br\/docs\/$/)
  await page.getByRole('link', { name: 'Verifique um download' }).first().click()
  await expect(page).toHaveURL(/#verify-a-download$/)
  await page.getByRole('button', { name: 'Copiar' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('node scripts/release-trust.mjs verify')
  await expect(page.getByRole('button', { name: 'Copiado' })).toBeVisible()
})

test('release failure leaves the official fallback available', async ({ page }) => {
  await page.route(latestApi, route => route.fulfill({ status: 403 }))
  await page.goto(originPath + '#download')
  await expect(page.locator('.release-status')).toContainText('Installers could not be loaded')
  await expect(page.locator('.installer-links a')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Open latest release on GitHub' })).toHaveAttribute('href', /github\.com\/melloxyz\/IdleProject\/releases\/latest$/)
})

test('home prioritizes its hero and waits until the download section is near', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await mockRelease(page)
  await page.goto(originPath)
  const hero = page.locator('.hero-capture img')
  await expect(hero).toHaveAttribute('fetchpriority', 'high')
  await expect(page.locator('.showcase-panel .article-capture img')).toHaveAttribute('loading', 'lazy')
  await expect(page.getByRole('link', { name: 'Star on GitHub', exact: true })).toHaveAttribute('href', 'https://github.com/melloxyz/IdleProject')
  expect(requests).not.toContain(latestApi)

  await page.getByRole('link', { name: 'Download IdleProject' }).first().click()
  await expect(page.locator('.installer-links a')).toHaveCount(5)
  expect(requests.filter(url => url === latestApi)).toHaveLength(1)
})

test.describe('touch viewport', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('switches real product screenshots by keyboard and touch, with a stable stage', async ({ page }) => {
    await page.goto(originPath + 'pt-br/#app')
    const tabs = page.getByRole('tablist', { name: 'Veja o app por dentro' })
    const overview = tabs.getByRole('tab', { name: 'Visão geral' })
    await expect(overview).toHaveAttribute('aria-selected', 'true')
    const panel = page.getByRole('tabpanel')
    const initial = await panel.boundingBox()
    await overview.focus()
    await page.keyboard.press('ArrowRight')
    await expect(tabs.getByRole('tab', { name: 'Lado a lado' })).toBeFocused()
    await expect(panel).toContainText('Acompanhe Atlas e Vega')
    await expect(panel.getByRole('img')).toHaveAttribute('src', /workspace-dual\.webp$/)
    await tabs.getByRole('tab', { name: 'Abas de jogos' }).tap()
    await expect(panel.getByRole('img')).toHaveAttribute('src', /tab-switch\.webp$/)
    await page.keyboard.press('End')
    await expect(tabs.getByRole('tab', { name: 'Extensões' })).toHaveAttribute('aria-selected', 'true')
    await expect(panel.getByRole('img')).toHaveAttribute('src', /extension-center\.webp$/)
    expect((await panel.boundingBox())!.height).toBeCloseTo(initial!.height)
    await assertAccessible(page)
  })
})

test('FAQ opens with the keyboard and keeps one answer open', async ({ page }) => {
  await page.goto(originPath + '#faq')
  const faq = page.getByRole('region', { name: 'Before you download' })
  await expect(faq.getByText('Open the game in an account session', { exact: false })).toBeVisible()
  const installer = faq.getByText('Which installer should I choose?', { exact: true })
  await installer.focus()
  await page.keyboard.press('Enter')
  await expect(faq.getByText('On Windows x64, choose Setup', { exact: false })).toBeVisible()
  await expect(faq.getByText('Open the game in an account session', { exact: false })).toBeHidden()
})

test('the capture entrance respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(originPath)
  const capture = page.locator('.hero-capture')
  await expect(capture).toHaveCSS('animation-name', 'show-capture')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(capture).toHaveCSS('animation-name', 'none')
})

test('the header shows live stars and falls back to the dated snapshot', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route(repositoryApi, route => route.fulfill({ json: { stargazers_count: 42 } }))
  await page.goto(originPath + 'docs/')
  const stars = page.getByRole('banner').getByRole('link', { name: /42.*Star on GitHub/ })
  await expect(stars).toContainText('42')
  await expect(stars).not.toHaveAttribute('aria-description')
  await expect(stars).toHaveAttribute('href', 'https://github.com/melloxyz/IdleProject')
  await page.getByRole('link', { name: 'Community' }).click()
  await expect(page).toHaveURL(/\/IdleProject\/#community$/)
  await expect(page.locator('#support-title')).toBeInViewport()
  await expect(page.getByRole('link', { name: 'How to contribute' })).toHaveAttribute('href', /README\.md#development-and-contribution$/)
  await expect(page.getByRole('link', { name: 'Report an issue' })).toHaveAttribute('href', /IdleProject\/issues$/)

  await page.unroute(repositoryApi)
  await page.route(repositoryApi, route => route.fulfill({ status: 403 }))
  await page.goto(originPath + 'docs/')
  const fallback = page.getByRole('banner').getByRole('link', { name: /\d.*Star on GitHub/ })
  await expect(fallback).toHaveAccessibleDescription(/Count checked on/)
})

test('only uploaded packages at the official release URL become download links', async ({ page }) => {
  const assets = publicRelease.assets.map((asset, index) => ({
    ...asset,
    browser_download_url: index === 0 ? 'https://example.invalid/setup.exe' : asset.browser_download_url,
    state: index === 1 ? 'new' : asset.state,
  }))
  await page.route(latestApi, route => route.fulfill({ json: { ...publicRelease, assets } }))
  await page.goto(originPath + '#download')
  await expect(page.locator('.installer-links a')).toHaveCount(3)
  await expect(page.getByRole('link', { name: /Setup|Portable/ })).toHaveCount(0)
})

test('latest public installers are reachable and Portable downloads from the page', async ({ page }) => {
  test.skip(!process.env.IDLEPROJECT_LIVE_RELEASE, 'Run with IDLEPROJECT_LIVE_RELEASE=1 for the GitHub check.')
  await page.goto(originPath + '#download')
  const links = page.locator('.installer-links a')
  await expect(links).toHaveCount(5, { timeout: 12_000 })
  const hrefs = await links.evaluateAll(items => items.map(item => (item as HTMLAnchorElement).href))
  expect(new Set(hrefs.map(url => url.split('/').at(-2))).size).toBe(1)
  for (const url of hrefs) {
    expect(url).toMatch(/^https:\/\/github\.com\/melloxyz\/IdleProject\/releases\/download\/v\d+\.\d+\.\d+\//)
    const result = await page.request.head(url)
    expect(result.status()).toBe(200)
  }
  const file = page.waitForEvent('download')
  await page.getByRole('link', { name: /Portable/ }).click()
  const downloaded = await file
  expect(downloaded.suggestedFilename()).toMatch(/^IdleProject-\d+\.\d+\.\d+-portable-x64\.exe$/)
  await downloaded.cancel()
})
