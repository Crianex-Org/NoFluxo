import { UFRNSigaaService } from "../src/services/ufrn_sigaa.service";

describe("UFRNSigaaService", () => {
    const service = new UFRNSigaaService({
        clientId: "test-client-id",
        clientSecret: "test-client-secret",
        m2mClientId: "test-m2m-id",
        m2mClientSecret: "test-m2m-secret",
        apiKey: "test-api-key",
        mobileRedirectUri: "https://mobile.sti.ufrn.br/callback"
    });

    it("should generate authorization url with query params", () => {
        const url = service.getAuthorizationUrl("random-state-123");
        expect(url).toContain("https://autenticacao.ufrn.br/authz-server/oauth/authorize");
        expect(url).toContain("client_id=test-client-id");
        expect(url).toContain("redirect_uri=https%3A%2F%2Fmobile.sti.ufrn.br%2Fcallback");
        expect(url).toContain("response_type=code");
        expect(url).toContain("state=random-state-123");
    });
});
