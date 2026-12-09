const { pool } = require('../config/db');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// URL 파라미터를 양의 정수 ID로 변환 (아니면 null)
// Number()는 '1e2'(100), '0x10'(16), ' 2 '(2)도 숫자로 받아들이므로 숫자 문자열만 허용
function parseId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,15}$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

// 세션(lesson) 조회 + 접근 권한 검증: 없는 세션 404, 미수강자 403 (관리자는 통과)
// 반환: { id, title, type, fileUrl, courseId }
async function getAccessibleLesson(lessonIdParam, user) {
  const lessonId = parseId(lessonIdParam);
  if (!lessonId) {
    throw httpError(404, '존재하지 않는 세션입니다.');
  }

  const [rows] = await pool.query(
    `SELECT l.id, l.title, l.type, l.file_url, s.course_id
     FROM lessons l
     INNER JOIN sections s ON s.id = l.section_id
     WHERE l.id = ?
     LIMIT 1`,
    [lessonId]
  );
  const row = rows[0];
  if (!row) {
    throw httpError(404, '존재하지 않는 세션입니다.');
  }

  if (user.role !== 'ADMIN' && !(await isEnrolled(user.id, row.course_id))) {
    const err = httpError(403, '수강신청 후 이용할 수 있습니다.');
    // 강의보기 화면이 '강좌 페이지에서 수강신청하기'로 안내할 수 있게 강좌 ID를 함께 전달 (watch.js에서 사용)
    err.courseId = row.course_id;
    throw err;
  }

  return {
    id: row.id,
    title: row.title,
    type: row.type,
    fileUrl: row.file_url,
    courseId: row.course_id,
  };
}

async function isEnrolled(userId, courseId) {
  const [rows] = await pool.query(
    'SELECT 1 FROM enrollments WHERE user_id = ? AND course_id = ? LIMIT 1',
    [userId, courseId]
  );
  return rows.length > 0;
}

function assertVideo(lesson) {
  if (lesson.type !== 'VIDEO') {
    throw httpError(400, '동영상 세션이 아닙니다.');
  }
}

module.exports = { httpError, parseId, getAccessibleLesson, isEnrolled, assertVideo };
