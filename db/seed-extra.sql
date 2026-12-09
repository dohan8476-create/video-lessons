SET NAMES utf8mb4;

INSERT IGNORE INTO users (login_id, password_hash, name, role) VALUES
('student2', '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', '김철수', 'STUDENT'),
('student3', '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', '이영희', 'STUDENT');

SET @admin_id = (SELECT id FROM users WHERE login_id = 'admin' LIMIT 1);

INSERT INTO courses (title, description, instructor_name, thumbnail_url, created_by) VALUES
('실전 Docker & Nginx 배포 완전 정복', '로컬 환경부터 리버스 프록시, 컨테이너 운영까지 한 번에 익힙니다.', '김교수', NULL, @admin_id),
('React 19 상태관리와 성능 최적화', 'Context API, 커스텀 훅, 렌더링 최적화 실무 패턴을 다룹니다.', '이강사', NULL, @admin_id),
('MySQL 8.0 인덱스와 쿼리 튜닝', '실행 계획 분석부터 서브쿼리 최적화까지 다룹니다.', '김교수', NULL, @admin_id),
('Node.js Express 보안 아키텍처', '세션 인증, RBAC, 파일 업로드 보안 처리를 실습합니다.', '박멘토', NULL, @admin_id),
('CS 기초: 운영체제와 네트워크 핵심', '프로세스, 스케줄링, TCP/IP 동작 원리를 정리합니다.', '최교수', NULL, @admin_id),
('신규 오픈 예정: TypeScript 실무 입문', '아직 리뷰가 없는 최신 강좌(평점 NULL 정렬 테스트용).', '이강사', NULL, @admin_id);

INSERT IGNORE INTO enrollments (user_id, course_id)
SELECT u.id, c.id
FROM users u
JOIN courses c ON c.title IN (
  '실전 Docker & Nginx 배포 완전 정복',
  'React 19 상태관리와 성능 최적화',
  'MySQL 8.0 인덱스와 쿼리 튜닝'
)
WHERE u.login_id IN ('student', 'student2', 'student3');

INSERT IGNORE INTO enrollments (user_id, course_id)
SELECT u.id, c.id
FROM users u
JOIN courses c ON c.title = 'Node.js Express 보안 아키텍처'
WHERE u.login_id = 'student';

INSERT IGNORE INTO reviews (course_id, user_id, rating, content)
SELECT c.id, u.id, 5, 'Docker랑 Nginx 연결 개념이 확실히 잡혔습니다.'
FROM courses c JOIN users u ON u.login_id = 'student'
WHERE c.title = '실전 Docker & Nginx 배포 완전 정복';

INSERT IGNORE INTO reviews (course_id, user_id, rating, content)
SELECT c.id, u.id, 5, '실습 위주라 따라 하기 좋네요.'
FROM courses c JOIN users u ON u.login_id = 'student2'
WHERE c.title = '실전 Docker & Nginx 배포 완전 정복';

INSERT IGNORE INTO reviews (course_id, user_id, rating, content)
SELECT c.id, u.id, 5, '리액트 구조 잡는 데 큰 도움이 됐습니다.'
FROM courses c JOIN users u ON u.login_id = 'student'
WHERE c.title = 'React 19 상태관리와 성능 최적화';

INSERT IGNORE INTO reviews (course_id, user_id, rating, content)
SELECT c.id, u.id, 4, '설명이 깔끔하지만 예제가 조금 더 많으면 좋겠어요.'
FROM courses c JOIN users u ON u.login_id = 'student2'
WHERE c.title = 'React 19 상태관리와 성능 최적화';

INSERT IGNORE INTO reviews (course_id, user_id, rating, content)
SELECT c.id, u.id, 3, '기초가 없으면 살짝 어렵게 느껴질 수 있습니다.'
FROM courses c JOIN users u ON u.login_id = 'student3'
WHERE c.title = 'MySQL 8.0 인덱스와 쿼리 튜닝';

UPDATE popups SET is_active = FALSE WHERE is_active = TRUE;

INSERT INTO popups (title, image_url, is_active) VALUES
('지난달 서버 점검 안내 (비활성)', 'popups/sample-popup.png', FALSE),
('신규 강의 오픈 기념 이벤트', 'popups/sample-popup.png', TRUE);
