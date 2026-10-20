/** Controller: NADA_APAGADO e demais códigos chegam ao cliente; exceção não vaza. */
const mockUser = jest.fn();
jest.mock("../src/utils", () => {
    const actual = jest.requireActual("../src/utils");
    return { ...actual, Utils: { getAuthenticatedUser: (...a: unknown[]) => mockUser(...a) } };
});
jest.mock("../src/supabase_wrapper", () => ({ SupabaseWrapper: { get: () => ({}) } }));
const mockSvc = { resumo: jest.fn(), excluir: jest.fn(), statusPedido: jest.fn() };
jest.mock("../src/services/conta_exclusao.service", () => ({
    ...jest.requireActual("../src/services/conta_exclusao.service"),
    ContaExclusaoService: jest.fn(() => mockSvc),
}));
import { ContaController } from "../src/controllers/conta_controller";

function res() {
    const r: any = { headers: {} };
    r.setHeader = (k: string, v: string) => ((r.headers[k] = v), r);
    r.status = (c: number) => ((r.code = c), r);
    r.json = (b: unknown) => ((r.body = b), r);
    return r;
}
const req = (o: any = {}) => ({ headers: { authorization: "Bearer tok" }, body: {}, ...o }) as any;

describe("ContaController", () => {
    beforeEach(() => jest.clearAllMocks());

    it("registra as três rotas com os métodos certos", () => {
        expect(ContaController.name).toBe("conta");
        expect(Object.keys(ContaController.routes).sort()).toEqual(["excluir", "exclusao-resumo", "exclusao-status"]);
        expect(ContaController.routes["exclusao-resumo"].key).toBe("GET");
        expect(ContaController.routes["excluir"].key).toBe("POST");
        expect(ContaController.routes["exclusao-status"].key).toBe("POST");
    });

    it("500 NADA_APAGADO do serviço sai com codigo (não vira erro genérico)", async () => {
        mockUser.mockResolvedValue({ id: "u" });
        mockSvc.excluir.mockResolvedValue({ http: 500, body: { error: "Nada foi apagado.", codigo: "NADA_APAGADO" } });
        const r = res();
        await ContaController.routes["excluir"].value(req(), r);
        expect(r.code).toBe(500);
        expect(r.body.codigo).toBe("NADA_APAGADO");
        expect(mockSvc.excluir).toHaveBeenCalledWith("tok", { id: "u", is_anonymous: false }, {});
    });

    it("sem usuário → 401; status NÃO exige autenticação", async () => {
        mockUser.mockResolvedValue(null);
        const r = res();
        await ContaController.routes["excluir"].value(req(), r);
        expect(r.code).toBe(401);
        mockSvc.statusPedido.mockResolvedValue({ http: 200, body: { status: "concluida" } });
        const s = res();
        await ContaController.routes["exclusao-status"].value(req({ headers: {}, body: { pedido_id: "x" } }), s);
        expect(s.code).toBe(200);
        expect(mockUser).toHaveBeenCalledTimes(1);
    });

    it("exceção do serviço vira 500 genérico sem a mensagem", async () => {
        mockUser.mockResolvedValue({ id: "u" });
        mockSvc.resumo.mockRejectedValue(new Error("segredo a@b.com"));
        const r = res();
        await ContaController.routes["exclusao-resumo"].value(req(), r);
        expect(r.code).toBe(500);
        expect(JSON.stringify(r.body)).not.toContain("segredo");
    });
});
