const express = require('express');
const { pool } = require('../config/db');
const { requireLogin, requireAdmin } = require('../middlewares/auth');
const { createUploader, safeUnlink, toStoredPath } = require('../middlewares/upload');
const { normalizeText, parsePositiveInt } = require('../utils/inputValidate');
const { isEnrolled } = require('../services/lessonAccess');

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

// 강좌 기본 정보 + 평균 평점,수강평 수,수강생 수
async function findCourseWithStats(courseId) {
    const [rows] = await pool.query(
        `SELECT c.id, c.title, c.instructor_name, c.description, c.thumbnail_url, c.created_at,
                (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.course_id = c.id) AS avg_rating,
                (SELECT COUNT(*) FROM reviews r WHERE r.course_id = c.id) AS review_count,
                (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS student_count
         FROM courses c
         WHERE c.id = ?`, [courseId]
    );
    return rows[0] || null;
}

// 섹션별 커리큘럼 + (로그인 사용자의) 세션별 완료 여부
async function findCurriculum(courseId, userId) {
    const [rows] = await pool.query(
        `SELECT s.id AS section_id, s.title AS section_title, s.sort_order AS section_order,
                l.id AS lesson_id, l.title AS lesson_title, l.type, l.original_filename,
                l.sort_order AS lesson_order, wp.is_completed
         FROM sections s
         LEFT JOIN lessons l ON l.section_id = s.id
         LEFT JOIN watch_progress wp ON wp.lesson_id = l.id AND wp.user_id = ?
         WHERE s.course_id = ?
         ORDER BY s.sort_order, s.id, l.sort_order, l.id`,
        [userId, courseId]
    );

    // 행을 섹션 단위 정리
    const sections = [];
    const sectionById = new Map();
    for (const row of rows) {
        let section = sectionById.get(row.section_id);
        if (!section) {
            section = {
                id: row.section_id,
                title: row.section_title,
                sortOrder: row.section_order,
                lessons: [],
            };
            sectionById.set(row.section_id, section);
            sections.push(section);
        }
        if (row.lesson_id !== null) {
            section.lessons.push({
                id: row.lesson_id,
                title: row.lesson_title,
                type: row.type,
                originalFilename: row.original_filename,
                sortOrder: row.lesson_order,
                isCompleted: row.type === 'VIDEO' && Boolean(row.is_completed),
            });
        }
    }
    return sections;
}

// GET /api/courses/:courseId — 전체 공개 (비로그인 시 isEnrolled=false, 진도 0)
router.get('/courses/:courseId', async (req, res) => {
    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    const course = await findCourseWithStats(courseId);
    if (!course) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    const user = req.session?.user || null;
    const sections = await findCurriculum(courseId, user ? user.id : null);
    const enrolled = user ? await isEnrolled(user.id, courseId) : false;

    // 진도율은 동영상 세션만 기준
    const videoLessons = sections.flatMap((section) =>
        section.lessons.filter((lesson) => lesson.type === 'VIDEO')
    );
    const totalVideoCount = videoLessons.length;
    const completedCount = videoLessons.filter((lesson) => lesson.isCompleted).length;
    const progressRate =
        totalVideoCount > 0 ? Math.round((completedCount / totalVideoCount) * 100) : 0;

    return res.json({
        ...formatCourse(course),
        avgRating: course.avg_rating !== null ? Number(course.avg_rating) : null,
        reviewCount: Number(course.review_count),
        studentCount: Number(course.student_count),
        isEnrolled: enrolled,
        completedCount,
        totalVideoCount,
        progressRate,
        sections,
    });
});

// POST /api/courses/:courseId/enroll — 수강자 전용, 이미 수강 중이면 200
router.post('/courses/:courseId/enroll', requireLogin, async (req, res) => {
    const user = req.session.user;
    if (user.role === 'ADMIN') {
        return res.status(403).json({ error: '관리자 계정은 수강신청할 수 없습니다.' });
    }

    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    const [courseRows] = await pool.query('SELECT id FROM courses WHERE id = ?', [courseId]);
    if (courseRows.length === 0) {
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });
    }

    const [result] = await pool.query(
        'INSERT IGNORE INTO enrollments (user_id, course_id) VALUES (?, ?)', [user.id, courseId]
    );

    const [countRows] = await pool.query(
        'SELECT COUNT(*) AS student_count FROM enrollments WHERE course_id = ?', [courseId]
    );

    const alreadyEnrolled = result.affectedRows === 0;
    return res.status(alreadyEnrolled ? 200 : 201).json({
        courseId,
        isEnrolled: true,
        alreadyEnrolled,
        studentCount: Number(countRows[0].student_count),
    });
});

module.exports = router;