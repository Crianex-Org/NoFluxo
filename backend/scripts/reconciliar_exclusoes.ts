/**
 * Uma passada da reconciliação de exclusões de conta (plano 2026-10-18 §4.5), para o mantenedor.
 *
 * Faz o mesmo que o job do backend (reivindica pedidos com lease e os termina); o lease evita que
 * esta execução e os pods do backend peguem o mesmo pedido. Imprime só contagens, nunca ids.
 *
 * Uso: npx tsx scripts/reconciliar_exclusoes.ts [limite]
 * Lê SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do backend/.env (ou do ambiente).
 */

import { createClient } from "@supabase/supabase-js";
import * as path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { ContaExclusaoService, RECONCILIAR_LIMITE, resolveContaConfig, type ContaSupabase } from "../src/services/conta_exclusao.service";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

for (const envPath of [path.join(__dirname, "..", ".env"), ".env"]) {
    const result = dotenv.config({ path: envPath });
    if (!result.error) break;
}

async function main() {
    const url = process.env.SUPABASE_URL || "";
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    if (!url || !key) {
        console.error("Faltam SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
        process.exit(1);
    }
    const limite = Number.parseInt(process.argv[2] ?? "", 10);
    const servico = new ContaExclusaoService({
        supabase: createClient(url, key) as unknown as ContaSupabase,
        log: {
            info: (m) => console.log(m),
            warn: (m) => console.warn(m),
            error: (m) => console.error(m),
        },
        config: resolveContaConfig(process.env),
    });
    const r = await servico.reconciliar(Number.isInteger(limite) && limite > 0 ? limite : RECONCILIAR_LIMITE);
    if (r.indisponivel) {
        console.error("Funções SQL de exclusão ausentes neste banco (aplique a migração `public` antes).");
        process.exit(2);
    }
    console.log(`reivindicados=${r.reivindicados} resolvidos=${r.resolvidos} adiados=${r.adiados} erros=${r.erros}`);
    process.exit(r.erros > 0 ? 1 : 0);
}

main().catch((e) => {
    console.error(`falhou: ${e instanceof Error ? e.message.slice(0, 160) : "erro"}`);
    process.exit(1);
});
