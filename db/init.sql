SET NAMES utf8mb4;

-- 1. 사용자 (회원가입은 항상 STUDENT 고정, ADMIN은 Seed 전용)
CREATE TABLE users (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    login_id VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    name VARCHAR(50) NOT NULL,
    role ENUM('ADMIN', 'STUDENT') NOT NULL DEFAULT 'STUDENT',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. 강좌
CREATE TABLE courses (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    instructor_name VARCHAR(100) NOT NULL,
    description TEXT NOT NULL,
    thumbnail_url VARCHAR(255) NULL,
    created_by BIGINT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_courses_created_by FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. 섹션 (주차)
CREATE TABLE sections (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    course_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    sort_order INT NOT NULL DEFAULT 1,
    CONSTRAINT fk_sections_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. 세션 (동영상 / 압축자료)
CREATE TABLE lessons (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    section_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    type ENUM('VIDEO', 'MATERIAL') NOT NULL,
    file_url VARCHAR(255) NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    sort_order INT NOT NULL DEFAULT 1,
    INDEX idx_lessons_file_url (file_url),
    CONSTRAINT fk_lessons_section FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. 수강신청
CREATE TABLE enrollments (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    enrolled_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_enrollments_user_course (user_id, course_id),
    CONSTRAINT fk_enrollments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_enrollments_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. 수강평 (1~5점, 시청 시간 무관 작성·수정 가능)
CREATE TABLE reviews (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    course_id BIGINT NOT NULL,
    rating TINYINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    content TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_reviews_user_course (user_id, course_id),
    CONSTRAINT fk_reviews_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_reviews_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. 시청 진도 (is_completed NOT NULL 고정으로 GREATEST NULL 버그 차단)
CREATE TABLE watch_progress (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    lesson_id BIGINT NOT NULL,
    last_position_sec INT NOT NULL DEFAULT 0,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_watch_progress_user_lesson (user_id, lesson_id),
    CONSTRAINT fk_watch_progress_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_watch_progress_lesson FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Q&A (단일 관리자 답변 컬럼으로 대댓글 원천 차단)
CREATE TABLE questions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    lesson_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    answer_content TEXT NULL,
    answered_by BIGINT NULL,
    answered_at DATETIME NULL,
    CONSTRAINT fk_questions_lesson FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
    CONSTRAINT fk_questions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_questions_answered_by FOREIGN KEY (answered_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. 메인 팝업 (트랜잭션으로 활성 1개 유지)
CREATE TABLE popups (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    image_url VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- Seed 데이터 (비밀번호 '1234'의 bcryptjs 해시값으로 교체 후 실행)
-- =====================================================================
INSERT INTO users (login_id, password_hash, name, role) VALUES
('admin',   '$2b$10$iVN.GBndElxtJaK7UxmYuetwhHR4l/5bz.dlx/nvRhI/yqY2AMufu', '관리자',   'ADMIN'),
('student', '$2b$10$iVN.GBndElxtJaK7UxmYuetwhHR4l/5bz.dlx/nvRhI/yqY2AMufu', '홍길동',   'STUDENT');

-- 페이지네이션(페이지당 8개 -> 2페이지 확인) 및 검색·정렬 검증용 샘플 강좌 9건
INSERT INTO courses (title, instructor_name, description, thumbnail_url, created_by, created_at) VALUES
('웹프로그래밍 실전: React + Express + Docker', '김교수', 'React, Express, MySQL, Nginx를 Docker로 구축하는 풀스택 웹 강의입니다.', NULL, 1, '2026-11-01 10:00:00'),
('컴퓨터 네트워크 핵심 정리', '이교수', 'TCP/IP, HTTP, 라우팅과 혼잡 제어를 실습 중심으로 다룹니다.', NULL, 1, '2026-11-02 10:00:00'),
('자료구조와 알고리즘 마스터', '박교수', '트리, 그래프, 동적 프로그래밍 핵심 유형을 정리합니다.', NULL, 1, '2026-11-03 10:00:00'),
('운영체제 원리와 스케줄링', '최교수', '프로세스, 가상 메모리, 페이지 교체와 디스크 스케줄링을 학습합니다.', NULL, 1, '2026-11-04 10:00:00'),
('MySQL 8 데이터베이스 설계와 튜닝', '정교수', '정규화, 인덱스, 트랜잭션 격리 수준을 실무 예제로 익힙니다.', NULL, 1, '2026-11-05 10:00:00'),
('모던 C++ 객체지향 프로그래밍', '강교수', '상속, 다형성, 스마트 포인터와 메모리 관리를 다룹니다.', NULL, 1, '2026-11-06 10:00:00'),
('리눅스 시스템과 Nginx 리버스 프록시', '조교수', '리눅스 셸, 프로세스, Nginx 스트리밍 및 SSL 구성을 실습합니다.', NULL, 1, '2026-11-07 10:00:00'),
('웹 보안 기초: 세션과 인젝션 방어', '윤교수', 'SQLi, XSS, CSRF, Path Traversal 대응 전략을 학습합니다.', NULL, 1, '2026-11-08 10:00:00'),
('Git & Docker 협업 워크플로우', '김교수', '브랜치 전략과 Docker Compose 기반 팀 개발 환경을 구축합니다.', NULL, 1, '2026-11-09 10:00:00');

-- 1번 강좌 샘플 섹션 및 세션 (storage/videos/sample.mp4, storage/materials/sample.zip 배치 필요)
INSERT INTO sections (course_id, title, sort_order) VALUES
(1, '1주차. 프로젝트 환경 구축 및 아키텍처', 1),
(1, '2주차. REST API와 동영상 스트리밍', 2);

INSERT INTO lessons (section_id, title, type, file_url, original_filename, sort_order) VALUES
(1, '1강. Docker 3-컨테이너 구조 이해하기', 'VIDEO',    'videos/sample.mp4',    '1강_도커구조.mp4',   1),
(1, '1주차 실습 코드 및 강의자료',         'MATERIAL', 'materials/sample.zip', '1주차_실습자료.zip', 2),
(2, '2강. Nginx Range 스트리밍 원리',      'VIDEO',    'videos/sample.mp4',    '2강_스트리밍.mp4',   1);

-- student 계정 1번 강좌 수강신청 + 평점순(동점 최신순 및 NULL 후순위) 검증용 리뷰 Seed
INSERT INTO enrollments (user_id, course_id) VALUES
(2, 1),
(2, 2),
(2, 5);

INSERT INTO reviews (user_id, course_id, rating, content) VALUES
(2, 1, 5, 'Docker와 Nginx 연동 흐름이 깔끔하게 이해되었습니다.'),
(2, 2, 4, 'TCP 흐름 제어와 혼잡 제어 설명이 명확합니다.'),
(2, 5, 5, '인덱스와 조인 집계 주의사항이 실무에 바로 도움이 됩니다.');

-- 샘플 Q&A 1건
INSERT INTO questions (lesson_id, user_id, title, content, answer_content, answered_by, answered_at) VALUES
(1, 2, 'Nginx 볼륨을 읽기 전용(ro)으로 마운트하는 이유가 궁금합니다.',
 'Express와 Nginx 모두 rw로 마운트하면 안 되나요?',
 '파일 쓰기 권한을 WAS(Express)로만 제한해 보안 사고나 의도치 않은 덮어쓰기를 방지하기 위함입니다.',
 1, NOW());