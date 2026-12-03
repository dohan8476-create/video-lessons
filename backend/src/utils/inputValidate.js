// 요청 값 검증 헬퍼

// 문자열이면 앞뒤 공백 제거, 아니면 빈 문자열 리턴
function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
}

//양의 정수 문자열 숫자로 변환, 그 외 null 리턴
function parsePositiveInt(value) {
    if (typeof value === 'number') {
        return Number.isInteger(value) && value > 0 ? value : null;
    }
    if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
        return null;
    }
    const num = Number(value.trim());
    return Number.isSafeInteger(num) && num > 0 ? num : null;
}

module.exports = { normalizeText: normalizeText, parsePositiveInt };