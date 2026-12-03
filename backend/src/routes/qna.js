const express = require('express');
const { pool } = require('../config/db');
const { requireLogin, requireAdmin } = require('../middlewares/auth');
const { getAccessibleLesson, parseId } = require('../services/lessonAccess');

const router = express.Router();

const MAX_TITLE = 200;
const MAX_TEXT = 5000;

// isMine: 명세서 5.3 응답에 추가한 필드 ('내 질문' 표시용). 작성자 ID 자체는 응답에 노출하지 않음
function toQuestion(row, currentUserId) {
  return {
    id: row.id,
    userName: row.user_name,
    title: row.title,
    content: row.content,
    createdAt: row.created_at,
    answerContent: row.answer_content,
    answeredAt: row.answered_at,
    isMine: Number(row.user_id) === Number(currentUserId),
  };
}

const SELECT_QUESTION = `
  SELECT q.id, q.user_id, u.name AS user_name, q.title, q.content, q.created_at, q.answer_content, q.answered_at
  FROM questions q
  INNER JOIN users u ON u.id = q.user_id`;

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// GET /api/lessons/:lessonId/questions — 질문 목록 (수강신청자/관리자), 최신순
router.get('/lessons/:lessonId/questions', requireLogin, async (req, res) => {
  const lesson = await getAccessibleLesson(req.params.lessonId, req.session.user);

  const [rows] = await pool.query(
    `${SELECT_QUESTION}
     WHERE q.lesson_id = ?
     ORDER BY q.created_at DESC, q.id DESC`,
    [lesson.id]
  );

  const userId = req.session.user.id;
  return res.json({ questions: rows.map((row) => toQuestion(row, userId)) });
});

// POST /api/lessons/:lessonId/questions — 질문 작성 (수강신청한 수강자만, 관리자는 답변만 가능)
// 권한(403)·세션 존재(404)를 먼저 확인한 뒤 본문을 검증
router.post('/lessons/:lessonId/questions', requireLogin, async (req, res) => {
  const user = req.session.user;
  if (user.role === 'ADMIN') {
    return res.status(403).json({ error: '관리자는 질문을 작성할 수 없습니다. 답변만 등록할 수 있습니다.' });
  }

  const lesson = await getAccessibleLesson(req.params.lessonId, user);

  const { title, content } = req.body ?? {};
  const cleanTitle = cleanText(title);
  const cleanContent = cleanText(content);
  if (!cleanTitle || !cleanContent) {
    return res.status(400).json({ error: '질문 제목과 내용을 모두 입력해 주세요.' });
  }
  if (cleanTitle.length > MAX_TITLE) {
    return res.status(400).json({ error: `질문 제목은 ${MAX_TITLE}자 이하로 입력해 주세요.` });
  }
  if (cleanContent.length > MAX_TEXT) {
    return res.status(400).json({ error: `질문 내용은 ${MAX_TEXT}자 이하로 입력해 주세요.` });
  }

  const [result] = await pool.query(
    'INSERT INTO questions (lesson_id, user_id, title, content) VALUES (?, ?, ?, ?)',
    [lesson.id, user.id, cleanTitle, cleanContent]
  );
  const [rows] = await pool.query(`${SELECT_QUESTION} WHERE q.id = ?`, [result.insertId]);

  return res.status(201).json({ question: toQuestion(rows[0], user.id) });
});

// PUT /api/admin/questions/:questionId/answer — 관리자 단일 답변 등록/수정 (대댓글 없음)
router.put('/admin/questions/:questionId/answer', requireAdmin, async (req, res) => {
  const questionId = parseId(req.params.questionId);
  if (!questionId) {
    return res.status(404).json({ error: '존재하지 않는 질문입니다.' });
  }

  const { answerContent } = req.body ?? {};
  const cleanAnswer = cleanText(answerContent);
  if (!cleanAnswer) {
    return res.status(400).json({ error: '답변 내용을 입력해 주세요.' });
  }
  if (cleanAnswer.length > MAX_TEXT) {
    return res.status(400).json({ error: `답변은 ${MAX_TEXT}자 이하로 입력해 주세요.` });
  }

  const [result] = await pool.query(
    'UPDATE questions SET answer_content = ?, answered_by = ?, answered_at = NOW() WHERE id = ?',
    [cleanAnswer, req.session.user.id, questionId]
  );
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: '존재하지 않는 질문입니다.' });
  }

  const [rows] = await pool.query(`${SELECT_QUESTION} WHERE q.id = ?`, [questionId]);
  return res.json({ question: toQuestion(rows[0], req.session.user.id) });
});

module.exports = router;
