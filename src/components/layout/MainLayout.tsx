import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AppSidebar } from './AppSidebar';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Loader2 } from 'lucide-react';

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Tổng quan',
  '/calendar': 'Lịch',
  '/rooms': 'Phòng',
  '/room-types': 'Hạng phòng',
  '/motorbikes': 'Xe máy',
  '/bookings': 'Booking',
  '/bookings/new': 'Tạo booking',
  '/ota-bookings': 'Booking OTA',
  '/staff': 'Nhân viên',
  '/reports': 'Báo cáo',
  '/price-settings': 'Cài đặt giá',
  '/ical-sync': 'iCal Sync',
  '/room-optimization': 'Tối ưu phòng',
  '/audit-logs': 'Nhật ký thao tác',
  '/room-status': 'Tình trạng phòng',
};

function LoadingScreen() {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
        <p className="text-muted-foreground font-medium">Đang tải...</p>
      </div>
    </div>
  );
}

export function MainLayout() {
  const { user, isLoading, profile, isHousekeeping, isRoomTypeViewer } = useAuth();
  const location = useLocation();

  const pageTitle = useMemo(() => {
    if (ROUTE_TITLES[location.pathname]) return ROUTE_TITLES[location.pathname];
    // Fallback: match by first segment
    const first = '/' + location.pathname.split('/')[1];
    return ROUTE_TITLES[first] || 'Quản lý Khách sạn';
  }, [location.pathname]);

  if (isLoading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!profile) return <LoadingScreen />;

  // Tài khoản buồng phòng chỉ được vào trang Tình trạng phòng
  if (isHousekeeping && location.pathname !== '/room-status') {
    return <Navigate to="/room-status" replace />;
  }

  // Tài khoản chỉ xem hạng phòng
  if (isRoomTypeViewer && location.pathname !== '/room-types') {
    return <Navigate to="/room-types" replace />;
  }

  if (profile.is_active === false) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-background p-6">
        <div className="text-center space-y-4 max-w-md">
          <h1 className="text-2xl font-bold text-destructive">Tài khoản bị vô hiệu hóa</h1>
          <p className="text-muted-foreground">
            Vui lòng liên hệ quản trị viên để được hỗ trợ.
          </p>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <div className="min-h-dvh flex w-full bg-background">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header
            className="h-14 border-b border-border/60 bg-card/80 backdrop-blur-lg supports-[backdrop-filter]:bg-card/70 flex items-center gap-3 px-3 md:px-6 sticky top-0 z-30"
            role="banner"
          >
            <SidebarTrigger
              className="min-h-10 min-w-10"
              aria-label="Chuyển đổi menu điều hướng"
            />
            <div className="h-6 w-px bg-border/70 hidden sm:block" />
            <h1 className="font-display font-semibold text-base md:text-lg tracking-tight truncate">
              {pageTitle}
            </h1>
            <div className="flex-1" />
            <div className="hidden md:flex items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-block h-2 w-2 rounded-full bg-success animate-pulse" aria-hidden="true" />
              <span>Trực tuyến</span>
            </div>
          </header>
          <OfflineBanner />
          <main
            className="flex-1 p-4 md:p-6 overflow-auto animate-fade-in"
            role="main"
            id="main-content"
          >
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
