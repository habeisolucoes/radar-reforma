# Jornal Hábeis por e-mail: como ligar o robô (uma vez só)

O robô roda de graça no Google, na conta **contato@habeis.net**. Os e-mails saem como "Hábeis Soluções". Ele faz três coisas:
- guarda as inscrições numa planilha do Google;
- manda o e-mail de confirmação para quem se inscreve;
- todo dia, por volta das 20h30, manda as novidades.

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
8. Teste o e-mail diário: escolha a função **testarEnvio** e clique em **Executar**. Chega na contato@habeis.net um exemplo com as 3 notícias mais recentes.

## Como funciona depois de ligado
- **Inscrição:** a pessoa deixa nome e e-mail em habeis.net/noticias, recebe um e-mail e clica em **Confirmar inscrição**. Isso é a confirmação dupla da LGPD. Sem a confirmação, ela não recebe nada.
- **Envio:** cada pessoa escolhe, pelo link no rodapé de qualquer e-mail:
  - **na hora:** um e-mail a cada rodada do robô que tiver novidade, com tudo da rodada junto. É o padrão para quem se inscreve pelo site.
  - **só o resumo diário:** no máximo um e-mail por dia, às 20h30. É o padrão para os clientes.
  - O resumo diário espera até 2 dias pela explicação de cada notícia, escrita pela tarefa `explicar-noticias`. Quem está em "na hora" não recebe de novo no resumo o que já recebeu.
- **Proteção da cota:** antes de cada envio "na hora", o robô guarda na cota do dia um envio para cada inscrito ativo, mais 20 para confirmações e boas-vindas. Se não couber, aquela rodada fica para o resumo das 20h30. Cada destinatário conta um envio; o robô não usa cópia oculta.
- **Clientes da Hábeis (sem passar pelo site):** abra a planilha **"Jornal Hábeis – inscritos por e-mail"** no Drive da contato@habeis.net e vá para a aba **Importar clientes**. Cole a lista nas colunas **A (email), B (nome) e C (empresa)**. O modelo está em `habeis-cc/modelos/clientes-para-jornal.csv`.
  - De hora em hora o robô processa a aba. Para não esperar, rode a função **importarClientes** no Apps Script.
  - Para cada linha ele confere o e-mail, tira repetidos e pula quem já está na lista. **Quem cancelou nunca volta.**
  - Quem passa entra na aba **Inscritos** como `ativo`, com `origem = cliente` e o resumo diário, e recebe as boas-vindas: o que vai receber, por que recebe e o link para sair.
  - A linha some da aba de importação. Ficam só os e-mails inválidos (marcados para corrigir) e a fila: se a cota do dia acabar, o resto sai nas próximas horas ou dias.
  - Não cole clientes direto na aba Inscritos: eles ficariam sem boas-vindas e sem link de saída.
  - A aba e as colunas novas aparecem sozinhas na primeira vez que o código novo rodar.
- **Convite para o sistema:** aparece só nas notícias em que o sistema ajuda de verdade (Reforma, nota fiscal, MEI e Simples, Pix, Agro, certificado digital), uma vez por tema em cada e-mail. Ele leva para habeis.net/como-a-habeis-ajuda.
- **Sair da lista:** todo e-mail tem o link "Não quero mais receber", que funciona na hora.
- **Planilha de inscritos:** a coluna `status` mostra `pendente`, `ativo` ou `cancelado`. Para tirar alguém, troque o status para `cancelado`. Não apague linhas.
- **Limite:** o Google Workspace manda até cerca de 1.500 e-mails por dia. Se a lista passar disso, quem ficou de fora recebe no dia seguinte.

## Avisos internos para a Hábeis (desde 2026-12-10)
- De hora em hora, o robô confere o site. Se entrou algo novo, manda **um único e-mail** para `contato@habeis.net` com a lista e os links.
  - O que ele confere: notícias novas, notícias que ganharam explicação, edição nova do Jornal da Reforma e rascunhos do robô jornalista esperando aprovação.
  - Sem mudança, não manda nada. Os inscritos não recebem esses avisos: para eles continua só o resumo das 20h30.
- **Ligar:** depois de colar o código novo, escolha a função **ligarAvisos** e clique em **Executar**. Na primeira vez, ela marca o que já está no ar como visto.
- **Desligar:** rode **desligarAvisos**.
- **Trocar quem recebe:** mude `AVISO_PARA` no começo do código.
- **Cota:** no máximo um e-mail por hora, e só quando houver mudança. Se a cota do dia estiver no fim, o aviso fica para a hora seguinte.
- Mudanças de layout do site (por exemplo, um guia novo) não aparecem nesses avisos, porque o robô só lê os arquivos de notícias. O Claude avisa essas mudanças na conversa.

## Para mudar o código
Edite `Codigo.gs` aqui no repositório, cole a versão nova no script.google.com e clique em **Implantar › Gerenciar implantações**. Edite a implantação atual (ícone de lápis), escolha **Nova versão** e clique em **Implantar**. Assim o endereço não muda.

Nunca coloque senha, token ou chave neste código. Ele não precisa de nenhuma.
