import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

// RNF-ACC-01: las pantallas del flujo comprometido no tienen fallas WCAG 2.1 AA graves o críticas (axe-core).
const pantallas = [
  { nombre: 'Inicio', ruta: '/' },
  { nombre: 'Vender', ruta: '/ventas' },
  { nombre: 'Caja', ruta: '/caja' },
  { nombre: 'Vencimientos y pérdidas', ruta: '/lotes' },
  { nombre: 'Cómo va el negocio', ruta: '/reportes' },
]

async function analizar(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  return r.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.html.slice(0, 120)).join(" | ")}`)
}

test('login sin fallas graves de accesibilidad', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByLabel('Usuario')).toBeVisible()
  expect(await analizar(page)).toEqual([])
})

for (const p of pantallas) {
  test(`${p.nombre} sin fallas graves de accesibilidad`, async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Usuario').fill('admin')
    await page.getByLabel('Contraseña').fill('admin1234')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page.getByText('¿Qué quieres hacer?')).toBeVisible()
    await page.goto(p.ruta)
    await page.waitForLoadState('networkidle')
    expect(await analizar(page)).toEqual([])
  })
}
