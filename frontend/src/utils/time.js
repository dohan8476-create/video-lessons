// [C] 시청 페이지·Q&A에서 쓰는 시간 표시/파싱 도우미

function pad2(n) {
  return String(n).padStart(2, '0');
}

// 초 → "mm:ss" (1시간 이상이면 "h:mm:ss")
export function formatTime(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

// 질문 본문 안의 [03:12] / [1:02:03] 형태 영상 시점
const TIMESTAMP_PATTERN = /\[(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)\]/g;

// 본문을 텍스트 조각과 시점 조각으로 나눔: [{ type: 'text', value } | { type: 'time', label, seconds }]
export function splitTimestamps(text) {
  const parts = [];
  let lastIndex = 0;
  for (const match of String(text ?? '').matchAll(TIMESTAMP_PATTERN)) {
    const [raw, h, m, s] = match;
    if (match.index > lastIndex) parts.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    const seconds = Number(h || 0) * 3600 + Number(m) * 60 + Number(s);
    parts.push({ type: 'time', label: raw.slice(1, -1), seconds });
    lastIndex = match.index + raw.length;
  }
  if (lastIndex < String(text ?? '').length) parts.push({ type: 'text', value: text.slice(lastIndex) });
  return parts;
}

// ISO 문자열 → "2026.12.02 14:05"
export function formatDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
