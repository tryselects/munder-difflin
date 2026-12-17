# Shorts Studio 오피스 시안

저장소의 Node 22 환경에서 `npm ci` 후 아래 명령으로 실행한다.

```sh
node prototypes/office/build.cjs
open prototypes/office/dist/index.html
```

결과물은 오프라인에서 열 수 있는 HTML 한 파일이다. 앱의 Electron 진입점이나 프로필에 연결하지 않는다. React와 react-icons, esbuild는 저장소의 package-lock.json에 고정된 버전을 사용한다.

| 키 | 기본 화면 | 살펴볼 동작 |
|---|---|---|
| 1 | 클래식 | 오른쪽 패널 확대, 하단 직원 선택 |
| 2 | 채널 | 제작실 대화, 직원별 메시지, 질문 응답 |
| 3 | 칸반 | 카드 이동, 작업 추가, 목록 전환 |
| 4 | 팀 모니터 | 팀원별 상태와 모델 확인, 운영 도구 탐색 |
| 5 | 타임라인 | 시간대별 작업 막대 선택, 담당자 확인 |

숫자 키 또는 좌우 화살표로 전환한다. ⌘ K 또는 Ctrl K로 메뉴와 팀원을 검색하고 Esc로 닫는다. 하단 메뉴의 ‘화면만 보기’를 누르면 시안 전환 바가 숨겨진다. 다시 표시하려면 Esc를 누른다.

각 시안은 같은 샘플 상태를 공유한다. 작업, 답변, 메모, 스킬, 채팅은 메모리에서만 바뀌고 새로고침하면 초기화된다. 새 팀원은 목록에만 추가된다. 사용량, 도구 실행, 메시지 자동 전달 및 편집 진행 상황은 예시다. 실제 계정, 에이전트, 렌더러에 연결하지 않으며 첨부 파일은 이름만 표시한다.

맵은 기존 Shorts Studio의 5인 팀을 Electron에서 캡처한 정지 화면이다. 캐릭터 자리를 누르면 해당 직원 패널이 열린다. [LimeZu](https://limezu.itch.io/)의 Modern Interiors 픽셀 아트를 사용한다. [원본 자산 표기](../../src/renderer/src/assets/ATTRIBUTION.md)를 참고한다.
