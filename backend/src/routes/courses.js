const express = require('express');
const { pool } = require('../config/db');
const { requireAdmin } = require('../middlewares/auth');
const { createUploader, safeUnlink, toStoredPath } = require('../middlewares/upload');
const { normalizeText } = require('../utils/inputValidate');

const router = express.Router();
const thumbnailUpload = createUploader({
    dir: 'thumbnails',
    exts: ['.png', '.jpg', '.jpeg', '.webp'],
    maxMB: 10,
});

function validateCourseInput({ title, instructorName, description }) {
    if (!title)
        return '강좌 제목을 입력해 주세요.';

    if (title.length > 200)
        return '강좌 제목은 최대 200자입니다.';

    if (!instructorName)
        return '강의자명을 입력해 주세요.';

    if (instructorName.length > 100)
        return '강의자명은 최대 100자입니다.';

    if (!description)
        return '강좌 소개를 입력해 주세요.';

    if (description.length > 5000)
        return '강좌 소개는 최대 5000자입니다.';
    return null;
}

function formatCourse(row) {
    return {
        id: row.id,
        title: row.title,
        instructorName: row.instructor_name,
        description: row.description,
        thumbnailUrl: row.thumbnail_url ? `/media/${row.thumbnail_url}` : null,
        createdAt: row.created_at,
    };
}

//POST /api/admin/courses
//썸네일은 선택, INSERT 실패 시 업로드된 썸네일은 errorHandler가 자동 삭제
router.post('/admin/courses', requireAdmin, thumbnailUpload.single('thumbnail'), async (req, res) => {
    const body = req.body ?? {};
    const input = {
        title: normalizeText(body.title),
        instructorName: normalizeText(body.instructorName),
        description: normalizeText(body.description),
    };

    const validationError = validateCourseInput(input);
    if (validationError) {
        if (req.file)
            await safeUnlink(req.file.path);
        return res.status(400).json({ error: validationError });
    }

    const thumbnailPath = req.file ? toStoredPath(req.file.path) : null;

    const [result] = await pool.query(
        `INSERT INTO courses (title, instructor_name, description, thumbnail_url, created_by) 
        VALUES (?, ?, ?, ?, ?)`,

        [input.title, input.instructorName, input.description, thumbnailPath, req.session.user.id]
    );

    const [rows] = await pool.query(
        `SELECT id, title, instructor_name, description, thumbnail_url, created_at 
        FROM courses 
        WHERE id = ?`,

        [result.insertId]
    );

    return res.status(201).json({ course: formatCourse(rows[0]) });
});

module.exports = router;