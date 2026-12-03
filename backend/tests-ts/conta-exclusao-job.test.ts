import { iniciarReconciliacaoExclusao } from "../src/services/conta_exclusao_job";
import type { LogSink, ResumoReconciliacao } from "../src/services/conta_exclusao.service";

function criarLog(): jest.Mocked<LogSink> {
    return {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
    };
}

describe("iniciarReconciliacaoExclusao — transição de estados (agendamento)", () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it("aguarda o atraso inicial, executa e reagenda no intervalo", async () => {
        const servico = { reconciliar: jest.fn().mockResolvedValue({ indisponivel: false, reivindicados: 0 }) };
        const job = iniciarReconciliacaoExclusao(servico, criarLog(), {
            atrasoInicialMs: 10,
            intervaloMs: 20,
        });

        await jest.advanceTimersByTimeAsync(9);
        expect(servico.reconciliar).not.toHaveBeenCalled();

        await jest.advanceTimersByTimeAsync(1);
        expect(servico.reconciliar).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(19);
        expect(servico.reconciliar).toHaveBeenCalledTimes(1);

        await jest.advanceTimersByTimeAsync(1);
        expect(servico.reconciliar).toHaveBeenCalledTimes(2);
        job.stop();
    });

    it("não inicia uma segunda passada enquanto a primeira está pendente", async () => {
        let resolver!: (resultado: ResumoReconciliacao) => void;
        const servico = {
            reconciliar: jest.fn<Promise<ResumoReconciliacao>, []>(() => new Promise((resolve) => {
                resolver = resolve;
            })),
        };
        const job = iniciarReconciliacaoExclusao(servico, criarLog(), { atrasoInicialMs: 60_000 });

        const primeira = job.runOnce();
        const concorrente = job.runOnce();
        expect(servico.reconciliar).toHaveBeenCalledTimes(1);

        resolver({ indisponivel: false, reivindicados: 0, resolvidos: 0, adiados: 0, erros: 0 });
        await Promise.all([primeira, concorrente]);
        job.stop();
    });

    it("avisa uma vez em indisponibilidade, reseta após sucesso e avisa novamente", async () => {
        const log = criarLog();
        const servico = {
            reconciliar: jest.fn()
                .mockResolvedValueOnce({ indisponivel: true, reivindicados: 0 })
                .mockResolvedValueOnce({ indisponivel: true, reivindicados: 0 })
                .mockResolvedValueOnce({ indisponivel: false, reivindicados: 0 })
                .mockResolvedValueOnce({ indisponivel: true, reivindicados: 0 }),
        };
        const job = iniciarReconciliacaoExclusao(servico, log, { atrasoInicialMs: 60_000 });

        await job.runOnce();
        await job.runOnce();
        expect(log.warn).toHaveBeenCalledTimes(1);

        await job.runOnce();
        await job.runOnce();
        expect(log.warn).toHaveBeenCalledTimes(2);
        job.stop();
    });

    it("loga info quando há reivindicações, mas não quando são zero", async () => {
        const log = criarLog();
        const servico = {
            reconciliar: jest.fn()
                .mockResolvedValueOnce({ indisponivel: false, reivindicados: 2, resolvidos: 1, adiados: 1, erros: 0 })
                .mockResolvedValueOnce({ indisponivel: false, reivindicados: 0, resolvidos: 0, adiados: 0, erros: 0 }),
        };
        const job = iniciarReconciliacaoExclusao(servico, log, { atrasoInicialMs: 60_000 });

        await job.runOnce();
        await job.runOnce();

        expect(log.info).toHaveBeenCalledTimes(1);
        expect(log.info).toHaveBeenCalledWith(expect.stringContaining("reivindicados=2"));
        job.stop();
    });

    it("trunca erros a 120 caracteres e ainda executa a próxima passada", async () => {
        const log = criarLog();
        const servico = {
            reconciliar: jest.fn()
                .mockRejectedValueOnce(new Error("x".repeat(130)))
                .mockResolvedValueOnce({ indisponivel: false, reivindicados: 0 }),
        };
        const job = iniciarReconciliacaoExclusao(servico, log, { atrasoInicialMs: 60_000 });

        await job.runOnce();
        expect(log.error).toHaveBeenCalledTimes(1);
        expect(log.error.mock.calls[0][0]).toContain("x".repeat(120));
        expect(log.error.mock.calls[0][0]).not.toContain("x".repeat(121));

        await job.runOnce();
        expect(servico.reconciliar).toHaveBeenCalledTimes(2);
        job.stop();
    });

    it("stop cancela novas passadas e torna runOnce um no-op", async () => {
        const servico = { reconciliar: jest.fn().mockResolvedValue({ indisponivel: false, reivindicados: 0 }) };
        const job = iniciarReconciliacaoExclusao(servico, criarLog(), {
            atrasoInicialMs: 10,
            intervaloMs: 10,
        });
        job.stop();

        await jest.advanceTimersByTimeAsync(20);
        await job.runOnce();

        expect(servico.reconciliar).not.toHaveBeenCalled();
    });
});
