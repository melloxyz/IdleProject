# IdleProject · Ícone do app

O símbolo **Painel** representa duas contas isoladas dentro da mesma janela. A versão do app usa o símbolo branco sobre um quadrado arredondado em `#141414`, com cantos externos transparentes.

![Ícone do app IdleProject em fundos claro e escuro, com amostras a 16, 32 e 64 px](prancha.png)

- [SVG do símbolo](painel.svg)
- [Prancha em tamanho real](prancha.html), com zoom de 100% no navegador
- [Comparação das três propostas](https://github.com/melloxyz/IdleProject/tree/03818060e8a8665ca19e6360a5bd16df7365b5bd/docs/design/logo-conceitos)

## Arquivos do app

| Arquivo | Uso |
| --- | --- |
| [`assets/icon.png`](../../../assets/icon.png) | Janelas, bandeja do Windows, Dock do macOS, favicon e pacote Linux |
| [`resources/icon.ico`](../../../resources/icon.ico) | Executável do Windows, Setup e Portable |
| [`resources/icon.icns`](../../../resources/icon.icns) | Ícone do pacote macOS |

O PNG de 1024 × 1024 px foi renderizado no Chrome a partir do SVG. Na área de 256 unidades, o fundo começa em (18, 18), mede 220 × 220 e tem raio 51. O símbolo recebe a transformação `translate(16 16) scale(.875)`. As representações ICO e ICNS foram geradas a partir do PNG com reamostragem Lanczos.

## Verificação

- Renderizei e inspecionei a prancha em 1080 × 610 px, com densidade 1. As amostras conservaram as medidas em larguras de 1080 e 380 px.
- Decodifiquei as sete imagens do ICO e as oito representações do ICNS. A moldura branca permaneceu contínua, com dois espaços internos separados.
- Comparei o PNG empacotado para o processo principal e para o favicon com o arquivo de origem. As sete representações do ICO coincidiram com as incorporadas no executável Windows, no Setup e no Portable.
- Build Windows concluído. O executável empacotado e o Portable passaram no smoke de isolamento em perfis descartáveis. Os 289 testes automatizados e as duas verificações de tipos passaram.

A inspeção em macOS e Linux e a instalação do Setup ficam pendentes.
