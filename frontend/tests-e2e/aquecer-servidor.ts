import { chromium, type FullConfig } from '@playwright/test';

/**
 * Aquece o `npm run dev` antes da suíte. Com o Vite frio (CI), o primeiro acesso a `/`
 * gasta ~29 s só no SSR inicial e ainda pode reotimizar deps e recarregar a página,
 * estourando os 30 s do primeiro teste. Roda depois do webServer subir; com
 * `reuseExistingServer` e servidor já quente, custa poucos segundos.
 */
export default async function aquecerServidor(config: FullConfig) {
	const { baseURL } = config.projects[0].use;
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage({ baseURL });
		await page.goto('/', { timeout: 120_000 });
		await page.waitForLoadState('networkidle', { timeout: 120_000 });
	} finally {
		await browser.close();
	}
}
