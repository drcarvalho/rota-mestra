import { test, expect } from '@playwright/test';

test.describe('RotaBoa Smoke E2E', () => {
  test('abre a rota de exemplo e mostra todos os pontos no Google Maps', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Sua rota do dia, na melhor ordem')).toBeVisible();

    // Exemplo em 1 toque: sem rede externa, direto na rota pronta.
    await page.getByRole('button', { name: /Ver rota de exemplo/i }).click();
    await expect(page.getByText(/Rota de exemplo/i)).toBeVisible();

    await page.getByRole('tab', { name: /Compartilhar/i }).click();
    await expect(page.getByText('Todos os pontos no Google Maps')).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Abrir \d+ paradas no Google Maps|Parte 1: paradas/i })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Copiar os links/i })).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Baixar todos os pontos \(KML\)/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('rotaboa-rota.kml');
  });

  test('colar endereços monta direto, sem tela de conferência', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Colar endereços/i }).click();
    const textarea = page.getByRole('textbox', { name: /Lista de endereços/i });
    await expect(textarea).toBeVisible();
    await textarea.fill('Rua das Flores, 120, Bauru, SP\nAvenida Paulista, 1000, São Paulo, SP');
    await expect(
      page.getByRole('button', { name: /Montar a rota com estes 2 endereços/i })
    ).toBeVisible();
  });
});
