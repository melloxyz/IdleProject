# IdleProject · Painel

Painel é o símbolo escolhido para o IdleProject. A moldura comum representa a janela do app. Duas aberturas de mesma largura representam as contas isoladas. O desnível diferencia a silhueta, que funciona sem o nome do produto.

![Símbolo Painel em monocromia, nos fundos claro e escuro, com amostras a 16, 32 e 64 px](prancha.png)

- [Símbolo final em SVG](painel.svg)
- [Prancha em tamanho real](prancha.html) · Abra no navegador com zoom de 100%.
- [Comparação das três propostas](https://github.com/melloxyz/IdleProject/tree/03818060e8a8665ca19e6360a5bd16df7365b5bd/docs/design/logo-conceitos)

## Construção e verificação

O SVG usa uma área de desenho de 256 × 256 unidades e um único caminho preenchido. As aberturas têm 64 unidades de largura cada. A divisória tem 32 unidades, equivalentes a 2 px a 16 px de exibição. A prancha usa a mesma geometria em preto sobre branco e em branco sobre o fundo escuro.

- Renderizei e inspecionei a prancha no Chrome 158 a 1080 × 610 px, com densidade de 1 pixel por pixel CSS. As amostras mantiveram as dimensões declaradas em larguras de 1080 e 380 px, sem rolagem horizontal.
- A checagem dos pixels em 16, 32 e 64 px confirmou uma moldura contínua e duas aberturas separadas nos dois fundos.
- O SVG passou na auditoria estática. A validação em superfícies nativas e a busca de marcas ficam pendentes.

Método de construção e teste consultado no [logo-design-skill](https://github.com/kaankiziltug/logo-design-skill/tree/e9eaddc07895575253d6663320354a708f53e955/skills/logo-design).
