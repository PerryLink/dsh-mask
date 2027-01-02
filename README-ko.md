# dsh-mask

**개인정보가 모델에 도달하기 전에 호스트 측에서 마스킹하고 복원 테이블은 오직 로컬에만 보관합니다.**

> **프라이버시 이중 축 선언**: `축1 실행 격리: Plugin Local-Only(플러그인 외부 통신 없음)` × `축2 E2E 데이터 경계: Egress: Unknown (Host-Managed)`(종단 간 외부 전송 여부는 호스트 모델 엔드포인트에 따름).
> **마스킹 경계**: 구조화 PII **정규식 마스킹만** 지원(전화번호, 이메일, 신분증, 은행카드, 키, 선택적 IP). 자유 텍스트 내 **이름, 진단명, 주소는 마스킹되지 않습니다**.

DSH `>=0.4.0-rc.1 <0.5.0-0` (`0.4.1-alpha.1` PTC 기본 모드 검증) · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · 커뮤니티 플러그인(DeepSeek 공식 무관) · [简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | 한국어 | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

```sh
dsh plugin --profile web add dsh-mask
```

![DeepSeek Harness Web UI의 dsh-mask 실행 상태](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## 개요

`dsh-mask`는 DeepSeek Harness용 순수 호스트 측 PII 마스킹 미들웨어입니다. 메시지가 모델로 전달되기 전(`agent/pre-step`)과 선택적 도구 결과(`tools/post-execute`)에서 민감 정보를 가역 플레이스홀더로 치환하며, 원문은 로컬 메모리와 통제된 `dsh_mask` 저장소에만 보관해 세션 로그에 남기지 않습니다.

## 빠른 시작

1. 플러그인을 설치합니다:

```sh
dsh plugin --profile web add dsh-mask
```

2. 기본 설정으로 즉시 동작하며, 필요 시 `entities`와 `scope`를 조정할 수 있습니다.
3. `/mask` 명령(`/mask status`, `/mask restore <PHONE_1>`)과 `mask_test` 도구로 동작을 확인하세요.

## 핵심 기능

- **모델 경계 자동 마스킹**: `agent/pre-step` 및 선택적 `tools/post-execute`에서 자동 치환.
- **호스트 측 복원 테이블**: 세션 로그와 감사 이벤트에 평문을 기록하지 않음.
- **안전 파일 복원**: `/mask restore <text>`는 `0700` 디렉터리 내 `0600` 파일로 기록하고 경로만 출력.
- **오프라인 감사 및 OOXML 스캔**: `/mask audit`, `mask_scan_text`, `mask_scan_file` 지원.
- **오프라인 증명 및 벤치마크**: `scripts/verify-offline.mjs`와 `benchmark/run.mjs` 제공.

## 작동 방식

![dsh-mask 데이터 흐름: agent/pre-step 마스킹 및 /mask restore 0600 파일 출력](docs/assets/dsh-mask-flow-v4-light.svg)

1. 정규식 엔진이 입력을 스캔해 세션 고유 플레이스홀더로 바꾸고 복원 테이블에 기록합니다.
2. 모델과 세션 로그에는 플레이스홀더만 전달됩니다.
3. 필요 시 `/mask restore <text>`로 통제된 로컬 파일에 복원합니다([ARCHITECTURE.md](ARCHITECTURE.md)).

## 명령어, 도구 및 UI

- **슬래시 명령어**: `/mask` (`/mask status`, `/mask on`, `/mask off`, `/mask audit <text>`, `/mask restore <text>`).
- **모델 도구**: `mask_test`, `mask_scan_text`, `mask_scan_file`.

## 구성

핵심 설정 키(전체 11개 항목은 [docs/configuration.md](docs/configuration.md)):

| 키 | 기본값 | 설명 |
| --- | --- | --- |
| `enabled` | `true` | 마스터 스위치(`false` 시 `/mask` 및 `mask_test` 해제) |
| `mode` | `'regex'` | 탐지 모드(현재 `regex`만 구현, `regex+ner`는 예약으로 명시적 오류) |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | 마스킹 대상 PII 유형(`ip`는 선택) |
| `scope` | `['messages']` | 적용 범위: `messages`, `tools` |
| `persistRestoreTable` | `true` | 복원 테이블을 `dsh_mask` 저장소에 영속화할지 여부 |
| `restoreDir` | `''` | `/mask restore` 출력 디렉터리 |

## 보안 경계, 권한 및 알려진 제한 사항

- 플러그인 자체는 외부 통신이 없습니다(`network:none`, `credentials:none`). 자세한 내용은 [SECURITY.md](SECURITY.md) 참고.
- 구조화 PII 정규식만 지원하며 자유 텍스트의 이름·진단·주소는 마스킹하지 않습니다.
- 영속 저장소가 없는 베어 프로파일에서는 메모리 전용 모드로 자동 전환됩니다.

## 호환성

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0`.
- **Node.js**: `^24.22.3 || >=26.13.1`.
- 순수 ESM, 네이티브 컴파일 불필요(Linux / macOS / Windows 지원).

## 확장 및 고급 사용법

- `scope: [messages, tools]`로 도구 출력도 함께 마스킹할 수 있습니다.
- `persistRestoreTable: false`로 프로세스 종료 시 복원 테이블을 즉시 파기할 수 있습니다.
- `node benchmark/run.mjs`로 정규식 벤치마크를 재현할 수 있습니다.

## FAQ

- **원문이 세션 로그에 저장되나요?** 아니요. 플레이스홀더만 기록됩니다.
- **자연어 이름이나 주소도 인식하나요?** 아니요. 구조화 `regex` 모드만 지원합니다.
- **다른 플러그인에 영향을 주나요?** 아니요. 공유 훅은 모두 `next()`로 위임합니다.

## 생태계 및 상호운용성

`dsh-observe` 및 `dsh-permission-rules`와 함께 다층 프라이버시 보호를 구성할 수 있습니다([docs/family.md](docs/family.md)).

## 개발 및 라이선스

```sh
pnpm install
pnpm run check
```

변경 이력은 [CHANGELOG.md](CHANGELOG.md), 라이선스는 [Apache-2.0](LICENSE)입니다. 커뮤니티 플러그인이며 DeepSeek 공식과 무관합니다.
