import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ChevronDown,
    ChevronsDownUp,
    ChevronsUpDown,
    CircleCheck,
    Download,
    FileArchive,
    Lock,
    PlayCircle,
} from 'lucide-react';
import styles from './CurriculumList.module.css';

// 섹션별 커리큘럼 목록 (강좌 상세 대시보드 / 관리자 강좌 관리 공용)
// - sections: GET /api/courses/:courseId 응답의 sections 그대로
// - canAccess: 수강신청자 또는 관리자 여부 (false면 클릭 시 onLockedClick 호출)
// - onLockedClick(lesson): 미수강 상태에서 세션을 눌렀을 때 (수강신청 안내용)
// - renderSectionActions(section) / renderLessonActions(lesson): 관리자 화면용 버튼 영역 (선택)
export default function CurriculumList({
                                           sections,
                                           canAccess,
                                           showProgress = true,
                                           onLockedClick,
                                           renderSectionActions,
                                           renderLessonActions,
                                       }) {
    // 접힌 섹션 id 모음 (기본: 모두 펼침)
    const [collapsedIds, setCollapsedIds] = useState(() => new Set());

    if (!sections || sections.length === 0) {
        return <div className={styles.empty}>아직 등록된 강의가 없습니다.</div>;
    }

    const allCollapsed = sections.every((section) => collapsedIds.has(section.id));

    const toggleSection = (sectionId) => {
        setCollapsedIds((prev) => {
            const next = new Set(prev);
            if (next.has(sectionId)) next.delete(sectionId);
            else next.add(sectionId);
            return next;
        });
    };

    const toggleAll = () => {
        setCollapsedIds(allCollapsed ? new Set() : new Set(sections.map((section) => section.id)));
    };

    return (
        <div className={styles.wrapper}>
            <div className={styles.toolbar}>
                <button type="button" className={styles.toggleAllBtn} onClick={toggleAll}>
                    {allCollapsed ? (
                        <>
                            <ChevronsUpDown size={15} aria-hidden="true" />
                            모두 펼치기
                        </>
                    ) : (
                        <>
                            <ChevronsDownUp size={15} aria-hidden="true" />
                            모두 접기
                        </>
                    )}
                </button>
            </div>

            <ol className={styles.sectionList}>
                {sections.map((section, sectionIndex) => {
                    const collapsed = collapsedIds.has(section.id);
                    const videoLessons = section.lessons.filter((lesson) => lesson.type === 'VIDEO');
                    const completedCount = videoLessons.filter((lesson) => lesson.isCompleted).length;
                    const panelId = `curriculum-section-${section.id}`;

                    return (
                        <li key={section.id} className={styles.section}>
                            <div className={styles.sectionHeader}>
                                <button
                                    type="button"
                                    className={styles.sectionToggle}
                                    aria-expanded={!collapsed}
                                    aria-controls={panelId}
                                    onClick={() => toggleSection(section.id)}
                                >
                                    <ChevronDown
                                        size={18}
                                        aria-hidden="true"
                                        className={`${styles.chevron} ${collapsed ? styles.chevronCollapsed : ''}`}
                                    />
                                    <span className={styles.sectionIndex}>섹션 {sectionIndex + 1}</span>
                                    <span className={styles.sectionTitle}>{section.title}</span>
                                    <span className={styles.sectionMeta}>
                    {section.lessons.length}개 수업
                                        {canAccess && showProgress && videoLessons.length > 0 && (
                                            <> · 완료 {completedCount}/{videoLessons.length}</>
                                        )}
                  </span>
                                </button>
                                {renderSectionActions && (
                                    <div className={styles.actions}>{renderSectionActions(section)}</div>
                                )}
                            </div>

                            {!collapsed && (
                                <ul id={panelId} className={styles.lessonList}>
                                    {section.lessons.length === 0 && (
                                        <li className={styles.lessonEmpty}>이 섹션에 등록된 강의가 없습니다.</li>
                                    )}

                                    {section.lessons.map((lesson) => (
                                        <li key={lesson.id} className={styles.lessonRow}>
                                            <LessonItem
                                                lesson={lesson}
                                                canAccess={canAccess}
                                                showProgress={showProgress}
                                                onLockedClick={onLockedClick}
                                            />
                                            {renderLessonActions && (
                                                <div className={styles.actions}>{renderLessonActions(lesson)}</div>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

// 세션 한 줄: 접근 가능하면 동영상은 시청 페이지 링크, 자료는 다운로드 링크 / 아니면 잠금 버튼
function LessonItem({ lesson, canAccess, showProgress, onLockedClick }) {
    const isVideo = lesson.type === 'VIDEO';

    const content = (
        <>
      <span className={styles.lessonIcon} aria-hidden="true">
        {isVideo ? <PlayCircle size={18} /> : <FileArchive size={18} />}
      </span>
            <span className={`${styles.badge} ${isVideo ? styles.badgeVideo : styles.badgeMaterial}`}>
        {isVideo ? '동영상' : '자료(.zip)'}
      </span>
            <span className={styles.lessonText}>
        <span className={styles.lessonTitle}>{lesson.title}</span>
                {!isVideo && lesson.originalFilename && (
                    <span className={styles.fileName}>{lesson.originalFilename}</span>
                )}
      </span>
            <span className={styles.lessonStatus}>
        {!canAccess ? (
            <Lock size={15} aria-label="수강신청 필요" />
        ) : isVideo ? (
            showProgress && lesson.isCompleted && (
                <span className={styles.completed}>
              <CircleCheck size={15} aria-hidden="true" />
              완료
            </span>
            )
        ) : (
            <Download size={15} aria-label="다운로드" />
        )}
      </span>
        </>
    );

    if (!canAccess) {
        return (
            <button
                type="button"
                className={`${styles.lessonItem} ${styles.lessonLocked}`}
                onClick={() => onLockedClick?.(lesson)}
            >
                {content}
            </button>
        );
    }

    if (isVideo) {
        return (
            <Link to={`/watch/${lesson.id}`} className={styles.lessonItem}>
                {content}
            </Link>
        );
    }

    // 자료 다운로드는 axios가 아닌 일반 링크로 요청해야 브라우저가 파일로 저장 (Content-Disposition)
    return (
        <a href={`/api/lessons/${lesson.id}/download`} className={styles.lessonItem}>
            {content}
        </a>
    );
}