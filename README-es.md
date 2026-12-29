# dsh-mask

[![npm](https://img.shields.io/npm/v/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![CI](https://img.shields.io/github/actions/workflow/status/PerryLink/dsh-mask/ci.yml?branch=main&label=CI&style=flat-square&labelColor=2B3245)](https://github.com/PerryLink/dsh-mask/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-3366CC?style=flat-square&labelColor=2B3245)](LICENSE)
[![npm downloads](https://img.shields.io/npm/dm/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![dshfind](https://dshfind.com/api/badge/PerryLink/dsh-mask?metric=downloads)](https://dshfind.com/plugins/PerryLink/dsh-mask?ref=badge)

**Anonimiza datos personales en el límite del modelo — mantén la tabla de restauración exclusivamente en tu host.**
*Middleware de enmascaramiento de PII para DeepSeek Harness: enmascara mediante regex teléfonos y documentos de identidad de China continental, correos electrónicos, tarjetas bancarias, claves e IPs opcionales antes de llamar al modelo, manteniendo la tabla de restauración en el host con `/mask` y `mask_test`.*

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` (verificado `v0.4.0-rc.1`) · Node `>=24.9.0 <25 || >=26.13.1` · Apache-2.0 · Plugin comunitario, sin afiliación con DeepSeek · [简体中文](README.md) | [English](README-en.md) | Español | [Português](README-pt.md) | [हिन्दी](README-hi.md)
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> Descargas acumuladas en npm: **17,088** (2026-08-17 a 2026-12-21, [API oficial](https://api.npmjs.org/downloads/point/2026-08-17:2026-12-21/dsh-mask); conteo bruto de npm incl. CI/espejos/bots)
<!-- /automd:npm-downloads -->

```sh
dsh plugin --profile web add dsh-mask
```

![Real DSH Web UI screenshot showing dsh-mask Running in Plugins -> Installed](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## Descripción general

`dsh-mask` es un middleware de enmascaramiento de PII del lado del host para DeepSeek Harness. Antes de que los mensajes lleguen al modelo (`agent/pre-step`) —y opcionalmente antes de devolver salidas de herramientas (`tools/post-execute`)— reescribe teléfonos, correos, carnés de identidad, tarjetas bancarias, claves API e IPs opcionales en marcadores reversibles como `<PHONE_1>`. Los valores en texto plano permanecen estrictamente en la memoria del host y en el dominio de almacenamiento controlado `dsh_mask`, sin entrar nunca en los logs de sesión. Regex puro, cero dependencias en tiempo de ejecución, cero llamadas de red.

## Inicio rápido

### 1. Instalar el plugin

```sh
dsh plugin --profile web add dsh-mask
```

### 2. Configurar entidades y alcance (opcional)

Funciona de inmediato; para incluir IPs o enmascarar también salidas de herramientas:

```yaml
- insert:
    - id: mask
      name: dsh-mask
      config:
        entities: [phone, email, id-card, bank-card, key, ip]
        scope: [messages, tools]
```

### 3. Inspeccionar conteos y restaurar explícitamente

```text
> /mask status
> /mask restore <PHONE_1>
```

El texto plano restaurado se escribe en un archivo `0600` en disco; solo la ruta del archivo y los nombres de los marcadores aparecen en la salida del comando y en los logs de sesión.

## Capacidades principales

- **Enmascaramiento en el límite del modelo**: Intercepta `agent/pre-step` (y opcionalmente `tools/post-execute`) para que solo el texto con marcadores se persista o envíe al LLM.
- **Tabla de restauración controlada en el host**: Almacena mapeos `placeholder → plaintext` en memoria y en el dominio `dsh_mask` (acotado por `maxRestoreEntriesPerSession` y `maxSessions`); los eventos de auditoría `mask/applied` solo registran conteos y tipos de entidad.
- **Entrega segura en archivo**: `/mask restore <text>` entrega el texto plano desmapeado en un único archivo `0600` por sesión dentro de un directorio `0700`, manteniendo el texto plano fuera de las transcripciones del chat.
- **Benchmark regex reproducible**: Incluye `benchmark/RESULTS.md` (108 muestras sintéticas; F1 `1.000` en phone/email/id-card/bank-card/key y `0.833` en IP opcional), reproducible mediante `node benchmark/run.mjs`.

## Cómo funciona

![dsh-mask data flow: user messages masked at agent/pre-step, model sees placeholders only, /mask restore writes 0600 controlled file](docs/assets/dsh-mask-flow-v4-light.svg)

1. Los mensajes entrantes o salidas de herramientas se escanean con el motor regex; las coincidencias se reemplazan con marcadores por sesión y se registran en la tabla de restauración del host.
2. Solo el texto enmascarado entra en las solicitudes al modelo y en los logs persistidos; `mask/applied` registra conteos de reemplazo y distribución de entidades.
3. `/mask restore <text>` explícito resuelve los marcadores desde la tabla de la sesión actual hacia un archivo local `0600` y devuelve solo la ruta. Consulta [ARCHITECTURE.md](ARCHITECTURE.md) para más detalles.

## Comandos, herramientas e interfaz

| Superficie | Tipo | ¿Muestra texto plano? | Propósito |
|---|---|---|---|
| `/mask status` | Comando slash | Nunca | Muestra estado activado, total de reemplazos y distribución por entidad |
| `/mask on` / `/mask off` | Comando slash | Nunca | Activa o desactiva el enmascaramiento en tiempo de ejecución solo para la sesión actual |
| `/mask restore <text>` | Comando slash | Solo archivo `0600` | Desmapea marcadores en un archivo controlado por sesión y devuelve su ruta |
| `mask_test` | Herramienta del modelo | Nunca | Simula el enmascaramiento en un fragmento y devuelve salida con marcadores y conteos |

## Configuración

La siguiente tabla muestra los 6 ajustes más comunes. Consulta [docs/configuration.md](docs/configuration.md) para las 11 claves y sus valores predeterminados.

| Clave | Predeterminado | Descripción |
|---|---|---|
| `enabled` | `true` | Interruptor principal; `false` descarga listeners, `/mask` y `mask_test` |
| `mode` | `'regex'` | Modo de detección; solo está implementado `regex` (`regex+ner` falla explícitamente al cargar) |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | Tipos de entidades PII a enmascarar (`ip` es una entidad regex opcional) |
| `scope` | `['messages']` | Alcance del enmascaramiento: `messages` (`agent/pre-step`) y/o `tools` (`tools/post-execute`) |
| `persistRestoreTable` | `true` | Persiste la tabla de restauración en el dominio controlado `dsh_mask` (`false` = solo memoria) |
| `restoreDir` | `''` | Directorio para archivos de `/mask restore`; vacío usa `os.tmpdir()/dsh-mask-restore` (dir `0700`, archivo `0600`) |

## Límites de seguridad, permisos y limitaciones conocidas

- **Solo local, cero red**: Declara `network:none`, `credentials:none`, `filesystem:read/write`, `storage-domain:read/write` y `session-log:read`. Consulta [SECURITY.md](SECURITY.md).
- **Alcance regex**: Los patrones `phone` e `id-card` apuntan a formatos de China continental mediante coincidencia de forma (sin validación de dígito de control). No incluye NER externo, por lo que entidades de texto libre como `person` y `address` no se detectan.
- **Respaldo en perfil mínimo**: Sin un `storageDomain` compuesto, el enmascaramiento sigue funcionando normalmente mientras la tabla de restauración cae en almacenamiento en memoria con una advertencia visible única.
- **Hooks de paso directo**: Todos los listeners de eventos compartidos delegan mediante `next()` sin interrumpir a otros plugins.

## Compatibilidad

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0`.
- **Node.js**: `>=24.9.0 <25 || >=26.13.1`.
- **Cordis / Schemastery**: `@deepseek-ai/cordis ^4.0.5 || ~4.2.0-alpha.3`, `@deepseek-ai/schemastery ^3.18.5 || ~3.20.0-alpha.3`.
- En Cordis 4.3.0, el complemento usa una función de retorno de `Fiber.task` para seguir las escrituras de la tabla de restauración tras enmascarar mensajes o resultados de herramientas. Las escrituras siguen siendo asíncronas en versiones anteriores sin este método.
- **ESM puro**: Sin paso de compilación y sin complementos nativos; funciona en Linux, macOS y Windows.

## Extensiones y uso avanzado

- **Enmascarar salidas de herramientas**: Define `scope: [messages, tools]` para redactar PII devuelta por lectores de logs locales, consultas de base de datos o APIs externas antes de enviar resultados al modelo.
- **Modo solo en memoria**: Define `persistRestoreTable: false` en sesiones de alta sensibilidad para que los mapeos desaparezcan inmediatamente al salir el proceso.
- **Ejecutar el benchmark**: Ejecuta `node benchmark/run.mjs` localmente para reproducir precisión, exhaustividad y F1 en todos los tipos de entidad.

## Preguntas frecuentes (FAQ)

**¿Dónde se almacena el texto plano y puede filtrarse a los logs de sesión?**
La tabla de restauración vive solo en la memoria del host y (cuando `persistRestoreTable: true`) en el dominio controlado `dsh_mask`, nunca en los logs de sesión. El único archivo con texto plano en disco se crea explícitamente mediante `/mask restore` con modo `0600`.

**¿Detecta nombres de personas o direcciones postales en texto libre?**
No. Solo está implementado el modo `regex` para PII estructurada (teléfonos, correos, carnés/tarjetas bancarias, claves, IPs opcionales); `mode: 'regex+ner'` está reservado y falla explícitamente al iniciar.

**¿Entrará en conflicto con otros plugins de DSH?**
No. Comandos y herramientas usan espacio de nombres propio, no se registran slots de cliente ni rutas `webServer`, y los hooks de eventos compartidos siempre pasan por `next()`.

## Ecosistema e interoperabilidad

- Combínalo con **[dsh-observe](https://github.com/PerryLink/dsh-observe)**: `dsh-mask` anonimiza PII en el límite del modelo mientras `dsh-observe` aplica redacción de credenciales antes de exportar a OTLP/Langfuse.
- Combínalo con **[dsh-permission-rules](https://github.com/PerryLink/dsh-permission-rules)**: restringe el acceso a archivos sensibles con reglas y protege mensajes/salidas de herramientas con enmascaramiento.
- Consulta [docs/family.md](docs/family.md) para el catálogo completo de 99 plugins DSH de PerryLink.

## Desarrollo y licencia

```sh
pnpm install
pnpm run check
```

Consulta [CHANGELOG.md](CHANGELOG.md), [ARCHITECTURE.md](ARCHITECTURE.md) y [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Licenciado bajo [Apache-2.0](LICENSE).

<!-- automd:footer -->
<!-- /automd:footer -->
