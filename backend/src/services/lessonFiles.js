const { pool } = require('../config/db');
const { resolveSafePath, safeUnlink } = require('../middlewares/upload');

//어떤 lessons 행도 참조하지 않는지 확인 후 디스크에서 삭제
async function removeUnreferencedFiles(filePaths) {
    const uniquePaths = [...new Set(filePaths.filter(Boolean))];

    if (uniquePaths.length === 0)
        return;

    const [rows] = await pool.query(
        'SELECT DISTINCT file_url FROM lessons WHERE file_url IN (?)',
        [uniquePaths]
    );
    const stillReferenced = new Set(rows.map((row) => row.file_url));

    for (const relPath of uniquePaths) {
        if (stillReferenced.has(relPath))
            continue;
        try {
            await safeUnlink(resolveSafePath(relPath));
        } catch (err) {
            console.warn(`[lessonFiles] 파일 삭제 실패: ${relPath} (${err.message})`);
        }
    }
}

module.exports = { removeUnreferencedFiles };