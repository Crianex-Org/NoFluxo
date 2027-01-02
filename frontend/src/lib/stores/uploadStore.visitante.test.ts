import { describe, it, expect, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/stores/plano-formatura.store.svelte', () => ({ planoFormaturaStore: { reset: vi.fn() } }));
vi.mock('$lib/stores/auth', () => ({ authStore: { getUser: vi.fn(() => null) } }));
vi.mock('$lib/services/supabase-data.service', () => ({
	supabaseDataService: { saveFluxogramaData: vi.fn() }
}));
vi.mock('$lib/services/upload.service', () => ({ uploadService: {} }));

import { toast } from 'svelte-sonner';
import { supabaseDataService } from '$lib/services/supabase-data.service';
import { uploadStore } from './uploadStore';

describe('saveAndNavigate sem conta (#469)', () => {
	it('avisa que é preciso entrar na conta e não tenta salvar', async () => {
		await uploadStore.saveAndNavigate();

		expect(toast.error).toHaveBeenCalledWith('Entre na sua conta para salvar o fluxograma.');
		expect(supabaseDataService.saveFluxogramaData).not.toHaveBeenCalled();
	});
});
