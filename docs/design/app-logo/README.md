# Exploração de símbolo do IdleProject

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
