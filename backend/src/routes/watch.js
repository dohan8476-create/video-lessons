const express = require('express');
const { pool } = require('../config/db');
const { requireLogin } = require('../middlewares/auth');
const { getAccessibleLesson } = require('../services/lessonAccess');

const router = express.Router();

// 같은 강좌에서 현재 세션 다음에 오는 동영상 세션 ID (없으면 null)
// 순서: 섹션 sort_order → 섹션 id → 세션 sort_order → 세션 id (커리큘럼 표시 순서와 동일)
// 자료(MATERIAL) 세션은 강의보기 화면에서 재생할 수 없으므로 건너뜀
async function findNextVideoLessonId(lessonId) {
  const [rows] = await pool.query(
    `SELECT nl.id
     FROM lessons cur
     INNER JOIN sections cs ON cs.id = cur.section_id
     INNER JOIN sections ns ON ns.course_id = cs.course_id
     INNER JOIN lessons nl ON nl.section_id = ns.id
     WHERE cur.id = ?
       AND nl.type = 'VIDEO'
       AND (ns.sort_order, ns.id, nl.sort_order, nl.id) > (cs.sort_order, cs.id, cur.sort_order, cur.id)
     ORDER BY ns.sort_order, ns.id, nl.sort_order, nl.id
     LIMIT 1`,
    [lessonId]
  );
  return rows[0] ? rows[0].id : null;
}

// GET /api/lessons/:lessonId/watch — 재생 정보 + 이전 시청 위치 (수강신청자/관리자, VIDEO 전용)
// nextLessonId: 명세서 5.3 응답에 추가한 필드 ('다음 강의' 버튼용, 마지막 동영상이면 null)
// 미수강(403)·자료 세션(400) 오류에는 courseId를 함께 보내 화면에서 강좌 페이지로 안내 (강좌 상세는 전체 공개라 노출해도 무방)
router.get('/lessons/:lessonId/watch', requireLogin, async (req, res) => {
  const user = req.session.user;
  let lesson;
  try {
    lesson = await getAccessibleLesson(req.params.lessonId, user);
  } catch (err) {
    if (err.status === 403 && err.courseId) {
      return res.status(403).json({ error: err.message, courseId: err.courseId });
    }
    throw err;
  }
  if (lesson.type !== 'VIDEO') {
    return res.status(400).json({ error: '동영상 세션이 아닙니다.', courseId: lesson.courseId });
  }

  const [rows] = await pool.query(
    'SELECT last_position_sec, is_completed FROM watch_progress WHERE user_id = ? AND lesson_id = ? LIMIT 1',
    [user.id, lesson.id]
  );
  const progress = rows[0];
  const nextLessonId = await findNextVideoLessonId(lesson.id);

  return res.json({
    lesson: {
      id: lesson.id,
      title: lesson.title,
      videoUrl: `/media/${lesson.fileUrl}`,
      courseId: lesson.courseId,
    },
    lastPositionSec: progress ? progress.last_position_sec : 0,
    isCompleted: !!progress?.is_completed,
    nextLessonId,
  });
});

module.exports = router;
