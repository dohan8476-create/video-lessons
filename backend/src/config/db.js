const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'lms_user',
  password: process.env.DB_PASSWORD || 'lmspass1234',
  database: process.env.DB_NAME || 'lms_db',
  charset: 'utf8mb4',
  decimalNumbers: true,
  allowPublicKeyRetrieval: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

async function waitForDb(retries = 15, delayMs = 2000) {
  for (let i = 1; i <= retries; i += 1) {
    try {
      const conn = await pool.getConnection();
      conn.release();
      return;
    } catch (err) {
      if (i === retries) throw err;
      console.log(`[DB] 연결 대기 중... (${i}/${retries})`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

module.exports = { pool, waitForDb };