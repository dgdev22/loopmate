# LoopMate 자동 검증 및 릴리스

## 설계

기존에는 CI, 배포, Microsoft Store용 빌드가 같은 태그에서 독립 실행되어 CI가 실패해도 공개 Release가 생성될 수 있었다. 이제 공통 품질 워크플로를 릴리스의 필수 선행 작업으로 호출하고 공개 권한을 최종 publish 작업으로 제한한다.

```mermaid
flowchart TD
    A["main의 릴리스 태그"] --> B["버전 및 커밋 검증"]
    B --> C["공통 품질 테스트"]
    C --> D["macOS ARM/Intel 패키지와 네이티브 테스트"]
    C --> E["Windows Portable 패키지와 네이티브 테스트"]
    C --> F["Store AppX 패키지와 네이티브 테스트"]
    D --> G["필수 파일 6개 확인"]
    E --> G
    F --> G
    G --> H["Draft 업로드 후 공개"]
```

- PR 및 main push: `CI`에서 동일한 품질 검사 실행. 일반 CI에서도 macOS ARM의 unpacked Electron 후보 앱을 빌드해 실제 FFmpeg와 UI를 함께 검증한다. 릴리스에서는 기존 모든 플랫폼 후보 검증을 추가로 실행한다.
- 태그: `Verified release (Mac + Windows)`에서 해당 커밋을 다시 검사한다. 태그는 vMAJOR.MINOR.PATCH 형식이며 main에 포함된 커밋이어야 한다.
- macOS는 각각 실제 Apple Silicon 및 Intel 러너에서 빌드하며 파일명으로 구분한다. Windows Portable 및 Microsoft Store용 AppX 패키지도 필수다.
- 빌드 시 electron-builder 자동 publish를 명시적으로 비활성화한다. 기존 Store 태그 워크플로를 수동/재사용 전용으로 변경했다. 단독 수동 Windows/Store 빌드는 테스트된 Actions artifact만 남긴다.
- 최종 작업은 macOS DMG/ZIP 4개, Windows Portable EXE 1개, Store APPX 1개가 정확히 하나씩 있어야 한다. 하나라도 없거나 비어 있거나 중복되면 공개하지 않는다.
- 파일을 Draft Release에 먼저 올린다. 모든 업로드가 완료된 후에만 공개한다. 업로드 중 실패하면 공개 Release가 만들어지지 않는다. 초안이 남을 수 있으므로 확인하고 관리해야 한다.
- 테스트 실패/취소/시간 제한 초과/패키징 실패 시 publish 작업이 실행되지 않는다. 실패한 테스트를 재시도로 통과 처리하지 않는다.
- Apple Silicon에서 기존 ffprobe-static 3.1.0은 arm64 경로에 x86_64 바이너리를 제공한다. macOS ARM 빌드는 같은 FFmpeg upstream b6.1.1의 ARM64 FFprobe와 안내/라이선스 파일을 SHA-256 확인 후 사용한다. 네이티브 테스트에서는 실제 패키지 안의 두 바이너리 아키텍처를 검사한다.

## 검증 범위

| 기능 | 검증 |
| --- | --- |
| 이미지 + 단일/다중 오디오 | 실제 H.264/AAC 파일 생성, 길이, 원본 보존, 임시 파일 정리 |
| 이미지 없는 영상 | 포장된 앱의 FFmpeg로 검은 화면 출력 |
| 영상 반복 | 실제 클립 3회 반복, 길이, 중복 파일 보존, 0/음수/소수 반복 횟수 거부 |
| 영상 합치기 | 동일 형식 빠른 처리, 다른 크기/샘플레이트 호환 처리, 페이드/패딩 |
| 결과 영상 | FFprobe 메타데이터 및 FFmpeg 전체 영상/오디오 디코딩, 재생 시간 허용오차 |
| 저장 오류 | 한글·공백·아포스트로피가 있는 경로, 기존 결과 보존, 파일 누락과 처리 실패, 정리 |
| 큐 및 설정 | 큐 실행/완료, 재시작 시 큐·히스토리·설정 유지, 중단된 작업은 사용자 선택 후 재개 |
| Renderer UI | 메뉴 및 설정 탭, 저장 결과 위치와 오류 안내, 큐 복구 |
| 배포 차단 | missing/empty/duplicate artifact, 실패한 Draft 업로드, 잘못된 태그/버전, 워크플로 선행 조건 |

네이티브 테스트는 실제 배포용 .app 또는 win-unpacked/LoopMate.exe를 실행하며 개발 서버/가짜 preload로 대체하지 않는다. OS 파일 선택 대화상자만 테스트 파일을 반환하도록 대체한다. 작업 생성부터 IPC·FFmpeg·실제 출력까지 이어지고, 별도의 임시 사용자 데이터 디렉터리를 확인한다. 배포 파일을 검사하는 것이 목적이며 실제 DMG를 마운트하거나 Store에서 설치/인증하는 테스트는 아니다.

## 적용 후 사용 방법

1. 이 변경을 PR로 올리고 main에 반영한다.
2. GitHub Actions에서 Verified release 워크플로를 **main** 대상으로 Run workflow 실행한다. 태그가 아닌 branch 실행에서는 공개하지 않고 테스트와 빌드 산출물만 만든다. 첫 검증에서 문제가 있으면 수정한다.
3. 배포를 결정한 커밋에서 아직 사용하지 않은 새 버전 태그를 만든 후 푸시한다. 예시 (실제 다음 버전은 원격 태그 확인 후 선택):

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

4. [GitHub Actions](https://github.com/dgdev22/loopmate/actions)에서 Verified release 확인. 모든 검증·빌드가 완료되면 Actions가 자동으로 해당 버전 Release를 공개한다. 실패한 실행의 로그/HTML report artifact를 AI에 제공해 회귀 수정한다.
5. 공개된 태그는 강제로 변경하지 않는다. 부분 업로드 Draft가 남으면 먼저 원인을 조사하고 검토 후 처리한다.

GitHub에서 main branch protection/ruleset을 설정하고 CI의 품질 검사 통과를 필수로 지정하는 것을 권장한다. 기존 CI/PR Check 필수 상태가 등록되어 있다면 새로운 체크 이름으로 변경해야 한다. 워크플로만으로 관리자나 별도 쓰기 권한을 가진 토큰의 직접 Release 생성·태그 이동까지 차단하는 것은 아니므로, AI는 AGENTS.md의 릴리스 규칙을 따라야 한다.

## 로컬 테스트

의존성 설치 (macOS 글로벌 libvips 때문에 sharp 소스 빌드가 실패하는 문제 방지):

```bash
SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci
npx playwright install chromium
npm run lint
npm run test:all
npm run test:e2e
```

Mac에서 현재 CPU 아키텍처 빌드 및 실제 패키지 테스트:

```bash
npm run build:mac -- --$(node -p 'process.arch') --publish never
npm run test:native
```

Windows:

```powershell
npm run build:win:portable -- --publish never
npm run test:native
```

`npm run test:release`는 위 테스트를 한 번에 실행한다(먼저 현재 소스로 배포용 패키지를 생성해야 함). `LOOPMATE_PACKAGED_EXECUTABLE`은 특정 실행 파일을 명시하는 용도이며, 파일이 없거나 개발 앱이면 네이티브 테스트는 실패한다. 시스템 Chrome을 사용할 경우 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`를 설정한다. 실패 진단은 playwright-report 및 playwright-native-report에 위치한다.

## 이번 테스트에서 발견해 수정한 결함

- Smart Concat에 분석 함수 import가 빠져 있어 정상적인 빠른 처리 대신 fallback을 사용하거나 효과 처리에 실패했다.
- 해상도/화면 비율이 다른 영상에서 페이드 후 합치기 필터의 SAR이 불일치했다. 첫 영상의 크기에 맞춰 비율 유지 + 여백 + square pixel로 정규화했다.
- 반복 횟수 0이 FFmpeg 무한 반복(-1)으로 이어질 수 있었다. 양의 정수 입력을 강제하고 파일명은 원본 폴더를 기준으로 만든다.
- 분할 생성에서 fade-out의 `-shortest`가 1fps 영상 프레임을 누락시키면서 오디오 전용 구간이 영상 스트림으로 합쳐지는 문제를 재현했다. 구간 출력 시간 제한을 명시하고 fade 구간에서 `-shortest`를 제거했다. 6초 fixture에서 잘못된 16.17초 출력이 발생하던 것을 길이와 전체 디코딩으로 검증했다.
- 이미지 영상 준비 도중 async 단계가 실패하면 IPC Promise가 완료되지 않을 수 있었다. 외부 Promise로 오류를 전달한다.
- 실제 App이 큐를 읽지만 저장하지 않는 것을 확인했다. 조회 성공 후에만 저장하며 작업을 중단 상태로 복구하고, 사용자가 재개를 선택할 때만 다시 처리한다.

## 이번 구현 검증과 남은 제한

- Jest 151개, 회귀 38개, 실제 FFmpeg 미디어 테스트 7개: 로컬 통과. lint 및 Vite renderer/main/preload 빌드 통과. FFmpeg 테스트는 이 환경에 설치된 FFmpeg 8과 기존 번들 FFprobe를 사용했다.
- 이전 사용자 실행에서 renderer 8개 통과. 이번 추가 큐 복구 renderer 2개와 packaged Electron 7개는 별도의 실행 검증이 필요하다. 이 에이전트 환경에서는 서버 포트와 브라우저 실행이 제한되고 Electron 배포 바이너리가 설치되지 않았다.
- GitHub Actions의 실제 첫 실행, Apple Silicon FFprobe 다운로드/패키징, 모든 플랫폼의 패키지 E2E 및 Draft 공개 동작은 원격 반영 후 검증해야 한다. 실제 Release는 생성하지 않았다.
- 기존 `npm run build:check`는 TypeScript project reference 및 기존 오류 때문에 실패한다. 현 단계의 gate에 넣지 않았고 Vite 실제 빌드는 검사한다. 타입 검사 오류 해결 후 필수 gate로 추가해야 한다.
- 대용량·장시간 테스트, 인코딩 단계 전체에서의 취소 및 일부 코덱/오디오 트랙이 없는 영상, OS 파일 관리자 실제 동작, 코드 서명/노타리제이션, Store 인증 및 업데이트 설치의 포괄적인 검증은 아직 없다. Store 파일 생성/검증은 실제 Microsoft Store 제출을 자동화하지 않는다.

## 간단한 영상 편집: 추가 검증

- 첫 PR CI에서 소스·미디어 테스트와 Mac/Windows 회귀 테스트는 통과했으나 Playwright 1.57이 Ubuntu 26.04에서 지원되지 않아 Chromium 설치에 실패했다. Linux core runner를 지원되는 `ubuntu-24.04`로 고정했다. Playwright를 업그레이드할 때 지원 OS도 함께 검토한다.

- 자르기: 64×64, 12fps, 3초, 빨강→초록→파랑의 원본 생성. GOP를 길게 설정해 중간 키프레임이 없는 구간을 1.25~2.75초로 자르고 1.5초 길이, 두 구간의 실제 RGB 색상, H.264/AAC 및 전체 디코딩을 검증한다.
- 무음 비디오(오디오 스트림 없음), 잘못된 범위, 누락/손상 파일, 같은 파일명으로 재실행, 원본 보존, 취소 시 임시 파일 정리를 검사한다.
- 실제 UI에서 원하는 구간을 선택하여 큐에 등록하고 결과 경로, 저장된 구간 및 히스토리를 확인한다. 합치기 순서는 버튼으로 변경하고 완성 영상에서 실제 프레임 색상 순서도 확인한다.
- 합성 fixture는 테스트 중 자동 생성되며, 음악이나 영상 다운로드 및 큰 테스트 파일의 Git 저장이 필요 없다.
- 일반 CI의 `native-smoke`는 DMG 생성과 서명 없이 후보 앱을 빌드한다. 필요 시 Mac 로컬에서도 `npm run prepare:media-binaries && npx vite build && npx electron-builder --mac --dir --$(node -p 'process.arch') --publish never` 이후 `npm run test:native`로 실행한다.
- 정확한 자르기를 위해 재인코딩한다. 출력은 원본 폴더에 MP4로 저장하며, 첫 영상 스트림과 첫 오디오 스트림(있는 경우)을 사용한다. 다중 오디오/자막 보존, 영상 미리보기, 대용량 및 모든 취소 타이밍 검증은 후속 과제다.

## 음악 플레이리스트 중심 UX 및 장시간 출력 검증

- 핵심 메뉴: 음악 영상 만들기(기본), 영상 반복, 영상 편집 도구(합치기/자르기), 설정. 음악은 순서대로 추가하고 재생 시간과 선택적 커버를 선택한다.
- 지정 시간 기능: 원본 길이(기존 경로), 1/3/10시간 또는 최대 12시간 사용자 지정. 최대 100곡을 순서대로 정규화한 FLAC 사이클을 만들고 반복한다. 정지 화면은 한 번 인코딩하고 스트림 복사하며, AAC 오디오는 전체 길이에 맞춰 인코딩한다. 음질 설정은 기존 AAC 출력 설정을 따른다. 마지막 곡은 중간에 끝날 수 있고 패딩은 곡 사이와 사이클 경계에도 적용된다. 챕터 텍스트는 최대 500개로 제한하며 지나치게 많으면 사이클 시작 단위로 묶는다.
- 테스트: 2초짜리 서로 다른 주파수의 합성 테스트 신호(음악 아님)를 섞어 9초 결과의 실제 디코딩 음원 순서를 확인. 반복 경계, 간격, 페이드, 실패/취소/파일명 충돌, 원본 보존, 10시간 타임스탬프 계산을 검사. Native UI는 10시간 프리셋 표시 및 9초 실제 결과 저장을 검증한다.
- 실제 10시간 전체 인코딩, 다양한 장시간 입력/디스크 부족, 멀티채널 오디오, 플랫폼 업로드 및 재생의 확인은 별도 soak/수동 테스트가 필요하다. 짧은 fixture를 통과했다고 실제 10시간 출력이 검증된 것으로 간주하지 않는다.
