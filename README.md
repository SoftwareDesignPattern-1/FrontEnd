# bulgumtong · FrontEnd

스터디 출결 관리 시스템 **bulgumtong**의 프론트엔드입니다.  
백엔드(Javalin, `localhost:8080`)와 연동하여 동작합니다.

---

## 실행 방법

빌드 과정 없이 정적 파일로 동작합니다. HTTP 서버를 통해 열어야 백엔드 API 호출이 정상 작동합니다.

**VS Code Live Server (권장)**
```
index.html 우클릭 → Open with Live Server
```

**Node.js**
```bash
npx serve .
# → http://localhost:3000
```

**Python**
```bash
python -m http.server 3000
# → http://localhost:3000
```

> `file://`로 직접 열면 브라우저 CORS 정책으로 API 호출이 차단됩니다.

---

## 파일 구조

```
FrontEnd/
├── index.html   # 마크업 — 탭, 카드, 세션 시작 모달
├── style.css    # 스타일
├── app.js       # API 호출 및 UI 로직
└── docs/
    └── api-spec.md  # API 명세서
```

---

## 주요 기능

### 역할별 UI

| 역할 | 표시 항목 |
|------|-----------|
| 미선택 | 멤버 목록, 출결 조회, 출결 체크 게이트 |
| 일반 멤버 (MEMBER) | 위와 동일 (LEADER 전용 요소 완전 숨김) |
| 스터디장 (LEADER) | 멤버 추가, 출석 세션 관리, 변경 이력 탭, 벌금 리포트 탭 추가 |

MEMBER로 전환 시 LEADER 전용 탭·카드가 DOM에서 완전히 제거됩니다.

### 출석 세션 (FR-02, FR-05)

LEADER가 **출석 세션 시작** 버튼을 눌러 아래 규칙을 입력합니다.

| 설정값 | 설명 |
|--------|------|
| 출석 인정 시간 (분) | 세션 시작 후 N분 이내 체크인 → 출석 |
| 지각 인정 시간 (분) | 출석 시간 초과 ~ M분 이내 → 지각 |
| 지각 페널티 (원) | 지각 1회당 차감 금액 |
| 결석 페널티 (원) | 결석 1회당 차감 금액 |

세션이 활성화되어야 출결 체크 폼이 표시됩니다. 세션 카드에는 현재 페이즈(출석 가능 / 지각 처리 중 / 결석 처리 중)와 다음 전환까지 남은 시간이 30초마다 갱신됩니다.

### 출결 체크 (NFR-02)

- **MEMBER**: 상태 선택 없이 체크인 → 세션 경과 시간으로 자동 판정
- **LEADER**: 상태 수동 설정 드롭다운 추가 제공 (수동 오버라이드)

### 벌금 리포트

API 응답 텍스트를 파싱하여 GUI로 렌더링합니다.

- 요약 카드: 총 벌금 합계 / 벌금 발생 멤버 수 / 클린 멤버 수
- 상세 테이블: 결석·지각 횟수 배지, 벌금 금액 컬러 표시, 벌금 높은 순 정렬

---

## 백엔드 연동

기존 API 외에 아래 엔드포인트 추가 구현이 필요합니다.

```
POST /api/sessions
  ?requesterId=m-001
  &attendanceCutoffMin=5
  &lateCutoffMin=30
  &latePenalty=3000
  &absentPenalty=5000

응답 (201):
{
  "sessionId": "...",
  "startTime": "2026-05-22T14:00:00"
}
```

기존 API 명세는 `docs/api-spec.md`를 참고하세요.
