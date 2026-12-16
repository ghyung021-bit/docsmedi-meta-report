# 메타 협력광고 리포트

메타 협력광고(네이버 스마트스토어) 성과를 매일 자동 수집해 비밀번호로 잠근 대시보드로 보여줍니다.
수집한 데이터는 암호화된 `data/report.enc` 하나로만 저장됩니다.

## 설정
1. Settings › Secrets and variables › Actions › **Secrets**
   - `META_ACCESS_TOKEN` : 메타 시스템 사용자 토큰 (`ads_read`)
   - `REPORT_PASSWORD` : 리포트를 여는 비밀번호 (12자 이상)
2. Settings › Actions › General › Workflow permissions › **Read and write permissions**
3. Settings › Pages › Deploy from a branch › `main` / `(root)`
4. Actions › **메타 데이터 업데이트** › Run workflow (첫 실행은 자동으로 최근 180일)

이후 매일 오전 6시 23분(한국 시간)에 최근 30일을 다시 받아 갱신합니다. GitHub 사정으로 늦어질 수 있습니다.

## 알아둘 점
- 토큰과 비밀번호는 Secret에만 넣고 파일·이슈·커밋 메시지에 적지 마세요.
- 저장소와 실행 기록은 공개입니다. 업체명(`config.js`)과 코드는 보이지만 성과 데이터는 비밀번호 없이는 볼 수 없습니다.
- 비밀번호를 바꾸려면 `REPORT_PASSWORD`를 수정하고 업데이트를 한 번 실행하세요. 최근 180일을 새로 받습니다.
  예전 비밀번호를 아는 사람은 GitHub 기록에 남은 예전 데이터를 열 수 있으니, 유출이 걱정되면 저장소를 새로 만드세요.
- 구매·매출은 네이버가 공유한 카탈로그 세그먼트 기준입니다 (`catalog_segment_actions`, `catalog_segment_value`).

## 비밀번호 없이 열기
`REPORT_PASSWORD`를 `PUBLIC`으로 바꾸고 업데이트를 실행하면 주소를 아는 누구나 볼 수 있습니다.
다시 잠그려면 12자 이상의 비밀번호로 바꾸고 업데이트를 실행하세요. 공개했던 기간의 데이터는 GitHub 기록에 남습니다.

## 설정 바꾸기
`config.js`에서 제품명 규칙, 행사 키워드, 주 시작 요일, 소재 기준값을 바꿀 수 있습니다.
