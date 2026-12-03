import { Request } from "express";

var mockSupabase = {
    auth: { getUser: jest.fn() },
    from: jest.fn(),
};

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: { get: () => mockSupabase },
}));

jest.mock("../src/utils/controller_logger", () => ({
    createControllerLogger: () => ({
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        http: jest.fn(),
        error: jest.fn(),
    }),
}));

import { Utils } from "../src/utils";

const EMAIL_A = "aluno-a@example.com";
const EMAIL_B = "aluno-b@example.com";

function request(headers: Record<string, unknown> = {}): Request {
    return { headers } as unknown as Request;
}

function mockUserLookup(result: { data: Array<{ email: string }> | null; error: unknown }) {
    const query = {
        select: jest.fn(),
        eq: jest.fn().mockResolvedValue(result),
    };
    query.select.mockReturnValue(query);
    mockSupabase.from.mockReturnValue(query);
    return query;
}

let originalNodeEnv: string | undefined;
let originalAllowDevImpersonate: string | undefined;

beforeEach(() => {
    originalNodeEnv = process.env.NODE_ENV;
    originalAllowDevImpersonate = process.env.ALLOW_DEV_IMPERSONATE;
    jest.clearAllMocks();
    mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: { email: EMAIL_A } },
        error: null,
    });
    mockUserLookup({ data: [{ email: EMAIL_A }], error: null });
});

afterEach(() => {
    if (originalNodeEnv === undefined) {
        delete process.env.NODE_ENV;
    } else {
        process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalAllowDevImpersonate === undefined) {
        delete process.env.ALLOW_DEV_IMPERSONATE;
    } else {
        process.env.ALLOW_DEV_IMPERSONATE = originalAllowDevImpersonate;
    }
});

// Condições: authorization válido, lookup do user-id válido, emails iguais -> true.
// Cada falha de uma condição individual resulta em false.
describe("checkAuthorization — tabela de decisão (JWT ↔ user-id)", () => {
    it("nega quando falta authorization", async () => {
        expect(await Utils.checkAuthorization(request({ "user-id": "user-1" }))).toBe(false);
    });

    it("nega quando authorization não é string", async () => {
        expect(await Utils.checkAuthorization(request({
            authorization: ["Bearer token-a", "Bearer token-b"],
            "user-id": "user-1",
        }))).toBe(false);
    });

    it("nega quando getUser devolve erro", async () => {
        mockSupabase.auth.getUser.mockResolvedValue({
            data: null,
            error: { message: "token inválido" },
        });

        expect(await Utils.checkAuthorization(request({
            authorization: "Bearer token-a",
            "user-id": "user-1",
        }))).toBe(false);
    });

    it("nega quando falta user-id", async () => {
        expect(await Utils.checkAuthorization(request({ authorization: "Bearer token-a" }))).toBe(false);
    });

    it("nega quando o lookup no banco devolve erro", async () => {
        mockUserLookup({ data: null, error: { message: "falha no banco" } });

        expect(await Utils.checkAuthorization(request({
            authorization: "Bearer token-a",
            "user-id": "user-1",
        }))).toBe(false);
    });

    it("nega quando o usuário não é encontrado como lista vazia", async () => {
        mockUserLookup({ data: [], error: null });

        expect(await Utils.checkAuthorization(request({
            authorization: "Bearer token-a",
            "user-id": "user-1",
        }))).toBe(false);
    });

    it("nega quando o usuário não é encontrado como null", async () => {
        mockUserLookup({ data: null, error: null });

        expect(await Utils.checkAuthorization(request({
            authorization: "Bearer token-a",
            "user-id": "user-1",
        }))).toBe(false);
    });

    it("nega IDOR: token do aluno A com user-id do aluno B", async () => {
        mockUserLookup({ data: [{ email: EMAIL_B }], error: null });

        expect(await Utils.checkAuthorization(request({
            authorization: "Bearer token-a",
            "user-id": "user-b",
        }))).toBe(false);
    });

    it("autoriza quando o JWT e o user-id correspondem ao mesmo email", async () => {
        expect(await Utils.checkAuthorization(request({
            authorization: "Bearer token-a",
            "user-id": "user-a",
        }))).toBe(true);
    });
});

describe("checkAuthorization — particionamento de equivalência (Bearer)", () => {
    it("remove o prefixo Bearer antes de validar o token", async () => {
        await Utils.checkAuthorization(request({
            authorization: "Bearer token-a",
            "user-id": "user-a",
        }));

        expect(mockSupabase.auth.getUser).toHaveBeenCalledWith("token-a");
    });

    it("envia o token sem prefixo como está", async () => {
        await Utils.checkAuthorization(request({
            authorization: "token-a",
            "user-id": "user-a",
        }));

        expect(mockSupabase.auth.getUser).toHaveBeenCalledWith("token-a");
    });
});

describe("checkAuthorization — particionamento de equivalência (bypass dev)", () => {
    it("ignora o bypass em production e segue pelo JWT", async () => {
        process.env.NODE_ENV = "production";
        process.env.ALLOW_DEV_IMPERSONATE = "true";

        expect(await Utils.checkAuthorization(request({
            "x-dev-impersonate": EMAIL_A,
            "user-id": "user-a",
        }))).toBe(false);
        expect(mockSupabase.auth.getUser).not.toHaveBeenCalled();
        expect(mockSupabase.from).not.toHaveBeenCalled();
    });

    it("não habilita bypass em development sem opt-in", async () => {
        process.env.NODE_ENV = "development";
        delete process.env.ALLOW_DEV_IMPERSONATE;

        expect(await Utils.checkAuthorization(request({
            "x-dev-impersonate": EMAIL_A,
            "user-id": "user-a",
        }))).toBe(false);
        expect(mockSupabase.auth.getUser).not.toHaveBeenCalled();
        expect(mockSupabase.from).not.toHaveBeenCalled();
    });

    it("nega bypass quando falta user-id", async () => {
        process.env.NODE_ENV = "development";
        process.env.ALLOW_DEV_IMPERSONATE = "true";

        expect(await Utils.checkAuthorization(request({ "x-dev-impersonate": EMAIL_A }))).toBe(false);
        expect(mockSupabase.auth.getUser).not.toHaveBeenCalled();
    });

    it("nega bypass quando o email não corresponde ao user-id", async () => {
        process.env.NODE_ENV = "development";
        process.env.ALLOW_DEV_IMPERSONATE = "true";
        mockUserLookup({ data: [{ email: EMAIL_B }], error: null });

        expect(await Utils.checkAuthorization(request({
            "x-dev-impersonate": EMAIL_A,
            "user-id": "user-b",
        }))).toBe(false);
        expect(mockSupabase.auth.getUser).not.toHaveBeenCalled();
    });

    it("autoriza bypass com email correspondente sem chamar auth.getUser", async () => {
        process.env.NODE_ENV = "development";
        process.env.ALLOW_DEV_IMPERSONATE = "true";

        expect(await Utils.checkAuthorization(request({
            "x-dev-impersonate": EMAIL_A,
            "user-id": "user-a",
        }))).toBe(true);
        expect(mockSupabase.auth.getUser).not.toHaveBeenCalled();
    });
});
