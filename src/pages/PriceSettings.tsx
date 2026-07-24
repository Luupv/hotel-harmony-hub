import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/constants';
import { Plus, Trash2, Save, BedDouble, Bike, GripVertical } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { pricePresetsApi } from '@/lib/db';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

interface PricePreset {
  id: string;
  name: string;
  type: 'room' | 'motorbike';
  price: number;
  is_default: boolean;
  sort_order: number;
}

export default function PriceSettings() {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [presets, setPresets] = useState<PricePreset[]>([]);
  const [editingPreset, setEditingPreset] = useState<PricePreset | null>(null);

  // New preset form state
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetPrice, setNewPresetPrice] = useState(0);
  const [newPresetType, setNewPresetType] = useState<'room' | 'motorbike'>('room');

  useEffect(() => {
    fetchPresets();
  }, []);

  const fetchPresets = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await pricePresetsApi.getAll();
      if (error) throw error;
      setPresets((data || []).sort((a, b) => a.price - b.price));
    } catch (error) {
      console.error('Error fetching presets:', error);
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể tải danh sách giá',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddPreset = async (type: 'room' | 'motorbike') => {
    if (!newPresetName.trim() || newPresetPrice <= 0) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng nhập tên và giá hợp lệ',
      });
      return;
    }

    setIsSaving(true);
    try {
      const typePresets = presets.filter(p => p.type === type);
      const { error } = await pricePresetsApi.create({
        name: newPresetName.trim(),
        type,
        price: newPresetPrice,
        is_default: typePresets.length === 0,
        sort_order: typePresets.length + 1,
      });

      if (error) throw error;

      toast({ title: 'Thành công', description: 'Đã thêm mức giá mới' });
      setNewPresetName('');
      setNewPresetPrice(0);
      fetchPresets();
    } catch (error) {
      console.error('Error adding preset:', error);
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể thêm mức giá',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdatePreset = async (preset: PricePreset) => {
    setIsSaving(true);
    try {
      const { error } = await pricePresetsApi.update(preset.id, {
        name: preset.name,
        price: preset.price,
        is_default: preset.is_default,
      });

      if (error) throw error;

      // If setting as default, unset others
      if (preset.is_default) {
        const otherPresets = presets.filter(p => p.type === preset.type && p.id !== preset.id);
        await Promise.all(
          otherPresets.map(p => pricePresetsApi.update(p.id, { is_default: false }))
        );
      }

      toast({ title: 'Thành công', description: 'Đã cập nhật mức giá' });
      setEditingPreset(null);
      fetchPresets();
    } catch (error) {
      console.error('Error updating preset:', error);
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể cập nhật mức giá',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletePreset = async (id: string) => {
    setIsSaving(true);
    try {
      const { error } = await pricePresetsApi.delete(id);
      if (error) throw error;

      toast({ title: 'Thành công', description: 'Đã xóa mức giá' });
      fetchPresets();
    } catch (error) {
      console.error('Error deleting preset:', error);
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể xóa mức giá',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const renderPresetTable = (type: 'room' | 'motorbike') => {
    const typePresets = presets.filter(p => p.type === type);

    return (
      <div className="space-y-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12"></TableHead>
              <TableHead>Tên mức giá</TableHead>
              <TableHead className="text-right">Giá</TableHead>
              <TableHead className="text-center w-24">Mặc định</TableHead>
              <TableHead className="w-20"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {typePresets.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                  Chưa có mức giá nào. Thêm mức giá đầu tiên bên dưới.
                </TableCell>
              </TableRow>
            ) : (
              typePresets.map((preset) => (
                <TableRow key={preset.id}>
                  <TableCell>
                    <GripVertical className="h-4 w-4 text-muted-foreground" />
                  </TableCell>
                  <TableCell>
                    {editingPreset?.id === preset.id ? (
                      <Input
                        value={editingPreset.name}
                        onChange={(e) => setEditingPreset({ ...editingPreset, name: e.target.value })}
                        className="h-8"
                      />
                    ) : (
                      preset.name
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {editingPreset?.id === preset.id ? (
                      <Input
                        type="number"
                        value={editingPreset.price}
                        onChange={(e) => setEditingPreset({ ...editingPreset, price: Number(e.target.value) })}
                        className="h-8 w-32 ml-auto text-right"
                      />
                    ) : (
                      formatCurrency(preset.price)
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    {editingPreset?.id === preset.id ? (
                      <Switch
                        checked={editingPreset.is_default}
                        onCheckedChange={(checked) => setEditingPreset({ ...editingPreset, is_default: checked })}
                      />
                    ) : (
                      preset.is_default && (
                        <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                          Mặc định
                        </span>
                      )
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {editingPreset?.id === preset.id ? (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleUpdatePreset(editingPreset)}
                            disabled={isSaving}
                          >
                            <Save className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setEditingPreset(null)}
                          >
                            ✕
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setEditingPreset(preset)}
                          >
                            ✏️
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="icon" variant="ghost">
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Xóa mức giá?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  Bạn có chắc muốn xóa mức giá "{preset.name}"? Hành động này không thể hoàn tác.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Hủy</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleDeletePreset(preset.id)}>
                                  Xóa
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        {/* Add new preset form */}
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-end gap-3">
              <div className="flex-1 space-y-2">
                <Label>Tên mức giá</Label>
                <Input
                  placeholder="VD: Giá cuối tuần"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                />
              </div>
              <div className="w-40 space-y-2">
                <Label>Giá (VNĐ)</Label>
                <Input
                  type="number"
                  placeholder="300000"
                  value={newPresetPrice || ''}
                  onChange={(e) => setNewPresetPrice(Number(e.target.value))}
                />
              </div>
              <Button
                onClick={() => handleAddPreset(type)}
                disabled={isSaving || !newPresetName.trim() || newPresetPrice <= 0}
              >
                <Plus className="h-4 w-4 mr-1" />
                Thêm
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Cài đặt giá</h1>
        <p className="text-muted-foreground mt-1">
          Quản lý danh sách giá để chọn nhanh khi tạo booking
        </p>
      </div>

      <Tabs defaultValue="room" className="space-y-4">
        <TabsList>
          <TabsTrigger value="room" className="gap-2">
            <BedDouble className="h-4 w-4" />
            Giá phòng
          </TabsTrigger>
          <TabsTrigger value="motorbike" className="gap-2">
            <Bike className="h-4 w-4" />
            Giá xe máy
          </TabsTrigger>
        </TabsList>

        <TabsContent value="room">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BedDouble className="h-5 w-5" />
                Danh sách giá phòng
              </CardTitle>
            </CardHeader>
            <CardContent>
              {renderPresetTable('room')}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="motorbike">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bike className="h-5 w-5" />
                Danh sách giá xe máy
              </CardTitle>
            </CardHeader>
            <CardContent>
              {renderPresetTable('motorbike')}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
