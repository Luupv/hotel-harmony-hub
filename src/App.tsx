import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import React, { Suspense, lazy, useEffect } from "react";
import { isSelfHosted } from "@/lib/api";
import { PWAErrorBoundary } from "@/components/PWAErrorBoundary";
import { toast } from "sonner";

import { MainLayout } from "./components/layout/MainLayout";
import { RequireAdmin } from "./components/RequireAdmin";
import { OfflineBanner } from "./components/OfflineBanner";


const Login = lazy(() => import("./pages/Login"));
const SetupAdmin = lazy(() => import("./pages/SetupAdmin"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const CalendarPage = lazy(() => import("./pages/CalendarPage"));
const Rooms = lazy(() => import("./pages/Rooms"));
const RoomTypes = lazy(() => import("./pages/RoomTypes"));
const Motorbikes = lazy(() => import("./pages/Motorbikes"));
const Bookings = lazy(() => import("./pages/Bookings"));
const BookingNew = lazy(() => import("./pages/BookingNew"));
const BookingDetail = lazy(() => import("./pages/BookingDetail"));
const Staff = lazy(() => import("./pages/Staff"));
const Reports = lazy(() => import("./pages/Reports"));
const ReportsDetails = lazy(() => import("./pages/ReportsDetails"));
const PriceSettings = lazy(() => import("./pages/PriceSettings"));
const NotFound = lazy(() => import("./pages/NotFound"));
const ICalSync = lazy(() => import("./pages/ICalSync"));
const OTABookings = lazy(() => import("./pages/OTABookings"));
const RoomOptimization = lazy(() => import("./pages/RoomOptimization"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const RoomStatus = lazy(() => import("./pages/RoomStatus"));
const HousekeepingReport = lazy(() => import("./pages/HousekeepingReport"));


const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,               // dữ liệu tươi trong 60s -> tránh refetch trùng
      gcTime: 5 * 60_000,              // giữ cache 5 phút
      refetchOnWindowFocus: false,     // không refetch khi chuyển tab (mobile PWA)
      refetchOnReconnect: 'always',    // reconnect thì mới refetch (offline-first)
      retry: 1,                        // giảm bão retry khi backend down
    },
  },
});

if (import.meta.env.DEV) {
  // Helpful diagnostics for self-hosted builds
  // eslint-disable-next-line no-console
  console.info("[env] selfHosted=", isSelfHosted(), {
    VITE_API_URL: import.meta.env.VITE_API_URL || null,
  });
}

// Global unhandled rejection handler to prevent white screen crashes
function useGlobalErrorHandler() {
  useEffect(() => {
    const handleRejection = (event: PromiseRejectionEvent) => {
      console.error("Unhandled rejection:", event.reason);
      toast.error("Có lỗi xảy ra. Vui lòng thử lại.");
      event.preventDefault();
    };

    const handleError = (event: ErrorEvent) => {
      console.error("Unhandled error:", event.error);
      // Don't show toast for every error, just log it
      event.preventDefault();
    };

    window.addEventListener("unhandledrejection", handleRejection);
    window.addEventListener("error", handleError);
    
    return () => {
      window.removeEventListener("unhandledrejection", handleRejection);
      window.removeEventListener("error", handleError);
    };
  }, []);
}

// Remove PWA splash screen when app loads
function usePWASplashRemover() {
  useEffect(() => {
    const splash = document.getElementById('pwa-splash');
    if (splash) {
      splash.style.opacity = '0';
      splash.style.transition = 'opacity 0.3s';
      setTimeout(() => splash.remove(), 300);
    }
  }, []);
}

const App = () => {
  useGlobalErrorHandler();
  usePWASplashRemover();

  useEffect(() => {
    import('@/lib/offline/queue').then((m) => m.startAutoFlush()).catch(() => {});
  }, []);

  
  return (
    <PWAErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <OfflineBanner />
          <BrowserRouter>
            <AuthProvider>
              <Suspense
                fallback={
                  <div className="min-h-screen flex items-center justify-center">
                    <div className="text-muted-foreground">Đang tải…</div>
                  </div>
                }
              >
                <Routes>
                  <Route path="/login" element={<Login />} />
                  {/* SetupAdmin is preview-only (depends on Supabase) */}
                  <Route
                    path="/setup-admin"
                    element={isSelfHosted() ? <Navigate to="/login" replace /> : <SetupAdmin />}
                  />
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route element={<MainLayout />}>
                    <Route path="/dashboard" element={<Dashboard />} />
                    <Route path="/calendar" element={<CalendarPage />} />
                    <Route path="/rooms" element={<Rooms />} />
                    <Route path="/room-types" element={<RoomTypes />} />
                    <Route path="/motorbikes" element={<Motorbikes />} />
                    <Route path="/bookings" element={<Bookings />} />
                    <Route path="/bookings/new" element={<BookingNew />} />
                    <Route path="/bookings/:id" element={<BookingDetail />} />
                    <Route path="/staff" element={<RequireAdmin><Staff /></RequireAdmin>} />
                    <Route path="/reports" element={<RequireAdmin><Reports /></RequireAdmin>} />
                    <Route path="/reports/details" element={<RequireAdmin><ReportsDetails /></RequireAdmin>} />
                    <Route path="/price-settings" element={<RequireAdmin><PriceSettings /></RequireAdmin>} />
                    <Route path="/ical-sync" element={<RequireAdmin><ICalSync /></RequireAdmin>} />
                    <Route path="/room-optimization" element={<RequireAdmin><RoomOptimization /></RequireAdmin>} />
                    <Route path="/audit-logs" element={<RequireAdmin><AuditLogs /></RequireAdmin>} />
                    <Route path="/ota-bookings" element={<OTABookings />} />
                    <Route path="/room-status" element={<RoomStatus />} />
                    <Route path="/housekeeping-report" element={<RequireAdmin><HousekeepingReport /></RequireAdmin>} />



                  </Route>
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </PWAErrorBoundary>
  );
};

export default App;
