import { test, expect } from '@playwright/test'

// Dashboard analítico: el administrador ve la comparación, el dinero en riesgo y las horas de venta;
// el vendedor no ve costos.
const entrar = async (page: import('@playwright/test').Page, usuario: string, clave: string) => {
  await page.goto('/login')
  await page.getByLabel('Usuario').fill(usuario)
  await page.getByLabel('Contraseña').fill(clave)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByText('¿Qué quieres hacer?')).toBeVisible()
}

test('el administrador ve el dashboard analítico desde el menú', async ({ page }) => {
  await entrar(page, 'admin', 'admin1234')
  await page.locator('aside nav').getByRole('link', { name: 'Cómo va el negocio' }).click()
  await expect(page.getByRole('heading', { name: /Frente al período anterior/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Dinero en riesgo por vencimiento' })).toBeVisible()
  await expect(page.getByText('Vencido sin dar de baja')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Ventas por hora del día' })).toBeVisible()
  await page.getByRole('link', { name: 'Ir a vencimientos' }).click()
  await expect(page).toHaveURL(/\/lotes/)
})

test('el vendedor ve ventas pero no el dinero en riesgo (costos)', async ({ page }) => {
  await entrar(page, 'vendedor1', 'vend1234')
  await page.goto('/reportes')
  await expect(page.getByText('Ventas totales').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Dinero en riesgo por vencimiento' })).toHaveCount(0)
})
