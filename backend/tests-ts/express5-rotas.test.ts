import fs from 'fs';
import path from 'path';

// No Express 5 (path-to-regexp 8) um '*' sem nome lança na hora de registrar a
// rota, ou seja, o servidor nem sobe. O index.ts não é carregado pelos testes,
// então a guarda é estática: nenhum caminho de rota com '*' sem nome em src/.
const SRC = path.join(__dirname, '..', 'src');

function arquivosTs(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return arquivosTs(p);
        return p.endsWith('.ts') ? [p] : [];
    });
}

describe('rotas compatíveis com Express 5', () => {
    it("nenhuma rota usa curinga '*' sem nome (usar '/{*splat}')", () => {
        const rota = /\.(get|post|put|patch|delete|all|use|options|route)\(\s*['"`][^'"`]*\*(?![\w}])/;
        const ruins = arquivosTs(SRC).flatMap(f =>
            fs.readFileSync(f, 'utf8').split('\n')
                .map((linha, i) => ({ linha, i }))
                .filter(({ linha }) => rota.test(linha))
                .map(({ linha, i }) => `${path.relative(SRC, f)}:${i + 1}: ${linha.trim()}`));
        expect(ruins).toEqual([]);
    });

    it('o preflight OPTIONS do index.ts usa o curinga nomeado', () => {
        const index = fs.readFileSync(path.join(__dirname, '../src/index.ts'), 'utf8');
        expect(index).toContain("app.options('/{*splat}', cors(corsOptions));");
    });
});
