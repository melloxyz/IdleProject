# IdleProject · Estudo de símbolo

O IdleProject reúne contas isoladas de jogos idle de navegador em uma janela desktop. Esta rodada parte de três ações do produto: organizar contas no painel, manter sessões independentes e voltar a uma conta já aberta. O símbolo deve funcionar sozinho.

![Painel, Percursos e Retorno sobre fundos claro e escuro, em 16, 32 e 64 px](prancha.png)

Abra [a prancha HTML](prancha.html) no navegador, com zoom de 100%, para comparar as amostras em tamanho real.

## Conceitos

- **[Painel](painel.svg)** reúne duas áreas em uma janela com desnível no topo. É a ligação mais direta com a interface e pode lembrar um ícone de layout.
- **[Percursos](percursos.svg)** repete uma curva em duas trilhas separadas. A repetição sugere sessões independentes e novos módulos, com uma leitura mais abstrata de painel.
- **[Retorno](retorno.svg)** envolve um ponto fixo com um contorno aberto. Traduz a ideia de voltar à conta preservada e pode ser lido como a letra C.

**Recomendação — Painel.** O desnível diferencia a silhueta. Os dois espaços continuam visíveis a 16 px e a moldura comum expressa a função principal do app.

## Construção e verificação

Os três SVGs usam um preenchimento preto sobre transparência em uma área de desenho de 256 × 256 unidades. A prancha inverte a cor para branco no fundo escuro e usa a mesma geometria em cada tamanho.

- Renderizei e inspecionei a prancha no Chrome 158 a 1080 × 796 px, com densidade de 1 pixel por pixel CSS. As imagens mantiveram as dimensões declaradas em larguras de 1080 e 380 px, sem rolagem horizontal.
- As 18 amostras de 16, 32 e 64 px passaram na checagem de contraste e componentes conexos. Painel preservou a divisão entre as aberturas. Percursos e Retorno mantiveram seus dois elementos separados.
- Os três desenhos passaram na auditoria estática. A validação em superfícies nativas e a busca de marcas ficam pendentes.

Método de construção e teste consultado no [logo-design-skill](https://github.com/kaankiziltug/logo-design-skill/tree/e9eaddc07895575253d6663320354a708f53e955/skills/logo-design).

O estudo aguarda a escolha de uma direção para finalizar a identidade.
