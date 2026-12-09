const express = require('express');
const { pool } = require('../config/db');
const { requireLogin } = require('../middlewares/auth');
const { getAccessibleLesson, assertVideo } = require('../services/lessonAccess');

const router = express.Router();

// 재생 위치 상한: 24시간 (업로드 한도 490MB 영상은 이보다 훨씬 짧으므로, 이를 넘는 값은 잘못된 요청)
const MAX_POSITION_SEC = 24 * 60 * 60;

// 시청 위치(초) 및 완료 여부 Upsert (수강신청자/관리자, VIDEO 전용)
// - 권한(404/403)·세션 타입(400)을 먼저 확인한 뒤 본문을 검증
// - positionSec는 0 ~ 86400(24시간) 사이의 JSON 숫자만 허용 (Number(null)·Number('')는 0이 되어 저장된 위치를 덮어쓰므로 차단)
// - isCompleted는 생략될 수 있으므로 먼저 1/0으로 변환 (NULL이 GREATEST에 들어가면 완료 기록이 지워짐)
// - 완료는 한 번 true가 되면 유지 (다시 시청해도 진도율이 내려가지 않음)
async function saveProgress(req, res) {
  const user = req.session.user;
  const lesson = await getAccessibleLesson(req.params.lessonId, user);
  assertVideo(lesson);

  const { positionSec, isCompleted } = req.body ?? {};
  if (
    typeof positionSec !== 'number' ||
    !Number.isFinite(positionSec) ||
    positionSec < 0 ||
    positionSec > MAX_POSITION_SEC
  ) {
    return res.status(400).json({ error: '재생 위치(positionSec)가 올바르지 않습니다.' });
  }
  const positionInt = Math.floor(positionSec);
  const completed = isCompleted === true ? 1 : 0;

  await pool.query(
    `INSERT INTO watch_progress (user_id, lesson_id, last_position_sec, is_completed)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       last_position_sec = ?,
       is_completed = GREATEST(is_completed, ?)`,
    [user.id, lesson.id, positionInt, completed, positionInt, completed]
  );

  const [rows] = await pool.query(
    'SELECT last_position_sec, is_completed FROM watch_progress WHERE user_id = ? AND lesson_id = ? LIMIT 1',
    [user.id, lesson.id]
  );

  return res.json({
    lastPositionSec: rows[0].last_position_sec,
    isCompleted: !!rows[0].is_completed,
  });
}

// PUT /api/progress/:lessonId — 5초 주기·pause·ended·cleanup·keepalive fetch 저장
router.put('/progress/:lessonId', requireLogin, saveProgress);
// POST /api/progress/:lessonId — navigator.sendBeacon(POST 전용) 호환
router.post('/progress/:lessonId', requireLogin, saveProgress);

module.exports = router;
