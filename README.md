# Radar da Reforma Tributária e Jornal Hábeis – robô de notícias

Robô da **Hábeis Soluções** que, 5 vezes por dia (06h17, 09h17, 12h17, 15h17 e 18h17, Brasília), lê fontes oficiais sobre a Reforma Tributária do Consumo e publica a lista em
**https://habeisolucoes.github.io/radar-reforma/noticias.json**, lida pela página https://www.habeis.net/reforma-tributaria.

- GitHub Actions + GitHub Pages. A redação das matérias usa a API da Anthropic (opcional, segredo `ANTHROPIC_API_KEY`).
- Guarda **só título, data, fonte, link e assunto**, mais um resumo curto próprio. O conteúdo das matérias pertence a cada fonte.
- Fontes: Receita Federal, Agência Gov, Agência Senado, Agência Câmara, Comitê Gestor do IBS, Portal da NF-e (Notas Técnicas, SVRS), Portal da NFS-e e repositórios da Receita Federal no GitHub.
- Assuntos: CBS e IBS, Nanoempreendedor, MEI, Simples Nacional, Nota fiscal, Cashback, Split payment, Pessoa física.

## Arquivos
- `robo.mjs`: o robô (Node 20+, sem dependências). Rodar localmente: `node robo.mjs`.
- `noticias.json`: resultado (histórico de até ~18 meses, no máximo 300 itens).
- `resumos.json` (opcional): `{ "link da notícia": "resumo próprio" }`. O radar semanal pode gravar aqui resumos escritos à mão ou por IA; o robô usa esse texto e marca a notícia como destaque.
- `.github/workflows/robo-diario.yml`: agenda diária (também dá para rodar em *Actions › Run workflow*).

## Jornal da Reforma (semanal)
- `jornal.json`: edições semanais escritas no radar de segunda (resumo próprio "o que mudou e para quem", agenda de prazos). A página mostra a edição mais nova em "O que há de novo · Jornal da Reforma".
- Para uma nova edição, acrescente um item no começo de `edicoes` com: `numero`, `data` (AAAA-MM-DD), `periodo`, `manchete`, `resumo`, `itens` (`titulo`, `texto`, `paraQuem`, `fonte`, `link`) e `prazos` (`data`, `texto`). Prazos vencidos somem sozinhos da página.

## Linha do tempo para empresários (Jornal Hábeis)
- `linha-do-tempo.json`: tudo o que muda para o empresário, em ordem de publicação, para a página https://www.habeis.net/noticias.
- Editorias: Reforma Tributária, Nota fiscal, MEI e Simples, Crédito e dívidas, Trabalho e eSocial, Pix e pagamentos, Agro, Certificado digital, Consumidor e dados.
- Fontes a mais: Ministério da Fazenda, eSocial, Ministério do Trabalho, PGFN, Ministério da Agricultura e Agência Sebrae.
- Desde 2026-12-12: STF, PGR (MPF) e Agência Brasil (justiça), com filtro rígido: só entra o que é assunto de empresa (tributo, nota, MEI/Simples, folha, jornada/escala 6x1, eSocial).
- Portais de notícias (não oficiais): Portal Contábeis. Para somar outro portal, use um RSS público e a opção `{ portal: true }` em `FONTES`.
- Créditos: todo item leva `fonte`, `credito` ("Fonte: …") e `tipo` (`oficial` ou `portal`). Guardamos só título, data e link; o texto é de cada veículo. Nunca copiar matérias de portais.
- Erros de rede agora mostram a causa no `fontes` (ex.: certificado), para diagnosticar o Comitê Gestor do IBS e o Portal da NF-e.
- As matérias do `jornal.json` entram como "Explicado pela Hábeis" (com `texto` e `paraQuem`) e substituem a notícia automática do mesmo link. Campos opcionais por item: `data`, `hora`, `editoria`.
- Um push que muda `jornal.json` ou `resumos.json` roda o robô na hora.

## Explicações em linguagem simples (`explicacoes.json`)
Cada notícia pode ter uma explicação própria, escrita com auxílio de IA depois de ler a fonte oficial, e mostrada dentro do site (https://www.habeis.net/noticias?n=<id>).
Formato: `{ "<link da notícia ou id>": { "resumo", "explicacao": [parágrafos], "muda": [itens], "paraQuem": [perfis], "quando", "fazer": [itens] } }`.
- Use o **link** como chave; quando vários itens têm o mesmo link (portal da NF-e), use o **id** que aparece em `linha-do-tempo.json`.
- Nunca copie o texto da fonte: explique com palavras próprias, sem recomendação tributária individual ("confirme com seu contador").
- O robô junta a explicação no item (`exp`) e gera o `id` de cada notícia.

## Redação automática das matérias (desde 2026-12-12)
Provedores de IA, na ordem: `ANTHROPIC_API_KEY` (pago), `GEMINI_API_KEY` (camada grátis do Google AI Studio, aistudio.google.com/apikey) e GitHub Models (grátis com limite, usa o próprio `GITHUB_TOKEN` com `permissions: models: read`). Se um falha, tenta o próximo. Cadastre a chave em Settings › Secrets and variables › Actions. A cada rodada o robô:
1. pega as notícias dos últimos 10 dias que ainda não têm explicação (até 15 por rodada, `IA_MAX`);
2. baixa a página da fonte e tira o texto;
3. pede à IA (`MODELO_IA`, padrão `claude-sonnet-5-5`; troque por `claude-haiku-5-5` para gastar menos) uma matéria curta com palavras próprias, no formato de `explicacoes.json`;
4. notícia que a IA julga sem efeito para empresas é gravada como `{ "descartar": true }` e sai do jornal.
Regras do texto (em `IA_SISTEMA`): só fatos da fonte, nunca copiar frases, foco no empresário, sem recomendação individual, sem citar a Hábeis. O crédito da fonte continua em todo item.
O resultado de cada rodada aparece em `fontes["Redação (IA)"]` no `linha-do-tempo.json`. Explicações escritas à mão continuam valendo e nunca são sobrescritas.

### Só notícia com matéria (desde 2026-12-12)
- Com a IA ligada, só entra no site (linha-do-tempo e mural) a notícia que já tem matéria escrita (`exp`) ou texto da Hábeis. As outras ficam em `pendentes` e entram quando a IA terminar.
- Se a página bloquear o robô, ele usa o texto que o próprio RSS trouxe; se ainda assim não der, desiste depois de 3 tentativas.
- Portais com crédito no texto ("Segundo o <veículo>, ..."): Agência Brasil, g1 Economia, Poder360, CNN Brasil, Metrópoles, InfoMoney, Portal Contábeis — todos com filtro de assunto de empresa.
