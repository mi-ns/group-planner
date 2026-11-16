# 그룹 플래너 — Vercel 배포용

현재 그룹 플래너를 일반 Next.js 프로젝트로 전환한 소스입니다. 모임 코드·닉네임·PIN 로그인, 부방장 시연 계정, 목표·기록·달력·분석·모임 참석, 프로필 선택/자르기, 사진·댓글·반응, PIN 변경·재설정과 로그아웃 기능을 포함합니다.

## 가장 먼저 할 일

1. 이 폴더를 압축 해제하고 GitHub의 새 저장소에 올립니다. `.env.local`, 데이터 백업, `node_modules`는 올리지 않습니다.
2. Turso에서 새 데이터베이스를 만들고 연결 URL과 인증 토큰을 발급합니다.
3. Vercel에서 GitHub 저장소를 Import합니다. Framework는 **Next.js**, Root Directory는 이 폴더입니다. Build Command는 `vercel.json`의 기본 설정(`node scripts/vercel-build.mjs`), Install Command는 `npm ci`, Node.js는 **22.x**로 설정합니다.
4. Vercel의 Storage에서 **Private Vercel Blob** 저장소를 만들고 프로젝트와 연결합니다. 공개 저장소를 선택하지 않습니다. 서버 사진 API가 로그인과 모임 권한을 확인한 뒤 이미지를 전달합니다.
5. 아래 환경변수를 Vercel의 Production 환경에 설정합니다. 설정 후 다시 배포해야 반영됩니다.
6. Vercel에서 Deploy합니다. Production 배포 빌드는 데이터베이스 마이그레이션을 자동 적용합니다. Preview 빌드는 자동 적용하지 않습니다.
7. 배포한 `https://….vercel.app` 주소를 시크릿 창에서 확인하고 제출합니다. 프로젝트의 Deployment Protection에 방문자 인증이 켜져 있다면 제출할 배포의 공개 접근 설정을 조정합니다. 앱 자체의 모임 로그인 화면은 그대로 표시됩니다.

## 환경변수

| 이름 | 값 |
| --- | --- |
| `TURSO_DATABASE_URL` | Turso 연결 URL (`libsql://…`) |
| `TURSO_AUTH_TOKEN` | 해당 데이터베이스 인증 토큰 |
| `BLOB_READ_WRITE_TOKEN` | 연결된 Private Blob 저장소의 서버 토큰 |
| `DEMO_ADMIN_PIN` | 민서 관리자 계정에 사용할 현재 PIN을 직접 입력. 숫자 4~12자리, 공용 PIN `2026`과 다른 값 |

관리자 PIN·토큰은 소스에 포함하지 않았습니다. 모든 변수는 서버 전용이며 `NEXT_PUBLIC_`를 붙이면 안 됩니다. Preview에는 별도 데이터베이스·Blob 저장소를 연결해야 테스트가 실제 기록을 바꾸지 않습니다.

## 데이터베이스 초기화 및 실행

Node.js 22.13 이상과 npm이 필요합니다.

```sh
npm ci
```

`.env.example`을 복사해 `.env.local`을 만들고 실제 값을 입력합니다.

```sh
npm run db:migrate
npm run dev
```

`http://localhost:3000`으로 접속합니다. 초기화 명령은 적용된 SQL과 체크섬을 기록하므로 같은 데이터베이스에 다시 실행해도 이미 적용한 변경을 반복하지 않습니다. 일반 `npm run build`는 데이터베이스를 변경하지 않습니다. Vercel Production 빌드는 `scripts/vercel-build.mjs`로 미적용 마이그레이션만 자동 적용합니다.

```sh
npm run typecheck
npm run build
npm start
```

로컬 DB만 시험할 경우 `TURSO_DATABASE_URL=file:local.db`로 설정할 수 있습니다. Vercel에서는 영속적인 원격 Turso 데이터베이스가 필수입니다. 사진 업로드를 시험하려면 로컬에도 Blob 토큰이 필요합니다.

## 시연 계정과 예시 기록

로그인 화면에서 **예시값 채우기**를 누르거나 다음 값을 입력합니다.

- 모임 코드: `DEMOABCD`
- 닉네임: `지우` (부방장)
- PIN: `2026`

새 데이터베이스에서 처음 연결할 때 5명과 2026년 8월 10일~10월 6일의 예시 목표·기록·모임·활동이 생성됩니다. 이후 사용자가 수정하거나 삭제한 예시를 매번 다시 채우지 않습니다. 민서 계정의 초기 PIN은 `DEMO_ADMIN_PIN`으로 설정됩니다. 계정에서 직접 PIN을 변경하면 그 변경이 유지되며 환경변수 수정만으로 다시 덮어쓰지 않습니다.

## 기존 사이트에서 입력한 실제 데이터 이전

**이 소스 압축파일에는 기존 Sites의 실시간 데이터베이스와 업로드 사진이 포함되어 있지 않습니다.** 새 환경에서는 위의 예시 기록이 생성됩니다. 기존 사이트에서 직접 추가·변경한 기록까지 이어 쓰려면 별도 데이터 백업이 필요합니다. 기존 Sites 주소는 이번 작업으로 변경되지 않습니다.

이 프로젝트에는 기존 SQLite 데이터를 Turso로 옮기는 가져오기 명령이 포함되어 있습니다. 기존 사이트의 데이터베이스에서 전체 SQLite 백업(`backup.db`)을 확보하고, 사진은 `photo_key`에 적힌 경로대로 별도 폴더에 보관합니다. 백업 확보 방법은 기존 호스팅의 데이터베이스 접근 권한에 따라 달라집니다. 소스만 GitHub에 올리는 것으로 실시간 데이터가 복사되지는 않습니다.

**예시 로그인 전에**, 새 데이터베이스에서 마이그레이션을 실행한 뒤 가져옵니다.

```sh
npm run db:migrate
npm run db:import -- /absolute/path/backup.db /absolute/path/photos
```

사진이 없다면 마지막 인자를 생략합니다. 데이터가 들어 있는 대상 DB에는 가져오지 않도록 차단했습니다. 다른 모임·회원·목표·휴지통 기록·PIN 해시는 유지하지만 기존 로그인 세션은 복사하지 않아 새 주소에서 다시 로그인해야 합니다. 백업과 사진은 공개 GitHub 저장소에 올리지 않습니다.

SQLite 파일 대신 JSON도 지원합니다. 형식은 `{ "tables": { "groups": [{...}], ... } }`이며 아래 모든 테이블을 배열로 넣어야 합니다(빈 테이블은 `[]`).

`groups`, `members`, `member_credentials`, `goals`, `shared_goals`, `shared_participants`, `checkins`, `shared_checkins`, `group_notices`, `posts`, `post_reactions`, `post_comments`, `activity_media`.

## 제출 전 확인

- 시크릿 창에서 Vercel 주소가 열리고 로그인 전용 화면이 나오는지 확인합니다.
- 지우 예시값으로 입장해 기존 예시 기록·모임 참석 스탬프가 보이는지 확인합니다.
- 기록 하나를 추가한 뒤 새로고침해 남는지 확인합니다.
- 사진 업로드 후 새로고침해 사진이 보이는지 확인합니다.
- 프로필에서 PIN 변경과 로그아웃이 같은 행에 있고 로그아웃 뒤 로그인 화면으로 돌아오는지 확인합니다.
- 같은 모임의 다른 브라우저에서도 기록이 공유되는지 확인합니다.

## 구성과 운영

### 주간·월간·연간 리포트

분석 탭의 **우리 모임 리포트 → 리포트 열기**에서 기간을 선택하고 생성합니다. 화면을 열거나 기간을 바꿔도 AI를 호출하지 않으며, 생성 버튼을 누를 때만 `/api/reports`를 요청합니다. 기본값은 지난주·지난달·지난해이며 완전히 끝난 기간만 선택할 수 있습니다. 한국 시간 기준 주간은 다음 월요일, 월간은 다음 달 1일, 연간은 다음 해 1일 0시부터 생성·열람할 수 있습니다. 서버에서도 기간 종료 여부를 먼저 검사하므로 이전 화면에서 요청하거나 캐시가 남아 있어도 진행 중인 기간의 리포트는 반환하지 않습니다.

Vercel 프로젝트의 서버 환경변수에 `OPENAI_API_KEY`를 설정하고 재배포하면 OpenAI Responses API 해설이 활성화됩니다. 기본 모델은 `gpt-5.4-mini`이고 `OPENAI_REPORT_MODEL`로 변경할 수 있습니다(Responses API, Structured Outputs, low reasoning 지원 모델). 키를 채팅·소스·`NEXT_PUBLIC_` 변수에 넣지 마세요. 설정이 없거나 호출에 실패하면 **기록 기반 해설**로 명시한 기본 리포트를 제공합니다. 이 기본 리포트는 AI 결과로 표시하지 않습니다.

생성 시 현재 모임원의 공개 목표·선택 활동 날짜를 서버에서 집계합니다. 비공개 목표, PIN, 사진, 원문 게시글은 AI 입력에 포함하지 않습니다. `store: false`로 요청하며 응답 형식·멤버·근거 ID를 검증합니다. 기간 안에 온전히 포함되어 종료된 목표 회차만 달성률에 넣으므로 기존 분석 탭의 진행 회차 포함 달성률과 다를 수 있습니다. 삭제된 목표와 탈퇴한 멤버는 제외하며, 과거 목표량 변경 이력은 없으므로 현재 목표량 기준입니다. 연간 리포트도 기록을 입력한 시점이 아닌 기록에 선택한 활동 날짜를 사용합니다.

AI 결과는 같은 기록·기간·모델이면 재사용합니다. 캐시는 공개 데이터가 바뀌면 무효화됩니다. DB에서 모임당 하루 8회, 사이트 전체 하루 100회로 신규 AI 요청을 제한하며 실패한 요청도 횟수에 포함합니다. 동시에 같은 리포트를 생성하는 요청은 중복 과금을 막습니다. 체험 방문자와 기록 3건 미만인 기간에는 기본 리포트를 제공합니다. 새 테이블은 `0019_group_reports.sql`로 기존 기록을 수정하지 않고 추가됩니다.

멤버별 해설은 서버가 계산한 수치 문단과 AI가 작성한 비판 문단을 합쳐 두 문단으로 제공합니다. 모임 통계·개인 수치·근거 ID는 AI가 수정할 수 없고, AI에는 검증된 문단과 비판 방향만 전달합니다. AI 비판은 120~220자의 3~4문장을 요청하며 숫자 재작성, 짧은 해설과 중복 제목을 검증합니다. 기본 해설도 기록 유형별로 여섯 가지 제목과 서로 다른 첫 문장·비판·제안을 조합합니다. 목표와 기록의 차이는 직설적으로 평가하되 성격·건강·실제 활동 여부를 추측하지 않습니다. 해설 버전이 바뀌면 이전에 저장된 리포트를 재사용하지 않습니다.

검증: `node --experimental-vm-modules scripts/test-reports.mjs` 및 기존 `scripts/test-loading-regression.mjs`.

일반 Next.js App Router + Turso(SQLite/libSQL) + Private Vercel Blob을 사용합니다. 기존 Cloudflare 런타임 전용 의존성은 제거했습니다. SQL 마이그레이션은 `drizzle/`, 데이터베이스·사진 저장 연결은 `lib/runtime.ts`에 있습니다. 프로필 업로드 이미지는 크기 제한이 있는 데이터 URL로 DB에 저장되고, 활동 사진은 비공개 Blob에 저장됩니다.

Vercel·Turso·Blob의 사용량 한도와 요금은 각 계정에서 확인하세요. 원본 동물 이미지 파일은 기존 프로젝트의 `public/` 자산을 그대로 포함했습니다.

공식 문서: [Vercel Next.js](https://vercel.com/docs/frameworks/full-stack/nextjs), [Vercel Blob](https://vercel.com/docs/vercel-blob), [Turso](https://docs.turso.tech/).

