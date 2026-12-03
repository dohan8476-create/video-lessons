const express = require('express');
const { pool } = require('../config/db');

const router = express.Router();

const SEARCH_COLUMN_MAP = {
  title: 'c.title',
  instructor: 'c.instructor_name',
};

const SORT_CLAUSE_MAP = {
  latest: 'c.created_at DESC, c.id DESC',
  rating: '(r.avg_rating IS NULL) ASC, r.avg_rating DESC, c.created_at DESC, c.id DESC',
};

// GET /api/courses — 검색·정렬(화이트리스트) + 서브쿼리 분리 집계 + 페이지네이션
router.get('/courses', async (req, res) => {
  const rawPage = Number(req.query.page);
  const rawLimit = Number(req.query.limit);

  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 8;
  const offset = (page - 1) * limit;

  const searchType = Object.prototype.hasOwnProperty.call(
    SEARCH_COLUMN_MAP,
    req.query.searchType
  )
    ? req.query.searchType
    : 'title';

  const sort = Object.prototype.hasOwnProperty.call(SORT_CLAUSE_MAP, req.query.sort)
    ? req.query.sort
    : 'latest';

  const keyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim() : '';

  const whereConditions = [];
  const filterParams = [];

  if (keyword) {
    whereConditions.push(`${SEARCH_COLUMN_MAP[searchType]} LIKE ?`);
    filterParams.push(`%${keyword}%`);
  }

  const whereClause =
    whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';
  const orderBy = SORT_CLAUSE_MAP[sort];

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS totalCount
     FROM courses c
     ${whereClause}`,
    filterParams
  );

  const totalCount = Number(countRows[0]?.totalCount || 0);
  const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / limit);

  const [rows] = await pool.query(
    `SELECT
       c.id,
       c.title,
       c.instructor_name AS instructorName,
       c.thumbnail_url AS thumbnailUrl,
       r.avg_rating AS avgRating,
       COALESCE(r.review_count, 0) AS reviewCount,
       COALESCE(e.student_count, 0) AS studentCount,
       c.created_at AS createdAt
     FROM courses c
     LEFT JOIN (
       SELECT
         course_id,
         ROUND(AVG(rating), 1) AS avg_rating,
         COUNT(*) AS review_count
       FROM reviews
       GROUP BY course_id
     ) r ON r.course_id = c.id
     LEFT JOIN (
       SELECT
         course_id,
         COUNT(*) AS student_count
       FROM enrollments
       GROUP BY course_id
     ) e ON e.course_id = c.id
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...filterParams, limit, offset]
  );

  const items = rows.map((row) => ({
    id: row.id,
    title: row.title,
    instructorName: row.instructorName,
    thumbnailUrl: row.thumbnailUrl ? `/media/${row.thumbnailUrl}` : null,
    avgRating: row.avgRating !== null && row.avgRating !== undefined ? Number(row.avgRating) : null,
    reviewCount: Number(row.reviewCount),
    studentCount: Number(row.studentCount),
    createdAt: row.createdAt,
  }));

  return res.json({
    items,
    totalCount,
    totalPages,
    currentPage: page,
  });
});

module.exports = router;