# Exploração de símbolo do IdleProject

## Jogos idle, contas e telas

![Quatro símbolos com referências a jogos idle, contas e telas](jogos-idle.png)

- **Progresso em paralelo** mostra duas contas evoluindo em ritmos diferentes, cada uma na sua tela. É direto, mas pode lembrar indicadores de bateria.
- **Níveis** sobrepõe duas telas e usa uma escada de pixels para sugerir progressão de jogo. É a referência mais clara a games, embora o degrau fique mais sutil a 16 px.
- **Revezamento** coloca duas sessões dentro de um ciclo para sugerir continuidade. A silhueta é forte, mas pode lembrar sincronização.
- **Pixels de sessão** empilha duas telas com um token em posições diferentes. É limpo e remete a pixel art, mas o progresso idle fica implícito.

**Recomendação: Níveis.** Combina a leitura de múltiplas telas com um detalhe de jogo em uma só silhueta.

A [prancha HTML](jogos-idle.html) contém 24 amostras, inspecionadas no Chromium a 1×.


## Quatro símbolos a partir da interface

![Painel de contas, Contas ativas, Sessão destacada e Abas de jogo](interface.png)

- **Painel de contas** combina a barra lateral e duas sessões visíveis. É a leitura mais fiel da interface, com mais detalhes no menor tamanho.
- **Contas ativas** associa cada marcador da lista a uma sessão. É a opção mais limpa, mas pode lembrar um ícone de lista.
- **Sessão destacada** representa uma janela de conta separada do painel. Tem uma silhueta forte, mas representa uma função específica.
- **Abas de jogo** representa a troca entre jogos no mesmo espaço de trabalho. A metáfora é familiar, mas a relação entre contas fica implícita.

**Recomendação: Painel de contas.** Reúne os dois elementos centrais da experiência, a lista de contas e as sessões abertas.

A [prancha HTML](interface.html) contém 24 amostras, inspecionadas no Chromium a 1×.


## Painel de contas

![Painel de contas a 16, 32 e 64 px em fundos claro e escuro](painel-de-contas.png)

A coluna esquerda representa a lista de contas da interface. Os dois recortes remetem aos marcadores dessa lista. Os blocos à direita representam sessões de jogo abertas no painel. Os cantos externos arredondados dão unidade ao símbolo.

As seis amostras foram renderizadas no Chromium a 1× e inspecionadas a 16, 32 e 64 px em fundos claro e escuro. A 16 px, os dois recortes e o vão entre as sessões continuam visíveis.

[SVG](19-painel-de-contas.svg) · [Prancha HTML](painel-de-contas.html)


## Perfis, sessões em paralelo e retomada

![Perfis agrupados, Em paralelo e Retomada em fundos claro e escuro](perfis.png)

- **Perfis agrupados** reúne três contas entre dois arcos. Comunica o agrupamento, mas pode lembrar um ícone de comunidade.
- **Em paralelo** usa duas trilhas com a mesma direção e um vão contínuo. É a silhueta mais simples, mas a ideia de conta fica implícita.
- **Retomada** usa dois marcadores em um percurso angular para representar sessões com estado próprio. A persistência é específica do produto, mas a leitura é mais abstrata.

**Recomendação: Perfis agrupados.** Os três perfis continuam distinguíveis a 16 px e dão uma leitura direta de múltiplas contas.

A [prancha comparativa](perfis.html) contém 18 amostras renderizadas e inspecionadas no Chromium a 1×.


## Conceitos a partir do produto

![Aba de jogo, Sessões isoladas e Painel de sessões](produto.png)

- **Aba de jogo** reúne três contas sob a mesma aba. É a leitura mais fiel à relação jogo–contas do IdleProject, mas a aba pode lembrar uma pasta.
- **Sessões isoladas** usa dois contornos independentes para representar perfis persistentes. A silhueta é mais marcante, mas o agrupamento por jogo fica implícito.
- **Painel de sessões** dispõe uma sessão maior ao lado de duas menores, como numa visão em colunas. A composição remete ao uso diário, mas pode lembrar um seletor de layout.

**Recomendação: Aba de jogo.** A aba e os três módulos permanecem separados a 16 px, e a composição mostra como o produto organiza as contas.

A [prancha comparativa](produto.html) contém 18 amostras renderizadas a 1× no Chromium e inspecionadas nos dois fundos.


## Partições em escala reduzida

![Partições refinado e otimizado em fundos claro e escuro](particoes-escala.png)

No [SVG otimizado](12-particoes-otimizado.svg), o contorno externo ocupa 12 × 12 px sobre a grade de 16 px. Os marcadores passaram de 5 para 6 unidades de largura na grade vetorial de 32 e ganharam cantos suaves. O corte diagonal e a simetria por rotação preservam a silhueta aprovada.

A [comparação](particoes-escala.html) foi renderizada no Chromium a 1× e inspecionada a 16, 32 e 64 px nos dois fundos. O corte e os marcadores permanecem distinguíveis no menor tamanho.


## Partições refinado

![Partições original e refinado em fundos claro e escuro](refino-particoes.png)

[Partições refinado](11-particoes-refinado.svg) mantém o contorno arredondado e a divisão diagonal da proposta escolhida. As duas câmaras têm a mesma forma, com rotação de 180 graus, e o vão mantém a largura ao longo do corte. Os marcadores horizontais representam sessões distintas em um mesmo painel.

A [comparação](refino-particoes.html) foi renderizada a 1× no Chromium. O vão e os dois marcadores permanecem distinguíveis a 16, 32 e 64 px nos dois fundos.


## Partições, canais e órbitas

![Partições, Multiplex e Sessões em órbita](particoes.png)

- **Partições** usa um corte diagonal para separar duas contas no mesmo contorno. A silhueta é compacta, mas pode lembrar o sinal de porcentagem.
- **Multiplex** mostra três canais de sessão com terminais alternados. A repetição comunica simultaneidade, mas pode lembrar controles de ajuste.
- **Sessões em órbita** reúne dois módulos curvos em torno de um centro compartilhado. É a opção mais distinta, mas a ideia de conta é mais abstrata.

**Recomendação: Sessões em órbita.** O centro e os módulos permanecem distinguíveis a 16 px.

A [prancha HTML](particoes.html) contém as 18 amostras inspecionadas no Chromium a 1×.


## Nova rodada de conceitos

![Sessões paralelas, Contas por painel e Espaço de sessões](sessoes.png)

- [Sessões paralelas](05-sessoes-paralelas.svg) representa três instâncias lado a lado. A forma é fácil de distinguir, mas pode lembrar um gráfico.
- [Contas por painel](06-contas-por-painel.svg) distingue as contas pela posição do marcador em cada janela. Comunica múltiplas contas com mais clareza, mas pode lembrar um botão de layout.
- [Espaço de sessões](07-espaco-de-sessoes.svg) reúne quatro módulos em torno de um vazio central. A silhueta é compacta, mas pode lembrar um ícone de enquadramento.

**Recomendação: Contas por painel.** É a leitura mais direta de uma conta por janela. Os marcadores e o vão central continuam visíveis a 16 px.

A [prancha HTML](sessoes.html) contém 18 amostras renderizadas e inspecionadas no Chromium a 1×.

## Histórico da primeira rodada

![Prancha com os três símbolos a 16, 32 e 64 px em fundos claro e escuro](prancha.png)

A proposta representa um app desktop que organiza sessões isoladas em um painel. O símbolo funciona sozinho e considera a futura expansão por módulos específicos de cada jogo.

- **Compartimentos** reúne três células isoladas numa moldura. Comunica o painel de imediato, mas pode lembrar um botão de layout.
- **Trilhos** alinha três sessões paralelas em uma silhueta afunilada. Os espaços sobrevivem à redução, mas a diagonal sugere movimento.
- **Encaixe** aproxima dois módulos angulares com um vão contínuo. A silhueta expressa modularidade e separação, com uma leitura mais abstrata de painel.

**Recomendação: Encaixe.** A assimetria diferencia o símbolo e os dois módulos continuam distinguíveis a 16 px.

## Testes visuais

A [prancha HTML](prancha.html) apresenta 18 amostras. Os SVGs são desenhados numa grade de 32 unidades, em preto sobre branco e branco sobre grafite. A captura foi renderizada no Chromium a 1× e inspecionada nos três tamanhos. A 16 px, as células de Compartimentos seguem abertas, as faixas de Trilhos ficam separadas e Encaixe mantém o vão entre os módulos.

A escolha do conceito precede o refinamento e os testes no ícone instalado. Este estudo segue o método de exploração, construção e redução descrito em [logo-design-skill](https://github.com/kaankiziltug/logo-design-skill).

## Refinamento escolhido para revisão

![Encaixe original e Sessões a 16, 32 e 64 px](refino.png)

[Encaixe · Sessões](04-encaixe-sessoes.svg) mantém dois módulos separados e dá a eles forma de telas. Um indicador por tela sugere contas independentes e sessões de jogos idle em andamento. O símbolo funciona sem o nome do produto.

A [comparação com o original](refino.html) foi renderizada no Chromium a 1×. A 16 px, as duas molduras e seus indicadores permanecem distinguíveis em ambos os fundos. Nos tamanhos maiores, a moldura traseira aparece como uma tela parcialmente encoberta.
