import fs from 'fs';
import path from 'path';

// Node da imagem e do CI x engines das dependências (incidente 19/10/2026, #280).
// O #257 subiu o @supabase/supabase-js para 2.118, que exige Node >= 22; a imagem
// era node:20-alpine e o CI testava em 20, então o PR passou verde e os pods novos
// não subiram em produção. Esta guarda reprova o PR em vez do deploy.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const semver = require('semver');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml');

const RAIZ = path.join(__dirname, '..', '..');
const ler = (rel: string) => fs.readFileSync(path.join(RAIZ, rel), 'utf8');

/** Major do Node de cada estágio `FROM node:<major>-...` do Dockerfile do backend. */
function majorsDaImagem(): number[] {
    const majors = [...ler('k8s.backend.Dockerfile').matchAll(/^FROM\s+node:(\d+)/gim)].map((m) => Number(m[1]));
    expect(majors.length).toBeGreaterThan(0);
    return majors;
}

/** Node do job de backend do CI. */
function majorDoCi(): number {
    const ci = yaml.load(ler('.github/workflows/pipelineCI.yml')) as any;
    const job = Object.values<any>(ci.jobs).find((j) => /Backend/i.test(j.name ?? ''));
    const passo = job.steps.find((s: any) => s.with?.['node-version']);
    return semver.coerce(String(passo.with['node-version'])).major;
}

/** Dependências do lockfile cujo `engines.node` não aceita o major informado. */
function incompativeis(major: number): string[] {
    const lock = JSON.parse(ler('backend/package-lock.json'));
    const versao = `${major}.0.0`;
    return Object.entries<any>(lock.packages)
        .filter(([nome, p]) => nome && !p.dev && typeof p.engines?.node === 'string')
        .filter(([, p]) => semver.validRange(p.engines.node) && !semver.satisfies(versao, p.engines.node))
        .map(([nome, p]) => `${nome.replace(/^.*node_modules\//, '')}@${p.version} exige node ${p.engines.node}`);
}

describe('Node do backend atende as dependências de produção', () => {
    it.each(majorsDaImagem().map((m) => [m]))('imagem node:%i (k8s.backend.Dockerfile)', (major) => {
        expect(incompativeis(major)).toEqual([]);
    });

    it('CI testa no mesmo major da imagem', () => {
        expect(majorsDaImagem()).toContain(majorDoCi());
    });
});
