const path = require('path');
const express = require('express');

const { pool } = require('../config/db');
const { requireLogin, requireAdmin } = require('../middlewares/auth');
const {
    createUploader,
    safeUnlink,
    toStoredPath,
    resolveSafePath,
} = require('../middlewares/upload');
const { normalizeText, parsePositiveInt } = require('../utils/inputValidate');
const { removeUnreferencedFiles } = require('../services/lessonFiles');
const { getAccessibleLesson } = require('../services/lessonAccess');

const router = express.Router();

const MAX_SORT_ORDER = 10000;

// 세션 타입별 허용 확장자 (업로드 확장자와 type 값이 서로 맞는지 검사할 때 사용)
const TYPE_EXT = {
    VIDEO: '.mp4',
    MATERIAL: '.zip',
};

// 세션 업로드: 확장자로 저장 폴더 결정 (.mp4 -> videos, .zip -> materials)
const lessonUpload = createUploader({
    dir: (file, ext) => (ext === '.mp4' ? 'videos' : 'materials'),
    exts: ['.mp4', '.zip'],
});

// 자료 교체: 압축파일만 허용
const materialUpload = createUploader({
    dir: 'materials',
    exts: ['.zip'],
});

function formatLesson(row) {
    return {
        id: row.id,
        sectionId: row.section_id,
        title: row.title,
        type: row.type,
        originalFilename: row.original_filename,
        sortOrder: row.sort_order,
    };
}

async function findLessonRow(lessonId) {
    const [rows] = await pool.query(
        `SELECT id, section_id, title, type, file_url, original_filename, sort_order
         FROM lessons
         WHERE id = ?`, [lessonId]
    );
    return rows[0] || null;
}

router.post(
    '/admin/sections/:sectionId/lessons',
    requireAdmin,
    lessonUpload.single('file'),
    async (req, res) => {
        const rejectWith = async (status, error) => {
            if (req.file) await safeUnlink(req.file.path);
            return res.status(status).json({ error });
        };

        const sectionId = parsePositiveInt(req.params.sectionId);
        if (!sectionId) return rejectWith(400, '올바르지 않은 섹션 번호입니다.');

        if (!req.file) return rejectWith(400, '업로드할 파일을 첨부해 주세요.');

        const body = req.body ?? {};
        const title = normalizeText(body.title);
        const type = normalizeText(body.type).toUpperCase();

        if (!title)
            return rejectWith(400, '세션 제목을 입력해 주세요.');
        if (title.length > 200)
            return rejectWith(400, '세션 제목은 200자 이하입니다.');
        if (!Object.prototype.hasOwnProperty.call(TYPE_EXT, type)) {
            return rejectWith(400, '세션 유형은 VIDEO 또는 MATERIAL만 가능합니다.');
        }

        const uploadedExt = path.extname(req.file.originalname).toLowerCase();
        if (uploadedExt !== TYPE_EXT[type]) {
            return rejectWith(400, type === 'VIDEO' ?
                    '동영상 세션은 .mp4 파일만 업로드할 수 있습니다.' : '자료 세션은 .zip 압축파일만 업로드할 수 있습니다.');
        }

        const hasSortOrder = body.sortOrder !== undefined && body.sortOrder !== null && body.sortOrder !== '';
        let sortOrder = null;

        if (hasSortOrder) {
            sortOrder = parsePositiveInt(body.sortOrder);
            if (!sortOrder || sortOrder > MAX_SORT_ORDER)
                return rejectWith(400, `정렬 순서는 1~${MAX_SORT_ORDER} 사이의 정수입니다.`);
        }

        const [sectionRows] = await pool.query('SELECT id FROM sections WHERE id = ?', [sectionId]);

        if (sectionRows.length === 0)
            return rejectWith(404, '섹션을 찾을 수 없습니다.');

        if (sortOrder === null) {
            const [maxRows] = await pool.query(
                'SELECT COALESCE(MAX(sort_order), 0) + 1 AS nextOrder FROM lessons WHERE section_id = ?',
                [sectionId]
            );
            sortOrder = Number(maxRows[0].nextOrder);
        }

        const fileUrl = toStoredPath(req.file.path);
        const originalFilename = req.file.decodedOriginalName;

        // INSERT 실패 시 업로드된 파일은 errorHandler가 자동 삭제
        const [result] = await pool.query(
            `INSERT INTO lessons (section_id, title, type, file_url, original_filename, sort_order)
             VALUES (?, ?, ?, ?, ?, ?)`, [sectionId, title, type, fileUrl, originalFilename, sortOrder]
        );

        return res.status(201).json({
            lesson: formatLesson({
                id: result.insertId,
                section_id: sectionId,
                title,
                type,
                original_filename: originalFilename,
                sort_order: sortOrder,
            }),
        });
    }
);

// PUT /api/admin/lessons/:lessonId/material — multipart (file, title?)
// 순서: 신규 파일 저장(multer) -> DB 갱신 -> 기존 파일 삭제 (중간에 실패해도 기존 파일 유지)
router.put(
    '/admin/lessons/:lessonId/material',
    requireAdmin,
    materialUpload.single('file'),
    async (req, res) => {
        const rejectWith = async (status, error) => {
            if (req.file) await safeUnlink(req.file.path);
                return res.status(status).json({ error });
        };

        const lessonId = parsePositiveInt(req.params.lessonId);
        if (!lessonId)
            return rejectWith(400, '올바르지 않은 세션 번호입니다.');

        if (!req.file)
            return rejectWith(400, '교체할 zip파일을 첨부해 주세요.');

        const body = req.body ?? {};
        const newTitle = normalizeText(body.title);

        if (newTitle.length > 200)
            return rejectWith(400, '세션 제목은 200자 이하입니다.');

        const lesson = await findLessonRow(lessonId);

        if (!lesson)
            return rejectWith(404, '세션을 찾을 수 없습니다.');
        if (lesson.type !== 'MATERIAL') {
            return rejectWith(400, '자료 세션만 파일을 교체할 수 있습니다.');
        }

        const title = newTitle || lesson.title;
        const fileUrl = toStoredPath(req.file.path);
        const originalFilename = req.file.decodedOriginalName;

        // UPDATE 실패 시 새 파일은 errorHandler가 삭제하고, 기존 파일은 그대로 남음
        await pool.query(
            'UPDATE lessons SET title = ?, file_url = ?, original_filename = ? WHERE id = ?',
            [title, fileUrl, originalFilename, lessonId]
        );

        await removeUnreferencedFiles([lesson.file_url]);

        return res.json({
            lesson: formatLesson({
                ...lesson,
                title,
                original_filename: originalFilename,
            }),
        });
    }
);

// PATCH /api/admin/lessons/:lessonId — JSON { title }  세션 제목 변경 (동영상·자료 공통, 파일은 그대로)
router.patch('/admin/lessons/:lessonId', requireAdmin, async (req, res) => {
    const lessonId = parsePositiveInt(req.params.lessonId);
    if (!lessonId) {
        return res.status(400).json({ error: '올바르지 않은 세션 번호입니다.' });
    }

    const title = normalizeText(req.body?.title);
    if (!title) {
        return res.status(400).json({ error: '세션 제목을 입력해 주세요.' });
    }
    if (title.length > 200) {
        return res.status(400).json({ error: '세션 제목은 200자 이하입니다.' });
    }

    const lesson = await findLessonRow(lessonId);
    if (!lesson) {
        return res.status(404).json({ error: '세션을 찾을 수 없습니다.' });
    }

    await pool.query('UPDATE lessons SET title = ? WHERE id = ?', [title, lessonId]);

    return res.json({ lesson: formatLesson({ ...lesson, title }) });
});

// DELETE /api/admin/lessons/:lessonId — 순서: 파일 경로 조회 -> DB 삭제 -> 디스크 파일 삭제
router.delete('/admin/lessons/:lessonId', requireAdmin, async (req, res) => {
    const lessonId = parsePositiveInt(req.params.lessonId);
    if (!lessonId) {
        return res.status(400).json({ error: '올바르지 않은 세션 번호입니다.' });
    }

    const lesson = await findLessonRow(lessonId);
    if (!lesson) {
        return res.status(404).json({ error: '세션을 찾을 수 없습니다.' });
    }

    // lessons 삭제 시 watch_progress, questions도 FK ON DELETE CASCADE로 함께 삭제
    await pool.query('DELETE FROM lessons WHERE id = ?', [lessonId]);

    await removeUnreferencedFiles([lesson.file_url]);

    return res.json({ deletedLessonId: lessonId });
});

// GET /api/lessons/:lessonId/download — 수강신청자/관리자, MATERIAL 전용, 원본 파일명으로 다운로드
// 없는 세션 404 / 미수강 403 판정은 C의 getAccessibleLesson 공용 사용
router.get('/lessons/:lessonId/download', requireLogin, async (req, res) => {
    const lesson = await getAccessibleLesson(req.params.lessonId, req.session.user);
    if (lesson.type !== 'MATERIAL') {
        return res.status(400).json({ error: '자료 세션만 다운로드할 수 있습니다.' });
    }

    const [rows] = await pool.query('SELECT original_filename FROM lessons WHERE id = ?', [lesson.id]);
    const originalFilename = rows[0]?.original_filename || 'material.zip';
    const filePath = resolveSafePath(lesson.fileUrl);

    return res.download(filePath, originalFilename, (err) => {
        if (!err || res.headersSent)
            return;
        if (err.code === 'ENOENT') {
            res.status(404).json({ error: '자료 파일을 찾을 수 없습니다. 관리자에게 문의해 주세요.' });
            return;
        }
        console.error('[download]', err);
        res.status(500).json({ error: '파일 전송 중 오류가 발생했습니다.' });
    });
});


module.exports = router;