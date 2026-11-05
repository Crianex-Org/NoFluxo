import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

// Guardas estáticas dos workflows do GitHub Actions. Ficam na suíte Jest do
// backend porque é a que já tem um parser de YAML (js-yaml, vindo do eslint)
// e roda em todo push na main; o paths-filter do pipelineCI.yml também
// dispara este job quando um desses workflows muda num PR.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const yaml = require('js-yaml');

const WORKFLOWS = path.join(__dirname, '..', '..', '.github', 'workflows');

function carregar(nome: string): any {
    return yaml.load(fs.readFileSync(path.join(WORKFLOWS, nome), 'utf8'));
}

// O js-yaml (YAML 1.1) lê a chave `on` como o booleano true.
const gatilhos = (wf: any) => wf.on ?? wf[true as any];

describe('deploy.yml só publica com CI verde (pré-mortem 27/09/2026, R23)', () => {
    const deploy = carregar('deploy.yml');
    const ci = carregar('pipelineCI.yml');
    const job = deploy.jobs.deploy;

    it('não dispara mais direto no push (corria em paralelo com o CI)', () => {
        expect(gatilhos(deploy)).not.toHaveProperty('push');
    });

    it('dispara ao fim do workflow CI na main', () => {
        const wr = gatilhos(deploy).workflow_run;
        expect(wr).toBeDefined();
        expect(wr.workflows).toEqual([ci.name]);
        expect(wr.types).toEqual(['completed']);
        expect(wr.branches).toEqual(['main']);
    });

    it('mantém o workflow_dispatch manual com o input target', () => {
        expect(gatilhos(deploy).workflow_dispatch.inputs.target).toBeDefined();
    });

    it('o job só roda com conclusion == success de um push do próprio repo, ou manualmente', () => {
        const cond = String(job.if).replace(/\s+/g, ' ');
        expect(cond).toContain("github.event_name == 'workflow_dispatch'");
        expect(cond).toContain("github.event.workflow_run.conclusion == 'success'");
        // workflow_run com branches: [main] também casa com PR de fork cuja
        // branch se chama main; sem isso o deploy rodaria código de fora com
        // os segredos de produção.
        expect(cond).toContain("github.event.workflow_run.event == 'push'");
        expect(cond).toContain('github.event.workflow_run.head_repository.full_name == github.repository');
    });

    it('o workflow CI é o pipelineCI.yml, com name exato "CI"', () => {
        expect(ci.name).toBe('CI');
    });

    it('o job só aceita o run vindo do arquivo pipelineCI.yml, não só do nome', () => {
        // workflow_run casa por nome; se outro workflow (ex.: o de docs, que
        // se chamava "ci ") colidir com "CI", o deploy dispararia sem o gate
        // de testes. O path do run é o arquivo, que não tem ambiguidade.
        const cond = String(job.if).replace(/\s+/g, ' ');
        expect(cond).toContain("github.event.workflow_run.path == '.github/workflows/pipelineCI.yml'");
    });

    it('nenhum outro workflow tem nome que colida com "CI" (ignorando caixa e espaços)', () => {
        const normalizar = (n: unknown) => String(n ?? '').replace(/\s+/g, '').toLowerCase();
        const colisoes = fs.readdirSync(WORKFLOWS)
            .filter(f => /\.ya?ml$/.test(f) && f !== 'pipelineCI.yml')
            .filter(f => normalizar(carregar(f).name) === normalizar(ci.name));
        expect(colisoes).toEqual([]);
    });

    it('faz checkout exatamente do SHA que passou no CI', () => {
        const checkout = job.steps.find((s: any) => String(s.uses).startsWith('actions/checkout'));
        expect(checkout.with.ref).toBe('${{ github.event.workflow_run.head_sha || github.sha }}');
    });
});

describe('security-and-quality.yml audita o frontend (pré-mortem 27/09/2026, R56)', () => {
    const arquivo = 'security-and-quality.yml';
    const bruto = fs.readFileSync(path.join(WORKFLOWS, arquivo), 'utf8');
    const steps: any[] = carregar(arquivo).jobs['security-scan'].steps;
    const audit = steps.find(s => s['working-directory'] === 'frontend' && /npm audit/.test(String(s.run)));

    it('roda npm audit de produção, nível high, em frontend/', () => {
        expect(audit).toBeDefined();
        expect(audit.run).toContain('--omit=dev');
        expect(audit.run).toContain('--audit-level=high');
    });

    it('se não bloquear o CI, o motivo está registrado num TODO(R56)', () => {
        if (audit?.['continue-on-error'] === true) {
            expect(bruto).toMatch(/TODO\(R56\)/);
        }
    });

    it('o audit do backend continua bloqueante', () => {
        const backend = steps.find(s => s['working-directory'] === 'backend' && /npm audit/.test(String(s.run)));
        expect(backend).toBeDefined();
        expect(backend['continue-on-error']).toBeUndefined();
    });
});

describe('pipelineCI.yml roda nos PRs do Dependabot', () => {
    it('o job changes pede pull-requests: read (paths-filter lista os arquivos pela API)', () => {
        const changes = carregar('pipelineCI.yml').jobs.changes;
        expect(changes.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' });
    });
});

describe('dependabot-auto-merge.yml só mergeia o que passou no CI', () => {
    const wf = carregar('dependabot-auto-merge.yml');
    const job = wf.jobs.merge;
    const script = String(job.steps.map((s: any) => s.run ?? '').join('\n'));

    it('dispara ao fim de todos os workflows que rodam em PR', () => {
        const nomesEmPr = fs.readdirSync(WORKFLOWS)
            .filter(f => /\.ya?ml$/.test(f))
            .map(f => carregar(f))
            .filter(w => gatilhos(w)?.pull_request !== undefined)
            .map(w => w.name)
            .sort();
        expect([...gatilhos(wf).workflow_run.workflows].sort()).toEqual(nomesEmPr);
    });

    it('só age em run de PR do próprio repo, verde, disparado pelo Dependabot', () => {
        const cond = String(job.if).replace(/\s+/g, ' ');
        expect(cond).toContain("github.event.workflow_run.event == 'pull_request'");
        expect(cond).toContain("github.event.workflow_run.conclusion == 'success'");
        expect(cond).toContain("github.event.workflow_run.actor.login == 'dependabot[bot]'");
        expect(cond).toContain('github.event.workflow_run.head_repository.full_name == github.repository');
    });

    it('não faz checkout do código do PR (roda com token de escrita)', () => {
        expect(job.steps.some((s: any) => String(s.uses ?? '').startsWith('actions/checkout'))).toBe(false);
    });

    it('mergeia só o SHA testado', () => {
        expect(script).toContain('--match-head-commit');
    });

    it('pode ler os check-runs que confere (sem checks: read a API dá 403)', () => {
        expect(script).toContain('/check-runs');
        expect(wf.permissions.checks).toBe('read');
    });
});

describe('dependabot-auto-merge.yml: o que conta como major', () => {
    const wf = carregar('dependabot-auto-merge.yml');
    const script = String(wf.jobs.merge.steps.map((s: any) => s.run ?? '').join('\n'));
    // Roda só as funções de versão do script (numeros, so_dev, quebra), sem a API.
    const funcoes = script.slice(script.indexOf('def numeros'), script.indexOf('majors = ['));
    const quebra = (branch: string, de: string, para: string): boolean => {
        const py = `import re\nBRANCH = ${JSON.stringify(branch)}\n${funcoes}\n` +
            `print(quebra(${JSON.stringify(de)}, ${JSON.stringify(para)}))`;
        return execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim() === 'True';
    };
    const PROD = 'dependabot/npm_and_yarn/backend/producao-minor-patch-abc';
    const DEV = 'dependabot/npm_and_yarn/backend/dev-minor-patch-abc';

    it('em produção, minor de 0.x conta como major', () => {
        expect(quebra(PROD, '0.13.5', '0.21.0')).toBe(true);
        expect(quebra(PROD, '0.0.9', '0.0.12')).toBe(true);
        expect(quebra(PROD, '2.1.0', '2.4.3')).toBe(false);
        expect(quebra(PROD, '2.1.0', '3.0.0')).toBe(true);
    });

    it('no grupo de dev, só o primeiro número conta', () => {
        expect(quebra(DEV, '0.0.9', '0.0.12')).toBe(false);
        expect(quebra(DEV, '0.3.1', '0.4.0')).toBe(false);
        expect(quebra(DEV, '0.9.0', '1.0.0')).toBe(true);
        expect(quebra(DEV, '29.7.0', '30.0.0')).toBe(true);
    });
});

describe('dependabot.yml só abre PR que o auto-merge consegue mergear', () => {
    const cfg = yaml.load(fs.readFileSync(path.join(WORKFLOWS, '..', 'dependabot.yml'), 'utf8'));
    const ignoraMajor = (u: any) => (u.ignore ?? []).some((i: any) =>
        i['dependency-name'] === '*' && (i['update-types'] ?? []).includes('version-update:semver-major'));

    it('ignora majors em todos os ecossistemas (exigem migração à mão)', () => {
        for (const u of cfg.updates) expect([u['package-ecosystem'], ignoraMajor(u)]).toEqual([u['package-ecosystem'], true]);
    });

    it('as atualizações de segurança continuam agrupadas', () => {
        const npm = cfg.updates.find((u: any) => u.directory === '/backend');
        expect(npm.groups.seguranca['applies-to']).toBe('security-updates');
    });
});
