const express = require('express');
const { pool } = require('../config/db');
const { requireLogin, requireAdmin } = require('../middlewares/auth');
const { createUploader, safeUnlink, toStoredPath, resolveSafePath } = require('../middlewares/upload');
const { normalizeText, parsePositiveInt } = require('../utils/inputValidate');
const { isEnrolled } = require('../services/lessonAccess');
const { removeUnreferencedFiles } = require('../services/lessonFiles');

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

async function findCourseRow(courseId) {
    const [rows] = await pool.query(
        `SELECT id, title, instructor_name, description, thumbnail_url, created_at
         FROM courses
         WHERE id = ?`, [courseId]
    );
    return rows[0] || null;
}

// 썸네일 파일 삭제 (다른 강좌가 같은 파일을 쓰고 있으면 남김)
async function removeThumbnailIfUnused(relPath) {
    if (!relPath)
        return;
    const [rows] = await pool.query('SELECT COUNT(*) AS cnt FROM courses WHERE thumbnail_url = ?', [relPath]);
    if (Number(rows[0].cnt) > 0)
        return;
    try {
        await safeUnlink(resolveSafePath(relPath));
    } catch (err) {
        console.warn(`[courses] 썸네일 삭제 실패: ${relPath} (${err.message})`);
    }
}

//PUT /api/admin/courses/:courseId — multipart (title, instructorName, description, thumbnail?, removeThumbnail?)
//썸네일: 새 파일 첨부 → 교체 / removeThumbnail=true → 제거 / 둘 다 없으면 유지
//순서: 새 썸네일 저장(multer) → DB 갱신 → 기존 썸네일 삭제 (중간에 실패해도 기존 파일 유지)
router.put('/admin/courses/:courseId', requireAdmin, thumbnailUpload.single('thumbnail'), async (req, res) => {
    const rejectWith = async (status, error) => {
        if (req.file)
            await safeUnlink(req.file.path);
        return res.status(status).json({ error });
    };

    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId)
        return rejectWith(400, '올바르지 않은 강좌 번호입니다.');

    const body = req.body ?? {};
    const input = {
        title: normalizeText(body.title),
        instructorName: normalizeText(body.instructorName),
        description: normalizeText(body.description),
    };

    const validationError = validateCourseInput(input);
    if (validationError)
        return rejectWith(400, validationError);

    const course = await findCourseRow(courseId);
    if (!course)
        return rejectWith(404, '강좌를 찾을 수 없습니다.');

    const oldThumbnail = course.thumbnail_url;
    let newThumbnail = oldThumbnail;
    if (req.file)
        newThumbnail = toStoredPath(req.file.path);
    else if (body.removeThumbnail === 'true')
        newThumbnail = null;

    await pool.query(
        `UPDATE courses
         SET title = ?, instructor_name = ?, description = ?, thumbnail_url = ?
         WHERE id = ?`,
        [input.title, input.instructorName, input.description, newThumbnail, courseId]
    );

    if (oldThumbnail && oldThumbnail !== newThumbnail)
        await removeThumbnailIfUnused(oldThumbnail);

    return res.json({
        course: formatCourse({
            ...course,
            title: input.title,
            instructor_name: input.instructorName,
            description: input.description,
            thumbnail_url: newThumbnail,
        }),
    });
});

//DELETE /api/admin/courses/:courseId
//순서: 세션 파일·썸네일 경로 조회 → DB 삭제(섹션·세션·수강신청·수강평·진도·질문 CASCADE) → 디스크 파일 삭제
router.delete('/admin/courses/:courseId', requireAdmin, async (req, res) => {
    const courseId = parsePositiveInt(req.params.courseId);
    if (!courseId)
        return res.status(400).json({ error: '올바르지 않은 강좌 번호입니다.' });

    const course = await findCourseRow(courseId);
    if (!course)
        return res.status(404).json({ error: '강좌를 찾을 수 없습니다.' });

    const [lessonRows] = await pool.query(
        `SELECT l.file_url
         FROM lessons l
         JOIN sections s ON s.id = l.section_id
         WHERE s.course_id = ?`, [courseId]
    );

    await pool.query('DELETE FROM courses WHERE id = ?', [courseId]);

    await removeUnreferencedFiles(lessonRows.map((row) => row.file_url));
    await removeThumbnailIfUnused(course.thumbnail_url);

    return res.json({
        deletedCourseId: courseId,
        deletedLessonCount: lessonRows.length,
    });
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