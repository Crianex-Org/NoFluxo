/**
 * Cifra do refresh token do SIGAA (DEC-UFRN-002): AES-256-GCM com chave fora do banco.
 *
 * Formato gravado em `sigaa_tokens.refresh_token` (bytea): nonce (12 bytes) || texto cifrado || tag (16 bytes).
 * O `contexto` entra como dado autenticado (AAD): o backend passa `sigaa_tokens:<id_user>`, então um token
 * copiado para a linha de outro usuário não decifra.
 *
 * Chaves em `SIGAA_TOKEN_KEYS`, no formato `versão:chave_base64[,versão:chave_base64...]`, cada chave com
 * 32 bytes (`openssl rand -base64 32`). Cifra com a maior versão; decifra com a versão gravada na linha
 * (`sigaa_tokens.chave_versao`). Para rotacionar, acrescente a nova versão e mantenha a antiga até
 * todos os tokens terem sido regravados.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

const ALGORITMO = "aes-256-gcm";
const TAMANHO_CHAVE = 32;
const TAMANHO_NONCE = 12;
const TAMANHO_TAG = 16;

export interface ChavesSigaa {
    atual: number;
    chaves: ReadonlyMap<number, Buffer>;
}

export interface TokenCifrado {
    dados: Buffer;
    versao: number;
}

/**
 * Lê `SIGAA_TOKEN_KEYS`. Vazio ou ausente devolve null (conexão com o SIGAA desligada);
 * valor malformado lança erro, para o deploy falhar em vez de gravar com chave errada.
 * A mensagem de erro nunca inclui a chave.
 */
export function lerChavesSigaa(valor: string | undefined): ChavesSigaa | null {
    const texto = (valor ?? "").trim();
    if (!texto) return null;
    const chaves = new Map<number, Buffer>();
    for (const [i, parte] of texto.split(",").entries()) {
        const sep = parte.indexOf(":");
        const versaoTxt = sep > 0 ? parte.slice(0, sep).trim() : "";
        const versao = /^\d{1,4}$/.test(versaoTxt) ? Number(versaoTxt) : NaN;
        if (!Number.isInteger(versao) || versao < 1 || versao > 32767) {
            throw new Error(`SIGAA_TOKEN_KEYS: entrada ${i + 1} sem versão válida (use versão:chave_base64)`);
        }
        if (chaves.has(versao)) {
            throw new Error(`SIGAA_TOKEN_KEYS: versão ${versao} repetida`);
        }
        const chave = Buffer.from(parte.slice(sep + 1).trim(), "base64");
        if (chave.length !== TAMANHO_CHAVE) {
            throw new Error(`SIGAA_TOKEN_KEYS: chave da versão ${versao} não tem ${TAMANHO_CHAVE} bytes`);
        }
        chaves.set(versao, chave);
    }
    return { atual: Math.max(...chaves.keys()), chaves };
}

export function cifrarToken(texto: string, chaves: ChavesSigaa, contexto: string): TokenCifrado {
    const chave = chaves.chaves.get(chaves.atual);
    if (!chave) throw new Error("SIGAA_TOKEN_KEYS: chave atual ausente");
    const nonce = randomBytes(TAMANHO_NONCE);
    const cifra = createCipheriv(ALGORITMO, chave, nonce, { authTagLength: TAMANHO_TAG });
    cifra.setAAD(Buffer.from(contexto, "utf8"));
    const corpo = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()]);
    return { dados: Buffer.concat([nonce, corpo, cifra.getAuthTag()]), versao: chaves.atual };
}

/** Lança erro se a versão não estiver configurada, se o dado foi alterado ou se o contexto não confere. */
export function decifrarToken(dados: Buffer, versao: number, chaves: ChavesSigaa, contexto: string): string {
    const chave = chaves.chaves.get(versao);
    if (!chave) throw new Error(`SIGAA_TOKEN_KEYS: versão ${versao} não configurada`);
    if (dados.length < TAMANHO_NONCE + TAMANHO_TAG) throw new Error("token cifrado curto demais");
    const nonce = dados.subarray(0, TAMANHO_NONCE);
    const tag = dados.subarray(dados.length - TAMANHO_TAG);
    const corpo = dados.subarray(TAMANHO_NONCE, dados.length - TAMANHO_TAG);
    const decifra = createDecipheriv(ALGORITMO, chave, nonce, { authTagLength: TAMANHO_TAG });
    decifra.setAAD(Buffer.from(contexto, "utf8"));
    decifra.setAuthTag(tag);
    return Buffer.concat([decifra.update(corpo), decifra.final()]).toString("utf8");
}

/** bytea para o PostgREST: texto `\x` seguido do hex. */
export function paraByteaHex(dados: Buffer): string {
    return `\\x${dados.toString("hex")}`;
}

/** bytea lido do PostgREST (`\x...`) de volta para Buffer. */
export function deByteaHex(valor: string): Buffer {
    if (!/^\\x([0-9a-f]{2})*$/i.test(valor)) throw new Error("bytea fora do formato hex");
    return Buffer.from(valor.slice(2), "hex");
}
