/**
 * AI 실행 계약 (2차 기능. 1차에서는 정의만 쓴다).
 *
 * 루틴·화면은 AiRequest 를 만들어 server 의 AiService 에 넘기고,
 * AiService 가 브랜드 Claude Console 인증(API 키)으로 Claude API 를 직접 부른다.
 */
export type AiTask =
  | 'inquiry.structure'
  | 'estimate.draft'
  | 'briefing.summary'
  | 'customer.reply-draft'
  | 'chat'
  | 'design.plan'
  | 'sns.caption'
  | 'sns.reply-draft'
  /** 콘솔 AI 비서 (질문 · 사용법 · 등록 제안) */
  | 'assistant'
  /** 요청 체크: 카톡 · 문자 캡처에서 손님 질문 · 요청 뽑기 */
  | 'consult.ask'
  /** 상담 기록 요약: 공정별 이야기 · 정할 것 */
  | 'consult.summary'
  /** 지출 등록: 영수증 · 세금계산서 사진 · PDF 읽기 */
  | 'spend.receipt'
  /** 발주 창고: 견적서 · 발주서 사진 · PDF 에서 품목 읽기 */
  | 'warehouse.read';

export interface AiRequest {
  task: AiTask;
  /** 시스템 지시. 회사 말투 등 */
  instructions?: string;
  /** 입력 본문(문의 원문, 집계 숫자 등). 구조화 데이터는 JSON 문자열로 넣는다 */
  input: string;
  /** 출력 상한(토큰) */
  maxOutputTokens?: number;
  /** 사용량 기록용 */
  refType?: string;
  refId?: string;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  /** 캐시에 새로 쓴 입력 토큰 */
  cacheWriteTokens?: number;
  /** 이 호출의 달러 비용 (구독 Claude Code 는 'API 였다면' 금액) */
  costUsd?: number;
}

export interface AiResult {
  text: string;
  model?: string;
  usage?: AiUsage;
  /** cli: 구독 Claude Code · api: API 키 */
  via?: 'cli' | 'api';
}
