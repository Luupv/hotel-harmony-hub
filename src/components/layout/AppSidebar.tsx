import { useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Calendar,
  BedDouble,
  Layers,
  Bike,
  ClipboardList,
  Users,
  BarChart3,
  LogOut,
  Hotel,
  Settings,
  CalendarSync,
  Bell,
  Sparkles,
  ScrollText,
  BedSingle,
} from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { useAuth } from '@/contexts/AuthContext';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  useSidebar,
} from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog';
import { cn } from '@/lib/utils';

const mainNavItems = [
  { title: 'Tổng quan', url: '/dashboard', icon: LayoutDashboard },
  { title: 'Lịch', url: '/calendar', icon: Calendar },
  { title: 'Phòng', url: '/rooms', icon: BedDouble },
  { title: 'Hạng phòng', url: '/room-types', icon: Layers },
  { title: 'Xe máy', url: '/motorbikes', icon: Bike },
  { title: 'Booking', url: '/bookings', icon: ClipboardList },
  { title: 'Booking OTA', url: '/ota-bookings', icon: Bell },
  { title: 'Tình trạng phòng', url: '/room-status', icon: BedSingle },
];

const adminNavItems = [
  { title: 'Nhân viên', url: '/staff', icon: Users },
  { title: 'Báo cáo', url: '/reports', icon: BarChart3 },
  { title: 'Dịch vụ dọn phòng', url: '/housekeeping-report', icon: Sparkles },

  { title: 'Cài đặt giá', url: '/price-settings', icon: Settings },
  { title: 'iCal Sync', url: '/ical-sync', icon: CalendarSync },
  { title: 'Tối ưu phòng', url: '/room-optimization', icon: Sparkles },
  { title: 'Nhật ký thao tác', url: '/audit-logs', icon: ScrollText },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';
  const location = useLocation();
  const { profile, isAdmin, isHousekeeping, isRoomTypeViewer, signOut } = useAuth();

  const isActive = (path: string) => location.pathname === path;

  const renderItem = (item: { title: string; url: string; icon: any }) => (
    <SidebarMenuItem key={item.title}>
      <SidebarMenuButton
        asChild
        isActive={isActive(item.url)}
        tooltip={item.title}
        className={cn(
          'min-h-11 rounded-lg transition-all duration-200',
          'hover:bg-sidebar-accent/70 hover:translate-x-0.5',
          'data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-primary data-[active=true]:font-semibold',
          'data-[active=true]:shadow-[inset_2px_0_0_0_hsl(var(--sidebar-primary))]',
        )}
      >
        <NavLink
          to={item.url}
          end
          className="flex items-center gap-3"
          aria-label={item.title}
        >
          <item.icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <span className="truncate">{item.title}</span>
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-sidebar-border/60 [&>div]:bg-gradient-sidebar"
    >
      <SidebarHeader className="p-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-gradient-primary shadow-elevated"
            aria-hidden="true"
          >
            <Hotel className="w-5 h-5 text-primary-foreground" />
          </div>
          {!collapsed && (
            <div className="overflow-hidden min-w-0">
              <h2 className="font-display font-bold text-sidebar-foreground truncate tracking-tight">
                Hotel Manager
              </h2>
              <p className="text-xs text-sidebar-foreground/60 truncate">
                {profile?.full_name || 'Đang tải...'}
              </p>
            </div>
          )}
        </div>
      </SidebarHeader>

      <Separator className="bg-sidebar-border/60" />

      <SidebarContent className="px-2 py-2">
        <SidebarGroup>
          <SidebarGroupLabel className="text-sidebar-foreground/50 text-[10px] uppercase tracking-[0.14em] font-semibold px-2 mt-2">
            Menu chính
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {(isHousekeeping
                ? mainNavItems.filter((i) => i.url === '/room-status')
                : isRoomTypeViewer
                ? mainNavItems.filter((i) => i.url === '/room-types')
                : mainNavItems
              ).map(renderItem)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {isAdmin && (
          <SidebarGroup>
            <SidebarGroupLabel className="text-sidebar-foreground/50 text-[10px] uppercase tracking-[0.14em] font-semibold px-2 mt-4 flex items-center gap-1.5">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Quản trị
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {adminNavItems.map(renderItem)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter className="p-3 space-y-1 border-t border-sidebar-border/60">
        <ChangePasswordDialog />
        <Button
          variant="ghost"
          className="w-full justify-start min-h-11 text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/70"
          onClick={signOut}
          aria-label="Đăng xuất khỏi hệ thống"
        >
          <LogOut className="h-5 w-5 mr-3" aria-hidden="true" />
          {!collapsed && 'Đăng xuất'}
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}
