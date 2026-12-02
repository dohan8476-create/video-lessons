import { Routes, Route, Navigate } from 'react-router-dom';
import Header from './components/Header';
import RouteGuard from './components/RouteGuard';
import MainPage from './pages/MainPage';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import CourseDetailPage from './pages/CourseDetailPage';
import WatchPage from './pages/WatchPage';
import AdminCoursePage from './pages/AdminCoursePage';
import AdminPopupPage from './pages/AdminPopupPage';

export default function App() {
  return (
    <>
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<MainPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/courses/:courseId" element={<CourseDetailPage />} />
          <Route
            path="/watch/:lessonId"
            element={
              <RouteGuard>
                <WatchPage />
              </RouteGuard>
            }
          />
          <Route
            path="/admin/courses"
            element={
              <RouteGuard requireAdmin>
                <AdminCoursePage />
              </RouteGuard>
            }
          />
          <Route
            path="/admin/popups"
            element={
              <RouteGuard requireAdmin>
                <AdminPopupPage />
              </RouteGuard>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}