# dsh-mask

**Maskieren Sie personenbezogene Daten vor dem Modellaufruf – die Wiederherstellungstabelle bleibt ausschließlich auf Ihrem Host.**

> **Zwei-Achsen-Datenschutzhinweis**: `Achse 1 Ausführungsisolation: Plugin Local-Only (kein Plugin-Netzwerk)` × `Achse 2 E2E-Datengrenze: Egress: Unknown (Host-Managed)` (hängt vom Modell-Endpunkt des DSH-Hosts ab).
> **Maskierungsgrenze**: Nur **strukturierte Regex-PII-Maskierung** (Telefon, E-Mail, Ausweisnummer, Bankkarte, Schlüssel, optionale IP). **Personennamen, Diagnosen und Adressen im Freitext werden nicht maskiert.**

DSH `>=0.4.0-rc.1 <0.5.0-0` (verifiziert auf `0.4.1-alpha.1` PTC-Standardmodus) · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · Community-Plugin, nicht mit DeepSeek verbunden · [简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | Deutsch | [Русский](README-ru.md)

```sh
dsh plugin --profile web add dsh-mask
```

![dsh-mask in der DeepSeek Harness Web-UI](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## Überblick

`dsh-mask` ist eine reine Host-seitige PII-Maskierungs-Middleware für DeepSeek Harness. Vor Modellaufrufen (`agent/pre-step`) und optional nach Tool-Ausgaben (`tools/post-execute`) ersetzt es Telefonnummern, E-Mails, Ausweise, Bankkarten, Schlüssel und optionale IPs durch umkehrbare Platzhalter, während Klartexte ausschließlich im Speicher und im `dsh_mask`-Speicherbereich verbleiben.

## Schnellstart

1. Plugin installieren:

```sh
dsh plugin --profile web add dsh-mask
```

2. Funktioniert sofort mit Standardwerten; `entities` und `scope` lassen sich im Profil anpassen.
3. Prüfen Sie die Funktion per `/mask` (`/mask status`, `/mask restore <PHONE_1>`) oder dem Tool `mask_test`.

## Kernfunktionen

- **Automatische Maskierung an der Modellgrenze**: fängt `agent/pre-step` und optional `tools/post-execute` ab.
- **Host-seitige Wiederherstellungstabelle**: Klartext landet nie in Sitzungsprotokollen oder Audit-Events.
- **Sichere Datei-Wiederherstellung**: `/mask restore <text>` schreibt in eine `0600`-Datei unter einem `0700`-Ordner und zeigt nur den Pfad an.
- **Offline-Audit & OOXML-Prüfung**: `/mask audit`, `mask_scan_text` und `mask_scan_file`.
- **Offline-Nachweis & Benchmark**: `scripts/verify-offline.mjs` und `benchmark/run.mjs`.

## Funktionsweise

![dsh-mask Datenfluss: Maskierung in agent/pre-step und 0600-Dateiwiederherstellung](docs/assets/dsh-mask-flow-v4-light.svg)

1. Die Regex-Engine ersetzt Treffer durch sitzungseindeutige Platzhalter und speichert die Zuordnung lokal.
2. Nur Platzhalter erreichen Modell und Sitzungsprotokoll.
3. `/mask restore <text>` liefert den Klartext über eine geschützte lokale Datei (siehe [ARCHITECTURE.md](ARCHITECTURE.md)).

## Befehle, Tools & UI

- **Slash-Befehl**: `/mask` (`/mask status`, `/mask on`, `/mask off`, `/mask audit <text>`, `/mask restore <text>`).
- **Modell-Tools**: `mask_test`, `mask_scan_text`, `mask_scan_file`.

## Konfiguration

Wichtige Schlüssel (alle 11 Optionen in [docs/configuration.md](docs/configuration.md)):

| Schlüssel | Standard | Beschreibung |
| --- | --- | --- |
| `enabled` | `true` | Hauptschalter (`false` deaktiviert `/mask` und `mask_test`) |
| `mode` | `'regex'` | Erkennungsmodus (derzeit nur `regex`; `regex+ner` reserviert und schlägt fehl) |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | Zu maskierende PII-Typen (`ip` optional) |
| `scope` | `['messages']` | Geltungsbereich: `messages` und `tools` |
| `persistRestoreTable` | `true` | Tabelle in `dsh_mask` persistieren (`false` = nur Speicher) |
| `restoreDir` | `''` | Ausgabeverzeichnis für `/mask restore` |

## Sicherheitsgrenzen, Berechtigungen & bekannte Einschränkungen

- Kein ausgehender Netzwerkverkehr durch das Plugin (`network:none`, `credentials:none`); Details in [SECURITY.md](SECURITY.md).
- Deckt nur strukturierte Regex-PII ab; Namen, Diagnosen und Adressen im Freitext bleiben unmaskiert.
- Ohne persistenten Speicher-Stack automatischer Rückfall auf reinen Speicherbetrieb mit Warnung.

## Kompatibilität

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0`.
- **Node.js**: `^24.22.3 || >=26.13.1`.
- Reines ESM ohne native Kompilierung (Linux / macOS / Windows).

## Erweiterungen & fortgeschrittene Nutzung

- Mit `scope: [messages, tools]` auch Tool-Ausgaben maskieren.
- Mit `persistRestoreTable: false` reine In-Memory-Isolation erzwingen.
- Mit `node benchmark/run.mjs` F1-Werte lokal reproduzieren.

## FAQ

- **Wird Klartext in Sitzungslogs geschrieben?** Nein, nur Platzhalter werden protokolliert.
- **Erkennt das Plugin Namen und Adressen im Fließtext?** Nein, nur der strukturierte `regex`-Modus ist aktiv.
- **Beeinflusst es andere Plugins?** Nein, gemeinsame Hooks delegieren immer über `next()`.

## Ökosystem & Interoperabilität

Lässt sich mit `dsh-observe` und `dsh-permission-rules` zu einem mehrstufigen Datenschutz kombinieren ([docs/family.md](docs/family.md)).

## Entwicklung & Lizenz

```sh
pnpm install
pnpm run check
```

Änderungsverlauf in [CHANGELOG.md](CHANGELOG.md). Lizenziert unter [Apache-2.0](LICENSE). Community-Plugin, nicht mit DeepSeek verbunden.
