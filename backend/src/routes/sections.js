const express = require('express');
const { pool } = require('../config/db');
const { requireAdmin } = require('../middlewares/auth');
const { normalizeText, parsePositiveInt } = require('../utils/inputValidate');
const { removeUnreferencedFiles } = require('../services/lessonFiles');

const router = express.Router();

const MAX_SORT_ORDER = 10000;

function formatSection(row) {
    return {
        id: row.id,
        courseId: row.course_id,
        title: row.title,
        sortOrder: row.sort_order,
    };
}

//POST /api/admin/courses/:courseId/sections
router.post('/admin/courses/:courseId/sections', requireAdmin, async (req, res) => {
    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId) {
        return res.status(400).json({ error: '올바르지 않은 강좌 번호입니다.' });
    }

    const body = req.body ?? {};
    const title = normalizeText(body.title);
    if (!title) {
        return res.status(400).json({ error: '섹션 제목을 입력해 주세요.' });
    }
    if (title.length > 200) {
        return res.status(400).json({ error: '섹션 제목은 200자 이하입니다.' });
    }

    const hasSortOrder =
        body.sortOrder !== undefined && body.sortOrder !== null && body.sortOrder !== '';
    let sortOrder = null;
    if (hasSortOrder) {
        sortOrder = parsePositiveInt(body.sortOrder);
        if (!sortOrder || sortOrder > MAX_SORT_ORDER) {
            return res
                .status(400)
                .json({ error: `정렬 순서는 1~${MAX_SORT_ORDER} 사이의 정수입니다.` });
        }
    }

    const [courseRows] = await pool.query('SELECT id FROM courses WHERE id = ?', [courseId]);
    if (courseRows.length === 0) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    // 맨 뒤 순서 = 현재 마지막 순서 + 1
    const [maxRows] = await pool.query(
        'SELECT COALESCE(MAX(sort_order), 0) + 1 AS nextOrder FROM sections WHERE course_id = ?',
        [courseId]
    );
    const nextOrder = Number(maxRows[0].nextOrder);

    if (sortOrder === null || sortOrder >= nextOrder) {
        // 생략했거나 마지막보다 뒤 값 → 맨 뒤에 붙임
        sortOrder = nextOrder;
    } else {
        // 중간에 끼워 넣기: 그 위치부터 뒤에 있는 섹션들을 한 칸씩 뒤로 밀기
        await pool.query(
            'UPDATE sections SET sort_order = sort_order + 1 WHERE course_id = ? AND sort_order >= ?',
            [courseId, sortOrder]
        );
    }

    const [result] = await pool.query(
        'INSERT INTO sections (course_id, title, sort_order) VALUES (?, ?, ?)',
        [courseId, title, sortOrder]
    );

    return res.status(201).json({
        section: formatSection({
            id: result.insertId,
            course_id: courseId,
            title,
            sort_order: sortOrder,
        }),
    });
});

//PATCH /api/admin/sections/:sectionId — JSON { title }  섹션 제목 변경
router.patch('/admin/sections/:sectionId', requireAdmin, async (req, res) => {
    const sectionId = parsePositiveInt(req.params.sectionId);
    if (!sectionId) {
        return res.status(400).json({ error: '올바르지 않은 섹션 번호입니다.' });
    }

    const title = normalizeText(req.body?.title);
    if (!title) {
        return res.status(400).json({ error: '섹션 제목을 입력해 주세요.' });
    }
    if (title.length > 200) {
        return res.status(400).json({ error: '섹션 제목은 200자 이하입니다.' });
    }

    const [rows] = await pool.query(
        'SELECT id, course_id, title, sort_order FROM sections WHERE id = ?',
        [sectionId]
    );
    if (rows.length === 0) {
        return res.status(404).json({ error: '섹션을 찾을 수 없습니다.' });
    }

    await pool.query('UPDATE sections SET title = ? WHERE id = ?', [title, sectionId]);

    return res.json({ section: formatSection({ ...rows[0], title }) });
});


//DELETE /api/admin/sections/:sectionId
//하위 세션 파일 경로 조회 -> DB 삭제(CASCADE) -> 디스크 파일 삭제
router.delete('/admin/sections/:sectionId', requireAdmin, async (req, res) => {
    const sectionId = parsePositiveInt(req.params.sectionId);
    if (!sectionId) {
        return res.status(400).json({ error: '올바르지 않은 섹션 번호입니다.' });
    }

    const [sectionRows] = await pool.query('SELECT id FROM sections WHERE id = ?', [sectionId]);
    if (sectionRows.length === 0) {
        return res.status(404).json({ error: '섹션을 찾을 수 없습니다.' });
    }

    const [lessonRows] = await pool.query(
        'SELECT file_url FROM lessons WHERE section_id = ?',
        [sectionId]
    );

    await pool.query('DELETE FROM sections WHERE id = ?', [sectionId]);

    await removeUnreferencedFiles(lessonRows.map((row) => row.file_url));

    return res.json({
        deletedSectionId: sectionId,
        deletedLessonCount: lessonRows.length,
    });
});

module.exports = router;