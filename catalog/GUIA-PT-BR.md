# Games Hub: manual do mantenedor

Este é o guia operacional em português do catálogo do IdleProject. Ele descreve o comportamento implementado até a v0.4.0 e os procedimentos de curadoria; não é uma promessa de compatibilidade com todos os jogos. Leia também [CURATION.md](CURATION.md) e [assets/README.md](assets/README.md).

## 1. Como tudo funciona

- GH1: contrato JSON estrito, IDs permanentes, descrições localizadas, HTTPS oficial, categorias, tags, destaque, fontes, imagem opcional e indicação transparente. Schema 1 ou 2; schema 2 acrescenta parcerias.
- GH2: catálogo híbrido. O aplicativo inclui uma cópia inicial e consulta o arquivo fixo de main no GitHub; mantém a última revisão válida em cache local. O motor rejeita regressões, alterações conflitantes na mesma revisão, dados malformados e schemas incompatíveis. A consulta usa HTTPS, ETag, limite de 1 MiB, timeout de 10 segundos, sem credenciais nem redirecionamentos.
- GH3: Games Hub com pesquisa, categorias, cards, detalhes, destaque editorial e até três parceiros em uma seção separada. PokeIdle.io é o primeiro destaque atual. As capas são arquivos raster da própria fonte oficial do catálogo, conferidos por SHA-256, não imagens carregadas diretamente de sites de jogos. Sem capa válida há placeholder temático.
- GH4: jogar com ou sem indicação abre o jogo dentro do aplicativo. O usuário nomeia a conta. Cada conta tem identificador próprio e partição Chromium persistente. O código de indicação é usado apenas na primeira navegação explicitamente escolhida; endereço oficial continua salvo. Abrir contas existentes, reabrir abas arquivadas e criar uma segunda aba independente são escolhas explícitas. Confirmações repetidas são deduplicadas durante o processo; falha nativa na criação conserva a conta fechada. Reinícios preservam dados das sessões.
- GH5: sugestões de jogos e propostas de parceria usam formulários públicos do GitHub, por clique explícito e com aviso de privacidade. Não existe publicação automática de sugestões, coleta de dados das contas nem backend pago.
- GH6: validação integrada da publicação, regressões, performance, segurança e manutenção. O guia e os testes não alteram o catálogo real.

O arquivo central é [games.json](games.json). Endereço público que o app consulta:

https://raw.githubusercontent.com/melloxyz/IdleProject/main/catalog/games.json

A revisão inicial atual é 4 (quatro jogos). Consulte o valor efetivo antes de editar.

## 2. O procedimento diário para cadastrar um jogo

Pré-requisitos: Git, Node.js e pnpm na versão fixada pelo projeto. Python + Pillow somente se quiser importar uma capa. No Windows, use Corepack com pnpm 10.34.0.

1. Atualize a main limpa e crie uma branch própria. Não use reset destrutivo nem altere uma branch de outro trabalho.
2. Confira o site oficial, as regras do jogo, a permissão para multi-contas, as descrições e as fontes públicas. Escolha um ID permanente único, minúsculo, separado por hífens.
3. Edite catalog/games.json e adicione um objeto ao array entries. Não substitua o array completo pelos exemplos abaixo. Confira se o endereço canônico completo não existe.
4. Aumente revision em relação à main. Se o importador de capas já aumentou a revisão, confira apenas se o valor final é superior; não é preciso aumentar duas vezes.
5. Valide, abra um PR, confira todos os checks, revise o diff e faça o merge. O catálogo compatível é publicado no próprio arquivo da main, não por uma nova release do programa.

Exemplo fictício (não publicar este jogo):

```json
{
  "id": "exemplo-idle",
  "name": "Exemplo Idle",
  "description": {
    "en": "A fictional idle strategy game.",
    "pt": "Um jogo ficticio de estrategia idle."
  },
  "canonicalUrl": "https://example.com/play",
  "categories": ["strategy"],
  "tags": ["idle", "strategy"],
  "enabled": true,
  "reviewedAt": "2026-12-03",
  "sources": ["https://example.com/"]
}
```

English (en) é obrigatório; pt, es e zh-Hans são opcionais. Use a data real de revisão. Sem image, aparecerá o placeholder. O catálogo aceita até 256 jogos; nomes até 100 caracteres, descrição até 1000, ID até 64, de 1 a 12 categorias, 0 a 12 tags, 1 a 8 fontes. Não coloque HTML, credenciais, portas personalizadas, IPs ou endereços locais no catálogo.

## 3. Capas

Se não houver uma imagem autorizada, simplesmente omita image. O tema usa categorias/tags com precedência pokemon, tibia, strategy, simulation, rpg/mmorpg/idle-rpg, idle/incremental, genérico. Não é obrigatório desenhar uma capa.

Para importar uma capa:
- Obtenha a autorização do detentor e registre a fonte em catalog/cover-sources.json, seguindo a estrutura existente (chave = ID; objeto com url e note opcional).
- Baixe e revise a imagem original em uma pasta temporária fora do repositório, com o nome <id>.source. Não versionar URLs assinadas temporárias ou originais desnecessários.
- Execute `python scripts/import-catalog-covers.py "C:\Temp\capas"` com Pillow instalado. O importador trabalha offline, preserva o conteúdo inteiro e produz WebP 640 x 360 com meta de menos de 100 KiB; atualiza image.path, image.sha256 e a revisão quando houver mudança.
- Confira o arquivo gerado e o diff do JSON. Uma fonte cadastrada não significa que a imagem foi importada: o runtime lê image, não cover-sources.json.

Se preferir preparar manualmente, salve o raster em catalog/assets/<id>.webp, gere o hash com `Get-FileHash catalog/assets/<id>.webp -Algorithm SHA256` e use o hash em minúsculas no objeto image. PNG/JPEG/WebP estáticos são suportados; máximo 1 MiB, 2048 px por dimensão e 2 milhões de pixels. Não use SVG, GIF, imagem animada ou URL arbitrária no campo image. Opcionalmente use `pnpm catalog:cover https://site-oficial.example/` para descobrir candidatos de metadados, sem publicação automática.

## 4. Indicação, destaques e parceiros

Indicação opcional (acrescente ao objeto do jogo; URL fictícia):

```json
"referral": {
  "url": "https://example.com/play?ref=exemplo",
  "disclosure": {
    "en": "This referral may reward the IdleProject maintainer.",
    "pt": "Esta indicacao pode gerar recompensas ao mantenedor do IdleProject."
  }
}
```

O endereço deve ser da mesma origem HTTPS do canonicalUrl e distinto dele. Use um código real autorizado, não credenciais privadas. A escolha oficial sem indicação permanece disponível. O programa não garante atribuição de recompensa.

Destaque editorial: acrescente `"featuredOrder": 1`. Menor número vem primeiro (0 a 65535), empate ordenado por ID. Remova o campo para retirar o destaque. Para manter PokeIdle.io em primeiro, escolha valores maiores nos demais.

Parceria: schemaVersion 2, somente se houver relação realmente aprovada e compatibilidade dos clientes. Acrescente ao objeto:

```json
"partner": {
  "order": 1,
  "paid": false,
  "disclosure": {
    "en": "Approved non-paid partnership.",
    "pt": "Parceria nao remunerada aprovada."
  }
}
```

Use paid:true para destaque patrocinado; até três parceiros elegíveis na seção. Parceiros não são destacados editorialmente e continuam em Todos os jogos. Indicação não é parceria por si só. Não altere schemaVersion por conveniência. A v0.4.0 aceita schemas 1 e 2; clientes mais antigos incompatíveis mantêm a última revisão válida.

## 5. Validação e publicação no GitHub

Exemplo PowerShell, a partir do repositório local e com main limpa:

```powershell
git switch main
git pull --ff-only
git switch -c catalog/novo-jogo
# edite catalog/games.json e, se necessario, importe a capa
$env:CATALOG_BASE_SHA = (git rev-parse main)
corepack pnpm@10.34.0 test src/shared/catalog
Remove-Item Env:CATALOG_BASE_SHA
git diff --check
git diff -- catalog
# revise e adicione somente os arquivos do catalogo que voce alterou
git add -- catalog/games.json
# inclua cover-sources.json e a capa especifica, se alterados
git commit -m "catalog: add game"
git push -u origin catalog/novo-jogo
gh pr create --base main --head catalog/novo-jogo --title "catalog: add game" --body "Reviewed game listing"
```

Pare se qualquer comando falhar. Revise e faça merge do PR apenas com os checks aprovados. CI valida todo o JSON, todos os arquivos de imagem referenciados (inclusive desativados), o hash e o tipo/tamanho, além da revisão em comparação com o commit base. O script de release não exige versão superior para alterações apenas em catalog/. Não altere package.json nem crie tags para publicar somente o catálogo.

## 6. O que acontece no computador do usuário

- Na entrada do Hub, o app mostra o catálogo local e verifica a fonte remota se a última consulta válida estiver desatualizada (24 horas).
- O botão Atualizar permite consultar antes desse prazo, respeitando 60 segundos de intervalo entre tentativas. Não há polling contínuo com o Hub aberto.
- Após merge e propagação do GitHub, a nova revisão é recebida pelo mesmo cliente. O card, descrição e indicação aparecem sem reinstalação se o schema for compatível. Capas são carregadas sob demanda e verificadas antes da exibição.
- Offline ou diante de resposta inválida, o app conserva a última revisão utilizável. Capas em cache podem continuar disponíveis; não há garantia de cache permanente de todas as capas. O cache tem 16 slots de até 1 MiB, quatro operações simultâneas e fila limitada. Sem uma imagem disponível aparece o fallback.
- Consulte a revisão exibida no Hub. Compare com o arquivo público acima. Use Atualizar e aguarde o intervalo se houve tentativa recente. Não apague o perfil nem o armazenamento das contas para resolver falha de catálogo.

## 7. Desativar, corrigir ou reverter

Defina enabled:false e aumente revision para retirar a entrada da descoberta. Isso não encerra nem apaga as contas dos usuários. Uma retirada do catálogo também não bloqueia a navegação manual. Para reverter uma publicação, recupere os dados e arquivos pretendidos, mas publique com revisão maior que a atual. Nunca faça downgrade ou force-push da main. Não reaproveite um ID para outro jogo. Alterações de URL podem alterar a correspondência exata com abas existentes; preserve o endereço se não houver motivo real para mudar.

## 8. Receber sugestões e parcerias

Os links públicos no Hub abrem o GitHub no navegador padrão, com aviso explícito. São a exceção ao fluxo interno de jogar. Os formulários exigem conta GitHub e são públicos. Não peça senhas, tokens, cookies, informações de contas ou contratos privados. Revise propostas, confirme o endereço e as regras, evidência pública, direitos da capa e qualquer vínculo comercial; não aprove automaticamente. Discussões privadas precisam de canal acordado separadamente.

## 9. Verificação e limites

O teste automatizado publicationLifecycle.test.ts usa o motor real de catálogo e cache em diretório temporário, transporte simulado com a URL fixa, revisão 4 -> 5 -> 6, duas novas entradas fictícias (com/sem capa), carregamento e validação da capa, destaque, indicação/canonical, reinício do motor, falha de rede e rollback. Não publica jogos fictícios nem visita sites reais. O smoke do Electron testa lançamento real em sessões isoladas com origens sintéticas. A validação de distribuição confirma a publicação e descoberta da versão nos cinco destinos; assinatura nativa e instalação automática continuam sujeitas às restrições de assinatura. Não confunda atualização de catálogo com atualização do executável.

Antes de cada manutenção futura, confira o estado atual do repositório, a revisão pública, as regras de jogo e as evidências dos checks. A validação técnica não substitui revisão humana de conteúdo, permissões de redistribuição ou compatibilidade real dos jogos.
