// Robô de notícias da Reforma Tributária – Hábeis Soluções
// Lê fontes oficiais, filtra por assunto e grava noticias.json.
// Sem dependências: roda com Node 20+ (fetch nativo).
// Regra: guarda só título, data, fonte e link das fontes. O texto que aparece no site é próprio:
// com ANTHROPIC_API_KEY configurada, a IA lê a matéria na fonte e escreve a explicação com palavras nossas
// (explicacoes.json). Nunca copia o texto das matérias.

import { readFile, writeFile } from 'node:fs/promises';

const UA = 'Mozilla/5.0 (compatible; radar-reforma/1.0; +https://www.habeis.net/reforma-tributaria)';
const ARQ = new URL('./noticias.json', import.meta.url);
const ARQ_RESUMOS = new URL('./resumos.json', import.meta.url);
const MAX_ITENS = 300;
const DIAS_MAX = 540; // guarda até ~18 meses
const DIAS_NOVOS = 120; // itens novos só entram se forem dos últimos 120 dias

// ---------- assuntos ----------
// "forte": basta aparecer para a notícia entrar. "tag": só marca o assunto.
const ASSUNTOS = [
  { id: 'CBS e IBS', forte: /\b(CBS|IBS)\b|imposto seletivo|comit[eê] gestor do ibs|\bCGIBS\b|\bIVA dual\b/i },
  { id: 'Reforma', forte: /reforma tribut[aá]ria|tributa[cç][aã]o (sobre o )?consumo/i },
  { id: 'Nanoempreendedor', forte: /nanoempreend/i },
  { id: 'MEI', forte: /\bMEI\b|microempreendedor/i },
  { id: 'Simples Nacional', forte: /simples nacional|simples h[ií]brido/i },
  { id: 'Nota fiscal', forte: /nota fiscal|notas fiscais|\bNF-?e\b|\bNFC-?e\b|\bNFS-?e\b|documentos? fisca(l|is)|nota t[eé]cnica|\bDANFE\b|\bDF-?e\b/i },
  { id: 'Cashback', forte: /cashback/i },
  { id: 'Split payment', forte: /split payment|pagamento dividido|recolhimento na liquida/i },
  { id: 'Pessoa física', tag: /pessoa f[ií]sica|aluguel|alugu[eé]is|loca[cç][aã]o de im[oó]ve|im[oó]ve(l|is)/i },
];
// Notícias sobre MEI/Simples/nota fiscal que não falam de tributo costumam ser ruído (ex.: crédito, eventos).
// Para elas exigimos também uma palavra de contexto tributário.
const CONTEXTO = /tribut|imposto|\bCBS\b|\bIBS\b|reforma|receita federal|nota|fiscal|limite|faturamento|DAS\b|al[ií]quota|contribuinte/i;

function assuntosDe(texto) {
  const lista = [];
  let forte = false;
  for (const a of ASSUNTOS) {
    if (a.forte && a.forte.test(texto)) { lista.push(a.id); forte = true; }
    else if (a.tag && a.tag.test(texto)) lista.push(a.id);
  }
  const central = lista.some(x => x === 'CBS e IBS' || x === 'Reforma' || x === 'Nanoempreendedor' || x === 'Split payment' || x === 'Cashback');
  if (!forte) return null;
  if (!central && !CONTEXTO.test(texto)) return null;
  // "Reforma" é genérico: só aparece se for o único
  const semGeral = lista.filter(x => x !== 'Reforma');
  return semGeral.length ? semGeral : ['Reforma'];
}

// ---------- utilidades ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ccedil: 'ç', Ccedil: 'Ç', atilde: 'ã', otilde: 'õ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', acirc: 'â', ecirc: 'ê', ocirc: 'ô', agrave: 'à', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Atilde: 'Ã', Otilde: 'Õ', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', ordm: 'º', ordf: 'ª', ndash: '–', mdash: '—', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…' };
function limpa(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}
function tag(xml, nome) {
  const m = xml.match(new RegExp('<' + nome + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + nome + '>', 'i'));
  return m ? m[1] : '';
}
// hora de publicação no fuso de Brasília (HH:MM), quando a fonte informa
function horaBR(s) {
  s = limpa(s);
  if (!s || /^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  let m = s.match(/(\d{1,2})h(\d{2})/);
  if (m) return m[1].padStart(2, '0') + ':' + m[2];
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return '';
  const d = new Date(s);
  if (isNaN(d) || !/\d{1,2}:\d{2}/.test(s)) return '';
  return new Date(d.getTime() - 3 * 3600e3).toISOString().slice(11, 16);
}
function dataISO(s) {
  s = limpa(s);
  if (!s) return '';
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(s);
  if (isNaN(d)) return '';
  // data no fuso de Brasília
  return new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
}
function normLink(u) {
  try { const x = new URL(u); x.hash = ''; for (const k of [...x.searchParams.keys()]) if (/^utm_/i.test(k)) x.searchParams.delete(k); return (x.host.replace(/^www\d*\./, '') + x.pathname.replace(/\/+$/, '') + x.search).toLowerCase(); } catch { return String(u).toLowerCase(); }
}
function normTitulo(t) {
  return t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}
// mesma notícia publicada por dois órgãos: data próxima (até 2 dias) e títulos muito parecidos
function palavras(t) { return new Set(normTitulo(t).split(' ').filter(w => w.length > 3)); }
function parecida(i, lista) {
  const a = palavras(i.titulo);
  const t0 = Date.parse(i.data);
  return lista.some(j => {
    if (Math.abs(Date.parse(j.data) - t0) > 2 * 864e5) return false;
    const b = palavras(j.titulo);
    let c = 0; for (const w of a) if (b.has(w)) c++;
    return c / Math.min(a.size || 1, b.size || 1) >= 0.6;
  });
}
// fetch com 2 tentativas; em falha de rede, mostra a causa (ex.: certificado) no status da fonte
async function pega(url, extra = {}) {
  let ultimo;
  for (let t = 0; t < 2; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, ...extra }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r;
    } catch (e) {
      ultimo = e;
      if (String(e.message).startsWith('HTTP 4')) break;
      await new Promise(ok => setTimeout(ok, 3000));
    }
  }
  const causa = ultimo && ultimo.cause ? ' (' + (ultimo.cause.code || ultimo.cause.message || ultimo.cause) + ')' : '';
  throw new Error((ultimo ? ultimo.message : 'falha') + causa);
}
async function baixa(url, extra = {}) {
  return (await pega(url, extra)).text();
}

// ---------- leitores ----------
async function rss(fonte, url) {
  const xml = await baixa(url);
  const blocos = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  return blocos.map(b => {
    const quando = tag(b, 'pubDate') || tag(b, 'dc:date') || tag(b, 'date');
    return {
      titulo: limpa(tag(b, 'title')),
      link: limpa(tag(b, 'link')) || (b.match(/rdf:about="([^"]+)"/) || [])[1] || '',
      data: dataISO(quando),
      hora: horaBR(quando),
      texto: limpa(tag(b, 'description')).slice(0, 600),
      corpo: limpa(tag(b, 'content:encoded') || tag(b, 'description')).slice(0, 14000),
      fonte,
    };
  });
}

// Feed Atom (Banco Central): <entry> com <title>, <updated>, <link href> e <content> em HTML escapado
async function atom(fonte, url) {
  const xml = await baixa(url);
  const blocos = xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocos.map(b => {
    const quando = tag(b, 'updated') || tag(b, 'published');
    const href = (b.match(/<link[^>]*href="([^"]+)"/) || [])[1] || '';
    return {
      titulo: limpa(tag(b, 'title')),
      link: href.replace(/([^:])\/\/+/g, '$1/'),
      data: dataISO(quando),
      hora: horaBR(quando),
      texto: limpa(limpa(tag(b, 'content') || tag(b, 'summary'))).slice(0, 600),
      fonte,
    };
  });
}

// tenta o RSS; se falhar, lê a lista de notícias da página (Plone)
async function rssOuLista(fonte, feed, pagina) {
  try { const r = await rss(fonte, feed); if (r.length) return r; } catch {}
  return govbr(fonte, pagina);
}

// Lista de notícias de um site gov.br (Plone): links da própria pasta com a data ao lado
async function govbr(fonte, pagina, extra = {}) {
  const r = await pega(pagina);
  const buf = Buffer.from(await r.arrayBuffer());
  let html = buf.toString('utf8');
  if (html.includes('�')) html = buf.toString('latin1');
  const base = new URL(pagina);
  const pasta = base.origin + base.pathname.replace(/\/$/, '') + '/';
  const re = /<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]{15,400}?)<\/a>/g;
  const saida = [];
  const vistos = new Set();
  let m;
  while ((m = re.exec(html))) {
    let href;
    try { href = new URL(m[1], pagina).href; } catch { continue; }
    if (!href.startsWith(pasta) || vistos.has(href)) continue;
    const titulo = limpa(m[2]);
    if (titulo.length < 20) continue;
    const perto = html.slice(Math.max(0, m.index - 400), m.index + 1200);
    const d = perto.match(/(\d{2}\/\d{2}\/\d{4})(?:[^<\d]{0,20}(\d{1,2}h\d{2}))?/);
    if (!d) continue;
    vistos.add(href);
    saida.push({ titulo, link: href, data: dataISO(d[1]), hora: d[2] ? horaBR(d[2]) : '', texto: '', fonte, ...extra });
  }
  return saida;
}

async function cgibs() {
  const url = 'https://www.cgibs.gov.br/_service/conteudo/pagedlistfilho?id=104&templatename=pagina.listanoticias.cards&currentPage=1&pageSize=20';
  const j = JSON.parse(await baixa(url, { 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://www.cgibs.gov.br/noticias' }));
  const html = j.body || '';
  const itens = html.split('artigo__listapaginas__item__corpo').slice(1);
  return itens.map(h => {
    const a = h.match(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const dt = h.match(/datetime="([^"]+)"/);
    const desc = h.match(/__descricao">([\s\S]*?)<\/p>/);
    return {
      titulo: a ? limpa(a[2]) : '',
      link: a ? new URL(a[1], 'https://www.cgibs.gov.br/').href : '',
      data: dt ? dt[1].slice(0, 10) : '',
      texto: desc ? limpa(desc[1]).slice(0, 600) : '',
      fonte: 'Comitê Gestor do IBS',
      todos: true, // tudo do CGIBS é sobre a reforma
    };
  });
}

async function notasTecnicas() {
  // Lista oficial de documentos da NF-e/NFC-e (ambiente SVRS, que hospeda as Notas Técnicas nacionais)
  const pagina = 'https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos';
  const r = await pega(pagina);
  const buf = Buffer.from(await r.arrayBuffer());
  let html = buf.toString('utf8');
  if (html.includes('�')) html = buf.toString('latin1');
  const itens = html.split('conteudo-lista__item clearfix').slice(1);
  return itens.map(h => {
    const dt = h.match(/datetime="\s*([^"]+)"/);
    const t = h.match(/__titulo">\s*<a[^>]*>([\s\S]*?)<\/a>/);
    return {
      titulo: t ? limpa(t[1]) : '',
      link: pagina,
      data: dt ? dataISO(dt[1]) : '',
      texto: '',
      fonte: 'Portal da NF-e (SVRS)',
      nt: true,
    };
  }).filter(i => /nota t[eé]cnica/i.test(i.titulo));
}

async function nfse() {
  // Portal Nacional da NFS-e (gov.br): lista de notícias em HTML (codificação latin-1)
  const pagina = 'https://www.gov.br/nfse/pt-br/noticias';
  const r = await pega(pagina);
  const buf = Buffer.from(await r.arrayBuffer());
  let html = buf.toString('utf8');
  if (html.includes('�')) html = buf.toString('latin1');
  return html.split('<h2 class="titulo">').slice(1).map(h => {
    const a = h.match(/<a href="([^"]+)">([\s\S]*?)<\/a>/);
    const d = h.match(/class="data">\s*([0-9/]+)/);
    return { titulo: a ? limpa(a[2]) : '', link: a ? a[1] : '', data: d ? dataISO(d[1]) : '', texto: '', fonte: 'Portal da NFS-e', nfse: true };
  });
}

function mesesRecentes() {
  const M = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const d = new Date(Date.now() - 3 * 3600e3);
  const a = [d.getUTCFullYear() + '/' + M[d.getUTCMonth()]];
  const p = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  a.push(p.getUTCFullYear() + '/' + M[p.getUTCMonth()]);
  return a;
}

async function receita() {
  const base = 'https://www.gov.br/receitafederal/pt-br/assuntos/noticias/';
  const urls = [base + 'ultimas-noticias/RSS', ...mesesRecentes().map(m => base + m + '/RSS')];
  const r = await Promise.allSettled(urls.map(u => rss('Receita Federal', u)));
  const ok = r.filter(x => x.status === 'fulfilled').flatMap(x => x.value);
  if (!ok.length) throw new Error(r.map(x => x.reason?.message).join('; '));
  return ok;
}

async function githubReceita() {
  const h = { Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) h.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  const repos = JSON.parse(await baixa('https://api.github.com/orgs/ReceitaFederal/repos?sort=created&direction=desc&per_page=30', h));
  const saida = [];
  for (const r of repos) {
    if (r.fork || r.private) continue;
    const nome = r.name;
    const desc = r.description || '';
    if (!/rtc|cbs|ibs|reforma|nfs-?e|dfe|danfse|calculadora/i.test(nome + ' ' + desc)) continue;
    saida.push({
      titulo: `Receita Federal publica no GitHub: ${nome}`,
      link: r.html_url,
      data: dataISO(r.created_at),
      texto: '',
      fonte: 'Receita Federal no GitHub',
      gh: true,
    });
    try {
      const rels = JSON.parse(await baixa(`https://api.github.com/repos/ReceitaFederal/${nome}/releases?per_page=3`, h));
      for (const v of rels) {
        if (v.draft) continue;
        saida.push({
          titulo: `Nova versão ${v.tag_name || v.name} de ${nome} (Receita Federal)`,
          link: v.html_url,
          data: dataISO(v.published_at || v.created_at),
          texto: '',
          fonte: 'Receita Federal no GitHub',
          gh: true,
        });
      }
    } catch { /* repositório sem releases */ }
  }
  return saida;
}

// Terceiro item: opções para a linha do tempo de empresários.
//   dedicado: fonte só de assuntos de empresa (não exige palavra de contexto "empresa")
//   padrao: editoria usada quando o título não indica outra
const FONTES = [
  ['Receita Federal', receita, { dedicado: true }],
  ['Agência Gov', () => rss('Agência Gov', 'https://agenciagov.ebc.com.br/noticias/RSS')],
  ['Agência Senado', () => rss('Agência Senado', 'https://www12.senado.leg.br/noticias/rss')],
  ['Agência Câmara', () => rss('Agência Câmara', 'https://www.camara.leg.br/noticias/rss/dinamico/ECONOMIA')],
  ['Agência Câmara (últimas)', () => rss('Agência Câmara', 'https://www.camara.leg.br/noticias/rss/ultimas-noticias')],
  ['Comitê Gestor do IBS', cgibs, { dedicado: true, padrao: 'Reforma Tributária' }],
  ['Portal da NF-e', notasTecnicas, { dedicado: true, padrao: 'Nota fiscal' }],
  ['Portal da NFS-e', nfse, { dedicado: true, padrao: 'Nota fiscal' }],
  ['Receita no GitHub', githubReceita, { dedicado: true, padrao: 'Nota fiscal' }],
  // fontes novas (linha do tempo de empresários)
  ['Ministério da Fazenda', () => govbr('Ministério da Fazenda', 'https://www.gov.br/fazenda/pt-br/assuntos/noticias')],
  ['eSocial', () => govbr('eSocial', 'https://www.gov.br/esocial/pt-br/noticias'), { dedicado: true, padrao: 'Trabalho e eSocial' }],
  ['Ministério do Trabalho', () => govbr('Ministério do Trabalho e Emprego', 'https://www.gov.br/trabalho-e-emprego/pt-br/noticias-e-conteudo')],
  ['PGFN', () => govbr('PGFN', 'https://www.gov.br/pgfn/pt-br/assuntos/noticias'), { dedicado: true }],
  ['Ministério da Agricultura', () => govbr('Ministério da Agricultura', 'https://www.gov.br/agricultura/pt-br/assuntos/noticias')],
  ['Agência Sebrae', () => rss('Agência Sebrae', 'https://agenciasebrae.com.br/feed/'), { dedicado: true, mudanca: true }],
  // fontes somadas em 2026-12-10 (mais volume e editorias que não recebiam nada)
  ['Agência Brasil', () => rss('Agência Brasil', 'https://agenciabrasil.ebc.com.br/rss/economia/feed.xml')],
  ['Banco Central', () => atom('Banco Central', 'https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias'), { dedicado: true }],
  ['Banco Central (notas)', () => atom('Banco Central', 'https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/notasImprensa'), { dedicado: true }],
  ['INSS', () => govbr('INSS', 'https://www.gov.br/inss/pt-br/noticias')],
  ['Previdência Social', () => govbr('Ministério da Previdência Social', 'https://www.gov.br/previdencia/pt-br/noticias')],
  ['CFC', () => rss('Conselho Federal de Contabilidade', 'https://cfc.org.br/feed/'), { dedicado: true }],
  ['ITI (certificado digital)', () => govbr('ITI', 'https://www.gov.br/iti/pt-br/assuntos/noticias/indice-de-noticias'), { dedicado: true, padrao: 'Certificado digital', mudanca: true }],
  ['Ministério da Justiça', () => govbr('Ministério da Justiça', 'https://www.gov.br/mj/pt-br/assuntos/noticias')],
  // STF e PGR saíram em 2026-12-12: o STF recusa robôs (HTTP 403) e a PGR não tem RSS. A lista de notícias da PGR
  // só sai pela API, que o robots.txt do MPF proíbe a robôs. Respeitamos os dois sites: as decisões e pareceres
  // chegam pelos portais abaixo, com crédito ao veículo no texto ("Segundo o Metrópoles, ...").
  ['Agência Brasil (justiça)', () => rss('Agência Brasil', 'https://agenciabrasil.ebc.com.br/rss/justica/feed.xml'), { estrito: true }],
  // portais de notícias (não oficiais): entram só título, data, link e o nome do portal como crédito
  ['Contábeis', () => rss('Portal Contábeis', 'https://www.contabeis.com.br/rss/noticias/'), { portal: true }],
  // portais de notícias: quando o órgão oficial não deixa ler (ex.: PGR, STF), a matéria vem daqui, com crédito ao veículo
  ['Agência Brasil (últimas)', () => rss('Agência Brasil', 'https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml'), { estrito: true }],
  ['g1 Economia', () => rss('g1', 'https://g1.globo.com/rss/g1/economia/'), { portal: true, estrito: true }],
  ['Poder360', () => rss('Poder360', 'https://www.poder360.com.br/feed/'), { portal: true, estrito: true }],
  ['CNN Brasil', () => rss('CNN Brasil', 'https://www.cnnbrasil.com.br/feed/'), { portal: true, estrito: true }],
  ['Metrópoles', () => rss('Metrópoles', 'https://www.metropoles.com/feed'), { portal: true, estrito: true }],
  ['InfoMoney', () => rss('InfoMoney', 'https://www.infomoney.com.br/feed/'), { portal: true, estrito: true }],
];

// ---------- editorias da linha do tempo (tudo que muda a vida do empresário) ----------
const EDITORIAS = [
  { id: 'Reforma Tributária', cor: '#A625D6', re: /\b(CBS|IBS)\b|imposto seletivo|comit[eê] gestor do ibs|\bCGIBS\b|reforma tribut[aá]ria|split payment|cashback do|nanoempreend|tributa[cç][aã]o (sobre o )?consumo|\bDeRE\b/i },
  { id: 'Nota fiscal', cor: '#2563EB', re: /nota fiscal|notas fiscais|\bNF-?e\b|\bNFC-?e\b|\bNFS-?e\b|nota t[eé]cnica|\bCT-?e\b|\bMDF-?e\b|\bSPED\b|\bEFD\b|documentos? fisca(l|is)|\bDANFE\b|\bDirbi\b|\bDCTF(Web)?\b|obriga[cç][aã]o acess[oó]ria/i },
  { id: 'MEI e Simples', cor: '#0E9F6E', re: /\bMEI\b|microempreendedor|simples nacional|microempresa|pequenos neg[oó]cios|pequenas empresas|empresas? de pequeno porte|\bEPP\b/i },
  { id: 'Crédito e dívidas', cor: '#DC2626', re: /pronampe|cr[eé]dito para (empresas|empreendedores|micro|pequen)|linhas? de cr[eé]dito|renegocia|transa[cç][aã]o tribut|d[ií]vida ativa|d[ií]vidas (com a uni[aã]o|tribut)|parcelamento|desenrola|regulariza[cç][aã]o (de|das) d[ií]vidas|acredita exporta|programa acredita|negocia(r|[cç][aã]o) (de )?d[ií]vidas|edital de (transa|negocia)/i },
  { id: 'Escala 6x1', cor: '#EA580C', re: /escala 6x1|\b6x1\b|\b5x2\b|fim da escala|redu[cç][aã]o da jornada|jornada (de trabalho|semanal|m[aá]xima)|\b4[02] horas semanais|\b42 horas\b/i },
  { id: 'Trabalho e eSocial', cor: '#D97706', re: /esocial|\bFGTS\b|escala 6x1|jornada de trabalho|\bjornada\b|\bCLT\b|empregador|sal[aá]rio m[ií]nimo|\bDCTFWeb\b|folha de pagamento|repouso semanal|carteira de trabalho|trabalho intermitente/i },
  { id: 'Pix e pagamentos', cor: '#0891B2', re: /\bpix\b|boleto|maquininha|meios de pagamento|cart[aã]o de cr[eé]dito|cart[aã]o de d[eé]bito|\bdrex\b|open finance|tarifas? banc/i },
  { id: 'Agro', cor: '#65A30D', re: /produtor(es)? rura|plano safra|cr[eé]dito rural|\bLCDPR\b|funrural|seguro rural|agricultura familiar|cooperativas? agro/i },
  { id: 'Certificado digital', cor: '#7C3AED', re: /certificado digital|certifica[cç][aã]o digital|ICP-Brasil|assinatura (digital|eletr[oô]nica)|e-CNPJ/i },
  { id: 'Consumidor e dados', cor: '#DB2777', re: /\bLGPD\b|prote[cç][aã]o de dados|\bANPD\b|defesa do consumidor|c[oó]digo de defesa|\bprocon\b|direitos do consumidor/i },
];
// precisa falar de empresa/negócio (para fontes gerais, como Senado, Câmara e ministérios)
const NEGOCIO = /empresa|empres[aá]ri|empreend|com[eé]rcio|comerciante|lojista|varejo|contribuinte|empregador|neg[oó]cio|ind[uú]stria|setor produtivo|produtor|prestador|\bMEI\b|microempre|aut[oô]nomo|cooperativa|\bCNPJ\b|nota fiscal|tribut|imposto|trabalhador/i;
// para fontes de dicas (Sebrae): só entra o que indica mudança de regra, prazo ou programa
// fontes gerais (STF, PGR, justiça): só entra o que é claramente assunto de empresa
const EMPRESA = /empresa|empres[aá]ri|empregador|com[eé]rcio|lojista|varejo|ind[uú]stria|\bCNPJ\b|\bMEI\b|microempre|simples nacional|tribut|imposto|\bCBS\b|\bIBS\b|nota fiscal|folha de pagamento|escala 6x1|\b6x1\b|\b5x2\b|jornada de trabalho|redu[cç][aã]o da jornada|\bFGTS\b|esocial|contribuinte/i;
const MUDANCA = /\blei\b|aprova|prazo|regra|muda|\bnov[oa]s?\b|passa a|come[cç]a|decreto|portaria|resolu[cç]|programa|limite|obrigat|san[cç]|vig[eê]ncia|edital/i;
// ruído comum
// mídia repetida (Rádio e TV Senado): "Áudio: …", "Vídeo: …"
const MIDIA = /^\s*[aá]udio\s*[:\-–]|^\s*v[ií]deo\s*[:\-–]|^\s*r[aá]dio senado\b|^\s*tv senado\b/i;
const RUIDO = /apreen|contrabando|opera[cç][aã]o .{0,40}(pol[ií]cia|deflagra)|leil[aã]o|concurso p[uú]blico|\bpris[aã]o\b|homenage|sess[aã]o (solene|especial)|exalta|parabeniza|anivers[aá]rio d[aoe]|equidade de g[eê]nero|visita t[eé]cnica|congresso de|palestra|webin[aá]rio|recebe (o |a )?(conselho|ministro|embaixador)|^ministr[oa] .{0,60} (recebe|visita|participa)/i;

const E6X1 = EDITORIAS.find(e => e.id === 'Escala 6x1');

// ---------- assuntos em alta (sem IA): conta as notícias dos últimos 7 dias por tema ----------
// [tema, regra, palavra que a lupa do site procura]
const TOPICOS = [
  ['Alíquota da CBS', /al[ií]quota.{0,40}\bCBS\b|\bCBS\b.{0,40}al[ií]quota/i, 'CBS'],
  ['CBS e IBS', /\b(CBS|IBS)\b/i, 'IBS'],
  ['Escala 6x1', E6X1.re, '6x1'],
  ['Simples Nacional', /simples nacional|simples h[ií]brido/i, 'Simples'],
  ['MEI', /\bMEI\b|microempreendedor/i, 'MEI'],
  ['Nota fiscal', /nota fiscal|notas fiscais|\bNF-?e\b|\bNFS-?e\b|\bNFC-?e\b|nota t[eé]cnica/i, 'nota'],
  ['eSocial e FGTS', /esocial|\bFGTS\b/i, 'eSocial'],
  ['Pix', /\bpix\b/i, 'Pix'],
  ['Dívidas e renegociação', /renegocia|transa[cç][aã]o tribut|d[ií]vida ativa|desenrola|parcelamento/i, 'dívida'],
  ['Crédito para empresas', /cr[eé]dito|pronampe|financiamento/i, 'crédito'],
  ['Imposto de Renda', /imposto de renda|\bIRPF\b|\bIRPJ\b/i, 'Imposto de Renda'],
  ['Produtor rural', /produtor(es)? rura|plano safra|funrural/i, 'produtor'],
  ['Certificado digital', /certificado digital|ICP-Brasil|assinatura (digital|eletr)/i, 'certificado'],
  ['Split payment', /split payment/i, 'split'],
];
function emAltaDe(itens) {
  const de = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const rec = itens.filter(i => i.data >= de);
  return TOPICOS.map(([tema, re, q]) => ({ tema, q, n: rec.filter(i => re.test(i.titulo + ' ' + (i.texto || ''))).length }))
    .filter(t => t.n >= 2).sort((a, b) => b.n - a.n).slice(0, 6);
}

function editoriaDe(texto, op = {}) {
  if (RUIDO.test(texto)) return null;
  if (op.mudanca && !MUDANCA.test(texto)) return null;
  if (op.estrito && !EMPRESA.test(texto)) return null;
  const tags = EDITORIAS.filter(e => e.re.test(texto)).map(e => e.id);
  if (!tags.length) return op.padrao ? { editoria: op.padrao, tags: [op.padrao] } : null;
  // escala 6x1 é sempre assunto de quem emprega: não exige a palavra "empresa"
  if (!op.dedicado && tags[0] !== 'Escala 6x1' && !NEGOCIO.test(texto)) return null;
  return { editoria: tags[0], tags };
}

// ---------- resumo próprio (sem copiar texto) ----------
function resumoPadrao(i) {
  const a = i.assuntos.filter(x => x !== 'Reforma');
  const sobre = a.length ? a.join(', ').replace(/, ([^,]*)$/, ' e $1') : 'a Reforma Tributária';
  if (i.fonte === 'Portal da NF-e (SVRS)') return 'Nova Nota Técnica publicada para a NF-e/NFC-e. Interessa a quem emite nota: confira com o fornecedor do sistema e com o contador.';
  if (i.fonte === 'Receita Federal no GitHub') return 'Atualização técnica da Receita Federal. Interessa a quem desenvolve ou mantém sistemas de emissão de nota.';
  return `Notícia oficial (${i.fonte}) sobre ${sobre}. Abra a fonte para ler a íntegra.`;
}

// ---------- linha do tempo de empresários (linha-do-tempo.json) ----------
// Junta as notícias automáticas com as matérias explicadas pela Hábeis (jornal.json).
const ARQ_LINHA = new URL('./linha-do-tempo.json', import.meta.url);
const ARQ_JORNAL = new URL('./jornal.json', import.meta.url);
const ARQ_EXPLICA = new URL('./explicacoes.json', import.meta.url);
// endereço curto e estável de cada notícia no site: /noticias?n=<id>
function idDe(i) {
  const sl = normTitulo(i.titulo).split(' ').filter(Boolean).join('-').slice(0, 60).replace(/-[^-]*$/, '');
  return String(i.data || '').replace(/-/g, '') + '-' + (sl || 'noticia');
}
// Endereços que já foram ao ar (e-mail, WhatsApp, Google) nunca quebram:
// - notícia trocada por outra (repetição tirada, título corrigido): o id antigo vira apelido do novo;
// - notícia que saiu de vez (áudio/vídeo do Senado, limite da lista, idade): fica no arquivo com título, fonte e link.
// Os dois guardam até ~18 meses; depois o site mostra o aviso de notícia que saiu da lista.
const MIDIA_PREFIXO = /^\s*(?:[aá]udio|v[ií]deo)\s*[:\-–]\s*/i;
function memoriaDeIds(antigo, itens) {
  const limite = new Date(Date.now() - DIAS_MAX * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const vivo = (id) => /^\d{8}-/.test(id) && id.slice(0, 8) >= limite;
  const atual = new Set(itens.map(i => i.id));
  const porLink = {};
  for (const i of itens) { const k = normLink(i.link); porLink[k] = porLink[k] ? null : i; }
  const sucessor = (o) => {
    const t = { titulo: String(o.titulo || '').replace(MIDIA_PREFIXO, ''), data: o.data };
    const nt = normTitulo(t.titulo);
    return itens.find(i => normTitulo(i.titulo) === nt)
      || (o.fonte !== 'Portal da NF-e (SVRS)' && o.link ? porLink[normLink(o.link)] : null)
      || itens.find(i => parecida(t, [i]))
      || null;
  };
  const apelidos = {};
  const arquivo = {};
  const velhos = [...(antigo.itens || []), ...Object.entries(antigo.arquivo || {}).map(([id, v]) => ({ ...v, id }))];
  for (const o of velhos) {
    if (!o || !o.id || !o.titulo || atual.has(o.id) || apelidos[o.id] || arquivo[o.id] || !vivo(o.id)) continue;
    const s = sucessor(o);
    if (s) apelidos[o.id] = s.id;
    else arquivo[o.id] = { titulo: o.titulo, data: o.data, hora: o.hora || '', fonte: o.fonte || '', link: o.link || '', editoria: o.editoria || '' };
  }
  for (const [de, para] of Object.entries(antigo.apelidos || {})) {
    if (atual.has(de) || apelidos[de] || arquivo[de] || !vivo(de)) continue;
    let p = para;
    for (let n = 0; n < 5 && p && !atual.has(p) && apelidos[p]; n++) p = apelidos[p];
    if (p && (atual.has(p) || arquivo[p])) apelidos[de] = p;
  }
  return { apelidos, arquivo };
}

// ---------- redação própria com IA (explicacoes.json) ----------
// Para cada notícia nova sem explicação: baixa a página da fonte, tira o texto e pede à IA
// uma matéria curta com palavras próprias, no formato que o site mostra (resumo, explicação,
// o que muda, para quem, quando, o que fazer). Notícia que não interessa a empresas é descartada.
// Provedores, nesta ordem: Anthropic (pago, segredo ANTHROPIC_API_KEY), Google Gemini (camada grátis,
// segredo GEMINI_API_KEY) e GitHub Models (grátis com limite, usa o próprio GITHUB_TOKEN com models: read).
const IA_CHAVE = process.env.ANTHROPIC_API_KEY || '';
const IA_MODELO = process.env.MODELO_IA || 'claude-sonnet-5-5';
const GEMINI_CHAVE = process.env.GEMINI_API_KEY || '';
const GEMINI_MODELOS = (process.env.MODELO_GEMINI || 'gemini-flash-latest,gemini-2.5-flash').split(',');
// GitHub Models respondeu "OK" em texto puro em 12/12/2026 (serviço aparentemente desativado): só liga com USAR_GITHUB_MODELS=sim
const GH_TOKEN = process.env.USAR_GITHUB_MODELS === 'sim' ? (process.env.GITHUB_TOKEN || '') : '';
const GH_MODELO = process.env.MODELO_GITHUB || 'openai/gpt-4.1-mini';
const IA_LIGADA = !!(IA_CHAVE || GEMINI_CHAVE || GH_TOKEN);
const TEXTO_RSS = {}; // link -> texto que o próprio feed trouxe (usado se a página bloquear o robô)
let iaUsada = '';
const IA_MAX_POR_RODADA = Number(process.env.IA_MAX || (process.env.ANTHROPIC_API_KEY ? 15 : 10));
const IA_DIAS = 10; // só redige notícias dos últimos 10 dias

function textoDaPagina(html) {
  let h = String(html || '');
  // o maior <article> da página (portais têm vários cartões pequenos); senão o miolo do gov.br ou o <main>
  const arts = h.match(/<article[\s\S]*?<\/article>/gi) || [];
  const maior = arts.sort((a, b) => b.length - a.length)[0];
  const corpo = (maior && maior.length > 1500 && maior) || (h.match(/id=["']content-core["'][\s\S]*?(?=<footer|$)/i) || [])[0] || (h.match(/<main[\s\S]*?<\/main>/i) || [])[0];
  if (corpo) h = corpo;
  h = h.replace(/<(script|style|noscript|svg|nav|header|footer|form|aside)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h\d|br|tr)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n');
  return limpa(h).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 14000);
}

const IA_SISTEMA = `Você é jornalista do Jornal Hábeis, publicação da Hábeis Soluções voltada a donos de pequenas e médias empresas no Brasil (comércio, serviços, indústria, agro, MEI e Simples Nacional).
Você recebe o texto de uma notícia de uma fonte (órgão oficial ou portal). Estude o texto e escreva uma matéria curta e própria, como um jornalista que foi à fonte e explica a mudança ao empresário.

Estilo: entenda o assunto e explique, como quem estudou a notícia e conta ao dono do negócio o que aconteceu, por que importa e o que muda na prática. Simples, direto e com conteúdo.

Crédito no texto (obrigatório): cite a fonte de forma natural, como fazem os jornais. Para portal de notícias, abra o resumo com "Segundo o <nome do veículo>, ..." ou "De acordo com o <nome do veículo>, ...". Para órgão oficial, cite o órgão ("A Receita Federal informou que ..."). Nunca atribua ao veículo algo que não está no texto.

Regras obrigatórias:
- Use só fatos que estão no texto da fonte. Não invente números, datas, nomes nem consequências. Se algo não está claro na fonte, não afirme.
- Escreva com palavras próprias. Nunca copie frases da fonte (no máximo 6 palavras seguidas iguais, salvo nomes oficiais, números de leis e datas).
- Linguagem simples e direta, frases curtas, português do Brasil. Explique siglas na primeira vez.
- Foco no impacto para empresas e empregadores. Sem opinião política, sem sensacionalismo.
- Não dê recomendação tributária ou jurídica individual; quando couber, oriente a confirmar com o contador.
- Não cite a Hábeis, não venda nada, não use emojis.
- Efeito por produto: se a notícia tratar de alíquota, imposto, desconto ou isenção (CBS, IBS, Imposto Seletivo, cesta básica, regimes com redução), inclua em "muda" um item para cada produto ou setor que a fonte citar, começando pelo nome dele, por exemplo "Água mineral: passa a pagar a alíquota cheia, sem desconto." ou "Refrigerante: paga também o Imposto Seletivo.". Diga se paga mais, menos ou igual, só com o que está na fonte. Nesse caso "muda" pode ter até 6 itens. Nunca invente produto, setor ou percentual que a fonte não traz.
- Se a notícia não afeta empresas, empregadores ou empreendedores (ex.: crime, evento, homenagem, assunto só de pessoa física, política sem efeito prático), responda relevante=false.

Responda APENAS com um JSON válido, sem texto antes ou depois, neste formato:
{"relevante": true,
 "resumo": "lide jornalístico em 2 ou 3 frases: o que aconteceu, quem decidiu, quando vale",
 "explicacao": ["2 a 4 parágrafos curtos contando a notícia e o contexto"],
 "muda": ["2 a 4 itens: o que muda na prática para a empresa"],
 "paraQuem": ["perfis de empresa afetados"],
 "quando": "datas e prazos citados na fonte, ou \\"Sem data definida na fonte\\"",
 "fazer": ["1 a 3 itens: o que o empresário deve fazer agora"]}`;

async function chamaAnthropic(sistema, pedido) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': IA_CHAVE, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: IA_MODELO, max_tokens: 1800, system: sistema, messages: [{ role: 'user', content: pedido }] }),
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok) throw new Error('Anthropic HTTP ' + r.status + ' ' + (await r.text()).slice(0, 150));
  const d = await r.json();
  return (d.content || []).map(c => c.text || '').join('');
}
async function chamaGemini(sistema, pedido) {
  let ultimo;
  for (const m of GEMINI_MODELOS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m.trim()}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': GEMINI_CHAVE, 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sistema }] },
        contents: [{ role: 'user', parts: [{ text: pedido }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 4000, temperature: 0.4 },
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (r.status === 404) { ultimo = new Error('Gemini: modelo ' + m + ' não existe'); continue; }
    if (!r.ok) throw new Error('Gemini HTTP ' + r.status + ' ' + (await r.text()).slice(0, 150));
    const d = await r.json();
    return ((d.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('');
  }
  throw ultimo;
}
async function chamaGitHub(sistema, pedido) {
  const r = await fetch('https://models.github.ai/inference/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + GH_TOKEN, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ model: GH_MODELO, max_tokens: 1800, temperature: 0.4, messages: [{ role: 'system', content: sistema }, { role: 'user', content: pedido.slice(0, 7000) }] }),
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok) throw new Error('GitHub Models HTTP ' + r.status + ' ' + (await r.text()).slice(0, 150));
  const bruto = await r.text();
  let d; try { d = JSON.parse(bruto); } catch { throw new Error('GitHub Models resposta inválida: ' + bruto.slice(0, 60)); }
  return d.choices?.[0]?.message?.content || '';
}
// usa o primeiro provedor configurado; se ele falhar (limite, erro), tenta o próximo
async function chamaIA(sistema, pedido) {
  const fila = [];
  if (IA_CHAVE) fila.push(['Anthropic', chamaAnthropic]);
  if (GEMINI_CHAVE) fila.push(['Gemini', chamaGemini]);
  if (GH_TOKEN) fila.push(['GitHub Models', chamaGitHub]);
  let ultimo;
  for (const [nome, f] of fila) {
    try { const t = await f(sistema, pedido); if (t) { iaUsada = nome; return t; } }
    catch (e) { ultimo = e; }
  }
  throw ultimo || new Error('nenhuma IA configurada');
}

async function redige(item) {
  let texto = '';
  try {
    const html = await baixa(item.link, { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'pt-BR,pt;q=0.9' });
    texto = textoDaPagina(html);
  } catch (e) { if (!TEXTO_RSS[item.link]) throw e; }
  if (texto.length < 400 && TEXTO_RSS[item.link]) texto = TEXTO_RSS[item.link];
  if (texto.length < 400) throw new Error('texto da fonte curto demais');
  const pedido = `Fonte: ${item.fonte} (${item.tipo === 'portal' ? 'portal de notícias' : 'órgão oficial'})\nData: ${item.data}\nTítulo original: ${item.titulo}\nLink: ${item.link}\n\nTexto da fonte:\n${texto}`;
  const out = await chamaIA(IA_SISTEMA, pedido);
  const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
  if (j.relevante === false) return { descartar: true, por: 'ia', em: new Date().toISOString().slice(0, 10) };
  const lista = (x) => (Array.isArray(x) ? x : x ? [x] : []).map(String).filter(Boolean);
  if (!j.resumo) throw new Error('IA sem resumo');
  return { resumo: String(j.resumo), explicacao: lista(j.explicacao), muda: lista(j.muda), paraQuem: lista(j.paraQuem), quando: String(j.quando || ''), fazer: lista(j.fazer), autor: 'ia', ia: iaUsada, em: new Date().toISOString().slice(0, 10) };
}

// devolve quantas foram redigidas; grava explicacoes.json quando muda algo
async function redigeNovas(itens, explica, linkUnico, status) {
  if (!IA_LIGADA) { status['Redação (IA)'] = 'desligada: falta o segredo GEMINI_API_KEY (grátis) ou ANTHROPIC_API_KEY'; return 0; }
  const limite = new Date(Date.now() - IA_DIAS * 864e5).toISOString().slice(0, 10);
  const tentou = (k) => (explica[k] && explica[k].falhas) || 0;
  const fila = itens.filter(i => !i.habeis && !i.exp && i.data >= limite && (!explica[i.chaveExp] || (tentou(i.chaveExp) && tentou(i.chaveExp) < 3)))
    .sort((a, b) => tentou(a.chaveExp) - tentou(b.chaveExp)).slice(0, IA_MAX_POR_RODADA);
  let ok = 0, fora = 0, mudouFalha = false; const erros = [];
  const passo = IA_CHAVE ? 3 : 1; // nas camadas grátis, uma de cada vez (limite por minuto)
  for (let k = 0; k < fila.length; k += passo) {
    if (k && !IA_CHAVE) await new Promise(ok => setTimeout(ok, 7000));
    const lote = fila.slice(k, k + passo);
    const res = await Promise.allSettled(lote.map(redige));
    res.forEach((r, n) => {
      const i = lote[n];
      if (r.status === 'fulfilled') { explica[i.chaveExp] = r.value; if (r.value.descartar) fora++; else ok++; }
      else {
        const msg = String(r.reason?.message || r.reason);
        erros.push(i.fonte + ': ' + msg.slice(0, 120));
        // falha da fonte (página bloqueada/curta): conta a tentativa; falha da IA não conta
        if (!/Anthropic|Gemini|GitHub Models|nenhuma IA/.test(msg)) { explica[i.chaveExp] = { falhas: tentou(i.chaveExp) + 1 }; mudouFalha = true; }
      }
    });
    // IA recusando de cara (sem permissão, limite do dia): para e tenta na próxima rodada
    if (!ok && !fora && erros.filter(e => /HTTP (401|403|429)/.test(e)).length >= 2) break;
  }
  status['Redação (IA)'] = (iaUsada ? '[' + iaUsada + '] ' : '') + `ok: ${ok} redigidas, ${fora} descartadas (não são de empresa), ${erros.length} com erro, de ${fila.length}` + (erros.length ? ' | ' + erros.slice(0, 3).join(' | ') : '');
  if (ok || fora || mudouFalha) await writeFile(ARQ_EXPLICA, JSON.stringify(explica, null, 1) + '\n');
  return ok;
}

async function linhaDoTempo(novos, status, resumos) {
  const limite = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  let antigo = { itens: [] };
  try { antigo = JSON.parse(await readFile(ARQ_LINHA, 'utf8')); } catch {}
  let jornal = { edicoes: [] };
  try { jornal = JSON.parse(await readFile(ARQ_JORNAL, 'utf8')); } catch {}
  // explicações em linguagem simples (escritas com auxílio de IA e conferidas na fonte): { link: {...} }
  let explica = {};
  try { explica = JSON.parse(await readFile(ARQ_EXPLICA, 'utf8')); } catch {}
  // memória extra: matérias já redigidas e descartes que estão no linha-do-tempo.json anterior
  // (garante que nada é redigido duas vezes, mesmo se explicacoes.json não for publicado)
  for (const o of antigo.itens || []) {
    if (!o.exp || o.habeis) continue;
    const k = explica[o.link] || explica[o.id] ? null : (o.link && (antigo.itens || []).filter(x => x.link === o.link).length === 1 ? o.link : o.id);
    if (k) explica[k] = { ...o.exp, autor: 'ia' };
  }
  for (const k of antigo.descartados || []) if (!explica[k]) explica[k] = { descartar: true };
  const expDe = {};
  for (const [k, v] of Object.entries(explica)) if (v && typeof v === 'object') expDe[normLink(k)] = v;

  // 1) automáticas: novas + histórico (sem as da Hábeis, que são refeitas do jornal.json)
  const auto = [];
  const chaves = new Set();
  const todos = [...novos, ...(antigo.itens || []).filter(i => !i.habeis), ...(antigo.pendentes || [])].sort((a, b) => (b.data + (b.hora || '')).localeCompare(a.data + (a.hora || '')));
  for (const i of todos) {
    if (i.data < limite) continue;
    if (MIDIA.test(i.titulo)) continue;
    if (!i.habeis && E6X1.re.test(i.titulo) && i.editoria !== E6X1.id) { i.editoria = E6X1.id; i.tags = [E6X1.id, ...(i.tags || []).filter(t => t !== E6X1.id)]; }
    const nt = i.fonte === 'Portal da NF-e (SVRS)' && (i.titulo.match(/(\d{4})[.\s]?(\d{3})/) || []).slice(1).join('.');
    const kl = nt ? 'nt:' + nt : normLink(i.link);
    const kt = normTitulo(i.titulo);
    if (chaves.has(kl) || chaves.has('t:' + kt)) continue;
    if (parecida(i, auto)) continue;
    chaves.add(kl); chaves.add('t:' + kt);
    auto.push({ titulo: i.titulo, data: i.data, hora: i.hora || '', fonte: i.fonte, tipo: i.tipo || 'oficial', credito: 'Fonte: ' + i.fonte, link: i.link, editoria: i.editoria, tags: i.tags || [i.editoria] });
  }

  // 2) matérias da Hábeis (jornal.json): substituem a automática do mesmo link e herdam a data/hora dela
  const habeis = [];
  const eds = (jornal.edicoes || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
  for (const ed of eds) {
    for (const x of ed.itens || []) {
      if (!x.titulo || !x.link) continue;
      const kl = normLink(x.link);
      const k = auto.findIndex(a => normLink(a.link) === kl);
      const par = k >= 0 ? auto.splice(k, 1)[0] : null;
      const ed2 = x.editoria ? { editoria: x.editoria, tags: [x.editoria] } : editoriaDe(x.titulo + ' ' + (x.texto || ''), { dedicado: true, padrao: 'Reforma Tributária' });
      habeis.push({
        titulo: x.titulo, data: x.data || (par && par.data) || ed.data, hora: x.hora || (par && par.hora) || '',
        fonte: x.fonte || (par && par.fonte) || 'fonte oficial', tipo: x.tipo || (par && par.tipo) || 'oficial', credito: 'Fonte: ' + (x.fonte || (par && par.fonte) || 'fonte oficial'), link: x.link,
        editoria: ed2.editoria, tags: ed2.tags,
        habeis: true, texto: x.texto || '', paraQuem: x.paraQuem || [], edicao: ed.numero || null,
      });
    }
  }

  // resumo próprio opcional (resumos.json) vira destaque
  let itens = [...habeis, ...auto]
    .map(i => (resumos[i.link] && !i.habeis ? { ...i, texto: resumos[i.link], habeis: true } : i))
    .sort((a, b) => (b.data + (b.hora || '')).localeCompare(a.data + (a.hora || '')) || (b.habeis ? 1 : 0) - (a.habeis ? 1 : 0))
    .slice(0, 500);
  const linkUnico = {};
  for (const i of itens) linkUnico[normLink(i.link)] = (linkUnico[normLink(i.link)] || 0) + 1;
  for (const k in linkUnico) linkUnico[k] = linkUnico[k] === 1;
  const comExp = (o, e) => { if (e && !e.descartar && e.resumo) o.exp = { resumo: e.resumo || '', explicacao: e.explicacao || [], muda: e.muda || [], paraQuem: e.paraQuem || [], quando: e.quando || '', fazer: e.fazer || [] }; return o; };
  itens = itens
    .map(i => {
      const o = { id: idDe(i), ...i };
      // procura pelo id; pelo link só quando ele é exclusivo (o portal da NF-e usa o mesmo link para várias notas técnicas)
      const e = explica[o.id] || (linkUnico[normLink(i.link)] ? expDe[normLink(i.link)] : null);
      if (e && e.descartar) o.descartar = true;
      return comExp(o, e);
    });
  // notícias novas sem explicação: a IA lê a fonte e redige (chave = link quando exclusivo, senão o id)
  itens.forEach(o => { Object.defineProperty(o, 'chaveExp', { value: linkUnico[normLink(o.link)] ? o.link : o.id, enumerable: false }); });
  if (await redigeNovas(itens.filter(o => !o.descartar), explica, linkUnico, status) >= 0) {
    // fonte que não deixou ler a matéria 3 vezes: sai do jornal (não publicamos só manchete e link)
    for (const o of itens) { const e = explica[o.chaveExp]; if (e && (e.descartar || (e.falhas >= 3 && !o.exp && !o.habeis))) o.descartar = true; else if (!o.exp) comExp(o, e); }
  }
  itens = itens.filter(o => !o.descartar);
  // no site só entra notícia com matéria escrita (texto da Hábeis ou explicação). As outras esperam a IA.
  const limPend = new Date(Date.now() - (IA_DIAS + 5) * 864e5).toISOString().slice(0, 10);
  const pendentes = itens.filter(o => !o.exp && !o.habeis && o.data >= limPend).map(o => ({ titulo: o.titulo, data: o.data, hora: o.hora || '', fonte: o.fonte, tipo: o.tipo, link: o.link, editoria: o.editoria, tags: o.tags }));
  if (IA_LIGADA) itens = itens.filter(o => o.exp || o.habeis);
  // ids repetidos (mesmo título no mesmo dia) ganham sufixo
  const vistos = {};
  for (const i of itens) { const n = (vistos[i.id] = (vistos[i.id] || 0) + 1); if (n > 1) i.id += '-' + n; }

  const ultima = eds[0] || null;
  const { apelidos, arquivo } = memoriaDeIds(antigo, itens);
  const saida = {
    atualizado: new Date().toISOString(),
    aviso: 'Linha do tempo de notícias que afetam empresários, de fontes oficiais e de portais de notícias (campo "tipo"). Títulos e links das fontes, sempre com o crédito (campo "credito"); o conteúdo pertence a cada veículo. Textos "habeis" e "exp" são matérias próprias da Hábeis Soluções, escritas com auxílio de IA a partir da leitura da fonte, sempre com o crédito. Informativo: confirme com seu contador.',
    editorias: EDITORIAS.map(e => ({ id: e.id, cor: e.cor })),
    destaque: ultima ? { numero: ultima.numero, data: ultima.data, periodo: ultima.periodo, manchete: ultima.manchete, resumo: ultima.resumo } : null,
    prazos: ultima ? (ultima.prazos || []) : [],
    emAlta: emAltaDe(itens),
    fontes: status,
    total: itens.length,
    itens,
    pendentes: pendentes.slice(0, 200),
    descartados: Object.entries(explica).filter(([, v]) => v && v.descartar).map(([k]) => k).slice(-400),
    apelidos,
    arquivo,
  };
  await writeFile(ARQ_LINHA, JSON.stringify(saida, null, 1) + '\n');
}

// ---------- principal ----------
async function main() {
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const limiteNovo = new Date(Date.now() - DIAS_NOVOS * 864e5).toISOString().slice(0, 10);
  const limiteVelho = new Date(Date.now() - DIAS_MAX * 864e5).toISOString().slice(0, 10);

  let antigo = { itens: [] };
  try { antigo = JSON.parse(await readFile(ARQ, 'utf8')); } catch {}
  let resumos = {};
  try { resumos = JSON.parse(await readFile(ARQ_RESUMOS, 'utf8')); } catch {}

  const status = {};
  const novos = [];
  const novosLinha = [];
  const limiteLinha = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const res = await Promise.allSettled(FONTES.map(([, f]) => f()));
  res.forEach((r, k) => {
    const nome = FONTES[k][0];
    const op = FONTES[k][2] || {};
    if (r.status === 'rejected') { status[nome] = 'erro: ' + (r.reason?.message || r.reason); return; }
    let ok = 0, okL = 0;
    for (const i of r.value) {
      if (!i.titulo || !i.link || !i.data) continue;
      if (i.corpo && i.corpo.length > 400) TEXTO_RSS[i.link] = i.corpo;
      if (i.data > hoje) continue;
      if (MIDIA.test(i.titulo)) continue;
      // linha do tempo de empresários (todas as editorias)
      if (i.data >= limiteLinha) {
        const ed = editoriaDe(i.titulo + ' ' + (i.texto || '').slice(0, 300), op);
        if (ed) { novosLinha.push({ titulo: i.titulo.slice(0, 220), data: i.data, hora: i.hora || '', fonte: i.fonte, tipo: op.portal ? 'portal' : 'oficial', link: i.link, editoria: ed.editoria, tags: ed.tags }); okL++; }
      }
      // mural da Reforma (noticias.json, regra antiga)
      if (i.data < limiteNovo) continue;
      const assuntos = i.nt ? ['Nota fiscal'] : i.nfse ? (assuntosDe(i.titulo) || ['Nota fiscal']) : i.gh ? ['Nota fiscal', 'CBS e IBS'] : assuntosDe(i.titulo + ' ' + i.texto) || (i.todos ? ['CBS e IBS'] : null);
      if (!assuntos) continue;
      novos.push({ titulo: i.titulo.slice(0, 220), data: i.data, fonte: i.fonte, tipo: op.portal ? 'portal' : 'oficial', link: i.link, assuntos });
      ok++;
    }
    status[nome] = 'ok: ' + ok + ' (reforma) / ' + okL + ' (linha do tempo) de ' + r.value.length;
  });
  await linhaDoTempo(novosLinha, status, resumos);

  // junta com o histórico e tira duplicatas (mesmo link ou mesmo título)
  const porChave = new Map();
  const titulos = new Set();
  const todos = [...novos, ...(antigo.itens || [])].sort((a, b) => b.data.localeCompare(a.data));
  for (const i of todos) {
    const nt = i.fonte === 'Portal da NF-e (SVRS)' && (i.titulo.match(/(\d{4})[.\s]?(\d{3})/) || []).slice(1).join('.');
    const kl = i.fonte === 'Portal da NF-e (SVRS)' ? 'nt:' + (nt || normTitulo(i.titulo)) : normLink(i.link);
    const kt = normTitulo(i.titulo);
    if (porChave.has(kl) || titulos.has(kt)) continue;
    if (parecida(i, [...porChave.values()])) continue;
    porChave.set(kl, i);
    titulos.add(kt);
  }
  let itens = [...porChave.values()].filter(i => i.data >= limiteVelho);
  itens.sort((a, b) => b.data.localeCompare(a.data) || a.titulo.localeCompare(b.titulo));
  let expAll = {};
  try { expAll = JSON.parse(await readFile(ARQ_EXPLICA, 'utf8')); } catch {}
  const expDoLink = async (l) => { const e = expAll[l]; return e && !e.descartar && e.resumo ? e : null; };
  itens = await Promise.all(itens.slice(0, MAX_ITENS).map(async i => {
    const base = { titulo: i.titulo, data: i.data, fonte: i.fonte, tipo: i.tipo || 'oficial', credito: 'Fonte: ' + i.fonte, link: i.link, assuntos: i.assuntos };
    const ex = await expDoLink(i.link);
    base.resumo = resumos[i.link] || (ex && ex.resumo) || resumoPadrao(base);
    base.destaque = !!resumos[i.link];
    if (!resumos[i.link] && !ex) base.semTexto = true;
    return base;
  }));
  // no site só vai notícia com texto próprio (resumo à mão ou matéria da IA)
  if (IA_LIGADA) itens = itens.filter(i => !i.semTexto);
  itens.forEach(i => delete i.semTexto);

  const saida = {
    atualizado: new Date().toISOString(),
    aviso: 'Lista automática de notícias de fontes oficiais e de portais de notícias (campo "tipo"), sempre com o crédito da fonte (campo "credito"). O resumo é texto próprio da Hábeis Soluções, escrito com auxílio de IA a partir da fonte; o conteúdo original pertence a cada veículo.',
    assuntos: ASSUNTOS.map(a => a.id).filter(x => x !== 'Reforma'),
    fontes: status,
    total: itens.length,
    itens,
  };
  await writeFile(ARQ, JSON.stringify(saida, null, 1) + '\n');
  console.log(JSON.stringify({ total: itens.length, novos: novos.length, fontes: status }, null, 1));
}

main().catch(e => { console.error(e); process.exit(1); });
