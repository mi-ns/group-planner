export const healthMetrics = [
  { id:'steps', title:'걸음수', unit:'보', state:'available', badge:'사용 가능', description:'선택한 기기의 오늘 누적 걸음수', goalRule:'매일 · 보 단위 개인 목표 또는 참여 중인 공동 목표', trigger:'단축어 실행 → 기기 선택 → 오늘 누적값 갱신' },
  { id:'workout', title:'운동 완료', unit:'회', state:'available', badge:'별도 자동화 필요', description:'운동 종료를 하루 최대 1회 기록', goalRule:'회 단위 개인 목표', trigger:'운동 종료 자동화에서 workout 입력을 전달할 때 기록' },
  { id:'distance', title:'걷기·달리기 거리', unit:'km', state:'planned', badge:'준비 예정', description:'걷기와 달리기로 이동한 거리', goalRule:'거리 단위 목표 연결 예정', trigger:'현재 단축어와 서버에서는 거리 전송을 지원하지 않습니다.' },
  { id:'duration', title:'운동 시간', unit:'분', state:'planned', badge:'준비 예정', description:'실제 운동에 사용한 시간', goalRule:'시간 단위 목표 연결 예정', trigger:'현재 단축어와 서버에서는 운동 시간 전송을 지원하지 않습니다.' },
  { id:'energy', title:'활동 칼로리', unit:'kcal', state:'planned', badge:'준비 예정', description:'활동으로 소모한 에너지', goalRule:'활동 칼로리 목표 연결 예정', trigger:'현재 단축어와 서버에서는 활동 칼로리 전송을 지원하지 않습니다.' },
  { id:'cycling', title:'자전거 거리', unit:'km', state:'planned', badge:'준비 예정', description:'자전거 운동으로 이동한 거리', goalRule:'자전거 거리 목표 연결 예정', trigger:'현재 단축어와 서버에서는 자전거 거리 전송을 지원하지 않습니다.' },
] as const;
export type HealthMetricId = typeof healthMetrics[number]['id'];
