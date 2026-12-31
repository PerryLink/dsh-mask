# dsh-mask

[![npm](https://img.shields.io/npm/v/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![CI](https://img.shields.io/github/actions/workflow/status/PerryLink/dsh-mask/ci.yml?branch=main&label=CI&style=flat-square&labelColor=2B3245)](https://github.com/PerryLink/dsh-mask/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-3366CC?style=flat-square&labelColor=2B3245)](LICENSE)
[![npm downloads](https://img.shields.io/npm/dm/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![dshfind](https://dshfind.com/api/badge/PerryLink/dsh-mask?metric=downloads)](https://dshfind.com/plugins/PerryLink/dsh-mask?ref=badge)

**Anonimize dados pessoais na fronteira do modelo — mantenha a tabela de restauração exclusivamente no seu host.**
*Middleware de mascaramento de PII para o DeepSeek Harness: mascara por regex telefones e documentos de identidade da China continental, e-mails, cartões bancários, chaves e IPs opcionais antes das chamadas ao modelo, mantendo a tabela de restauração no host com `/mask` e `mask_test`.*

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` (verificado `v0.4.0-rc.1`) · Node `>=24.9.0 <25 || >=26.13.1` · Apache-2.0 · Plugin comunitário, sem afiliação com a DeepSeek · [简体中文](README.md) | [English](README-en.md) | [Español](README-es.md) | Português | [हिन्दी](README-hi.md)
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> Downloads acumulados no npm: **17,088** (2026-08-17 a 2026-12-21, [API oficial](https://api.npmjs.org/downloads/point/2026-08-17:2026-12-21/dsh-mask); contagem bruta do npm incl. CI/espelhos/bots)
<!-- /automd:npm-downloads -->

```sh
dsh plugin --profile web add dsh-mask
```

![Real DSH Web UI screenshot showing dsh-mask Running in Plugins -> Installed](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## Visão geral

`dsh-mask` é um middleware de mascaramento de PII no lado do host para o DeepSeek Harness. Antes de as mensagens chegarem ao modelo (`agent/pre-step`) — e opcionalmente antes de saídas de ferramentas retornarem (`tools/post-execute`) — ele substitui telefones, e-mails, documentos de identidade, cartões bancários, chaves de API e IPs opcionais por placeholders reversíveis como `<PHONE_1>`. Os valores em texto puro permanecem estritamente na memória do host e no domínio de armazenamento controlado `dsh_mask`, nunca entrando nos logs de sessão. Regex puro, zero dependências em execução, zero chamadas de rede.

## Início rápido

### 1. Instalar o plugin

```sh
dsh plugin --profile web add dsh-mask
```

### 2. Configurar entidades e escopo (opcional)

Funciona imediatamente; para incluir IPs ou mascarar também saídas de ferramentas:

```yaml
- insert:
    - id: mask
      name: dsh-mask
      config:
        entities: [phone, email, id-card, bank-card, key, ip]
        scope: [messages, tools]
```

### 3. Inspecionar contagens e restaurar explicitamente

```text
> /mask status
> /mask restore <PHONE_1>
```

O texto puro restaurado é gravado em um arquivo `0600` no disco; apenas o caminho do arquivo e os nomes dos placeholders aparecem na saída do comando e nos logs de sessão.

## Recursos principais

- **Mascaramento na fronteira do modelo**: Intercepta `agent/pre-step` (e opcionalmente `tools/post-execute`) para que apenas o texto com placeholders seja persistido ou enviado ao LLM.
- **Tabela de restauração controlada no host**: Armazena mapeamentos `placeholder → plaintext` na memória e no domínio `dsh_mask` (limitado por `maxRestoreEntriesPerSession` e `maxSessions`); eventos de auditoria `mask/applied` registram apenas contagens e tipos de entidade.
- **Entrega segura em arquivo**: `/mask restore <text>` entrega o texto puro desmapeado em um único arquivo `0600` por sessão dentro de um diretório `0700`, mantendo texto puro fora das transcrições do chat.
- **Benchmark regex reproduzível**: Inclui `benchmark/RESULTS.md` (108 amostras sintéticas; F1 `1.000` em phone/email/id-card/bank-card/key e `0.833` em IP opcional), reproduzível via `node benchmark/run.mjs`.

## Como funciona

![dsh-mask data flow: user messages masked at agent/pre-step, model sees placeholders only, /mask restore writes 0600 controlled file](docs/assets/dsh-mask-flow-v4-light.svg)

1. Mensagens recebidas ou saídas de ferramentas são varridas pelo motor regex; correspondências são trocadas por placeholders por sessão e gravadas na tabela de restauração do host.
2. Apenas texto mascarado entra nas requisições ao modelo e nos logs persistidos; `mask/applied` registra contagens de substituição e distribuição de entidades.
3. `/mask restore <text>` explícito resolve placeholders a partir da tabela da sessão atual para um arquivo local `0600` e retorna somente o caminho. Veja [ARCHITECTURE.md](ARCHITECTURE.md) para detalhes.

## Comandos, ferramentas e interface

| Superfície | Tipo | Exibe texto puro? | Finalidade |
|---|---|---|---|
| `/mask status` | Comando slash | Nunca | Mostra estado ativo, total de substituições e distribuição por entidade |
| `/mask on` / `/mask off` | Comando slash | Nunca | Alterna o mascaramento em tempo de execução apenas para a sessão atual |
| `/mask restore <text>` | Comando slash | Somente arquivo `0600` | Desmapeia placeholders em um arquivo controlado por sessão e retorna seu caminho |
| `mask_test` | Ferramenta do modelo | Nunca | Simula o mascaramento em um trecho e retorna a saída com placeholders e contagens |

## Configuração

A tabela abaixo lista as 6 configurações mais comuns. Veja [docs/configuration.md](docs/configuration.md) para todas as 11 chaves e padrões.

| Chave | Padrão | Descrição |
|---|---|---|
| `enabled` | `true` | Chave geral; `false` descarrega listeners, `/mask` e `mask_test` |
| `mode` | `'regex'` | Modo de detecção; apenas `regex` está implementado (`regex+ner` falha explicitamente ao carregar) |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | Tipos de entidades PII a mascarar (`ip` é uma entidade regex opt-in) |
| `scope` | `['messages']` | Escopo de mascaramento: `messages` (`agent/pre-step`) e/ou `tools` (`tools/post-execute`) |
| `persistRestoreTable` | `true` | Persiste a tabela de restauração no domínio controlado `dsh_mask` (`false` = apenas memória) |
| `restoreDir` | `''` | Diretório para arquivos de `/mask restore`; vazio usa `os.tmpdir()/dsh-mask-restore` (dir `0700`, arquivo `0600`) |

## Limites de segurança, permissões e limitações conhecidas

- **Somente local, zero rede**: Declara `network:none`, `credentials:none`, `filesystem:read/write`, `storage-domain:read/write` e `session-log:read`. Veja [SECURITY.md](SECURITY.md).
- **Escopo regex**: Os padrões `phone` e `id-card` visam formatos da China continental por correspondência de formato (sem validação de dígito verificador). NER externo não é embutido, portanto entidades de texto livre como `person` e `address` não são detectadas.
- **Fallback em perfil mínimo**: Sem um `storageDomain` composto, o mascaramento continua operando normalmente enquanto a tabela de restauração cai para memória com um aviso visível único.
- **Hooks pass-through**: Todos os listeners de eventos compartilhados delegam via `next()` sem interromper outros plugins.

## Compatibilidade

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0`.
- **Node.js**: `>=24.9.0 <25 || >=26.13.1`.
- **Cordis / Schemastery**: `@deepseek-ai/cordis ^4.0.5 || ~4.2.0-alpha.3`, `@deepseek-ai/schemastery ^3.18.5 || ~3.20.0-alpha.3`.
- No Cordis 4.3.0, o plugin usa um callback de `Fiber.task` para acompanhar a gravação da tabela de restauração após mascarar mensagens ou resultados de ferramentas. A gravação continua assíncrona em versões anteriores sem esse método.
- **ESM puro**: Zero etapa de build e zero addons nativos; roda em Linux, macOS e Windows.

## Extensões e uso avançado

- **Mascarar saídas de ferramentas**: Defina `scope: [messages, tools]` para redigir PII retornada por leitores de log locais, consultas a bancos de dados ou APIs externas antes de enviar resultados ao modelo.
- **Modo somente memória**: Defina `persistRestoreTable: false` em sessões altamente sensíveis para que os mapeamentos desapareçam imediatamente quando o processo encerrar.
- **Executar o benchmark**: Execute `node benchmark/run.mjs` localmente para reproduzir precisão, revocação e F1 em todos os tipos de entidade.

## Perguntas frequentes (FAQ)

**Onde o texto puro fica armazenado e ele pode vazar nos logs de sessão?**
A tabela de restauração vive apenas na memória do host e (quando `persistRestoreTable: true`) no domínio controlado `dsh_mask` — nunca nos logs de sessão. O único arquivo em texto puro gravado no disco é criado explicitamente por `/mask restore` com permissão `0600`.

**Ele detecta nomes de pessoas ou endereços em texto livre?**
Não. Apenas o modo `regex` está implementado para PII estruturada (telefones, e-mails, documentos/cartões bancários, chaves, IPs opcionais); `mode: 'regex+ner'` é reservado e falha explicitamente na inicialização.

**Haverá conflito com outros plugins DSH?**
Não. Comandos e ferramentas têm namespace próprio, nenhum slot de cliente ou rota `webServer` é registrado, e hooks compartilhados sempre passam adiante via `next()`.

## Ecossistema e interoperabilidade

- Combine com **[dsh-observe](https://github.com/PerryLink/dsh-observe)**: `dsh-mask` anonimiza PII na fronteira do modelo enquanto `dsh-observe` aplica redação de credenciais antes da exportação externa OTLP/Langfuse.
- Combine com **[dsh-permission-rules](https://github.com/PerryLink/dsh-permission-rules)**: restrinja o acesso a arquivos sensíveis com regras e proteja mensagens/saídas de ferramentas com mascaramento.
- Veja [docs/family.md](docs/family.md) para o catálogo completo de 99 plugins DSH da PerryLink.

## Desenvolvimento e licença

```sh
pnpm install
pnpm run check
```

Veja [CHANGELOG.md](CHANGELOG.md), [ARCHITECTURE.md](ARCHITECTURE.md) e [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Licenciado sob [Apache-2.0](LICENSE).

<!-- automd:footer -->
<!-- /automd:footer -->
