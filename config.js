/* 리포트 설정 — 이 파일만 고쳐도 이름 규칙·기준값을 바꿀 수 있습니다. */
window.REPORT_CONFIG = {
  title: "닥스메디 메타 협력광고 리포트",
  brand: "닥스메디",

  // 제품명: 캠페인명(from: "campaign") 또는 광고세트명(from: "adset")을 sep로 나눈 index번째 칸
  //   index -1 = 마지막 칸.  예) "협력광고_전환_제품A" → "제품A"
  product: { from: "campaign", sep: "_", index: -1, fallback: "기타" },

  // 행사명: 캠페인명에 아래 단어가 들어 있으면 그 행사로 묶고, 없으면 fallback
  event: {
    keywords: ["블랙프라이데이", "BF", "크리스마스", "연말", "신년", "설날", "타임딜", "라이브", "브랜드데이"],
    alias: { BF: "블랙프라이데이" },
    fallback: "상시",
  },

  weekStart: 1,           // 주간 성과 시작 요일: 1=월요일 … 5=금요일, 0=일요일
  defaultRange: "last7",  // 처음 열 때 기간: yesterday, last7, last30, lastweek, thismonth, lastmonth, all

  creative: {
    minSpendForRoasTop: 10000,  // ROAS TOP5 후보: 광고비 1만 원 이상
    minImpForCtrTop: 1000,      // CTR TOP5 후보: 노출 1,000회 이상
    fatigueDrop: 0.25,          // 최근 7일 CTR이 직전 7일보다 25% 이상 떨어지면 피로도 표시
  },
};
