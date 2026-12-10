/**
 * Jornal Hábeis por e-mail – robô do Google (Apps Script), grátis.
 *
 * Roda na conta contato@habeis.net (Google Workspace): os e-mails saem como
 * "Hábeis Soluções <contato@habeis.net>".
 *
 * O que faz:
 *  - recebe as inscrições do site (habeis.net/noticias) e manda um e-mail de confirmação (LGPD);
 *  - confirma e cancela inscrições pelos links dos e-mails;
 *  - todo dia às ~20h30 lê a linha do tempo do robô de notícias e manda as novidades
 *    (no máximo 1 e-mail por dia, só quando há notícia nova).
 *
 * Instalação: veja LEIA-ME.md nesta pasta. Nada de senha ou chave aqui dentro.
 */

const CFG = {
  FEED: 'https://habeisolucoes.github.io/radar-reforma/linha-do-tempo.json',
  SITE: 'https://www.habeis.net',
  REMETENTE: 'Hábeis Soluções',
  RESPONDER: 'contato@habeis.net',
  ABA: 'Inscritos',
  MAX_ITENS: 8,          // notícias por e-mail (o resto fica no link "ver todas")
  ESPERA_EXPLICACAO: 2,  // dias que uma notícia espera a explicação antes de ir sem ela
  AVISO_PARA: 'contato@habeis.net',  // avisos internos de mudanças (só para a Hábeis, nunca para os inscritos)
  RASCUNHOS: 'https://habeisolucoes.github.io/radar-reforma/rascunhos.json'  // rascunhos do robô jornalista (se existir)
};

// Onde o sistema ajuda de verdade (só o que o site já afirma). Outras editorias não recebem convite.
const TEMAS = {
  'Reforma Tributária': { id: 'reforma', chamada: 'Os sistemas da Hábeis já trazem a classificação fiscal e as regras de IBS e CBS no cadastro dos produtos.' },
  'Nota fiscal': { id: 'notas', chamada: 'No Hábeis Gestão, NF-e, NFC-e e NFS-e ficam no mesmo sistema, e o contador acessa as notas na hora.' },
  'MEI e Simples': { id: 'pequeno', chamada: 'O Hábeis Gestão organiza vendas, notas, estoque e financeiro, com o contador acessando tudo pelo portal.' },
  'Pix e pagamentos': { id: 'pix', chamada: 'No Hábeis Gestão, Pix e boleto são integrados a 9 bancos, e o cartão passa pelo TEF no caixa.' },
  'Agro': { id: 'agro', chamada: 'O Hábeis Agro emite as notas do produtor, CT-e e MDF-e e entrega o LCDPR pronto para o contador.' },
  'Certificado digital': { id: 'certificado', chamada: 'A Hábeis emite e-CNPJ e e-CPF, A1 e A3, com validação por vídeo.' }
};

const EDITORIAS = ['Reforma Tributária', 'Nota fiscal', 'MEI e Simples', 'Crédito e dívidas', 'Escala 6x1', 'Trabalho e eSocial',
  'Pix e pagamentos', 'Agro', 'Certificado digital', 'Consumidor e dados'];

const COLUNAS = ['email', 'nome', 'temas', 'status', 'token', 'criadoEm', 'confirmadoEm', 'canceladoEm', 'ultimoEnvio', 'origem', 'frequencia', 'boasVindasEm', 'empresa'];
const ABA_IMPORTAR = 'Importar clientes';
const COLS_IMPORTAR = ['email', 'nome', 'empresa', 'resultado'];
// frequencia: 'hora' = recebe a cada novidade (no máximo um e-mail por rodada do robô); 'diario' = só o resumo das 20h30.
// Inscrição pelo site começa em 'hora'; cliente colado pela Hábeis começa em 'diario'. Vazio vale como 'diario'.
const RESERVA_EXTRA = 20; // e-mails guardados na cota para confirmações e boas-vindas

// ---------------------------------------------------------------------------
// 1. Rode UMA vez depois de colar o código (menu Executar > configurar).
// ---------------------------------------------------------------------------
function configurar() {
  planilha_();
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'enviarNovidades') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('enviarNovidades').timeBased().everyDays(1).atHour(20).nearMinute(30)
    .inTimezone('America/Sao_Paulo').create();
  ligarAvisos();
  // As notícias que já estão no ar contam como enviadas: o primeiro e-mail só traz as novas.
  const j = feed_();
  PropertiesService.getScriptProperties().setProperty('enviados', JSON.stringify(j.itens.map(i => h_(i.id)).slice(-600)));
  console.log('Pronto. Planilha: ' + SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('planilha')).getUrl());
}

// Manda para você mesmo um exemplo do e-mail diário, com as 3 notícias mais recentes.
function testarEnvio() {
  const eu = Session.getEffectiveUser().getEmail();
  const j = feed_();
  const m = montarEmail_('Mateus', j.itens.slice(0, 3), 'TESTE');
  MailApp.sendEmail(eu, '[Teste] ' + m.assunto, m.texto, { htmlBody: m.html, name: CFG.REMETENTE, replyTo: CFG.RESPONDER });
  console.log('E-mail de teste enviado para ' + eu);
}

// ---------------------------------------------------------------------------
// 2. Inscrição vinda do site
// ---------------------------------------------------------------------------
function doPost(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.site) return json_({ ok: true });                       // campo invisível: robô de spam
    const email = String(p.email || '').trim().toLowerCase();
    if (email.length > 120 || /^[=+\-@]/.test(email) || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) return json_({ ok: false, erro: 'email' });
    // nome começando com = + - @ viraria fórmula na planilha: esses sinais no começo são retirados
    const nome = String(p.nome || '').replace(/[<>"]/g, '').trim().slice(0, 60).replace(/^[=+\-@\t\r]+/, '');
    const temas = String(p.temas || '').split('|').filter(t => EDITORIAS.indexOf(t) >= 0).join('|');

    const cache = CacheService.getScriptCache();
    const n = Number(cache.get('n') || 0);
    if (n > 40) return json_({ ok: false, erro: 'limite' });     // muitas inscrições no mesmo minuto
    cache.put('n', String(n + 1), 60);
    if (cache.get('e:' + email)) return json_({ ok: true });      // pedido repetido em 10 minutos
    cache.put('e:' + email, '1', 600);

    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const sh = planilha_();
      const linha = acharLinha_(sh, email);
      let token;
      if (linha) {
        const v = sh.getRange(linha, 1, 1, COLUNAS.length).getValues()[0];
        if (v[3] === 'ativo') return json_({ ok: true, ja: true }); // já inscrito: não muda nada
        token = v[4] || novoToken_();
        sh.getRange(linha, 1, 1, 6).setValues([[email, nome || v[1], temas, 'pendente', token, new Date()]]);
        if (!v[9]) sh.getRange(linha, 10, 1, 2).setValues([['site', v[10] || 'hora']]);
      } else {
        token = novoToken_();
        sh.appendRow([email, nome, temas, 'pendente', token, new Date(), '', '', '', 'site', 'hora', '']);
      }
      enviarConfirmacao_(email, nome, token);
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, erro: 'interno' });
  }
}

// ---------------------------------------------------------------------------
// 3. Links dos e-mails: confirmar e sair
// ---------------------------------------------------------------------------
function doGet(e) {
  const p = (e && e.parameter) || {};
  const acao = String(p.acao || '');
  const token = String(p.t || '').replace(/[^a-f0-9]/g, '');
  if (!acao) return json_({ ok: true, servico: 'Jornal Hábeis por e-mail' });
  if (!token) return pagina_('Link inválido', 'Este link não está completo. Abra de novo o link do e-mail.');
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sh = planilha_();
    const linha = acharToken_(sh, token);
    if (!linha) return pagina_('Link não encontrado', 'Não encontramos esta inscrição. Ela pode ter sido feita de novo: use o link do e-mail mais recente.');
    if (acao === 'confirmar') {
      sh.getRange(linha, 4).setValue('ativo');
      sh.getRange(linha, 7).setValue(new Date());
      sh.getRange(linha, 8).setValue('');
      return pagina_('Inscrição confirmada!', 'Pronto. A partir de agora você recebe o Jornal Hábeis por e-mail a cada novidade que afeta empresas, explicada em linguagem simples. Prefere um só e-mail por dia? Use o link "Só o resumo diário" no rodapé de qualquer e-mail.');
    }
    if (acao === 'hora' || acao === 'diario') {
      sh.getRange(linha, 11).setValue(acao);
      return acao === 'hora'
        ? pagina_('Pronto: você recebe na hora', 'A cada novidade que o robô publicar, você recebe um e-mail com tudo daquela rodada (algumas vezes por dia, só quando houver novidade). Prefere menos? Use o link "Só o resumo diário" de qualquer e-mail.')
        : pagina_('Pronto: só o resumo diário', 'Você recebe no máximo um e-mail por dia, por volta das 20h30, só quando houver novidade. Quer saber antes? Use o link "Receber na hora" de qualquer e-mail.');
    }
    if (acao === 'sair') {
      sh.getRange(linha, 4).setValue('cancelado');
      sh.getRange(linha, 8).setValue(new Date());
      return pagina_('Você saiu da lista', 'Você não vai mais receber o Jornal Hábeis por e-mail. Se mudar de ideia, é só se inscrever de novo em habeis.net/noticias.');
    }
    return pagina_('Link inválido', 'Este link não está completo. Abra de novo o link do e-mail.');
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// 4. Envio diário (gatilho criado pelo configurar)
// ---------------------------------------------------------------------------
function enviarNovidades() {
  const props = PropertiesService.getScriptProperties();
  const enviados = JSON.parse(props.getProperty('enviados') || '[]');
  const ja = {};
  enviados.forEach(id => { ja[id] = true; });  // ids antigos (inteiros) ou códigos curtos
  const j = feed_();
  const limite = Date.now() - CFG.ESPERA_EXPLICACAO * 864e5;
  const novos = j.itens.filter(i => i.id && !ja[i.id] && !ja[h_(i.id)] && (i.exp || new Date(i.data + 'T12:00:00-03:00').getTime() < limite));
  if (!novos.length) { console.log('Nada novo.'); return; }

  const sh = planilha_();
  const dados = sh.getDataRange().getValues();
  const naHora = {};
  JSON.parse(props.getProperty('entreguesHora') || '[]').forEach(x => { naHora[x] = true; });
  let cota = MailApp.getRemainingDailyQuota();
  let total = 0, semCota = 0;
  for (let k = 1; k < dados.length; k++) {
    const v = dados[k];
    if (v[3] !== 'ativo') continue;
    const temas = v[2] ? String(v[2]).split('|') : [];
    const hora = v[10] === 'hora';
    const meus = novos.filter(i => (!temas.length || temas.indexOf(i.editoria) >= 0 || (i.tags || []).some(t => temas.indexOf(t) >= 0)) && !(hora && naHora[h_(i.id)]));
    if (!meus.length) continue;
    if (cota < 2) { semCota++; continue; }
    const m = montarEmail_(v[1], meus, v[4], { origem: v[9], freq: v[10] || 'diario' });
    try {
      MailApp.sendEmail(v[0], m.assunto, m.texto, { htmlBody: m.html, name: CFG.REMETENTE, replyTo: CFG.RESPONDER });
      sh.getRange(k + 1, 9).setValue(new Date());
      cota--; total++;
    } catch (err) {
      console.error('Falha ao enviar para ' + v[0] + ': ' + err);
    }
  }
  props.setProperty('enviados', JSON.stringify(enviados.map(x => x.length > 7 ? h_(x) : x).concat(novos.map(i => h_(i.id))).slice(-600)));
  console.log('Enviados: ' + total + (semCota ? ' · sem cota hoje: ' + semCota : ''));
}

// ---------------------------------------------------------------------------
// Montagem dos e-mails
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Avisos para a Hábeis (contato@habeis.net): um e-mail por rodada, só quando algo mudou.
// Confere de hora em hora: notícias novas, explicações novas, edição nova do jornal e
// rascunhos do robô jornalista esperando aprovação. Não manda nada para os inscritos.
// ---------------------------------------------------------------------------
function ligarAvisos() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'avisarMudancas') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('avisarMudancas').timeBased().everyHours(1).create();
  // o que já está no ar conta como visto: o primeiro aviso só traz o que mudar depois
  PropertiesService.getScriptProperties().setProperty('aviso_estado', JSON.stringify(estadoAtual_(feed_(), rascunhos_())));
  console.log('Avisos ligados: ' + CFG.AVISO_PARA + ' recebe um e-mail quando o robô publicar algo novo.');
}

function desligarAvisos() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'avisarMudancas') ScriptApp.deleteTrigger(t); });
  console.log('Avisos desligados.');
}

function estadoAtual_(j, r) {
  return {
    ids: j.itens.slice(0, 300).map(i => h_(i.id)),
    exp: j.itens.slice(0, 300).filter(i => i.exp).map(i => h_(i.id)),
    ed: j.destaque && j.destaque.numero || 0,
    rasc: r.map(x => h_(x.id || x.link || ''))
  };
}

function rascunhos_() {
  try {
    const resp = UrlFetchApp.fetch(CFG.RASCUNHOS + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return [];
    const r = JSON.parse(resp.getContentText());
    const lista = Array.isArray(r) ? r : (r.rascunhos || r.itens || []);
    return lista.filter(x => x && (x.status || 'pendente') === 'pendente');
  } catch (e) { return []; }
}

function avisarMudancas() {
  const props = PropertiesService.getScriptProperties();
  let j;
  try { j = feed_(); } catch (e) { console.log('Feed indisponível agora: ' + e); return; }
  const r = rascunhos_();
  const antes = JSON.parse(props.getProperty('aviso_estado') || 'null');
  const agora = estadoAtual_(j, r);
  if (!antes) { props.setProperty('aviso_estado', JSON.stringify(agora)); console.log('Estado inicial gravado.'); return; }
  const viu = {}; antes.ids.forEach(x => { viu[x] = true; });
  const tinhaExp = {}; (antes.exp || []).forEach(x => { tinhaExp[x] = true; });
  const tinhaRasc = {}; (antes.rasc || []).forEach(x => { tinhaRasc[x] = true; });
  const novas = j.itens.slice(0, 300).filter(i => !viu[h_(i.id)]);
  const explicadas = j.itens.slice(0, 300).filter(i => i.exp && viu[h_(i.id)] && !tinhaExp[h_(i.id)]);
  const edicaoNova = agora.ed && agora.ed !== antes.ed ? j.destaque : null;
  const rascNovos = r.filter(x => !tinhaRasc[h_(x.id || x.link || '')]);
  boasVindasClientes();
  if (!novas.length && !explicadas.length && !edicaoNova && !rascNovos.length) { props.setProperty('aviso_estado', JSON.stringify(agora)); return; }
  if (MailApp.getRemainingDailyQuota() < 5) { console.log('Cota de e-mail baixa: aviso fica para a próxima hora.'); return; }

  const linha = (i) => '<li style="margin:0 0 8px"><a href="' + CFG.SITE + '/noticias?n=' + encodeURIComponent(i.id) + '" style="color:#0B0A10;font-weight:700;text-decoration:none">' + esc_(i.titulo) + '</a>' +
    '<br><span style="font-size:12.5px;color:#8A8496">' + esc_(i.editoria || '') + ' · ' + dataCurta_(i.data) + ' · ' + esc_(i.fonte || '') + ' · <a href="' + esc_(i.link) + '" style="color:#A625D6">fonte</a></span></li>';
  const bloco = (titulo, itens) => itens.length ? '<h3 style="margin:18px 0 8px;font-size:16px;color:#A625D6">' + titulo + ' (' + itens.length + ')</h3><ul style="margin:0;padding-left:18px;font-size:14.5px;line-height:1.45">' + itens.slice(0, 40).map(linha).join('') + '</ul>' + (itens.length > 40 ? '<p style="font-size:13px;color:#8A8496">… e mais ' + (itens.length - 40) + '.</p>' : '') : '';
  let corpo = '<p style="margin:0;font-size:15px;color:#2A2533">Aviso interno do robô do Jornal Hábeis: isto entrou no site desde o último aviso.</p>';
  let texto = 'Aviso interno do robô do Jornal Hábeis.\n\n';
  const partes = [];
  if (edicaoNova) {
    partes.push('edição nº ' + edicaoNova.numero);
    corpo += '<h3 style="margin:18px 0 8px;font-size:16px;color:#A625D6">Nova edição do Jornal da Reforma</h3><p style="margin:0;font-size:14.5px"><b>Nº ' + esc_(edicaoNova.numero) + ' (' + esc_(edicaoNova.periodo || '') + '):</b> ' + esc_(edicaoNova.manchete || '') + ' <a href="' + CFG.SITE + '/reforma-tributaria" style="color:#A625D6">ver no site</a></p>';
    texto += 'Nova edição nº ' + edicaoNova.numero + ': ' + (edicaoNova.manchete || '') + '\n\n';
  }
  if (novas.length) partes.push(novas.length + (novas.length === 1 ? ' notícia nova' : ' notícias novas'));
  if (explicadas.length) partes.push(explicadas.length + (explicadas.length === 1 ? ' explicação' : ' explicações'));
  corpo += bloco('Notícias novas na linha do tempo', novas) + bloco('Notícias que ganharam explicação', explicadas);
  novas.concat(explicadas).slice(0, 60).forEach(i => { texto += '• ' + i.titulo + '\n  ' + CFG.SITE + '/noticias?n=' + encodeURIComponent(i.id) + '\n'; });
  if (rascNovos.length) {
    partes.push(rascNovos.length + (rascNovos.length === 1 ? ' rascunho para aprovar' : ' rascunhos para aprovar'));
    corpo += '<h3 style="margin:18px 0 8px;font-size:16px;color:#C2410C">Rascunhos do robô jornalista esperando aprovação (' + rascNovos.length + ')</h3><ul style="margin:0;padding-left:18px;font-size:14.5px;line-height:1.45">' +
      rascNovos.slice(0, 30).map(x => '<li style="margin:0 0 6px">' + esc_(x.titulo || x.id || x.link) + (x.link ? ' · <a href="' + esc_(x.link) + '" style="color:#A625D6">fonte</a>' : '') + '</li>').join('') + '</ul>' +
      '<p style="margin:8px 0 0;font-size:14px;color:#2A2533">Para aprovar: peça ao Claude "aprove os rascunhos do jornal" (ou rode <code>node aprovar.mjs</code> no repositório radar-reforma). Nada vai ao site sem a sua aprovação enquanto o modo rascunho estiver ligado.</p>';
    texto += '\nRascunhos esperando aprovação: ' + rascNovos.length + '. Para aprovar, peça ao Claude "aprove os rascunhos do jornal".\n';
  }
  corpo += '<p style="margin:18px 0 0;font-size:12.5px;color:#8A8496">Você recebe este aviso porque os avisos internos estão ligados no robô (Apps Script "Jornal Hábeis por e-mail"). Para parar, rode a função desligarAvisos. Os inscritos não recebem este e-mail.</p>';
  const assunto = '[Aviso interno] Jornal Hábeis: ' + partes.join(', ');
  MailApp.sendEmail(CFG.AVISO_PARA, assunto, texto + rodapeTexto_(), { htmlBody: moldura_(corpo, ''), name: 'Robô do Jornal Hábeis' });
  props.setProperty('aviso_estado', JSON.stringify(agora));
  console.log('Aviso enviado: ' + assunto);
  enviarNaHora_(novas);
}

// Inscritos "na hora": um e-mail por rodada com as notícias novas, sem nunca comer a cota do resumo das 20h30.
function enviarNaHora_(novas) {
  if (!novas.length) return;
  const props = PropertiesService.getScriptProperties();
  const sh = planilha_();
  const dados = sh.getDataRange().getValues();
  const ativos = dados.slice(1).filter(v => v[3] === 'ativo');
  const grupo = [];
  ativos.forEach((v, k) => {
    if (v[10] !== 'hora') return;
    const temas = v[2] ? String(v[2]).split('|') : [];
    const meus = novas.filter(i => !temas.length || temas.indexOf(i.editoria) >= 0 || (i.tags || []).some(t => temas.indexOf(t) >= 0));
    if (meus.length) grupo.push({ v, meus });
  });
  if (!grupo.length) return;
  // reserva: um envio do resumo para cada inscrito ativo + confirmações e boas-vindas
  const reserva = ativos.length + RESERVA_EXTRA;
  if (MailApp.getRemainingDailyQuota() - grupo.length < reserva) {
    console.log('Cota apertada: ' + grupo.length + ' envios na hora ficam para o resumo das 20h30.');
    return;
  }
  let total = 0;
  grupo.forEach(g => {
    const m = montarEmail_(g.v[1], g.meus, g.v[4], { origem: g.v[9], freq: 'hora' });
    try { MailApp.sendEmail(g.v[0], m.assunto, m.texto, { htmlBody: m.html, name: CFG.REMETENTE, replyTo: CFG.RESPONDER }); total++; }
    catch (err) { console.error('Falha na hora para ' + g.v[0] + ': ' + err); }
  });
  const ja = JSON.parse(props.getProperty('entreguesHora') || '[]');
  props.setProperty('entreguesHora', JSON.stringify(ja.concat(novas.map(i => h_(i.id))).slice(-600)));
  console.log('Na hora: ' + total + ' e-mails.');
}

// Clientes da Hábeis: a lista é colada na aba "Importar clientes" (email, nome, empresa).
// De hora em hora (e quando rodado à mão): valida, tira duplicados, pula quem já está na lista
// (inclusive quem cancelou: quem saiu nunca volta), cria a linha ativa com token e origem = cliente,
// manda as boas-vindas com o link de saída e apaga a linha da aba de importação.
// Respeita a cota: o que não couber hoje fica na aba e sai nas próximas horas/dias.
function importarClientes() { boasVindasClientes(); }

function boasVindasClientes() {
  const sh = planilha_();
  const imp = sh.getParent().getSheetByName(ABA_IMPORTAR);
  if (!imp || imp.getLastRow() < 2) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const lin = imp.getRange(2, 1, imp.getLastRow() - 1, COLS_IMPORTAR.length).getValues();
    const n = sh.getLastRow();
    const base = n >= 2 ? sh.getRange(2, 1, n - 1, COLUNAS.length).getValues() : [];
    const existe = {};
    base.forEach(v => { existe[String(v[0]).trim().toLowerCase()] = true; });
    const ativos = base.filter(v => v[3] === 'ativo').length;
    const fica = [];
    let feitos = 0, pulados = 0, semCota = 0;
    for (const v of lin) {
      const email = String(v[0] || '').trim().toLowerCase();
      if (!email && !v[1] && !v[2]) continue;                           // linha vazia
      if (email.length > 120 || /^[=+\-@]/.test(email) || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) {
        fica.push([v[0], v[1], v[2], 'e-mail inválido: corrija ou apague']); continue;
      }
      if (existe[email]) { pulados++; continue; }                        // já inscrito, cancelado ou repetido na lista
      if (MailApp.getRemainingDailyQuota() < ativos + feitos + RESERVA_EXTRA + 1) {
        semCota++; fica.push([v[0], v[1], v[2], 'na fila: sai assim que houver cota']); continue;
      }
      const limpa = x => String(x || '').replace(/[<>"]/g, '').trim().slice(0, 80).replace(/^[=+\-@\t\r]+/, '');
      const nome = limpa(v[1]), empresa = limpa(v[2]);
      const token = novoToken_();
      sh.appendRow([email, nome, '', 'ativo', token, new Date(), new Date(), '', '', 'cliente', 'diario', '', empresa]);
      existe[email] = true;
      try { enviarBoasVindas_(email, nome, token, 'diario'); sh.getRange(sh.getLastRow(), 12).setValue(new Date()); feitos++; }
      catch (err) { console.error('Falha nas boas-vindas para ' + email + ': ' + err); }
    }
    // reescreve a aba de importação só com o que ficou (inválidos e fila)
    imp.getRange(2, 1, imp.getMaxRows() - 1, COLS_IMPORTAR.length).clearContent();
    if (fica.length) imp.getRange(2, 1, fica.length, COLS_IMPORTAR.length).setValues(fica);
    if (feitos || pulados || semCota) console.log('Clientes: ' + feitos + ' importados, ' + pulados + ' já estavam na lista (ou repetidos), ' + semCota + ' na fila por cota.');
  } finally {
    lock.releaseLock();
  }
}

function enviarBoasVindas_(email, nome, token, freq) {
  const sair = urlServico_() + '?acao=sair&t=' + token;
  const primeiro = String(nome || '').split(' ')[0];
  const corpo =
    '<p style="margin:0;font-size:16px;color:#0B0A10">' + (primeiro ? 'Olá, ' + esc_(primeiro) + '!' : 'Olá!') + '</p>' +
    '<p style="margin:10px 0 0;font-size:15px;line-height:1.6;color:#2A2533">Como cliente da <b>Hábeis Soluções</b>, você passa a receber o <b>Jornal Hábeis</b>: as mudanças oficiais que afetam empresas (impostos e Reforma Tributária, nota fiscal, MEI e Simples, trabalho e eSocial, Pix e mais), explicadas em linguagem simples, com o link da fonte oficial.</p>' +
    '<p style="margin:12px 0 0;font-size:15px;line-height:1.6;color:#2A2533">' + (freq === 'hora' ? 'Você vai receber a cada novidade, só quando houver novidade.' : 'Você vai receber no máximo um e-mail por dia, por volta das 20h30, só quando houver novidade.') + ' É grátis e faz parte do nosso atendimento.</p>' +
    '<p style="margin:12px 0 0;font-size:15px;line-height:1.6;color:#2A2533">Não quer receber? É só clicar em <a href="' + sair + '" style="color:#A625D6;font-weight:700">Não quero receber</a>, a qualquer momento, e você sai na hora. Isso não muda nada no seu contrato nem no seu suporte.</p>';
  const texto = (primeiro ? 'Olá, ' + primeiro + '!' : 'Olá!') + '\n\nComo cliente da Hábeis Soluções, você passa a receber o Jornal Hábeis: mudanças oficiais que afetam empresas, explicadas em linguagem simples.\n' +
    (freq === 'hora' ? 'Você vai receber a cada novidade.' : 'No máximo um e-mail por dia, por volta das 20h30, só quando houver novidade.') +
    '\nPara não receber: ' + sair + '\n' + rodapeTexto_();
  MailApp.sendEmail(email, 'Você vai receber o Jornal Hábeis', texto, { htmlBody: moldura_(corpo, sair, motivo_('cliente'), freqLinks_(token, freq)), name: CFG.REMETENTE, replyTo: CFG.RESPONDER });
}

// código curto de um id (cabe nas propriedades do script, que aceitam ~9 KB por valor)
function h_(s) {
  let x = 5381; s = String(s || '');
  for (let k = 0; k < s.length; k++) x = ((x * 33) ^ s.charCodeAt(k)) >>> 0;
  return x.toString(36);
}

function montarEmail_(nome, itens, token, op) {
  op = op || {};
  const lista = itens.slice(0, CFG.MAX_ITENS);
  const resto = itens.length - lista.length;
  const primeiro = String(nome || '').split(' ')[0];
  const assunto = itens.length === 1
    ? 'Jornal Hábeis: ' + corta_(itens[0].titulo, 90)
    : 'Jornal Hábeis: ' + itens.length + ' novidades que afetam sua empresa';
  const sair = urlServico_() + '?acao=sair&t=' + token;
  const usados = {};
  const COR = {};
  ((feedCache_ && feedCache_.editorias) || []).forEach(e => { COR[e.id] = e.cor; });

  let html = '', texto = (primeiro ? 'Olá, ' + primeiro + '!' : 'Olá!') + '\n\nSaiu novidade que pode afetar sua empresa. Explicamos em linguagem simples:\n\n';
  lista.forEach(i => {
    const url = CFG.SITE + '/noticias?n=' + encodeURIComponent(i.id);
    const resumo = (i.exp && i.exp.resumo) || i.texto || '';
    const tema = TEMAS[i.editoria];
    let convite = '';
    if (tema && !usados[tema.id]) {
      usados[tema.id] = true;
      convite = '<p style="margin:10px 0 0;font-size:13.5px;color:#5B5568;line-height:1.5">Quer saber como o sistema pode ajudar nisso? ' + esc_(tema.chamada) +
        ' <a href="' + CFG.SITE + '/como-a-habeis-ajuda#' + tema.id + '" style="color:#A625D6;font-weight:700">Veja como funciona</a></p>';
    }
    html += '<tr><td style="padding:18px 0;border-bottom:1px solid #ECE9F2">' +
      '<div style="font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:' + (COR[i.editoria] || '#A625D6') + '">' + esc_(i.editoria || '') + ' · ' + dataCurta_(i.data) + '</div>' +
      '<a href="' + url + '" style="display:block;margin-top:6px;font-size:18px;font-weight:700;line-height:1.35;color:#0B0A10;text-decoration:none">' + esc_(i.titulo) + '</a>' +
      (resumo ? '<p style="margin:8px 0 0;font-size:15px;line-height:1.6;color:#2A2533">' + esc_(resumo) + '</p>' : '') +
      '<a href="' + url + '" style="display:inline-block;margin-top:10px;font-size:14px;font-weight:700;color:#A625D6;text-decoration:none">' + (i.exp ? 'Entenda o que muda →' : 'Ler a notícia →') + '</a>' +
      convite + '</td></tr>';
    texto += '• ' + i.titulo + '\n' + (resumo ? resumo + '\n' : '') + 'Entenda o que muda: ' + url + '\n\n';
  });
  if (resto > 0) {
    html += '<tr><td style="padding:16px 0"><a href="' + CFG.SITE + '/noticias" style="font-size:14.5px;font-weight:700;color:#A625D6">Ver mais ' + resto + (resto === 1 ? ' notícia' : ' notícias') + ' no site →</a></td></tr>';
    texto += 'Mais ' + resto + ' no site: ' + CFG.SITE + '/noticias\n\n';
  }
  const dica = dicaDoDia_();
  if (dica) {
    html += '<tr><td style="padding:18px 0 4px"><div style="background:#F6FFE0;border:1px solid #D9F59A;border-radius:12px;padding:14px 16px">' +
      '<div style="font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#4D7C0F">Dica do dia · ' + esc_(dica.tema) + '</div>' +
      '<p style="margin:6px 0 0;font-size:15px;line-height:1.55;color:#1F2A0A">' + esc_(dica.texto) + '</p></div></td></tr>';
    texto += 'Dica do dia (' + dica.tema + '): ' + dica.texto + '\n\n';
  }
  const corpo =
    '<p style="margin:0;font-size:16px;color:#0B0A10">' + (primeiro ? 'Olá, ' + esc_(primeiro) + '!' : 'Olá!') + '</p>' +
    '<p style="margin:8px 0 0;font-size:15px;line-height:1.6;color:#2A2533">Saiu novidade que pode afetar sua empresa. Explicamos em linguagem simples:</p>' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:6px">' + html + '</table>' +
    '<p style="margin:18px 0 0;font-size:12.5px;line-height:1.6;color:#8A8496">Conteúdo informativo, feito a partir de fontes oficiais com auxílio de inteligência artificial. Não é orientação tributária, trabalhista ou jurídica para o seu caso: antes de decidir, confirme com o seu contador.</p>';
  texto += 'Conteúdo informativo. Antes de decidir, confirme com o seu contador.\n\n' +
    'Você recebe este e-mail porque se inscreveu em habeis.net/noticias. Para sair: ' + sair + '\n' + rodapeTexto_();
  return { assunto, html: moldura_(corpo, sair, motivo_(op.origem), freqLinks_(token, op.freq)), texto: texto.replace('Você recebe este e-mail porque se inscreveu em habeis.net/noticias.', motivo_(op.origem)) };
}

function motivo_(origem) {
  return String(origem || '').toLowerCase() === 'cliente'
    ? 'Você recebe este e-mail porque é cliente da Hábeis Soluções.'
    : 'Você recebe este e-mail porque se inscreveu em habeis.net/noticias.';
}

function freqLinks_(token, freq) {
  if (!token) return '';
  const u = urlServico_() + '?t=' + token + '&acao=';
  return freq === 'hora'
    ? 'Você recebe a cada novidade. <a href="' + u + 'diario" style="color:#8A8496">Só o resumo diário</a>'
    : 'Você recebe o resumo diário. <a href="' + u + 'hora" style="color:#8A8496">Receber na hora</a>';
}

function enviarConfirmacao_(email, nome, token) {
  const link = urlServico_() + '?acao=confirmar&t=' + token;
  const primeiro = String(nome || '').split(' ')[0];
  const corpo =
    '<p style="margin:0;font-size:16px;color:#0B0A10">' + (primeiro ? 'Olá, ' + esc_(primeiro) + '!' : 'Olá!') + '</p>' +
    '<p style="margin:10px 0 0;font-size:15px;line-height:1.6;color:#2A2533">Recebemos o seu pedido para receber o <b>Jornal Hábeis</b> por e-mail: as mudanças que afetam empresas (impostos, nota fiscal, MEI e Simples, Pix, trabalho e mais), explicadas em linguagem simples. Você recebe a cada novidade, só quando houver novidade; se preferir, troca para um resumo por dia com um clique no rodapé.</p>' +
    '<p style="margin:22px 0"><a href="' + link + '" style="display:inline-block;background:#A625D6;color:#FFFFFF;font-size:16px;font-weight:700;padding:14px 22px;border-radius:10px;text-decoration:none">Confirmar inscrição</a></p>' +
    '<p style="margin:0;font-size:13.5px;line-height:1.6;color:#5B5568">Se não foi você que pediu, é só ignorar este e-mail: sem a confirmação, você não recebe nada.</p>';
  const texto = 'Confirme sua inscrição no Jornal Hábeis: ' + link + '\n\nSe não foi você, ignore este e-mail.\n' + rodapeTexto_();
  MailApp.sendEmail(email, 'Confirme sua inscrição no Jornal Hábeis', texto,
    { htmlBody: moldura_(corpo, ''), name: CFG.REMETENTE, replyTo: CFG.RESPONDER });
}

function moldura_(corpo, sair, motivo, freq) {
  return '<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#F4F1F8;font-family:Arial,Helvetica,sans-serif">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F4F1F8"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden">' +
    '<tr><td style="background:#0B0A10;padding:20px 26px"><span style="font-size:20px;font-weight:800;color:#FFFFFF">Jornal <span style="color:#B3FA14">Hábeis</span></span>' +
    '<span style="display:block;margin-top:4px;font-size:12.5px;color:#C9C2D6">O que muda para a sua empresa, explicado</span></td></tr>' +
    '<tr><td style="height:4px;background:#A625D6"></td></tr>' +
    '<tr><td style="padding:24px 26px">' + corpo + '</td></tr>' +
    '<tr><td style="padding:18px 26px;background:#FBF8FE;border-top:1px solid #ECE3F5;font-size:12px;line-height:1.6;color:#8A8496">' +
    '<b style="color:#5B5568">Hábeis Soluções</b> · HABEIS SOLUCOES EM SOFTWARE LTDA · CNPJ 32.303.436/0001-46<br>' +
    'Av. Getúlio Vargas, 800 – Sala 4, Manhuaçu – MG · WhatsApp (33) 98423-9190 · <a href="' + CFG.SITE + '" style="color:#A625D6">habeis.net</a>' +
    (sair ? '<br>' + esc_(motivo || motivo_('site')) + ' <a href="' + sair + '" style="color:#8A8496">Não quero mais receber</a>' + (freq ? ' · ' + freq : '') : '') +
    '</td></tr></table></td></tr></table></body></html>';
}

function rodapeTexto_() {
  return '\nHábeis Soluções · CNPJ 32.303.436/0001-46 · Manhuaçu – MG · WhatsApp (33) 98423-9190 · habeis.net';
}

function pagina_(titulo, texto) {
  const html = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc_(titulo) + ' – Jornal Hábeis</title></head>' +
    '<body style="margin:0;background:#F4F1F8;font-family:Arial,Helvetica,sans-serif">' +
    '<div style="max-width:560px;margin:40px auto;background:#FFFFFF;border-radius:16px;overflow:hidden">' +
    '<div style="background:#0B0A10;padding:20px 26px;font-size:20px;font-weight:800;color:#FFFFFF">Jornal <span style="color:#B3FA14">Hábeis</span></div>' +
    '<div style="height:4px;background:#A625D6"></div>' +
    '<div style="padding:26px"><h1 style="margin:0;font-size:24px;color:#0B0A10">' + esc_(titulo) + '</h1>' +
    '<p style="margin:12px 0 0;font-size:16px;line-height:1.6;color:#2A2533">' + esc_(texto) + '</p>' +
    '<p style="margin:22px 0 0"><a href="' + CFG.SITE + '/noticias" target="_top" style="display:inline-block;background:#A625D6;color:#FFFFFF;font-weight:700;padding:12px 18px;border-radius:10px;text-decoration:none">Ver as notícias</a></p></div></div></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle(titulo + ' – Jornal Hábeis')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
// Dica do dia: mesmo rodízio do site (um dia por dica, horário de Brasília)
function dicaDoDia_() {
  try {
    const r = UrlFetchApp.fetch(CFG.FEED.replace('linha-do-tempo.json', 'dicas.json') + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return null;
    const l = (JSON.parse(r.getContentText()).dicas || []);
    if (!l.length) return null;
    return l[Math.floor((Date.now() - 3 * 3600e3) / 864e5) % l.length];
  } catch (e) { return null; }
}

let feedCache_ = null;
function feed_() {
  const r = UrlFetchApp.fetch(CFG.FEED + '?t=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Linha do tempo indisponível: ' + r.getResponseCode());
  const j = JSON.parse(r.getContentText());
  if (!j || !Array.isArray(j.itens)) throw new Error('Linha do tempo sem itens');
  feedCache_ = j;
  return j;
}

function planilha_() {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const id = props.getProperty('planilha');
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('Jornal Hábeis – inscritos por e-mail');
    props.setProperty('planilha', ss.getId());
    const sh0 = ss.getSheets()[0];
    sh0.setName(CFG.ABA);
    sh0.appendRow(COLUNAS);
    sh0.setFrozenRows(1);
  }
  const sh = ss.getSheetByName(CFG.ABA);
  // planilha antiga: acrescenta os títulos das colunas novas
  if (sh.getLastColumn() < COLUNAS.length) sh.getRange(1, 1, 1, COLUNAS.length).setValues([COLUNAS]);
  if (!ss.getSheetByName(ABA_IMPORTAR)) {
    const imp = ss.insertSheet(ABA_IMPORTAR);
    imp.getRange(1, 1, 1, COLS_IMPORTAR.length).setValues([COLS_IMPORTAR]);
    imp.setFrozenRows(1);
  }
  return sh;
}

function acharLinha_(sh, email) {
  const n = sh.getLastRow();
  if (n < 2) return 0;
  const col = sh.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < col.length; i++) if (String(col[i][0]).toLowerCase() === email) return i + 2;
  return 0;
}

function acharToken_(sh, token) {
  const n = sh.getLastRow();
  if (n < 2) return 0;
  const col = sh.getRange(2, 5, n - 1, 1).getValues();
  for (let i = 0; i < col.length; i++) if (String(col[i][0]) === token) return i + 2;
  return 0;
}

function novoToken_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); }
function urlServico_() { return ScriptApp.getService().getUrl(); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function esc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function corta_(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }
function dataCurta_(d) { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
