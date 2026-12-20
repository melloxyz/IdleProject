# Benchmarks de desempenho

[English](performance.md) · [Resultados públicos (JSON)](performance-results.json)

O IdleProject busca manter baixo o custo do aplicativo hospedeiro sem interromper as sessões Chromium dos jogos. **São medições de cargas sintéticas, não requisitos mínimos ou garantia de consumo em jogos reais.** Os números abaixo vêm de experimentos registrados; não implicam superioridade sobre outros aplicativos.

## Resultados registrados

### H4: computador do mantenedor, 02/12/2026

- Hardware registrado no teste: AMD Ryzen 7 5800X, 8 núcleos / 16 threads, aproximadamente 16 GiB de RAM; Windows, Electron 45. Build exata do sistema, GPU, driver e carga de fundo não foram registrados na ocasião.
- Uma execução antes e outra depois na mesma máquina; 1/2/4/8 sessões HTTP locais sintéticas, janela oculta, temporizadores de 100 ms, relatórios de layout e ativações idênticas repetidas.
- Quatro amostras por quantidade de sessões, usando o valor central superior ordenado. Contadores de operações nativas são totais da fase instrumentada.
- Alteração: [0124f3e](https://github.com/melloxyz/IdleProject/commit/0124f3eca3908ee4ad3f71eb1158ad01855ee9f6), parent [e382e59](https://github.com/melloxyz/IdleProject/commit/e382e59d244e84f1af134b691056dd21ebeba04c). Identificam a alteração, não hashes exatos comprovados de ambas as execuções históricas. Evidência registrada pelo mantenedor, sem alegação de CI histórico.

| Sessões | CPU antes (%) | CPU depois (%) | RAM antes (MiB) | RAM depois (MiB) | Chamadas nativas antes / depois |
|---:|---:|---:|---:|---:|---:|
| 1 | 0,490 | 0,209 | 898,59 | 869,10 | 420 / 1 |
| 2 | 0,494 | 0,249 | 1180,42 | 1130,59 | 844 / 2 |
| 4 | 0,760 | 0,231 | 1712,09 | 1657,26 | 1688 / 4 |
| 8 | 1,211 | 0,216 | 2793,70 | 2730,70 | 3376 / 8 |

Com oito sessões, as chamadas nativas monitoradas caíram 99,76%, a CPU caiu 82,15% em relação à referência medida e a soma de working sets caiu 63 MiB (2,26%). Os temporizadores continuaram ativos, inclusive 12 ticks mínimos na janela oculta. É uma observação pareada única, não um ganho estatisticamente generalizável.

### PC7: benchmark curto hospedado, 04/12/2026

GitHub-hosted `windows-2025`, Windows Server 2025, Electron 45. CPU exata, quantidade de threads e RAM total/disponível foram registradas nos resumos originais, mas não estavam disponíveis nos logs recuperados. Consulte os links originais. A segunda execução usou a imagem `windows-2025-vs2026`, versão `20261129.326.1`.

Mesma carga sintética local curta, com 1/2/4/8 sessões e perfil temporário. A segunda execução impõe os limites de chamadas nativas redundantes e continuidade dos temporizadores.

| Sessões | CPU A (%) | RAM A (MiB) | CPU B (%) | RAM B (MiB) |
|---:|---:|---:|---:|---:|
| 1 | 0,510 | 429,92 | 0,371 | 429,68 |
| 2 | 0,571 | 522,30 | 0,568 | 521,83 |
| 4 | 0,591 | 704,62 | 0,312 | 703,37 |
| 8 | 0,573 | 1069,45 | 0,523 | 1077,80 |

- A: [PR #50 / Actions 47413363884](https://github.com/melloxyz/IdleProject/actions/runs/47413363884), commit `77475e04498133000f255d5f7248c35e8b69cbdf`.
- B: [PR #51 / Actions 47423171861](https://github.com/melloxyz/IdleProject/actions/runs/47423171861), commit `d5c3b05282ca55499b05b9e60a093d081f98d29b`.
- Ambas: zero chamadas redundantes monitoradas de visibilidade, anexação, áudio e zoom; bounds igual ao número de sessões; pelo menos 40 ticks na fase de medição e 12 na fase oculta. Oscilações entre runners não demonstram ganho de desempenho.

### PC7: benchmark prolongado com quatro sessões, 04/12/2026

[PR #52 / Actions 47427173822](https://github.com/melloxyz/IdleProject/actions/runs/47427173822), commit `8de56a1903879f59c109cd58aeeb3d06a4b86046`. Windows Server 2025, imagem `windows-2025-vs2026` versão `20261129.326.1`, Electron 45. CPU/RAM históricas exatas: resumo original, não recuperáveis no log consultado.

Quatro contas sintéticas locais, 120 amostras de um segundo com janela visível seguidas de 120 com janela oculta. Verifica isolamento do armazenamento, preservação das views nativas, temporizadores e encerramento. O modo de verificação não inicia o agendador normal: o IPC de métricas visíveis é injetado; amostras ocultas e chamadas getState são instrumentação. Fases sequenciais, não randomizadas.

| Fase | Duração (s) | CPU mediana (%) | RAM mediana inicial / final (MiB) | Pico RAM (MiB) | IPC p95 (ms) | Atraso p95 (ms) | Ticks mínimos |
|---|---:|---:|---:|---:|---:|---:|---:|
| Visível | 120,52 | 1,659 | 725,55 / 524,56 | 729,31 | 3,816 | 3,687 | 1205 |
| Oculta | 120,24 | 1,412 | 511,34 / 274,94 | 516,39 | 0,717 | 2,010 | 1202 |

Medianas de RAM das primeiras e últimas 12 amostras de cada fase. Não houve crescimento nessa execução de quatro minutos; a ordem das fases, a redução de working set pelo sistema, o ambiente e a instrumentação impedem atribuir causalidade ou provar ausência de vazamentos.

## Reproduzir e contribuir

Node 24, Corepack e pnpm 10.34.0. Feche cargas pesadas não relacionadas, reserve pelo menos 5 GiB livres para o teste de desenvolvimento local e nunca use um perfil real. Para o benchmark prolongado use checkout descartável; nunca empacote ou publique sua build alternativa.

```sh
corepack pnpm@10.34.0 install --frozen-lockfile
corepack pnpm@10.34.0 build
corepack pnpm@10.34.0 verify:performance performance-baseline.json
node scripts/performance-baseline-gate.mjs performance-baseline.json
```

Contrato atual de verificação prolongada (schema 3 do relatório): antes de cada fase cronometrada, a coleta inicial existente é seguida de uma ou duas observações de prontidão de um segundo, informadas separadamente, com cobertura completa de processos, RAM e contas. No máximo uma nova identidade auxiliar GPU ou Utility, com os demais processos estáveis, pode apresentar CPU indisponível na primeira observação de prontidão; a mesma identidade deve estar totalmente medida no tick seguinte. Qualquer outra observação incompleta, lacuna ou falha de recuperação reprova o teste. Nenhuma observação de prontidão é incluída nas estatísticas cronometradas ou na contagem do IPC de métricas visível. O benchmark continua exigindo exatamente 120 amostras cronometradas completas de um segundo por fase e quatro sessões isoladas em execução. Durante a fase cronometrada, no máximo uma nova identidade GPU em inicialização, explicitamente documentada, pode consumir um tick adicional (máximo de 121 tentativas), somente após uma amostra cronometrada completa e com recuperação completa no tick imediatamente seguinte; a primeira amostra cronometrada permanece estrita. CPU incompleta não é contabilizada como zero nem incluída na mediana de CPU; RAM válida, IPC e atraso da transição cronometrada são incluídos nos respectivos resumos e informados separadamente. RAM e tempo de prontidão são informados separadamente. A prova exclusiva de teste usa ordinais locais anônimos, não identificadores de processos. Os resultados históricos dos schemas 1 e 2 permanecem inalterados; o gate atual exige schema 3.

Use o [workflow prolongado](https://github.com/melloxyz/IdleProject/actions/workflows/performance-sustained.yml) ou o [workflow curto](https://github.com/melloxyz/IdleProject/actions/workflows/performance.yml), disponíveis para disparo manual por mantenedores autorizados. Consulte os comandos exatos do build alternativo no workflow e a [metodologia técnica](extensions/PC7-HOSTED-PERFORMANCE.md).

Para contribuir, registre data, commit exato e estado da working tree, versão do app/Electron/Node, sistema e build, CPU/núcleos/threads, RAM total e livre, GPU/driver (ou indisponível), tipo de máquina, condições de energia/carga de fundo, cenário, extensões ativas, quantidade de sessões, estado da janela, duração, intervalo, dados brutos, resultado e comandos. Repita testes antes/depois em condições equivalentes; não compare máquinas diferentes como um experimento controlado. Publique apenas evidências sintéticas sanitizadas, sem nomes de contas, cookies, caminhos de perfil, identificadores ou credenciais. Abra PR com as evidências sem substituir o histórico.

## Métricas e limitações

CPU é a soma dos percentuais dos processos Electron. RAM é a soma de working sets residentes, que pode contar páginas compartilhadas mais de uma vez e diminuir por ação do sistema; não representa memória privada/única. CPU/RAM do processo GPU não são utilização física de GPU ou VRAM. IPC p95 inclui avaliação injetada; atraso do temporizador não é FPS ou latência percebida. As cargas não simulam renderização, rede ou polling do Companion em jogos reais. Testes reais, de muitas horas, multiplataforma e métricas físicas da GPU ainda não foram estabelecidos. Não inferimos um teto universal de RAM/CPU ou requisito mínimo.


As execuções hospedadas históricas usaram a referência sintética de merge do GitHub, não somente o head do PR: checkout abreviado A `91b8f82`, B `536454b`, prolongado `a938589`. As três registraram imagem `windows-2025-vs2026` versão `20261129.326.1` e Node `v24.22.3`. Novas execuções imprimem JSON de ambiente com campos permitidos no log e anexam esse arquivo e as medições originais em artefato do Actions (retenção de 90 dias, sujeita à política do repositório). O JSON versionado preserva evidências históricas selecionadas além da retenção dos logs; a entrada histórica prolongada contém o resumo publicado, não as 240 amostras brutas.


### Novas execuções com hardware registrado (PR #53, 04/12/2026)

Os dois benchmarks passaram, registraram o ambiente exato e publicaram seus artefatos. O **check de segurança geral do PR falhou** por um advisory independente de uma dependência do empacotador; estes benchmarks não representam aprovação de release. Execução curta C: [47428744836](https://github.com/melloxyz/IdleProject/actions/runs/47428744836), modelo de CPU AMD EPYC 9V45, 2 núcleos virtuais / 4 processadores lógicos expostos, RAM total 16378,75 MiB, disponível 13256,41 MiB. Com 1/2/4/8 sessões, CPU 0,334/0,303/0,429/0,384%, soma de working sets 430,31/524,23/705,77/1077,98 MiB. Execução prolongada B: [47428744978](https://github.com/melloxyz/IdleProject/actions/runs/47428744978), modelo AMD EPYC 7763, 2 núcleos virtuais / 4 processadores lógicos expostos, RAM total 16378,75 MiB, disponível 13327,10 MiB. Ambas: Windows Server 2025 Datacenter build 26100, Microsoft Hyper-V Video driver 10.0.26100.1150, Electron 45.6.0, Node 24.22.3, checkout de merge limpo `36063082a899cb53ad29969031b323b14f3d8a6a`. Prolongado visível/oculto: CPU mediana 1,966/1,738%, picos 726,34/501,57 MiB, IPC p95 4,045/0,924 ms, ticks mínimos 1205/1202. Modelos virtuais distintos: não são comparações pareadas controladas. Metadados completos e resultados publicados no histórico JSON; amostras brutas prolongadas no artefato do run.


### Profiling pareado do renderer (PR #57, 04/12/2026)

[Execução aprovada 47444126561](https://github.com/melloxyz/IdleProject/actions/runs/47444126561), checkout de merge exato `6f0c28a8d04aba2de364c7d608d30def41e91a6c`. Intel Xeon Platinum 8573C, 2 núcleos virtuais / 4 processadores lógicos, RAM 16378,75 MiB (13430,84 MiB disponível), Windows Server 2025 build 26100, Hyper-V Video, Electron 45.6.0, Node 24.22.3. Duas compilações descartáveis no mesmo runner: Sidebar/StatusBar anteriores à otimização do commit `67e7b7e` e componentes atuais; demais fontes e dependências idênticas. Quatro contas loopback isoladas; 40 amostras IPC com valores exibidos iguais e 40 alternados por variante. Em cada fase, o baseline executou 160 invocações das linhas de conta e 40 da barra de status; após a otimização, zero invocações dos componentes pais. Com valores iguais, também houve zero invocações dos indicadores otimizados; com valores alternados, 160 invocações dos indicadores individuais e 40 dos agregados. Todas as amostras recebidas e timers ativos. São invocações reais das funções dos componentes em cenário sintético acelerado, não contagem de commits React, economia de CPU/RAM ou medições de jogos reais. Dados brutos e metadados no artefato da execução; resumo estruturado no histórico JSON.


### Carga prolongada do Companion (PR #58, 04/12/2026)

[Execução aprovada 47445273986](https://github.com/melloxyz/IdleProject/actions/runs/47445273986), checkout de merge `db33989e55461134f64543095cc4cf39e26eed69`. Intel Xeon Platinum 8573C, 2 núcleos virtuais / 4 processadores lógicos, RAM 16378,75 MiB (13394,34 MiB disponível), Windows Server 2025 build 26100, Hyper-V Video, Electron 45.6.0, Node 24.22.3. Quatro sessões sintéticas interceptadas, um Companion selecionado com os caminhos reais de consentimento, leitura e cache; 125 amostras de um segundo por fase sequencial.

| Fase | CPU mediana | Pico working set (MiB) | Leituras | Inventário | RMT | Leitura p95 (ms) | IPC p95 (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Fechado | 0,253% | 771,44 | 0 | 0 | 0 | N/A | 2,556 |
| 5s | 0,270% | 466,19 | 25 | 8 | 3 | 253,545 | 2,582 |
| 1s | 0,657% | 250,39 | 122 | 8 | 2 | 3,080 | 2,770 |

Todas as fases registraram no mínimo 1257 ticks por conta; identidade das sessões, cadência independente das consultas, restauração do modal e revogação após fechar o painel foram aprovadas. A latência de leitura inclui proporções diferentes de consultas de inventário/RMT, portanto os valores p95 não são diretamente comparáveis. A ordem fixa e o aquecimento dos processos interferem na memória; a queda do working set não demonstra economia causada pelo Companion nem ausência de vazamentos. A métrica soma os working sets dos processos, não memória privada exclusiva; a instrumentação acrescenta sobrecarga. Sem tráfego real do jogo ou ações econômicas. Dados brutos e metadados no artefato da execução, resumos medidos no histórico JSON.
