import { test, expect } from '@playwright/test';

test.describe('RotaBoa Smoke E2E', () => {
  test('carrega onboarding, cola endereços e alterna abas com acessibilidade', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('RotaBoa')).toBeVisible();
    await expect(page.getByRole('button', { name: /Selecionar arquivo de entregas/i })).toBeVisible();

    await page.getByRole('button', { name: /Ou colar lista de endereços/i }).click();
    const textarea = page.getByRole('textbox', { name: /Lista de endereços/i });
    await expect(textarea).toBeVisible();
    await textarea.fill('Rua das Flores, 120, Bauru, SP\nAvenida Paulista, 1000, São Paulo, SP');

    await page.getByRole('button', { name: /Usar 2 endereços/i }).click();
    await expect(page.getByText(/2 paradas/i)).toBeVisible();

    await page.getByRole('tab', { name: /Configurações/i }).click();
    await expect(page.getByText('Configurações')).toBeVisible();
    await page.getByRole('button', { name: /Mais ajustes/i }).click();
    await expect(page.getByText('Tempo/parada (min)')).toBeVisible();
    await expect(page.getByText('Código da equipe')).toBeVisible();
  });
});
