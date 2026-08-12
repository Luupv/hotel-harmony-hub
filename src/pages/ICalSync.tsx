import { useEffect, useState } from 'react';
import { icalApi, roomsApi, sheetWebhookApi } from '@/lib/db';
import { setSheetWebhookUrl } from '@/lib/offline/sheetFallback';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { CalendarSync, Plus, Trash2, RefreshCw, Copy, Check, ExternalLink, Download, Upload, FileSpreadsheet, Save, AlertCircle, Pencil, Stethoscope, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';


interface Room {
  id: string;
  room_number: string;
}

interface IcalSource {
  id: string;
  room_id: string;
  source_name: string;
  ical_url: string;
  last_synced_at: string | null;
  last_error?: string | null;
  last_error_at?: string | null;
  room_number?: string;
}

interface ExternalBooking {
  id: string;
  room_id: string;
  summary: string | null;
  check_in_date: string;
  check_out_date: string;
  source_name: string | null;
  room_number?: string;
}

export default function ICalSync() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [sources, setSources] = useState<IcalSource[]>([]);
  const [extBookings, setExtBookings] = useState<ExternalBooking[]>([]);
  const [holidayLocks, setHolidayLocks] = useState<
    { key: string; name: string; start: string; end: string; enabled: boolean }[]
  >([]);
  const [togglingLock, setTogglingLock] = useState<string | null>(null);
  const [holidayBuffer, setHolidayBuffer] = useState<number>(5);

  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isWebhookSyncing, setIsWebhookSyncing] = useState(false);
  const [isWebhookSaving, setIsWebhookSaving] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [showAppsScript, setShowAppsScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteSource, setDeleteSource] = useState<IcalSource | null>(null);
  const [editSource, setEditSource] = useState<IcalSource | null>(null);
  const [editForm, setEditForm] = useState({ sourceName: '', icalUrl: '' });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportUrls, setExportUrls] = useState<Record<string, string>>({});
  const [manualCopy, setManualCopy] = useState<{ label: string; url: string } | null>(null);
  const [previewSource, setPreviewSource] = useState<IcalSource | null>(null);
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [formData, setFormData] = useState({ roomId: '', sourceName: 'Booking.com', icalUrl: '' });
  const { isAdmin } = useAuth();
  const { toast } = useToast();


  const fetchData = async () => {
    try {
      const [roomsRes, sourcesRes, extRes, holidayRes] = await Promise.all([
        roomsApi.getAll(),
        icalApi.getSources(),
        icalApi.getExternalBookings(),
        icalApi.getHolidayLocks().catch(() => ({ data: null })),
      ]);
      setRooms(roomsRes.data || []);
      setSources(sourcesRes.data || []);
      setExtBookings(extRes.data || []);
      const hd: any = (holidayRes as any)?.data;
      setHolidayLocks(hd?.locks || []);
      if (hd?.bufferDays != null) setHolidayBuffer(hd.bufferDays);
    } catch (error) {
      console.error('Error fetching iCal data:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleHolidayLock = async (key: string, enabled: boolean) => {
    setTogglingLock(key);
    const prev = holidayLocks;
    setHolidayLocks((list) => list.map((h) => (h.key === key ? { ...h, enabled } : h)));
    try {
      const { error } = await icalApi.setHolidayLock(key, enabled);
      if (error) throw new Error(error);
      toast({
        title: enabled ? 'Đã bật chặn lễ' : 'Đã tắt chặn lễ',
        description: enabled
          ? 'Mốc lễ này sẽ được chèn vào feed iCal để chặn OTA.'
          : 'Mốc lễ này không còn chặn lịch trên OTA.',
      });
    } catch (e: any) {
      setHolidayLocks(prev);
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: e?.message || 'Không cập nhật được khóa lễ',
      });
    } finally {
      setTogglingLock(null);
    }
  };




  useEffect(() => { fetchData(); }, []);

  useEffect(() => {
    if (!isAdmin) return;
    sheetWebhookApi.getSettings().then(({ data }) => {
      if (data) {
        setWebhookUrl(data.url || '');
        setWebhookSecret(data.secret || '');
        setSheetWebhookUrl(data.url || '', data.secret || '');
      }
    }).catch(() => {});
  }, [isAdmin]);


  // Copy an ninh: `navigator.clipboard` chỉ khả dụng ở HTTPS/localhost. Trong preview iframe hoặc
  // http nội bộ, API này ném lỗi hoặc bị chặn → dùng fallback execCommand, cuối cùng show dialog để copy tay.
  const copyToClipboard = async (text: string, label = 'Link'): Promise<boolean> => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fallthrough */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) return true;
    } catch { /* fallthrough */ }
    setManualCopy({ label, url: text });
    return false;
  };

  const handleCopyUrl = async (roomId: string) => {
    const { data, error } = await icalApi.getExportToken(roomId);
    if (error || !data?.token) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không lấy được token export' });
      return;
    }
    const url = icalApi.getExportUrl(roomId, data.token);
    setExportUrls(prev => ({ ...prev, [roomId]: url }));
    const ok = await copyToClipboard(url, `Link iCal phòng`);
    if (ok) {
      setCopiedId(roomId);
      toast({ title: 'Đã sao chép', description: 'Link iCal đã được sao chép' });
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleShowUrl = async (roomId: string) => {
    if (exportUrls[roomId]) return;
    const { data, error } = await icalApi.getExportToken(roomId);
    if (error || !data?.token) return;
    setExportUrls(prev => ({ ...prev, [roomId]: icalApi.getExportUrl(roomId, data.token) }));
  };

  const handleAddSource = async () => {
    if (!formData.roomId || !formData.sourceName || !formData.icalUrl) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Vui lòng điền đầy đủ thông tin' });
      return;
    }
    try {
      const { error } = await icalApi.createSource(formData);
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã thêm nguồn iCal' });
      setIsDialogOpen(false);
      setFormData({ roomId: '', sourceName: 'Booking.com', icalUrl: '' });
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message });
    }
  };

  const handleDeleteSource = async () => {
    if (!deleteSource) return;
    try {
      const { error } = await icalApi.deleteSource(deleteSource.id);
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã xóa nguồn iCal' });
      setDeleteSource(null);
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message });
    }
  };

  const handleSyncAll = async () => {
    setIsSyncing(true);
    try {
      const { data, error } = await icalApi.syncAll();
      if (error) throw error;
      // Backend chạy nền và trả 202 -> không có số liệu ngay
      const results = data?.results as any[] | undefined;
      const description = results
        ? `${results.filter(r => r.success).length} nguồn thành công${results.filter(r => !r.success).length ? `, ${results.filter(r => !r.success).length} thất bại` : ''}`
        : 'Đang đồng bộ nền, kết quả sẽ cập nhật sau ít phút. Dùng nút "Kiểm tra link" nếu nghi ngờ nguồn nào lỗi.';
      toast({
        title: results ? 'Đồng bộ hoàn tất' : 'Đã bắt đầu đồng bộ',
        description,
      });
      setTimeout(fetchData, 4000);

    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveWebhook = async () => {
    setIsWebhookSaving(true);
    try {
      const { error } = await sheetWebhookApi.updateSettings({ url: webhookUrl.trim(), secret: webhookSecret.trim() });
      if (error) throw error;
      setSheetWebhookUrl(webhookUrl.trim(), webhookSecret.trim());
      toast({ title: 'Đã lưu', description: 'Cấu hình webhook đã được lưu' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi lưu cấu hình', description: error.message });
    } finally {
      setIsWebhookSaving(false);
    }
  };

  const handleWebhookSync = async () => {
    setIsWebhookSyncing(true);
    try {
      const { data, error } = await sheetWebhookApi.sync();
      if (error) throw error;
      toast({ title: 'Đã đồng bộ Google Sheet', description: `Đã cập nhật ${data?.updatedRows || 0} dòng` });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi đồng bộ', description: error.message });
    } finally {
      setIsWebhookSyncing(false);
    }
  };

  const appsScriptCode = `function doPost(e) {
  const SECRET = ${JSON.stringify(webhookSecret || 'ĐẶT_MẬT_KHẨU_TẠI_ĐÂY')};
  const body = JSON.parse(e.postData.contents);
  if (SECRET && body.secret !== SECRET) {
    return ContentService.createTextOutput('unauthorized');
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const syncedAt = body.syncedAt ? new Date(body.syncedAt).toLocaleString('vi-VN') : new Date().toLocaleString('vi-VN');

  // ===== Sheet: Danh sách booking (đã sort theo ngày check-in) =====
  writeList_(ss, 'Danh sách', body.rows || [], syncedAt);

  // ===== Sheet: Lịch tổng quan (rooms × days) =====
  if (body.calendar && body.calendar.rows) writeCalendar_(ss, body.calendar, syncedAt);

  // ===== Sheet: Thuê xe máy =====
  if (body.motorbikes) writeList_(ss, 'Thuê xe máy', body.motorbikes, syncedAt);

  // ===== Sheet riêng cho từng phòng =====
  if (body.roomTabs) writeRoomTabs_(ss, body.roomTabs, syncedAt);

  // Lưu snapshot JSON để app đọc lại khi mất backend
  if (body.snapshot) {
    try {
      PropertiesService.getScriptProperties().setProperty('snapshot', JSON.stringify(body.snapshot));
    } catch (err) {}
  }

  return ContentService.createTextOutput('ok');
}

// GET → trả JSON snapshot cho app đọc khi backend offline. Yêu cầu ?secret=... khớp.
function doGet(e) {
  const SECRET = ${JSON.stringify(webhookSecret || 'ĐẶT_MẬT_KHẨU_TẠI_ĐÂY')};
  const provided = (e && e.parameter && e.parameter.secret) || '';
  if (SECRET && provided !== SECRET) {
    return ContentService.createTextOutput('unauthorized');
  }
  const snap = PropertiesService.getScriptProperties().getProperty('snapshot') || '{}';
  return ContentService.createTextOutput(snap).setMimeType(ContentService.MimeType.JSON);
}

function writeList_(ss, name, rows, syncedAt) {
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clear();
  if (!rows.length) {
    sheet.getRange(1, 1).setValue('(Chưa có dữ liệu)').setFontStyle('italic');
    return;
  }
  const cols = rows[0].length;
  sheet.getRange(1, 1, rows.length, cols).setValues(rows);
  sheet.getRange(1, 1, 1, cols)
    .setFontWeight('bold').setBackground('#1e3a8a').setFontColor('#ffffff').setHorizontalAlignment('center');
  sheet.setFrozenRows(1);
  if (rows.length > 1) {
    try { sheet.getRange(2, 1, rows.length - 1, cols).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY); } catch (_) {}
  }
  for (let c = 1; c <= cols; c++) sheet.autoResizeColumn(c);
  sheet.getRange(rows.length + 2, 1)
    .setValue('Cập nhật: ' + syncedAt).setFontStyle('italic').setFontColor('#6b7280');
}

function writeRoomTabs_(ss, tabs, syncedAt) {
  // Xóa các tab phòng cũ (bắt đầu bằng "P.")
  const existing = ss.getSheets();
  for (const s of existing) {
    if (s.getName().indexOf('P.') === 0) {
      const stillNeeded = tabs.some(t => 'P.' + t.roomNumber === s.getName());
      if (!stillNeeded) ss.deleteSheet(s);
    }
  }
  for (const t of tabs) {
    writeList_(ss, 'P.' + t.roomNumber, t.table || [], syncedAt);
  }
}

function writeCalendar_(ss, cal, syncedAt) {
  const sheet = ss.getSheetByName('Lịch tổng quan') || ss.insertSheet('Lịch tổng quan');
  sheet.clear();
  const header = cal.header;
  const rows = cal.rows;
  const colors = cal.colors || [];
  const cols = header.length;

  sheet.getRange(1, 1, 1, cols).setValues([header])
    .setFontWeight('bold').setBackground('#1e3a8a').setFontColor('#ffffff')
    .setHorizontalAlignment('center').setVerticalAlignment('middle');
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(1);

  if (rows.length) {
    sheet.getRange(2, 1, rows.length, cols).setValues(rows);
    sheet.getRange(2, 1, rows.length, 1).setFontWeight('bold').setBackground('#f1f5f9');

    const bgMap = { CI: '#fecaca', PE: '#fde68a', CO: '#bfdbfe', EX: '#e9d5ff', '': '#ffffff' };
    const fgMap = { CI: '#7f1d1d', PE: '#78350f', CO: '#1e3a8a', EX: '#581c87', '': '#111827' };
    const bg = colors.map(row => row.map(c => bgMap[c] || '#ffffff'));
    const fg = colors.map(row => row.map(c => fgMap[c] || '#111827'));
    if (bg.length && bg[0].length) {
      const dataRange = sheet.getRange(2, 2, rows.length, cols - 1);
      dataRange.setBackgrounds(bg).setFontColors(fg).setFontSize(9)
        .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    }
  }

  sheet.setRowHeight(1, 32);
  sheet.setColumnWidth(1, 140);
  for (let c = 2; c <= cols; c++) sheet.setColumnWidth(c, 90);

  const legendRow = rows.length + 3;
  sheet.getRange(legendRow, 1).setValue('Chú thích:').setFontWeight('bold');
  const legend = [
    ['Đang ở', '#fecaca'], ['Chờ nhận', '#fde68a'],
    ['Đã trả', '#bfdbfe'], ['OTA', '#e9d5ff'],
  ];
  legend.forEach((it, i) => {
    sheet.getRange(legendRow, 2 + i).setValue(it[0])
      .setBackground(it[1]).setHorizontalAlignment('center').setFontWeight('bold');
  });
  sheet.getRange(legendRow + 1, 1)
    .setValue('Cập nhật: ' + syncedAt).setFontStyle('italic').setFontColor('#6b7280');
}`;




  const handleCopyScript = async () => {
    const ok = await copyToClipboard(appsScriptCode, 'Code Apps Script');
    if (ok) {
      setCopiedScript(true);
      toast({ title: 'Đã sao chép', description: 'Code Apps Script đã được sao chép' });
      setTimeout(() => setCopiedScript(false), 2000);
    }
  };

  const handleOpenEdit = (src: IcalSource) => {
    setEditSource(src);
    setEditForm({ sourceName: src.source_name, icalUrl: src.ical_url });
  };

  const handleSaveEdit = async () => {
    if (!editSource) return;
    if (!editForm.icalUrl.trim() || !editForm.sourceName.trim()) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Vui lòng điền tên nguồn và URL' });
      return;
    }
    setIsSavingEdit(true);
    try {
      const { error } = await icalApi.updateSource(editSource.id, {
        sourceName: editForm.sourceName.trim(),
        icalUrl: editForm.icalUrl.trim(),
      });
      if (error) throw error;
      toast({ title: 'Đã cập nhật', description: 'Link iCal đã được cập nhật. Bấm đồng bộ để thử lại.' });
      setEditSource(null);
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message });
    } finally {
      setIsSavingEdit(false);
    }
  };


  const handlePreview = async (source: IcalSource) => {
    setPreviewSource(source);
    setPreviewData(null);
    setPreviewError(null);
    setIsPreviewing(true);
    try {
      const { data, error } = await icalApi.previewSource(source.id);
      if (error) throw error;
      setPreviewData(data);
    } catch (error: any) {
      setPreviewError(error?.message || 'Không kiểm tra được link iCal');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleSyncOne = async (id: string) => {
    try {
      const { data, error } = await icalApi.syncOne(id);
      if (error) throw error;
      toast({ title: 'Thành công', description: `Đã import ${data?.imported || 0} booking` });
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message });
    }
  };

  const formatDate = (d: string) => {
    if (!d) return '';

    const raw = String(d);
    const dateOnly = raw.match(/\d{4}-\d{2}-\d{2}/)?.[0];
    const date = dateOnly ? new Date(`${dateOnly}T00:00:00`) : new Date(raw);

    if (isNaN(date.getTime())) return '—';

    return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const formatDateTime = (d: string | null) => {
    if (!d) return 'Chưa đồng bộ';
    return new Date(d).toLocaleString('vi-VN');
  };

  if (isLoading) return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Đồng bộ iCal</h1>
      <div className="grid gap-4 md:grid-cols-2">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-40" />)}</div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold">Đồng bộ iCal</h1>
          <p className="text-muted-foreground mt-1">Đồng bộ lịch phòng với Booking.com, Airbnb, Agoda, Ctrip</p>
        </div>
        {isAdmin && (
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" onClick={handleSyncAll} disabled={isSyncing || sources.length === 0}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ tất cả'}
            </Button>
            <Button variant="secondary" onClick={handleWebhookSync} disabled={isWebhookSyncing || !webhookUrl}>
              <FileSpreadsheet className={`h-4 w-4 mr-2 ${isWebhookSyncing ? 'animate-spin' : ''}`} />
              {isWebhookSyncing ? 'Đang sync...' : 'Sync Google Sheet'}
            </Button>

            <Button onClick={() => setIsDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />Thêm nguồn
            </Button>
          </div>
        )}
      </div>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5" />Backup lên Google Sheet (qua Apps Script)</CardTitle>
            <CardDescription>
              Dán Webhook URL từ Google Apps Script để backend tự đẩy dữ liệu booking lên Sheet mỗi 10 phút. Không cần Google Cloud, không cần Service Account.
              <br />
              <span className="text-xs">
                📋 Sheet hiển thị: ngày nhận/trả (DD/MM/YYYY), số đêm, phòng, khách, nguồn (OTA/Trực tiếp), trạng thái tiếng Việt, giá đã format VND.
                Booking đã trả phòng quá <strong>3 ngày</strong> sẽ tự động biến mất khỏi Sheet.
              </span>
            </CardDescription>

          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Webhook URL *</Label>
              <Input
                placeholder="https://script.google.com/macros/s/AKfy.../exec"
                value={webhookUrl}
                onChange={e => setWebhookUrl(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Secret (mật khẩu bảo vệ, tự chọn)</Label>
              <Input
                placeholder="vd: hotel-2026-secret"
                value={webhookSecret}
                onChange={e => setWebhookSecret(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Chuỗi bất kỳ do bạn tự đặt. Phải trùng với biến <code>SECRET</code> trong Apps Script.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleSaveWebhook} disabled={isWebhookSaving}>
                <Save className="h-4 w-4 mr-2" />
                {isWebhookSaving ? 'Đang lưu...' : 'Lưu cấu hình'}
              </Button>
              <Button variant="outline" onClick={() => setShowAppsScript(true)}>
                Xem code Apps Script + hướng dẫn
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Export Section */}
      <Card>

        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Upload className="h-5 w-5" />Export lịch phòng</CardTitle>
          <CardDescription>Sao chép link iCal của từng phòng, paste vào Booking.com / Airbnb / Agoda / Ctrip để OTA biết phòng nào đã đặt</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-2">
            {rooms.map(room => (
              <div key={room.id} className="p-3 rounded-lg border bg-card space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">Phòng {room.room_number}</span>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" onClick={() => handleShowUrl(room.id)} title="Hiển thị link">
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => handleCopyUrl(room.id)}>
                      {copiedId === room.id ? (
                        <><Check className="h-4 w-4 mr-1" />Đã chép</>
                      ) : (
                        <><Copy className="h-4 w-4 mr-1" />Copy link</>
                      )}
                    </Button>
                  </div>
                </div>
                {exportUrls[room.id] && (
                  <Input
                    readOnly
                    value={exportUrls[room.id]}
                    onFocus={e => e.currentTarget.select()}
                    className="text-xs font-mono h-8"
                  />
                )}
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Nếu bấm "Copy link" không được (trình duyệt chặn clipboard trong iframe), bấm biểu tượng <ExternalLink className="h-3 w-3 inline" /> để hiện link và copy tay.
          </p>
        </CardContent>
      </Card>

      {/* Import Sources Section — tách theo từng OTA */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Download className="h-5 w-5" />Import từ OTA</CardTitle>
          <CardDescription>Nhập link iCal từ Booking.com / Airbnb / Agoda / Ctrip để tự động block phòng khi có booking từ OTA. Nguồn nào <span className="text-destructive font-medium">đỏ</span> là đang sync lỗi — hover để xem chi tiết.</CardDescription>
        </CardHeader>
        <CardContent>
          {sources.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <CalendarSync className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p>Chưa có nguồn iCal nào</p>
              {isAdmin && <Button className="mt-3" variant="outline" onClick={() => setIsDialogOpen(true)}>Thêm nguồn đầu tiên</Button>}
            </div>
          ) : (
            (() => {
              // Nhóm theo tên OTA — thứ tự cố định trước, các nguồn khác đứng sau.
              const preferredOrder = ['Booking.com', 'Airbnb', 'Agoda', 'Ctrip', 'Trip.com'];
              const groups = new Map<string, IcalSource[]>();
              for (const s of sources) {
                const key = s.source_name || 'Khác';
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key)!.push(s);
              }
              const tabKeys = [
                ...preferredOrder.filter(k => groups.has(k)),
                ...Array.from(groups.keys()).filter(k => !preferredOrder.includes(k)),
              ];
              const firstTab = tabKeys[0];

              return (
                <Tabs defaultValue={firstTab}>
                  <TabsList className="flex flex-wrap h-auto">
                    {tabKeys.map(key => {
                      const list = groups.get(key)!;
                      const errCount = list.filter(s => !!s.last_error).length;
                      return (
                        <TabsTrigger key={key} value={key} className="gap-2">
                          <span>{key}</span>
                          <Badge
                            variant={errCount > 0 ? 'destructive' : 'secondary'}
                            className="h-5 px-1.5 text-[10px]"
                          >
                            {errCount > 0 ? `${errCount}/${list.length}` : list.length}
                          </Badge>
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>

                  <TooltipProvider delayDuration={200}>
                    {tabKeys.map(key => (
                      <TabsContent key={key} value={key} className="mt-4">
                        <div className="space-y-3">
                          {groups.get(key)!.map(source => {
                            const hasError = !!source.last_error;
                            return (
                              <div
                                key={source.id}
                                className={
                                  'flex items-center justify-between p-3 rounded-lg border bg-card gap-3 ' +
                                  (hasError ? 'border-destructive bg-destructive/5' : '')
                                }
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-medium">Phòng {source.room_number}</span>
                                    <Badge variant="outline">{source.source_name}</Badge>
                                    {hasError && (
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Badge variant="destructive" className="gap-1 cursor-help">
                                            <AlertCircle className="h-3 w-3" />
                                            Sync lỗi
                                          </Badge>
                                        </TooltipTrigger>
                                        <TooltipContent className="max-w-xs">
                                          <p className="font-medium mb-1">Lỗi đồng bộ:</p>
                                          <p className="text-xs break-all">{source.last_error}</p>
                                          {source.last_error_at && (
                                            <p className="text-xs mt-1 opacity-75">
                                              Lúc: {formatDateTime(source.last_error_at)}
                                            </p>
                                          )}
                                        </TooltipContent>
                                      </Tooltip>
                                    )}
                                  </div>
                                  <p className="text-xs text-muted-foreground mt-1 truncate">{source.ical_url}</p>
                                  <p className="text-xs text-muted-foreground">
                                    Lần sync cuối: {formatDateTime(source.last_synced_at)}
                                  </p>
                                  {hasError && (
                                    <p className="text-xs text-destructive mt-1 line-clamp-2 break-all">
                                      ⚠️ {source.last_error}
                                    </p>
                                  )}
                                </div>
                                {isAdmin && (
                                  <div className="flex gap-1 shrink-0">
                                    <Button variant="ghost" size="icon" onClick={() => handleSyncOne(source.id)} title="Đồng bộ">
                                      <RefreshCw className="h-4 w-4" />
                                    </Button>
                                    <Button variant="ghost" size="icon" onClick={() => handlePreview(source)} title="Kiểm tra link">
                                      <Stethoscope className="h-4 w-4" />
                                    </Button>
                                    <Button variant="ghost" size="icon" onClick={() => handleOpenEdit(source)} title="Sửa link">
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setDeleteSource(source)} title="Xóa">
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </TabsContent>
                    ))}
                  </TooltipProvider>
                </Tabs>
              );
            })()
          )}
        </CardContent>
      </Card>

      {/* Holiday locks pushed to OTA */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CalendarSync className="h-5 w-5" />Khóa lịch ngày lễ ({holidayLocks.filter((h) => h.enabled).length}/{holidayLocks.length})</CardTitle>
          <CardDescription>
            Bật công tắc ở mốc lễ nào thì mốc đó mới được chèn vào feed iCal (đệm ±{holidayBuffer} ngày) để chặn OTA. Mặc định không chặn.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {holidayLocks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có mốc lễ nào sắp tới.</p>
          ) : (
            <div className="space-y-2">
              {holidayLocks.map((h) => (
                <div
                  key={h.key}
                  className={`flex items-center justify-between p-3 rounded-lg border gap-3 ${
                    h.enabled ? 'bg-card' : 'bg-muted/40'
                  }`}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant={h.enabled ? 'secondary' : 'outline'}>
                      {h.enabled ? '🔒 Đang chặn' : 'Không chặn'}
                    </Badge>
                    <span className="font-medium">{h.name}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <p className="text-sm text-right">{formatDate(h.start)} → {formatDate(h.end)}</p>
                    {isAdmin && (
                      <Switch
                        checked={h.enabled}
                        disabled={togglingLock === h.key}
                        onCheckedChange={(v) => handleToggleHolidayLock(h.key, v)}
                        aria-label={`Chặn lịch lễ ${h.name}`}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>


      {/* External Bookings */}
      {extBookings.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ExternalLink className="h-5 w-5" />Booking từ OTA ({extBookings.length})</CardTitle>
            <CardDescription>Các booking được import từ OTA qua iCal</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {extBookings.map(b => (
                <div key={b.id} className="flex items-center justify-between p-3 rounded-lg border bg-card gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">Phòng {b.room_number}</span>
                      {b.source_name && <Badge variant="secondary">{b.source_name}</Badge>}
                    </div>
                    <p className="text-sm">{b.summary || 'Đã đặt'}</p>
                  </div>
                  <div className="text-sm text-right shrink-0">
                    <p>{formatDate(b.check_in_date)} → {formatDate(b.check_out_date)}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Preview / kiểm tra link */}
      <Dialog open={!!previewSource} onOpenChange={(o) => { if (!o) { setPreviewSource(null); setPreviewData(null); setPreviewError(null); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Kiểm tra link — {previewSource?.source_name}</DialogTitle>
          </DialogHeader>
          {isPreviewing ? (
            <div className="flex items-center gap-2 py-8 justify-center text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Đang tải lịch từ OTA...
            </div>
          ) : previewError ? (
            <div className="p-3 rounded-lg border border-destructive/40 bg-destructive/10 text-sm text-destructive break-all">
              ⚠️ {previewError}
            </div>
          ) : previewData ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="rounded-lg border p-2">
                  <p className="text-lg font-semibold">{previewData.totalEvents}</p>
                  <p className="text-xs text-muted-foreground">Sự kiện trong feed</p>
                </div>
                <div className="rounded-lg border p-2">
                  <p className="text-lg font-semibold">{previewData.usableEvents}</p>
                  <p className="text-xs text-muted-foreground">Còn hiệu lực</p>
                </div>
                <div className="rounded-lg border p-2">
                  <p className="text-lg font-semibold">{previewData.blockEvents}</p>
                  <p className="text-xs text-muted-foreground">Khóa phòng</p>
                </div>
                <div className="rounded-lg border p-2">
                  <p className="text-lg font-semibold">{previewData.pastEvents}</p>
                  <p className="text-xs text-muted-foreground">Đã qua (bỏ)</p>
                </div>
              </div>
              {previewData.totalEvents === 0 && (
                <p className="text-sm text-muted-foreground">
                  Link tải được nhưng OTA không trả về booking nào. Booking mới có thể chưa xuất hiện trên feed iCal (Booking.com thường trễ vài phút) hoặc link thuộc phòng khác.
                </p>
              )}
              <div className="max-h-80 overflow-auto space-y-2">
                {previewData.events.map((e: any, i: number) => (
                  <div key={`${e.uid}-${i}`} className={`p-2 rounded-lg border text-sm ${e.skipped ? 'opacity-60' : ''}`}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Badge variant={e.type === 'block' ? 'secondary' : 'default'}>
                          {e.type === 'block' ? '🔒 Khóa' : 'Khách'}
                        </Badge>
                        <span className="truncate">{e.summary || '(không có tiêu đề)'}</span>
                      </div>
                      <span className="text-muted-foreground">{formatDate(e.checkIn)} → {formatDate(e.checkOut)}</span>
                    </div>
                    {e.skipReason && <p className="text-xs text-muted-foreground mt-1">{e.skipReason}</p>}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            {previewSource && (
              <Button variant="outline" onClick={() => handlePreview(previewSource)} disabled={isPreviewing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${isPreviewing ? 'animate-spin' : ''}`} />Tải lại
              </Button>
            )}
            <Button onClick={() => setPreviewSource(null)}>Đóng</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Source Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Thêm nguồn iCal</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Phòng *</Label>
              <Select value={formData.roomId} onValueChange={v => setFormData({ ...formData, roomId: v })}>
                <SelectTrigger><SelectValue placeholder="Chọn phòng" /></SelectTrigger>
                <SelectContent>{rooms.map(r => <SelectItem key={r.id} value={r.id}>Phòng {r.room_number}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Nguồn *</Label>
              <Select value={formData.sourceName} onValueChange={v => setFormData({ ...formData, sourceName: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Booking.com">Booking.com</SelectItem>
                  <SelectItem value="Airbnb">Airbnb</SelectItem>
                  <SelectItem value="Agoda">Agoda</SelectItem>
                  <SelectItem value="Ctrip">Ctrip</SelectItem>
                  <SelectItem value="Trip.com">Trip.com</SelectItem>
                  <SelectItem value="Khác">Khác</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Link iCal *</Label>
              <Input
                placeholder="https://..."
                value={formData.icalUrl}
                onChange={e => setFormData({ ...formData, icalUrl: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Lấy link iCal từ extranet của OTA (thường ở mục Calendar → Export)
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>Hủy</Button>
            <Button onClick={handleAddSource}>Thêm</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Source Dialog */}
      <Dialog open={!!editSource} onOpenChange={(o) => !o && setEditSource(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sửa nguồn iCal</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Tên nguồn *</Label>
              <Input value={editForm.sourceName} onChange={e => setEditForm({ ...editForm, sourceName: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label>Link iCal *</Label>
              <Textarea
                value={editForm.icalUrl}
                onChange={e => setEditForm({ ...editForm, icalUrl: e.target.value })}
                className="font-mono text-xs min-h-[80px]"
                placeholder="https://..."
              />
              <p className="text-xs text-muted-foreground">
                Khi OTA đổi link (link cũ 404 / hết hạn), dán link iCal mới ở đây. Cờ lỗi sẽ được reset.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditSource(null)}>Hủy</Button>
            <Button onClick={handleSaveEdit} disabled={isSavingEdit}>
              {isSavingEdit ? 'Đang lưu...' : 'Lưu'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual copy fallback — hiện khi trình duyệt chặn clipboard trong iframe */}
      <Dialog open={!!manualCopy} onOpenChange={(o) => !o && setManualCopy(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copy tay: {manualCopy?.label}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Trình duyệt không cho tự động copy trong khung xem trước. Bấm vào ô dưới, chọn tất cả (Ctrl/Cmd + A) rồi Ctrl/Cmd + C.
          </p>
          <Textarea
            readOnly
            value={manualCopy?.url || ''}
            onFocus={e => e.currentTarget.select()}
            className="font-mono text-xs min-h-[100px]"
          />
          <DialogFooter>
            <Button onClick={() => setManualCopy(null)}>Đóng</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteSource} onOpenChange={() => setDeleteSource(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa nguồn iCal?</AlertDialogTitle>
            <AlertDialogDescription>
              Xóa nguồn {deleteSource?.source_name} của phòng {deleteSource?.room_number}? Các booking đã import từ nguồn này cũng sẽ bị xóa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteSource} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Xóa</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Apps Script Instructions Dialog */}
      <Dialog open={showAppsScript} onOpenChange={setShowAppsScript}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Hướng dẫn tạo Webhook Google Apps Script</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <ol className="list-decimal pl-5 space-y-2">
              <li>Mở <b>Google Sheet</b> bạn muốn dùng làm backup.</li>
              <li>Vào menu <b>Tiện ích mở rộng → Apps Script</b> (Extensions → Apps Script).</li>
              <li>Xóa hết code mẫu, dán đoạn code dưới đây vào.</li>
              <li>Bấm <b>Deploy → New deployment → chọn Web app</b>. Chọn:
                <ul className="list-disc pl-5 mt-1">
                  <li><b>Execute as</b>: Me</li>
                  <li><b>Who has access</b>: Anyone</li>
                </ul>
              </li>
              <li>Bấm <b>Deploy</b>, cấp quyền cho tài khoản Google của bạn.</li>
              <li>Copy <b>Web app URL</b> (kết thúc bằng <code>/exec</code>), dán vào ô Webhook URL ở trên và bấm <b>Lưu</b>.</li>
              <li>Bấm <b>Sync Google Sheet</b> để test lần đầu.</li>
            </ol>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Code Apps Script</Label>
                <Button size="sm" variant="outline" onClick={handleCopyScript}>
                  {copiedScript ? <><Check className="h-4 w-4 mr-1" />Đã chép</> : <><Copy className="h-4 w-4 mr-1" />Copy</>}
                </Button>
              </div>
              <Textarea readOnly value={appsScriptCode} className="font-mono text-xs h-64" />
            </div>
            <p className="text-xs text-muted-foreground">
              Backend sẽ tự đẩy dữ liệu lên mỗi 10 phút và ngay khi có thay đổi. Sheet <code>Calendar</code> được tự tạo nếu chưa có.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => setShowAppsScript(false)}>Đóng</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>

  );
}
