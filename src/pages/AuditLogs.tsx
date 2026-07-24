import { useEffect, useState } from 'react';
import { auditLogsApi } from '@/lib/db';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { ScrollText, RefreshCw, Search } from 'lucide-react';

interface AuditItem {
  id: number;
  user_id: string | null;
  user_name: string | null;
  method: string;
  path: string;
  entity: string | null;
  entity_id: string | null;
  status_code: number | null;
  body: string | null;
  ip: string | null;
  duration_ms: number | null;
  created_at: string;
}

const METHOD_COLOR: Record<string, string> = {
  POST: 'bg-green-600',
  PUT: 'bg-blue-600',
  PATCH: 'bg-blue-500',
  DELETE: 'bg-red-600',
};

function statusColor(code: number | null) {
  if (!code) return 'bg-muted';
  if (code < 300) return 'bg-green-100 text-green-800';
  if (code < 400) return 'bg-blue-100 text-blue-800';
  if (code < 500) return 'bg-orange-100 text-orange-800';
  return 'bg-red-100 text-red-800';
}

export default function AuditLogs() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<AuditItem[]>([]);
  const [total, setTotal] = useState(0);
  const [users, setUsers] = useState<{ user_id: string; user_name: string }[]>([]);
  const [entities, setEntities] = useState<string[]>([]);

  const [userId, setUserId] = useState<string>('all');
  const [method, setMethod] = useState<string>('all');
  const [entity, setEntity] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 100;

  const [selected, setSelected] = useState<AuditItem | null>(null);

  async function loadFilters() {
    try {
      const res = await auditLogsApi.getFilters();
      if (res.error) throw res.error;
      setUsers(res.data?.users || []);
      setEntities(res.data?.entities || []);
    } catch { /* ignore */ }
  }

  async function load() {
    setLoading(true);
    try {
      const params: Record<string, string> = {
        limit: String(limit),
        offset: String(offset),
      };
      if (userId !== 'all') params.userId = userId;
      if (method !== 'all') params.method = method;
      if (entity !== 'all') params.entity = entity;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      if (search) params.search = search;
      const res = await auditLogsApi.list(params);
      if (res.error) throw res.error;
      setItems(res.data?.items || []);
      setTotal(res.data?.total || 0);
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi tải nhật ký');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadFilters();
  }, []);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset]);

  function applyFilters() {
    setOffset(0);
    load();
  }
  function reset() {
    setUserId('all'); setMethod('all'); setEntity('all');
    setDateFrom(''); setDateTo(''); setSearch(''); setOffset(0);
    setTimeout(load, 0);
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ScrollText className="w-6 h-6 text-primary" />
            Nhật ký thao tác
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Toàn bộ thao tác ghi (thêm / sửa / xoá) của nhân viên trên hệ thống.
          </p>
        </div>
        <Button variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bộ lọc</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div>
            <Label className="text-xs">Nhân viên</Label>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                {users.map((u) => (
                  <SelectItem key={u.user_id} value={u.user_id}>
                    {u.user_name || u.user_id.slice(0, 8)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Hành động</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                <SelectItem value="POST">POST (Thêm)</SelectItem>
                <SelectItem value="PUT">PUT (Sửa)</SelectItem>
                <SelectItem value="PATCH">PATCH (Sửa)</SelectItem>
                <SelectItem value="DELETE">DELETE (Xoá)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Đối tượng</Label>
            <Select value={entity} onValueChange={setEntity}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                {entities.map((e) => (
                  <SelectItem key={e} value={e}>{e}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Từ ngày</Label>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Đến ngày</Label>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Tìm kiếm</Label>
            <Input
              placeholder="tên, path, nội dung..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
            />
          </div>
          <div className="md:col-span-3 lg:col-span-6 flex gap-2">
            <Button onClick={applyFilters} size="sm">
              <Search className="w-4 h-4 mr-2" /> Lọc
            </Button>
            <Button onClick={reset} variant="ghost" size="sm">Đặt lại</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center justify-between">
            <span>Kết quả ({total.toLocaleString('vi-VN')})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12" />)}
            </div>
          ) : items.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground">Không có bản ghi nào.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-3">Thời gian</th>
                    <th className="py-2 pr-3">Nhân viên</th>
                    <th className="py-2 pr-3">Hành động</th>
                    <th className="py-2 pr-3">Đối tượng</th>
                    <th className="py-2 pr-3">Đường dẫn</th>
                    <th className="py-2 pr-3">HTTP</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr
                      key={it.id}
                      className="border-b hover:bg-muted/50 cursor-pointer"
                      onClick={() => setSelected(it)}
                    >
                      <td className="py-2 pr-3 whitespace-nowrap text-xs">
                        {new Date(it.created_at).toLocaleString('vi-VN')}
                      </td>
                      <td className="py-2 pr-3">{it.user_name || <span className="text-muted-foreground">—</span>}</td>
                      <td className="py-2 pr-3">
                        <Badge className={METHOD_COLOR[it.method] || ''}>{it.method}</Badge>
                      </td>
                      <td className="py-2 pr-3">{it.entity || '—'}</td>
                      <td className="py-2 pr-3 font-mono text-xs max-w-[300px] truncate">{it.path}</td>
                      <td className="py-2 pr-3">
                        <span className={`px-2 py-0.5 rounded text-xs ${statusColor(it.status_code)}`}>
                          {it.status_code || '—'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {total > limit && (
            <div className="flex justify-between items-center mt-4">
              <p className="text-xs text-muted-foreground">
                {offset + 1}–{Math.min(offset + limit, total)} / {total}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm" variant="outline"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                >Trước</Button>
                <Button
                  size="sm" variant="outline"
                  disabled={offset + limit >= total}
                  onClick={() => setOffset(offset + limit)}
                >Sau</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Chi tiết thao tác</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-2 text-sm">
              <p><b>Thời gian:</b> {new Date(selected.created_at).toLocaleString('vi-VN')}</p>
              <p><b>Nhân viên:</b> {selected.user_name || '—'}</p>
              <p><b>Hành động:</b> {selected.method} — <span className="font-mono">{selected.path}</span></p>
              <p><b>Đối tượng:</b> {selected.entity} {selected.entity_id ? `(${selected.entity_id})` : ''}</p>
              <p><b>HTTP:</b> {selected.status_code} • <b>Thời gian xử lý:</b> {selected.duration_ms}ms</p>
              <p><b>IP:</b> <span className="font-mono">{selected.ip || '—'}</span></p>
              <div>
                <b>Dữ liệu gửi lên:</b>
                <pre className="mt-1 p-3 bg-muted rounded text-xs overflow-auto max-h-96 whitespace-pre-wrap break-all">
                  {selected.body ? (() => {
                    try { return JSON.stringify(JSON.parse(selected.body), null, 2); }
                    catch { return selected.body; }
                  })() : '—'}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
