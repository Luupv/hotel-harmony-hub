import { useEffect, useState } from 'react';
import { usersApi } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Plus, Users, Pencil, Trash2, KeyRound } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { roleLabels, formatDateTime } from '@/lib/constants';
import { Navigate } from 'react-router-dom';

type AppRole = 'admin' | 'staff' | 'viewer' | 'collaborator' | 'housekeeping' | 'roomtype_viewer';

interface StaffMember {
  id: string;
  user_id?: string;
  username: string;
  fullName?: string;
  full_name?: string;
  isActive?: boolean;
  is_active?: boolean;
  createdAt?: string;
  created_at?: string;
  role?: AppRole;
}

const emptyForm = {
  username: '',
  password: '',
  fullName: '',
  role: 'staff' as AppRole,
};

export default function Staff() {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(emptyForm);

  const [editTarget, setEditTarget] = useState<StaffMember | null>(null);
  const [editForm, setEditForm] = useState({ fullName: '', role: 'staff' as AppRole });

  const [resetTarget, setResetTarget] = useState<StaffMember | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { isAdmin, user: currentUser } = useAuth();
  const { toast } = useToast();

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const fetchData = async () => {
    try {
      const { data } = await usersApi.getAll();
      setStaff((data || []) as StaffMember[]);
    } catch (error) {
      console.error('Error fetching staff:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreateStaff = async () => {
    if (!createForm.username.trim() || !createForm.password.trim() || !createForm.fullName.trim()) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Vui lòng điền đầy đủ thông tin' });
      return;
    }
    if (createForm.password.length < 6) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Mật khẩu phải có ít nhất 6 ký tự' });
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await usersApi.create({
        username: createForm.username.trim(),
        password: createForm.password,
        fullName: createForm.fullName.trim(),
        role: createForm.role,
      });
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã tạo tài khoản nhân viên' });
      setIsCreateOpen(false);
      setCreateForm(emptyForm);
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể tạo tài khoản' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEdit = (member: StaffMember) => {
    setEditTarget(member);
    setEditForm({
      fullName: member.fullName ?? member.full_name ?? '',
      role: (member.role ?? 'staff') as AppRole,
    });
  };

  const handleUpdateStaff = async () => {
    if (!editTarget) return;
    if (!editForm.fullName.trim()) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Họ tên không được để trống' });
      return;
    }
    const isSelf = editTarget.id === currentUser?.id;
    if (isSelf && editForm.role !== editTarget.role) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể đổi vai trò của chính mình' });
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await usersApi.update(editTarget.id, {
        fullName: editForm.fullName.trim(),
        role: editForm.role,
      });
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã cập nhật nhân viên' });
      setEditTarget(null);
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể cập nhật' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget) return;
    if (newPassword.length < 6) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await usersApi.resetPassword(resetTarget.id, newPassword);
      if (error) throw error;
      toast({ title: 'Thành công', description: `Đã đặt lại mật khẩu cho ${resetTarget.username}` });
      setResetTarget(null);
      setNewPassword('');
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể đặt lại mật khẩu' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setIsSubmitting(true);
    try {
      const { error } = await usersApi.delete(deleteTarget.id);
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã xóa nhân viên' });
      setDeleteTarget(null);
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể xóa' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (staffMember: StaffMember) => {
    const currentActive = staffMember.isActive ?? staffMember.is_active ?? true;
    if (staffMember.id === currentUser?.id) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể vô hiệu hóa tài khoản của chính mình' });
      return;
    }
    try {
      const { error } = await usersApi.update(staffMember.id, { isActive: !currentActive });
      if (error) throw error;
      toast({
        title: 'Thành công',
        description: currentActive ? 'Đã vô hiệu hóa tài khoản' : 'Đã kích hoạt tài khoản',
      });
      fetchData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể cập nhật trạng thái' });
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-display font-bold">Quản lý Nhân viên</h1>
        <Skeleton className="h-[400px]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-display font-bold tracking-tight">Quản lý Nhân viên</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Tạo, chỉnh sửa, đặt lại mật khẩu và phân quyền tài khoản.
          </p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} aria-label="Thêm nhân viên mới">
          <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
          Thêm nhân viên
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          {staff.length === 0 ? (
            <div className="text-center py-12">
              <Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
              <p className="text-muted-foreground">Chưa có nhân viên nào</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Họ tên</TableHead>
                  <TableHead>Tên đăng nhập</TableHead>
                  <TableHead>Vai trò</TableHead>
                  <TableHead>Ngày tạo</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map((member) => {
                  const fullName = member.fullName ?? member.full_name ?? '';
                  const isActive = member.isActive ?? member.is_active ?? true;
                  const createdAt = member.createdAt ?? member.created_at;
                  const isSelf = member.id === currentUser?.id;
                  return (
                    <TableRow key={member.id}>
                      <TableCell className="font-medium">
                        {fullName}
                        {isSelf && (
                          <Badge variant="outline" className="ml-2 text-[10px]">Bạn</Badge>
                        )}
                      </TableCell>
                      <TableCell>{member.username}</TableCell>
                      <TableCell>
                        <Badge variant={member.role === 'admin' ? 'default' : 'secondary'}>
                          {roleLabels[member.role || 'staff']}
                        </Badge>
                      </TableCell>
                      <TableCell>{createdAt ? formatDateTime(createdAt) : '-'}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={isActive}
                            onCheckedChange={() => handleToggleActive(member)}
                            disabled={isSelf}
                            aria-label={isActive ? 'Vô hiệu hóa tài khoản' : 'Kích hoạt tài khoản'}
                          />
                          <Badge variant={isActive ? 'default' : 'destructive'}>
                            {isActive ? 'Hoạt động' : 'Vô hiệu'}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(member)}
                            aria-label={`Chỉnh sửa ${fullName}`}
                            title="Chỉnh sửa"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => { setResetTarget(member); setNewPassword(''); }}
                            aria-label={`Đặt lại mật khẩu cho ${fullName}`}
                            title="Đặt lại mật khẩu"
                          >
                            <KeyRound className="h-4 w-4" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeleteTarget(member)}
                            disabled={isSelf}
                            aria-label={`Xóa ${fullName}`}
                            title={isSelf ? 'Không thể xóa chính mình' : 'Xóa'}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Thêm nhân viên mới</DialogTitle>
            <DialogDescription>Tạo tài khoản mới với vai trò tương ứng.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="c_full_name">Họ tên *</Label>
              <Input id="c_full_name" placeholder="Nguyễn Văn A" value={createForm.fullName}
                onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c_username">Tên đăng nhập *</Label>
              <Input id="c_username" placeholder="nguyenvana" value={createForm.username}
                onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c_password">Mật khẩu *</Label>
              <Input id="c_password" type="password" placeholder="Tối thiểu 6 ký tự"
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c_role">Vai trò</Label>
              <Select value={createForm.role} onValueChange={(v) => setCreateForm({ ...createForm, role: v as AppRole })}>
                <SelectTrigger id="c_role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">Nhân viên (thao tác đầy đủ)</SelectItem>
                  <SelectItem value="viewer">Chỉ xem toàn bộ</SelectItem>
                  <SelectItem value="collaborator">Cộng tác viên (ẩn giá + SĐT)</SelectItem>
                  <SelectItem value="housekeeping">Buồng phòng (chỉ tình trạng phòng)</SelectItem>
                  <SelectItem value="roomtype_viewer">Đối tác OTA (chỉ xem phòng trống)</SelectItem>
                  <SelectItem value="admin">Quản trị viên</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateOpen(false)}>Hủy</Button>
            <Button onClick={handleCreateStaff} disabled={isSubmitting}>
              {isSubmitting ? 'Đang tạo...' : 'Tạo tài khoản'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chỉnh sửa nhân viên</DialogTitle>
            <DialogDescription>
              {editTarget && `Tài khoản: ${editTarget.username}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="e_full_name">Họ tên *</Label>
              <Input id="e_full_name" value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="e_role">Vai trò</Label>
              <Select
                value={editForm.role}
                onValueChange={(v) => setEditForm({ ...editForm, role: v as AppRole })}
                disabled={editTarget?.id === currentUser?.id}
              >
                <SelectTrigger id="e_role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">Nhân viên</SelectItem>
                  <SelectItem value="viewer">Chỉ xem toàn bộ</SelectItem>
                  <SelectItem value="collaborator">Cộng tác viên (ẩn giá + SĐT)</SelectItem>
                  <SelectItem value="housekeeping">Buồng phòng (chỉ tình trạng phòng)</SelectItem>
                  <SelectItem value="roomtype_viewer">Đối tác OTA (chỉ xem phòng trống)</SelectItem>
                  <SelectItem value="admin">Quản trị viên</SelectItem>
                </SelectContent>
              </Select>
              {editTarget?.id === currentUser?.id && (
                <p className="text-xs text-muted-foreground">Không thể đổi vai trò của chính mình.</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>Hủy</Button>
            <Button onClick={handleUpdateStaff} disabled={isSubmitting}>
              {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog open={!!resetTarget} onOpenChange={(o) => !o && setResetTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Đặt lại mật khẩu</DialogTitle>
            <DialogDescription>
              {resetTarget && `Đặt mật khẩu mới cho ${resetTarget.username}. Người dùng cần đăng nhập lại.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new_password">Mật khẩu mới *</Label>
            <Input id="new_password" type="password" placeholder="Tối thiểu 6 ký tự"
              value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetTarget(null)}>Hủy</Button>
            <Button onClick={handleResetPassword} disabled={isSubmitting}>
              {isSubmitting ? 'Đang lưu...' : 'Đặt lại mật khẩu'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa nhân viên?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>
                  Bạn sắp xóa <strong>{deleteTarget.fullName ?? deleteTarget.full_name}</strong> ({deleteTarget.username}).
                  Hành động này không thể hoàn tác. Các booking do người này tạo vẫn được giữ nguyên.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isSubmitting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isSubmitting ? 'Đang xóa...' : 'Xóa'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
