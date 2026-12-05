# Radar da Reforma Tributária – robô de notícias

Robô da **Hábeis Soluções** que, todo dia às 06h17 (Brasília), lê fontes oficiais sobre a Reforma Tributária do Consumo e publica a lista em
**https://habeisolucoes.github.io/radar-reforma/noticias.json**, lida pela página https://www.habeis.net/reforma-tributaria.

- Sem IA e sem custo: GitHub Actions + GitHub Pages.
- Guarda **só título, data, fonte, link e assunto**, mais um resumo curto próprio. O conteúdo das matérias pertence a cada fonte.
- Fontes: Receita Federal, Agência Gov, Agência Senado, Agência Câmara, Comitê Gestor do IBS, Portal da NF-e (Notas Técnicas, SVRS), Portal da NFS-e e repositórios da Receita Federal no GitHub.
- Assuntos: CBS e IBS, Nanoempreendedor, MEI, Simples Nacional, Nota fiscal, Cashback, Split payment, Pessoa física.

## Arquivos
- `robo.mjs`: o robô (Node 20+, sem dependências). Rodar localmente: `node robo.mjs`.
- `noticias.json`: resultado (histórico de até ~18 meses, no máximo 300 itens).
- `resumos.json` (opcional): `{ "link da notícia": "resumo próprio" }`. O radar semanal pode gravar aqui resumos escritos à mão ou por IA; o robô usa esse texto e marca a notícia como destaque.
- `.github/workflows/robo-diario.yml`: agenda diária (também dá para rodar em *Actions › Run workflow*).
