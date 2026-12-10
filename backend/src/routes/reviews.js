const express = require('express');
const { pool } = require('../config/db');
const { requireLogin } = require('../middlewares/auth');
const { normalizeText, parsePositiveInt } = require('../utils/inputValidate');
const { isEnrolled } = require('../services/lessonAccess');

const router = express.Router();
const MAX_CONTENT_LENGTH = 2000;

function formatReview(row) {
    return {
        id: row.id,
        userId: row.user_id,
        userName: row.user_name,
        rating: row.rating,
        content: row.content,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

async function courseExists(courseId) {
    const [rows] = await pool.query('SELECT id FROM courses WHERE id = ?', [courseId]);
    return rows.length > 0;
}

// 평균 평점·수강평 수 (A의 목록 API, 강좌 상세와 같은 계산: 소수 1자리, 리뷰 없으면 null)
async function findReviewStats(courseId) {
    const [rows] = await pool.query(
        `SELECT ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
         FROM reviews
         WHERE course_id = ?`, [courseId]
    );
    return {
        avgRating: rows[0].avg_rating !== null ? Number(rows[0].avg_rating) : null,
        reviewCount: Number(rows[0].review_count),
    };
}

async function findReviewRows(whereSql, params) {
    const [rows] = await pool.query(
        `SELECT r.id, r.user_id, u.name AS user_name, r.rating, r.content, r.created_at, r.updated_at
         FROM reviews r
         INNER JOIN users u ON u.id = r.user_id
         WHERE ${whereSql}
         ORDER BY r.updated_at DESC, r.id DESC`, params
    );
    return rows;
}

// GET /api/courses/:courseId/reviews — 전체 공개, 최근 수정순
router.get('/courses/:courseId/reviews', async (req, res) => {
    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId || !(await courseExists(courseId))) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    const rows = await findReviewRows('r.course_id = ?', [courseId]);
    const stats = await findReviewStats(courseId);

    const user = req.session?.user || null;
    const myRow = user ? rows.find((row) => row.user_id === user.id) : null;

    return res.json({
        ...stats,
        reviews: rows.map(formatReview),
        myReview: myRow ? formatReview(myRow) : null,
    });
});

// PUT /api/courses/:courseId/reviews — 수강신청자 전용 Upsert
router.put('/courses/:courseId/reviews', requireLogin, async (req, res) => {
    const user = req.session.user;

    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId || !(await courseExists(courseId))) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    // 관리자는 수강신청을 할 수 없으므로 isEnrolled가 false -> 함께 403
    if (!(await isEnrolled(user.id, courseId))) {
        return res.status(403).json({ error: '수강신청한 강좌에만 수강평을 작성할 수 있습니다.' });
    }

    const body = req.body ?? {};
    const rating = parsePositiveInt(body.rating);
    if (!rating || rating > 5) {
        return res.status(400).json({ error: '별점은 1~5 사이의 정수입니다.' });
    }

    const content = normalizeText(body.content);
    if (!content) {
        return res.status(400).json({ error: '수강평 내용을 입력해 주세요.' });
    }
    if (content.length > MAX_CONTENT_LENGTH) {
        return res
            .status(400)
            .json({ error: `수강평은 ${MAX_CONTENT_LENGTH}자 이하입니다.` });
    }

    // UNIQUE(user_id, course_id) 기준 Upsert: 없으면 INSERT, 있으면 별점·내용만 갱신
    // affectedRows: 1 = 새로 작성, 2 = 수정, 0 = 같은 값으로 저장(변경 없음)
    const [result] = await pool.query(
        `INSERT INTO reviews (user_id, course_id, rating, content)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE rating = ?, content = ?`,
        [user.id, courseId, rating, content, rating, content]
    );

    const [myRow] = await findReviewRows('r.user_id = ? AND r.course_id = ?', [user.id, courseId]);
    const stats = await findReviewStats(courseId);

    const created = result.affectedRows === 1;
    return res.status(created ? 201 : 200).json({
        created,
        review: formatReview(myRow),
        ...stats,
    });
});

router.delete('/courses/:courseId/reviews', requireLogin, async (req, res) => {
    const user = req.session.user;

    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId || !(await courseExists(courseId))) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    // WHERE에 로그인한 사용자 id를 넣어 본인 수강평만 삭제 (다른 사람 수강평은 조건에 걸리지 않음)
    const [result] = await pool.query(
        'DELETE FROM reviews WHERE user_id = ? AND course_id = ?',
        [user.id, courseId]
    );
    if (result.affectedRows === 0) {
        return res.status(404).json({ error: '삭제할 수강평이 없습니다.' });
    }

    const stats = await findReviewStats(courseId);
    return res.json({ deleted: true, ...stats });
});

module.exports = router;