# IdleProject · Estudo de símbolo

O IdleProject organiza contas isoladas de jogos idle de navegador em um painel desktop. O estudo toma as sessões e os painéis como ponto de partida. A modularidade remete às extensões por jogo e ao SDK previstos no produto.

![Dobra, Estratos e Módulo em fundo claro e escuro, com amostras de 16, 32 e 64 px](prancha.png)

Abra [a prancha HTML](prancha.html) no navegador, com zoom de 100%, para comparar as amostras em tamanho real.

## Conceitos

- **[Dobra](dobra.svg)** — Duas sessões dividem um painel com uma fenda em diagonal. É a leitura mais direta do produto e a que menos sugere expansão.
- **[Estratos](estratos.svg)** — Três faixas separadas formam um disco. A silhueta redonda se diferencia das demais e a metáfora de painéis fica mais abstrata.
- **[Módulo](modulo.svg)** — Uma peça avulsa se alinha ao recorte do bloco principal. O encaixe sugere expansão e dá menos ênfase à equivalência entre contas.

**Recomendação: Dobra.** A fenda mantém as duas sessões visíveis a 16 px, e o contorno comunica um painel mesmo sem o nome do produto.

## Construção e verificação

Os três desenhos usam caminhos preenchidos em preto, com uma área de desenho quadrada de 256 unidades. Os espaços entre as peças são transparentes. A prancha inverte o preenchimento para branco sobre o fundo escuro e usa o mesmo SVG em todas as escalas.

- O Chromium 158 renderizou a prancha de 1080 × 796 px com densidade de 1 pixel por pixel CSS. As imagens mantiveram as dimensões declaradas em larguras de 1080 e 380 px, sem rolagem horizontal.
- A inspeção visual comparou silhuetas, recortes e contraste nos dois fundos. A faixa central de Estratos ganhou espessura depois de perder continuidade a 16 px no fundo escuro.
- Nas 18 amostras finais de 16, 32 e 64 px, a checagem por componentes conexos confirmou duas peças em Dobra, três em Estratos e duas em Módulo, em ambos os fundos.
- A auditoria estática de SVG da referência passou para os três desenhos. A avaliação cobre a geometria e a legibilidade da prancha. A validação em superfícies nativas e a busca de marcas ficam pendentes.

Método de construção e teste consultado no [logo-design-skill](https://github.com/kaankiziltug/logo-design-skill/tree/e9eaddc07895575253d6663320354a708f53e955/skills/logo-design).

A escolha de direção encerra este estudo. A identidade final depende dessa escolha.
