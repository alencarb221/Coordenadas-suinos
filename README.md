Rota Suína — Planejamento Logístico

Aplicação web desenvolvida para auxiliar no **planejamento e análise de rotas logísticas de produtores suínos**, permitindo comparar diferentes pontos de coleta/entrega e identificar possíveis combinações de integrados no mesmo trajeto.

O projeto foi desenvolvido a partir de um problema relacionado a processos logísticos do setor agropecuário, transformando uma necessidade prática em uma ferramenta web para apoio à análise de rotas.


Sobre o projeto

O Rota Suína permite analisar uma rota a partir de um ponto de saída e de um integrado principal, possibilitando adicionar outros integrados para avaliar combinações no mesmo trajeto.

A aplicação trabalha com dados de localização por **latitude e longitude**, apresenta os pontos no mapa e fornece informações para apoiar a análise da rota.

Além do planejamento de rotas, o sistema possui uma base cadastral de integrados, permitindo consultar e adicionar novos pontos utilizados nas análises.



Funcionalidades

* Planejamento de rotas a partir de um ponto de saída.
* Seleção de integrado principal.
* Adição de outros integrados para análise de combinações.
* Busca de integrados por nome.
* Consulta de integrados por cidade.
* Cadastro de novos integrados.
* Armazenamento de informações de nome, cidade, latitude e longitude.
* Cálculo de distância entre pontos.
* Definição de pontos utilizando coordenadas geográficas.
* Visualização dos pontos no mapa.
* Visualização da rota no Google Maps.
* Análise da distância da rota direta e da rota combinada.
* Identificação de integrados localizados na mesma direção do trajeto planejado.
* Interface voltada para planejamento e análise logística.

A aplicação considera como oportunidade no trajeto os integrados posicionados na mesma direção dos trechos analisados.

### Previsão das cargas sugeridas

Em **Programação de ração → Programação**, selecione um integrado com animais cadastrados. Se houver galpões, selecione um galpão para exibir as datas estimadas das cargas sugeridas; em “Todos os galpões”, as sugestões são numeradas. Sem galpões cadastrados, a previsão continua disponível para o total do integrado. A previsão é recalculada ao criar, editar ou excluir um pedido. Ao enviar um agendamento, o botão fica bloqueado para evitar duplicidades; se a confirmação não chegar em 20 segundos, confira a lista de cargas antes de tentar novamente, pois o resultado pode não ter sido confirmado pela tela.

O consumo por animal é a média dos valores diários da fase na `Arquivos/TABELA ATUALIZADA ARRAÇOAMENTO - Tabela_04042025.csv`. O consumo diário é essa média multiplicada pelos animais do galpão; a duração é a quantidade da carga dividida por esse consumo. Se não há galpões cadastrados, cargas sem galpão usam o total de animais do integrado. O consumo começa no início da data de entrega programada; a data de reposição é o dia em que a carga se esgotaria, usando dias completos e arredondando para baixo.

Em **Cargas sugeridas**, o filtro “Todos os galpões” usa o total de animais do integrado e todos os pedidos para calcular o saldo por fase, sem separar as sugestões por galpão. Ao selecionar um galpão, as quantidades usam seus animais e pedidos e o Phase Feeding; as datas partem de sua carga programada mais recente. Cada carga é prevista para o dia de esgotamento da carga anterior, usando o consumo médio da fase da carga anterior; cada duração é arredondada para baixo em dias completos. O limite de carga exibido aplica-se a todas as sugestões do filtro. Sem pedido programado para o galpão, ou havendo mais de um pedido na data mais recente, as sugestões ficam sem data até existir um ponto de partida inequívoco. Outros dados inválidos também impedem a previsão e são informados na tela. As datas são teóricas, não consideram estoque existente, outras cargas nem prazo de entrega e não agendam pedidos automaticamente.

Na janela **Visualizar cargas** e em seu PDF, as cargas sugeridas são numeradas em vez de mostrar datas estimadas.

Essa é uma simulação teórica: usa a data programada como hipótese de entrega, não confirma recebimento e não representa estoque real. Clima, saúde, manejo, alterações no número de animais, horários e estoque existente podem mudar a duração. Não calcula idade, data de abate ou mudanças de fase durante uma carga. A média da curva é independente dos valores editáveis de Phase Feeding usados na projeção existente.

### Relatório de projeção por data

Em **Programação de ração → Projeção**, selecione as datas inicial e final e, opcionalmente, o tipo de ração. O período inclui as duas datas; para consultar um único dia, selecione a mesma data nos dois campos. O relatório reúne os pedidos já programados no período e as cargas sugeridas calculadas na aba **Programação**. As sugestões seguem as mesmas fases, animais, galpões, pedidos programados, limite de carga e regra de estimativa de datas usados no planejamento. O relatório mostra a quantidade de cada carga e sua origem; as estimativas dependem de uma carga programada que permita calcular a próxima data.

Conceitos utilizados

* Manipulação do DOM
* Eventos e interações com a interface
* Manipulação de dados
* Coordenadas geográficas
* Cálculo de distâncias
* Regras de negócio
* Desenvolvimento de interface responsiva
* Organização de código em arquivos separados

