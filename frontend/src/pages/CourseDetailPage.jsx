import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CircleCheck, PlayCircle, Settings, Star, User, Users } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import CurriculumList from '../components/CurriculumList';
import ReviewSection from '../components/ReviewSection';
import styles from './CourseDetailPage.module.css';

const TABS = [
    { value: 'dashboard', label: '대시보드' },
    { value: 'reviews', label: '수강평' },
];

function errorMessage(err, fallback) {
    return err.response?.data?.error || fallback;
}

// 이어서 볼 동영상: 아직 완료하지 않은 첫 동영상, 모두 완료했으면 첫 동영상
function findNextLesson(sections) {
    const videos = sections.flatMap((section) => section.lessons.filter((lesson) => lesson.type === 'VIDEO'));
    return videos.find((lesson) => !lesson.isCompleted) ?? videos[0] ?? null;
}

/**
 * [B] 강좌 상세 페이지 (/courses/:courseId, 비로그인도 열람 가능)
 * - 상단: 강좌 정보 + 평점·수강생 수 + 수강신청 버튼
 * - 탭: 대시보드(소개·진도율·커리큘럼) / 수강평(?tab=reviews)
 */
export default function CourseDetailPage() {
    const { courseId } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { user, loading: authLoading } = useAuth();
    const userId = user?.id ?? null;
    const isAdmin = user?.role === 'ADMIN';

    const [course, setCourse] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null); // { status, message }
    const [reloadKey, setReloadKey] = useState(0);

    const [enrolling, setEnrolling] = useState(false);
    const [enrollMessage, setEnrollMessage] = useState('');
    const [enrollError, setEnrollError] = useState('');

    const tab = searchParams.get('tab') === 'reviews' ? 'reviews' : 'dashboard';

    useEffect(() => {
        if (authLoading) return undefined;
        let active = true;
        setLoading(true);
        setError(null);
        client
            .get(`/courses/${courseId}`, { skipAuthRedirect: true })
            .then(({ data }) => {
                if (active) setCourse(data);
            })
            .catch((err) => {
                if (active) {
                    setError({
                        status: err.response?.status,
                        message: errorMessage(err, '강좌 정보를 불러오지 못했습니다.'),
                    });
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [courseId, authLoading, userId, reloadKey]);

    const changeTab = (next) => {
        // 대시보드는 ?tab 없이, 수강평은 ?tab=reviews (탭 전환은 방문 기록에 쌓지 않음)
        setSearchParams(next === 'reviews' ? { tab: 'reviews' } : {}, { replace: true });
    };

    const goLogin = (message) => {
        navigate('/login', { state: { message, from: location.pathname + location.search } });
    };

    const handleEnroll = async () => {
        if (!user) {
            goLogin('수강신청은 로그인 후 이용할 수 있습니다.');
            return;
        }
        setEnrolling(true);
        setEnrollMessage('');
        setEnrollError('');
        try {
            const { data } = await client.post(`/courses/${courseId}/enroll`);
            setCourse((prev) => ({ ...prev, isEnrolled: true, studentCount: data.studentCount }));
            setEnrollMessage(
                data.alreadyEnrolled ? '이미 수강 중인 강좌입니다.' : '수강신청이 완료되었습니다. 지금 바로 학습을 시작할 수 있습니다.'
            );
        } catch (err) {
            setEnrollError(errorMessage(err, '수강신청에 실패했습니다. 잠시 후 다시 시도해 주세요.'));
        } finally {
            setEnrolling(false);
        }
    };

    // 수강 전 세션 클릭 시 안내
    const handleLockedClick = () => {
        if (!user) {
            if (window.confirm('로그인 후 수강신청을 해야 강의를 볼 수 있습니다. 로그인 페이지로 이동하시겠습니까?')) {
                goLogin('수강신청은 로그인 후 이용할 수 있습니다.');
            }
            return;
        }
        if (window.confirm('수강신청 후 강의를 볼 수 있습니다. 지금 수강신청하시겠습니까?')) {
            handleEnroll();
        }
    };

    // ReviewSection에서 수강평 저장 후 상단 평점·개수 갱신
    const handleStatsChange = ({ avgRating, reviewCount }) => {
        setCourse((prev) => ({ ...prev, avgRating, reviewCount }));
    };

    if (authLoading || (loading && !course)) {
        return (
            <div className={styles.statePage}>
                <p className={styles.stateText}>강좌 정보를 불러오는 중입니다.</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className={styles.statePage}>
                <p className={styles.stateText}>{error.message}</p>
                <div className={styles.stateActions}>
                    {error.status !== 404 && (
                        <button type="button" className={styles.ghostButton} onClick={() => setReloadKey((k) => k + 1)}>
                            다시 불러오기
                        </button>
                    )}
                    <Link to="/" className={styles.primaryLink}>
                        강좌 목록으로
                    </Link>
                </div>
            </div>
        );
    }

    const canAccess = course.isEnrolled || isAdmin;
    const nextLesson = course.isEnrolled ? findNextLesson(course.sections) : null;
    const allDone = course.totalVideoCount > 0 && course.completedCount === course.totalVideoCount;

    let startLabel = '이어서 학습하기';
    if (course.completedCount === 0) startLabel = '학습 시작하기';
    else if (allDone) startLabel = '처음부터 다시 보기';

    return (
        <div className={styles.page}>
            <section className={styles.hero}>
                <div className={styles.heroInner}>
                    <div className={styles.thumbWrap}>
                        {course.thumbnailUrl ? (
                            <img src={course.thumbnailUrl} alt="" className={styles.thumbImg} />
                        ) : (
                            <div className={styles.thumbFallback}>
                                <PlayCircle size={40} aria-hidden="true" />
                            </div>
                        )}
                    </div>

                    <div className={styles.heroBody}>
                        <h1 className={styles.title}>{course.title}</h1>
                        <p className={styles.instructor}>
                            <User size={15} aria-hidden="true" />
                            {course.instructorName}
                        </p>

                        <div className={styles.stats}>
                            <button type="button" className={styles.ratingButton} onClick={() => changeTab('reviews')}>
                                <Star size={15} className={styles.starIcon} aria-hidden="true" />
                                {course.avgRating !== null ? (
                                    <>
                                        <strong>{course.avgRating.toFixed(1)}</strong>
                                        <span className={styles.subtle}>수강평 {course.reviewCount}개</span>
                                    </>
                                ) : (
                                    <span className={styles.subtle}>평점 없음</span>
                                )}
                            </button>
                            <span className={styles.stat}>
                <Users size={15} aria-hidden="true" />
                수강생 {course.studentCount}명
              </span>
                        </div>

                        <div className={styles.enrollArea}>
                            {isAdmin ? (
                                <Link to={`/admin/courses?courseId=${course.id}`} className={styles.adminLink}>
                                    <Settings size={16} aria-hidden="true" />
                                    강좌 관리로 이동
                                </Link>
                            ) : course.isEnrolled ? (
                                <span className={styles.enrolledBadge}>
                  <CircleCheck size={16} aria-hidden="true" />
                  수강 중
                </span>
                            ) : (
                                <button type="button" className={styles.enrollButton} onClick={handleEnroll} disabled={enrolling}>
                                    {enrolling ? '신청 중' : '수강신청'}
                                </button>
                            )}
                            {enrollMessage && (
                                <p className={styles.enrollMessage} role="status">
                                    {enrollMessage}
                                </p>
                            )}
                            {enrollError && (
                                <p className={styles.enrollError} role="alert">
                                    {enrollError}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            <div className={styles.container}>
                <div className={styles.tabs} role="tablist" aria-label="강좌 상세 메뉴">
                    {TABS.map((item) => (
                        <button
                            key={item.value}
                            type="button"
                            role="tab"
                            id={`course-tab-${item.value}`}
                            aria-selected={tab === item.value}
                            aria-controls={`course-panel-${item.value}`}
                            className={`${styles.tab} ${tab === item.value ? styles.tabActive : ''}`}
                            onClick={() => changeTab(item.value)}
                        >
                            {item.label}
                            {item.value === 'reviews' && <span className={styles.tabCount}>{course.reviewCount}</span>}
                        </button>
                    ))}
                </div>

                <div
                    id="course-panel-dashboard"
                    role="tabpanel"
                    aria-labelledby="course-tab-dashboard"
                    className={styles.panel}
                    hidden={tab !== 'dashboard'}
                >
                    <section className={styles.card}>
                        <h2 className={styles.cardTitle}>강좌 소개</h2>
                        <p className={styles.description}>{course.description}</p>
                    </section>

                    {course.isEnrolled && (
                        <section className={styles.card}>
                            <div className={styles.progressHead}>
                                <h2 className={styles.cardTitle}>나의 진도율</h2>
                                <span className={styles.progressValue}>{course.progressRate}%</span>
                            </div>
                            <div
                                className={styles.progressTrack}
                                role="progressbar"
                                aria-label="진도율"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={course.progressRate}
                            >
                                <div className={styles.progressBar} style={{ width: `${course.progressRate}%` }} />
                            </div>
                            <div className={styles.progressFoot}>
                <span className={styles.subtleDark}>
                  {course.totalVideoCount > 0
                      ? `동영상 ${course.totalVideoCount}개 중 ${course.completedCount}개 완료`
                      : '아직 등록된 동영상 강의가 없습니다.'}
                </span>
                                {nextLesson && (
                                    <Link to={`/watch/${nextLesson.id}`} className={styles.primaryLink}>
                                        <PlayCircle size={16} aria-hidden="true" />
                                        {startLabel}
                                    </Link>
                                )}
                            </div>
                        </section>
                    )}

                    <section className={styles.curriculum}>
                        <h2 className={styles.sectionTitle}>커리큘럼</h2>
                        {!canAccess && (
                            <p className={styles.lockNotice}>수강신청을 하면 동영상 시청과 자료 다운로드를 할 수 있습니다.</p>
                        )}
                        <CurriculumList
                            sections={course.sections}
                            canAccess={canAccess}
                            showProgress={course.isEnrolled}
                            onLockedClick={handleLockedClick}
                        />
                    </section>
                </div>

                <div
                    id="course-panel-reviews"
                    role="tabpanel"
                    aria-labelledby="course-tab-reviews"
                    className={styles.panel}
                    hidden={tab !== 'reviews'}
                >
                    <ReviewSection courseId={course.id} isEnrolled={course.isEnrolled} onStatsChange={handleStatsChange} />
                </div>
            </div>
        </div>
    );
}