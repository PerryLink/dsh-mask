# dsh-mask

**Masquez les données personnelles avant qu'elles n'atteignent le modèle — la table de restauration reste exclusivement sur votre machine.**

> **Déclaration de confidentialité à deux axes** : `Axe 1 Isolation d'exécution : Plugin Local-Only (zéro sortie réseau)` × `Axe 2 Frontière E2E : Egress: Unknown (Host-Managed)` (dépend du point de terminaison modèle de l'hôte DSH).
> **Périmètre de masquage** : **Masquage regex de PII structurées uniquement** (téléphone, e-mail, pièce d'identité, carte bancaire, clés, IP optionnelle). **Les noms propres, diagnostics et adresses en texte libre ne sont pas masqués.**

DSH `>=0.4.0-rc.1 <0.5.0-0` (vérifié sur `0.4.1-alpha.1` mode PTC par défaut) · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · Plugin communautaire, non affilié à DeepSeek · [简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | Français | [Deutsch](README-de.md) | [Русский](README-ru.md)

```sh
dsh plugin --profile web add dsh-mask
```

![dsh-mask dans l'interface Web DeepSeek Harness](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## Présentation

`dsh-mask` est un middleware de masquage PII côté hôte pour DeepSeek Harness. Avant l'envoi au modèle (`agent/pre-step`) et en option après les outils (`tools/post-execute`), il remplace téléphones, e-mails, identifiants, cartes bancaires, clés et IP optionnelles par des jetons réversibles, tout en gardant les valeurs originales hors des journaux de session.

## Démarrage rapide

1. Installez le plugin :

```sh
dsh plugin --profile web add dsh-mask
```

2. Fonctionne dès l'installation ; ajustez `entities` et `scope` dans votre profil si besoin.
3. Utilisez la commande `/mask` (`/mask status`, `/mask restore <PHONE_1>`) ou l'outil `mask_test` pour vérifier le masquage.

## Fonctionnalités clés

- **Masquage automatique à la frontière modèle** : intercepte `agent/pre-step` et en option `tools/post-execute`.
- **Table de restauration côté hôte** : stockée uniquement en mémoire et dans le domaine `dsh_mask`, jamais en clair dans les logs.
- **Restauration fichier contrôlée** : `/mask restore <text>` écrit dans un fichier `0600` sous un répertoire `0700` et ne renvoie que le chemin.
- **Audit hors ligne et analyse OOXML** : `/mask audit`, `mask_scan_text` et `mask_scan_file`.
- **Preuve hors ligne et benchmark reproductible** : `scripts/verify-offline.mjs` et `benchmark/run.mjs`.

## Fonctionnement

![Flux de données dsh-mask : masquage agent/pre-step et restauration 0600](docs/assets/dsh-mask-flow-v4-light.svg)

1. Le moteur regex remplace les éléments sensibles par des jetons uniques par session et enregistre la correspondance localement.
2. Seuls les jetons atteignent le modèle et les journaux de session.
3. `/mask restore <text>` écrit le texte restauré dans un fichier local contrôlé (voir [ARCHITECTURE.md](ARCHITECTURE.md)).

## Commandes, outils et interface

- **Commande slash** : `/mask` (`/mask status`, `/mask on`, `/mask off`, `/mask audit <text>`, `/mask restore <text>`).
- **Outils modèle** : `mask_test`, `mask_scan_text`, `mask_scan_file`.

## Configuration

Clés principales (les 11 options complètes sont décrites dans [docs/configuration.md](docs/configuration.md)) :

| Clé | Défaut | Description |
| --- | --- | --- |
| `enabled` | `true` | Interrupteur principal (`false` désactive `/mask` et `mask_test`) |
| `mode` | `'regex'` | Mode de détection (`regex` uniquement ; `regex+ner` réservé et refusé) |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | Types de PII à masquer (`ip` optionnel) |
| `scope` | `['messages']` | Portée : `messages` et `tools` |
| `persistRestoreTable` | `true` | Persister la table dans le domaine `dsh_mask` (`false` = mémoire seule) |
| `restoreDir` | `''` | Répertoire de sortie pour `/mask restore` |

## Limites de sécurité, permissions et restrictions connues

- Zéro sortie réseau au niveau du plugin (`network:none`, `credentials:none`) ; voir [SECURITY.md](SECURITY.md).
- Couvre uniquement les PII structurées par regex ; noms, diagnostics et adresses en texte libre ne sont pas masqués.
- Sur un profil sans stockage persistant, bascule automatiquement en mémoire seule avec avertissement.

## Compatibilité

- **DeepSeek Harness** : `>=0.4.0-rc.1 <0.5.0-0`.
- **Node.js** : `^24.22.3 || >=26.13.1`.
- ESM pur, sans compilation native (Linux / macOS / Windows).

## Extensions et usage avancé

- Définissez `scope: [messages, tools]` pour masquer aussi les retours d'outils.
- Définissez `persistRestoreTable: false` pour un mode strictement en mémoire.
- Lancez `node benchmark/run.mjs` pour reproduire les scores F1.

## FAQ

- **Les textes en clair sont-ils écrits dans les logs ?** Non, seuls les jetons apparaissent dans les journaux de session.
- **Détecte-t-il les noms et adresses en langage naturel ?** Non, seul le mode structuré `regex` est implémenté.
- **Perturbe-t-il d'autres plugins ?** Non, tous les hooks partagés appellent `next()`.

## Écosystème et interopérabilité

Se combine avec `dsh-observe` et `dsh-permission-rules` pour une protection multi-couches ([docs/family.md](docs/family.md)).

## Développement et licence

```sh
pnpm install
pnpm run check
```

Historique dans [CHANGELOG.md](CHANGELOG.md). Sous licence [Apache-2.0](LICENSE). Plugin communautaire, non affilié à DeepSeek.
