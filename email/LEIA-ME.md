# Jornal Hábeis por e-mail: como ligar o robô (uma vez só)

O robô roda de graça no Google, na conta **contato@habeis.net**. Os e-mails saem como "Hábeis Soluções". Ele faz três coisas:
- guarda as inscrições numa planilha do Google;
- manda o e-mail de confirmação para quem se inscreve;
- toda segunda, por volta das 7h, manda o resumo da semana (um e-mail por semana, só se houver novidade).

O passo a passo leva uns 10 minutos.

1. Entre em https://script.google.com com a conta **contato@habeis.net** e clique em **Novo projeto**.
2. Clique em "Projeto sem título" e troque o nome para **Jornal Hábeis por e-mail**.
3. Apague o que estiver no arquivo `Código.gs`. Cole no lugar todo o conteúdo de [`Codigo.gs`](Codigo.gs) e salve (Ctrl+S).
4. Rode a configuração inicial:
   - no alto, escolha a função **configurar** e clique em **Executar**;
   - o Google pede autorização. Clique em **Revisar permissões**, escolha a conta contato@habeis.net, depois em **Avançado › Acessar Jornal Hábeis por e-mail (não seguro)** e em **Permitir**;
   - o aviso de "não seguro" aparece porque o script é seu e não passou pela revisão do Google. É normal.
5. Confira o resultado:
   - o registro de execução mostra "Pronto. Planilha: …" com o link da planilha de inscritos;
   - a planilha também aparece no Drive da conta.
6. Publique o robô na internet:
   - clique em **Implantar › Nova implantação**;
   - na engrenagem, escolha **App da Web**;
   - em "Executar como", escolha **Eu (contato@habeis.net)**;
   - em "Quem pode acessar", escolha **Qualquer pessoa**;
   - clique em **Implantar** e copie o **URL do app da Web**, que termina em `/exec`.
7. Mande esse endereço para o Claude. Ele grava o endereço em `config.json` neste repositório, e o formulário "Receba por e-mail" aparece sozinho no site.
8. Teste o e-mail semanal: escolha a função **testarEnvio** e clique em **Executar**. Chega na contato@habeis.net um exemplo com as 3 notícias mais recentes.

## Como funciona depois de ligado
- **Inscrição:** a pessoa deixa nome e e-mail em habeis.net/noticias, recebe um e-mail e clica em **Confirmar inscrição**. Isso é a confirmação dupla da LGPD. Sem a confirmação, ela não recebe nada.
- **Envio (desde 2026-12-13): um e-mail por semana para todos**, toda segunda por volta das 7h.
  - Leva até 6 notícias da semana que já têm explicação no site (desde 2026-12-30, as mais importantes primeiro: regra, valor ou prazo que muda; no máximo 2 por editoria e sem repetir assunto), os próximos prazos e a dica da semana. O resto fica no link "ver no site".
  - Semana sem notícia explicada: não manda nada.
  - Não existe mais "na hora" nem "resumo diário". Links antigos de frequência abrem uma página avisando que agora é semanal.
  - **Depois de colar o código novo, rode `configurar` uma vez**: ele troca o gatilho diário pelo semanal.
- **Clientes da Hábeis (sem passar pelo site):** abra a planilha **"Jornal Hábeis – inscritos por e-mail"** no Drive da contato@habeis.net e vá para a aba **Importar clientes**. Cole a lista nas colunas **A (email), B (nome) e C (empresa)**. O modelo está em `habeis-cc/modelos/clientes-para-jornal.csv`.
  - De hora em hora o robô processa a aba. Para não esperar, rode a função **importarClientes** no Apps Script.
  - Para cada linha ele confere o e-mail, tira repetidos e pula quem já está na lista. **Quem cancelou nunca volta.**
  - Quem passa entra na aba **Inscritos** como `ativo`, com `origem = cliente` e o resumo semanal, e recebe as boas-vindas: o que vai receber, por que recebe e o link para sair.
  - A linha some da aba de importação. Ficam só os e-mails inválidos (marcados para corrigir) e a fila: se a cota do dia acabar, o resto sai nas próximas horas ou dias.
  - Não cole clientes direto na aba Inscritos: eles ficariam sem boas-vindas e sem link de saída.
  - A aba e as colunas novas aparecem sozinhas na primeira vez que o código novo rodar.
- **Convite para o sistema:** aparece só nas notícias em que o sistema ajuda de verdade (Reforma, nota fiscal, MEI e Simples, Pix, Agro, certificado digital), uma vez por tema em cada e-mail. Ele leva para habeis.net/como-a-habeis-ajuda.
- **Sair da lista:** todo e-mail tem o link "Não quero mais receber", que funciona na hora.
- **Planilha de inscritos:** a coluna `status` mostra `pendente`, `ativo` ou `cancelado`. Para tirar alguém, troque o status para `cancelado`. Não apague linhas.
- **Limite:** o Google Workspace manda até cerca de 1.500 e-mails por dia. Se a lista passar disso, quem ficou de fora fica para a semana seguinte.

## Avisos internos para a Hábeis (desde 2026-12-10)
- De hora em hora, o robô confere o site e junta o que entrou. **Uma vez por dia**, na primeira rodada depois das 18h, manda um único e-mail para `contato@habeis.net` com tudo do dia (desde 2026-12-13; antes era um por hora).
  - O que ele confere: notícias novas, notícias que ganharam explicação, edição nova do Jornal da Reforma e rascunhos do robô jornalista esperando aprovação.
  - Sem mudança, não manda nada. Os inscritos não recebem esses avisos: para eles é só o resumo semanal.
- **Ligar:** depois de colar o código novo, escolha a função **ligarAvisos** e clique em **Executar**. Na primeira vez, ela marca o que já está no ar como visto.
- **Desligar:** rode **desligarAvisos**.
- **Trocar quem recebe:** mude `AVISO_PARA` no começo do código.
- **Cota:** no máximo um aviso por dia, e só quando houver mudança. A hora fica em `HORA_AVISO` no começo do código.
- Mudanças de layout do site (por exemplo, um guia novo) não aparecem nesses avisos, porque o robô só lê os arquivos de notícias. O Claude avisa essas mudanças na conversa.

## Para mudar o código
Edite `Codigo.gs` aqui no repositório, cole a versão nova no script.google.com e clique em **Implantar › Gerenciar implantações**. Edite a implantação atual (ícone de lápis), escolha **Nova versão** e clique em **Implantar**. Assim o endereço não muda.

Nunca coloque senha, token ou chave neste código. Ele não precisa de nenhuma.

## Alerta de mudança grande (desde 2026-12-30)
- Para avisar os clientes sem esperar a segunda, ponha em `jornal.json` o campo `alerta`: `{ "id", "ate", "assunto", "titulo", "paragrafos": [], "link" }`. **Só com o "pode publicar" do Mateus**: publicar o campo já dispara o envio a todos os ativos.
- Sai uma única vez por `id`, das 8h às 18h, até a data `ate`. O link precisa ser do habeis.net.
- Prazos sem revisão há mais de 10 dias não vão no e-mail dos clientes, e o aviso interno avisa o Mateus.
